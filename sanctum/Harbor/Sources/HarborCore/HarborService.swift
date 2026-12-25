import Foundation
import CryptoKit

public struct HelloResponse: Codable, Equatable, Sendable {
    public var name: String
    public var version: String
    public var freeBytes: Int64
    public var drawThings: Bool
    public var drawThingsURL: String
}

/// Implements every endpoint of docs/HARBOR_PROTOCOL.md on top of the stores.
public final class HarborService: HTTPRequestHandling, @unchecked Sendable {
    public static let maxUploadBytes: Int64 = 8 * 1024 * 1024 * 1024   // 8 GiB
    public static let maxJobBodyBytes = 256 * 1024 * 1024
    /// Uploads always leave at least this much free on the disk.
    public static let diskReserveBytes: Int64 = 256 * 1024 * 1024

    public let paths: HarborPaths
    /// Free bytes on the volume holding a URL. Injectable so tests don't depend on the machine's disk.
    let freeSpace: @Sendable (URL) -> Int64?
    public let configStore: ConfigStore
    public let limiter: RateLimiter
    public let verifier: RequestVerifier
    /// Second line of defence after the listener's own check: requests from outside the tailnet
    /// (or the LAN, with `--allow-lan`) get 403 before anything else is looked at.
    public let peerPolicy: PeerPolicy
    public let mirror: MirrorStore
    public let inbox: InboxStore
    public let nightShift: NightShiftQueue
    private let machineName: String

    public init(paths: HarborPaths, configStore: ConfigStore, limiter: RateLimiter = RateLimiter(),
                verifier: RequestVerifier = RequestVerifier(), peerPolicy: PeerPolicy = .tailnet,
                machineName: String = MachineName.current(),
                freeSpace: @escaping @Sendable (URL) -> Int64? = { FileOps.freeBytes(at: $0) }) {
        self.paths = paths
        self.freeSpace = freeSpace
        self.configStore = configStore
        self.limiter = limiter
        self.verifier = verifier
        self.peerPolicy = peerPolicy
        self.mirror = MirrorStore(paths: paths)
        self.inbox = InboxStore(paths: paths)
        self.machineName = machineName
        self.nightShift = NightShiftQueue(inbox: InboxStore(paths: paths),
                                          drawThingsURL: { [configStore] in configStore.current().drawThingsURL })
    }

    /// Flushes caches and drops every night-shift job's plaintext.
    public func shutdown() async {
        await nightShift.shutdown()
        await mirror.flushAll()
    }

    // MARK: Request entry point

    public func plan(for head: HTTPRequestHead, peer: String) async -> RequestPlan {
        guard peerPolicy.allows(peer) else {
            return .respond("(forbidden)", .error(403, "Harbor only answers devices on your tailnet"))
        }
        let config = configStore.current()
        let verified: RequestVerifier.Verified
        switch verifier.verify(head, token: config.token) {
        case .success(let result):
            verified = result
            limiter.clear(peer)
        case .failure(let failure):
            // Only a wrong signature is a guess at the token. A skewed clock, an unsigned request or a replay
            // reveals nothing to the sender, and throttling them would punish a phone whose clock was off.
            let throttled = limiter.isThrottled(peer)
            if failure == .signature { limiter.recordFailure(peer) }
            // Every kind of refusal waits, so the time an answer takes says nothing about why.
            if throttled {
                try? await Task.sleep(nanoseconds: UInt64(limiter.delay * 1_000_000_000))
            }
            var response = HTTPResponse.error(401, failure.message)
            response.headers.add("WWW-Authenticate", RequestSignature.authScheme)
            response.headers.add(RequestSignature.errorHeader, failure.code)
            return .respond("(unauthorized)", response)
        }

        switch Route.match(path: head.path) {
        case .notFound:
            return .respond("-", .error(404, "Not found"))
        case .badRequest(let message):
            return .respond("-", .error(400, message))
        case .route(let route):
            return await plan(route, head: head, config: config, bodySHA256: verified.bodySHA256)
        }
    }

    private func plan(_ route: Route, head: HTTPRequestHead, config: HarborConfig, bodySHA256: String) async -> RequestPlan {
        let template = route.template
        switch (route, head.method) {
        case (.hello, "GET"):
            return .respond(template, .json(await hello(config)))

        case (.vaults, "GET"):
            return .respond(template, .json(VaultListResponse(vaults: await mirror.summaries())))

        case (.manifest(let vault), "GET"):
            do {
                return .respond(template, .json(ManifestResponse(files: try await mirror.manifest(vault))))
            } catch {
                return .respond(template, .error(500, "Couldn't read the mirror"))
            }

        case (.file(let vault, let path), "GET"):
            do {
                guard let info = try await mirror.fileInfo(vault, path) else {
                    return .respond(template, .error(404, "No such file"))
                }
                return .respond(template, .file(info.url, length: info.size, sha256: info.sha256))
            } catch {
                return .respond(template, .error(500, "Couldn't read the file"))
            }

        case (.file(let vault, let path), "PUT"):
            return putPlan(vault, path, head: head, template: template, signedSHA256: bodySHA256)

        case (.file(let vault, let path), "DELETE"):
            do {
                try await mirror.delete(vault, path)
                return .respond(template, .noContent())
            } catch {
                return .respond(template, .error(500, "Couldn't delete the file"))
            }

        case (.jobs, "POST"):
            let queue = nightShift
            return RequestPlan(template: template, action: .collect(limit: HarborService.maxJobBodyBytes) { body in
                // The signature covers the declared hash; the body must be the one that was signed.
                guard Hex.encode(SHA256.hash(data: body)) == bodySHA256 else {
                    return .error(422, "The body's SHA-256 doesn't match X-Harbor-Content-SHA256")
                }
                return await HarborService.submitJob(body, to: queue)
            })

        case (.job(let id), "GET"):
            guard let snapshot = await nightShift.snapshot(id) else {
                return .respond(template, .error(404, "No such job"))
            }
            return .respond(template, .json(snapshot))

        case (.job(let id), "DELETE"):
            return .respond(template, await nightShift.cancel(id) ? .noContent() : .error(404, "No such job"))

        case (.inbox(let vault), "GET"):
            do {
                return .respond(template, .json(InboxListResponse(items: try inbox.list(vault))))
            } catch {
                return .respond(template, .error(500, "Couldn't read the inbox"))
            }

        case (.inboxItem(let vault, let name), "GET"):
            guard let item = inbox.item(vault, name) else {
                return .respond(template, .error(404, "No such inbox item"))
            }
            return .respond(template, .file(item.url, length: item.size))

        case (.inboxItem(let vault, let name), "DELETE"):
            do {
                try inbox.delete(vault, name)
                return .respond(template, .noContent())
            } catch {
                return .respond(template, .error(500, "Couldn't delete the inbox item"))
            }

        default:
            var response = HTTPResponse.error(405, "Method not allowed")
            response.headers.add("Allow", route.allowedMethods.joined(separator: ", "))
            return .respond(template, response)
        }
    }

    private func putPlan(_ vault: VaultID, _ path: MirrorPath, head: HTTPRequestHead, template: String,
                         signedSHA256: String) -> RequestPlan {
        guard let sha = head.headers["X-Sanctum-SHA256"]?.trimmingCharacters(in: .whitespaces), Hex.isSHA256(sha) else {
            return .respond(template, .error(400, "X-Sanctum-SHA256 must be the body's SHA-256 in hex"))
        }
        // The store checks the body against X-Sanctum-SHA256, so that must be the hash the signature covers.
        guard sha.lowercased() == signedSHA256 else {
            return .respond(template, .error(400, "X-Sanctum-SHA256 must equal X-Harbor-Content-SHA256"))
        }
        guard let length = head.contentLength else {
            return .respond(template, .error(411, "Content-Length is required"))
        }
        guard length <= HarborService.maxUploadBytes else {
            return .respond(template, .error(413, "Files are limited to 8 GiB"))
        }
        if let free = freeSpace(paths.root), length > free - HarborService.diskReserveBytes {
            return .respond(template, .error(507, "Not enough free space on the Mac"))
        }
        let sink: UploadSink
        do {
            sink = try mirror.makeUploadSink(expectedSHA256: sha, expectedLength: length)
        } catch {
            return .respond(template, .error(500, "Couldn't start the upload"))
        }
        let mirror = self.mirror
        return RequestPlan(template: template, action: .stream(sink) { sink in
            do {
                try await mirror.commit(sink, vault: vault, path: path)
                return .noContent()
            } catch MirrorError.hashMismatch {
                return .error(422, "The body's SHA-256 doesn't match X-Sanctum-SHA256")
            } catch MirrorError.lengthMismatch {
                return .error(400, "The body is shorter than Content-Length")
            } catch {
                return .error(500, "Couldn't store the file")
            }
        })
    }

    private func hello(_ config: HarborConfig) async -> HelloResponse {
        let reachable: Bool
        if let client = DrawThingsClient(string: config.drawThingsURL) {
            reachable = await client.probe(timeout: 1)
        } else {
            reachable = false
        }
        return HelloResponse(name: config.name ?? machineName,
                             version: Harbor.version,
                             freeBytes: freeSpace(paths.root) ?? 0,
                             drawThings: reachable,
                             drawThingsURL: config.drawThingsURL)
    }

    static func submitJob(_ body: Data, to queue: NightShiftQueue) async -> HTTPResponse {
        let request: NightShiftRequest
        do {
            request = try HarborJSON.decoder().decode(NightShiftRequest.self, from: body)
        } catch {
            return .error(400, "The job body isn't valid JSON for a night-shift job")
        }
        do {
            let id = try await queue.submit(request)
            return .json(JobCreated(jobID: id.lowercasedString))
        } catch let error as NightShiftError {
            return .error(error.status, error.message)
        } catch {
            return .error(500, "Couldn't queue the job")
        }
    }
}
