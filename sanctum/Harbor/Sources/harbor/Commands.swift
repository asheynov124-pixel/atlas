import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import HarborCore
#if canImport(Darwin)
import Darwin
#elseif canImport(Glibc)
import Glibc
#endif

/// Objects that must live as long as `harbor serve` does.
private enum Retained {
    static var objects: [Any] = []
}

enum HarborCLI {
    static let usage = """
    Harbor \(Harbor.version): Sanctum's companion for your Mac.

    Usage:
      harbor serve [--wait] [--allow-lan]
                                        Run in the foreground (the LaunchAgent runs serve --wait).
                                        Listens only on this Mac's Tailscale address; refuses to start
                                        without Tailscale (--wait waits for it instead).
      harbor pair [--name NAME] [--host HOST] [--show] [--plain] [--allow-lan]
                                        Make a new pairing token and show the QR code to scan.
                                        --show prints the current pairing again without a new token.
      harbor status                     Show pairing, addresses, Draw Things and the LaunchAgent.
      harbor config [--drawthings URL] [--port N] [--name NAME]
                                        Change settings; with no options, print them.
      harbor install [--in-place] [--allow-lan]
                                        Start Harbor at login (LaunchAgent app.sanctum.harbor).
      harbor uninstall                  Remove the LaunchAgent. Your data stays put.
      harbor version

    --allow-lan also answers on your Wi-Fi and Ethernet, in plain HTTP. Avoid it: see the warning it prints.
    """

    static func run(_ arguments: [String]) -> Never {
        guard let command = arguments.first else {
            print(usage)
            exit(0)
        }
        let rest = Array(arguments.dropFirst())
        do {
            switch command {
            case "serve": try serve(Options(rest, flags: ["wait", "allow-lan"]))
            case "pair": try pair(Options(rest, flags: ["show", "plain", "allow-lan"], values: ["name", "host"]))
            case "status": try status(Options(rest))
            case "config": try config(Options(rest, values: ["drawthings", "port", "name"]))
            case "install": try install(Options(rest, flags: ["in-place", "allow-lan"]))
            case "uninstall": try uninstall(Options(rest))
            case "version", "--version", "-v":
                print("harbor \(Harbor.version)")
            case "help", "--help", "-h":
                print(usage)
            default:
                printError("Unknown command \"\(command)\".")
                print(usage)
                exit(2)
            }
        } catch let error as Options.UsageError {
            printError(error.description)
            exit(2)
        } catch {
            fail("\(error)")
        }
        exit(0)
    }

    // MARK: serve

    static func serve(_ options: Options) throws -> Never {
        let paths = HarborPaths.standard()
        // Before anything else touches the data folder: another copy's uploads may be in it.
        Retained.objects.append(takeDataFolder(paths, wait: options.has("wait")))
        let store = ConfigStore(paths: paths)
        let config = try store.load()
        guard HarborConfig.validPort(config.port), let port = UInt16(exactly: config.port) else {
            fail("Port \(config.port) isn't valid. Fix it with harbor config --port 7878.")
        }

        // Harbor listens on its Tailscale address(es) only: WireGuard encrypts tailnet traffic end to end,
        // which is what makes plain HTTP acceptable. Without Tailscale there is nothing safe to listen on.
        let allowLAN = options.has("allow-lan")
        if allowLAN {
            printError("\n" + ListenPlan.lanWarning + "\n")
        }
        var tailnet = NetworkInterfaces.tailnetListenAddresses()
        if !allowLAN && tailnet.isEmpty {
            guard options.has("wait") else { fail(ListenPlan.Failure.noTailscale.description) }
            HarborLog.info(ListenPlan.Failure.noTailscale.description
                + " Waiting: Harbor starts by itself once Tailscale connects.")
            while tailnet.isEmpty {
                Thread.sleep(forTimeInterval: 10)
                tailnet = NetworkInterfaces.tailnetListenAddresses()
            }
        }
        let plan: ListenPlan
        switch ListenPlan.make(allowLAN: allowLAN, tailnetAddresses: tailnet) {
        case .success(let made): plan = made
        case .failure(let failure): fail(failure.description)
        }

        let service = HarborService(paths: paths, configStore: store, peerPolicy: plan.peerPolicy)
        let server = HTTPServer(port: port, bindAddresses: plan.bindAddresses, peerPolicy: plan.peerPolicy, handler: service)

        signal(SIGPIPE, SIG_IGN)
        let stopping = ResultBox<Bool>()
        stopping.value = false
        /// Runs on the main queue.
        let shutDown: (String) -> Void = { reason in
            guard stopping.value == false else { return }
            stopping.value = true
            HarborLog.info(reason)
            server.stop()
            Task.detached {
                await service.shutdown()
                DispatchQueue.main.async { exitWhenIdle(server) }
            }
            // Don't hang on a stuck connection or a slow Draw Things call.
            DispatchQueue.main.asyncAfter(deadline: .now() + 8) { exit(0) }
        }
        for signalNumber in [SIGINT, SIGTERM] {
            signal(signalNumber, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: signalNumber, queue: .main)
            source.setEventHandler { shutDown("Shutting down") }
            source.resume()
            Retained.objects.append(source)
        }
        if !plan.bindAddresses.isEmpty {
            // If Tailscale disconnects or its address changes, the sockets are bound to an address that's
            // gone. Stop; the LaunchAgent (KeepAlive, serve --wait) starts Harbor again once it's back.
            let bound = Set(plan.bindAddresses)
            let watchdog = DispatchSource.makeTimerSource(queue: .main)
            watchdog.schedule(deadline: .now() + 15, repeating: 15)
            watchdog.setEventHandler {
                guard !bound.isSubset(of: Set(NetworkInterfaces.tailnetListenAddresses())) else { return }
                shutDown("Tailscale disconnected or its address changed. Stopping; harbor serve --wait starts again once it's back.")
            }
            watchdog.resume()
            Retained.objects.append(watchdog)
        }
        let mirror = service.mirror
        let cleaner = DispatchSource.makeTimerSource(queue: .main)
        cleaner.schedule(deadline: .now() + 60, repeating: 6 * 60 * 60)
        cleaner.setEventHandler {
            Task.detached { await mirror.removeExpiredTrash() }
        }
        cleaner.resume()
        Retained.objects.append(cleaner)
        Retained.objects.append(server)
        Retained.objects.append(service)

        let listenDescription = plan.bindAddresses.isEmpty
            ? "every interface (--allow-lan)"
            : plan.bindAddresses.map { $0.contains(":") ? "[\($0)]" : $0 }.joined(separator: ", ")
        try server.start(onReady: {
            HarborLog.info("Harbor \(Harbor.version) listening on \(listenDescription), port \(port)")
        }, onFailure: { error in
            HarborLog.info("Couldn't listen on port \(port): \(error). Is another copy of Harbor running?")
            exit(1)
        })
        if config.token == nil {
            HarborLog.info("Not paired yet. Run harbor pair to show the QR code for your phone.")
        }
        dispatchMain()
    }

    /// Takes the data folder for this copy of Harbor and gets it ready. If another copy has it, `--wait` waits
    /// for that one to stop; otherwise this one exits and leaves the folder alone.
    static func takeDataFolder(_ paths: HarborPaths, wait: Bool) -> InstanceLock {
        var announced = false
        while true {
            do {
                if let lock = try paths.prepareForServing() { return lock }
            } catch {
                fail("Couldn't prepare \(paths.root.path): \(error.localizedDescription)")
            }
            guard wait else {
                fail("Another copy of Harbor is already running (harbor status shows it). Stop that one first.")
            }
            if !announced {
                HarborLog.info("Another copy of Harbor is running. Waiting for it to stop.")
                announced = true
            }
            Thread.sleep(forTimeInterval: 2)
        }
    }

    /// Lets responses already being sent finish, then exits.
    static func exitWhenIdle(_ server: HTTPServer) {
        if server.connectionCount == 0 { exit(0) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { exitWhenIdle(server) }
    }

    // MARK: pair

    static func pair(_ options: Options) throws {
        let paths = HarborPaths.standard()
        let store = ConfigStore(paths: paths)
        var config = try store.load()

        var changed = false
        if let name = options["name"] {
            let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
            config.name = trimmed.isEmpty ? nil : trimmed
            changed = true
        }
        if options.has("show") {
            guard config.token != nil else { fail("Harbor isn't paired yet. Run harbor pair without --show.") }
        } else {
            config.token = PairingToken.generate()
            changed = true
        }
        if changed {
            try paths.createDirectories()
            try store.save(config)
        }
        guard let token = config.token else { fail("No pairing token.") }

        let allowLAN = options.has("allow-lan")
        if allowLAN {
            printError("\n" + ListenPlan.lanWarning + "\n")
        }
        let host: String
        if let explicit = options["host"]?.trimmingCharacters(in: .whitespaces), !explicit.isEmpty {
            guard allowLAN || PairingLink.isTailnetHost(explicit) else {
                fail("""
                \(explicit) isn't a Tailscale address (100.x.y.z) or MagicDNS name (…ts.net). The phone pairs over \
                Tailscale only. To pair over the local network anyway, add --allow-lan (and read its warning).
                """)
            }
            if !PairingLink.isTailnetHost(explicit) {
                // The phone takes a LAN link only for a private address literal (never .local or a bare name,
                // which anyone on the network can answer for).
                let bytes = IPAddressBytes.parse(explicit)
                guard let bytes, IPAddressBytes.isPrivateLAN(bytes) || IPAddressBytes.isLoopback(bytes) else {
                    fail("""
                    With --allow-lan, --host must be a Tailscale address, a MagicDNS name (…ts.net) or a private \
                    IP address such as 192.168.1.20. Sanctum refuses .local and other names on the local network.
                    """)
                }
            }
            host = explicit
        } else if let tailscale = NetworkInterfaces.tailscaleIPv4() {
            host = tailscale
        } else if allowLAN, let lan = NetworkInterfaces.lanIPv4() {
            host = lan
            printError("""
            Tailscale isn't connected, so this pairing uses the local network address \(lan). It works only while \
            the phone is on the same network and Harbor runs with --allow-lan (harbor install --allow-lan).
            """)
        } else if allowLAN {
            fail("This Mac has no private network address. Connect to Wi-Fi or Tailscale, or pass --host.")
        } else {
            fail("""
            Tailscale isn't connected on this Mac, so there's no address to pair with. Harbor never pairs over \
            your Wi-Fi by default. Open Tailscale, connect, and run harbor pair again.
            """)
        }

        let name = config.name ?? MachineName.current()
        let lanLink = allowLAN && !PairingLink.isTailnetHost(host)
        let line = PairingLink.make(host: host, port: config.port, token: token, name: name, lan: lanLink)
        let ansi = !options.has("plain") && isatty(STDOUT_FILENO) != 0

        print("")
        print("On your phone: Sanctum → Settings → Mac Mirror → Pair, then scan this code.")
        print("")
        do {
            let qr = try QRCode.encode(text: line)
            print(TerminalQR.render(qr, ansi: ansi))
        } catch {
            print("(The pairing line is too long for a QR code; paste it instead.)")
        }
        print("")
        print("Or paste this line on the phone:")
        print(line)
        print("")
        print("Token fingerprint: \(PairingToken.fingerprint(token))")
        if lanLink {
            print("This pairing allows the local network: the phone shows a warning while it's in use.")
        }
        if !options.has("show") {
            print("A new token replaces the old one: any phone paired before must pair again.")
        }
        if !LaunchAgent.isInstalled {
            print("Harbor isn't set to start at login yet. Run harbor install.")
        }
    }

    // MARK: status

    static func status(_ options: Options) throws {
        let paths = HarborPaths.standard()
        let store = ConfigStore(paths: paths)
        let config = try store.load()

        print("Harbor \(Harbor.version)")
        print("Data folder:     \(paths.root.path)")
        if let token = config.token {
            print("Paired:          yes (token fingerprint \(PairingToken.fingerprint(token)))")
        } else {
            print("Paired:          no. Run harbor pair.")
        }
        print("Name:            \(config.name ?? MachineName.current())")
        print("Port:            \(config.port)")
        let tailnet = NetworkInterfaces.tailnetListenAddresses()
        print("Tailscale IP:    \(NetworkInterfaces.tailscaleIPv4() ?? "not connected")")
        print("Listens on:      \(tailnet.isEmpty ? "nothing until Tailscale connects (unless run with --allow-lan)" : tailnet.joined(separator: ", "))")

        let drawThingsURL = config.drawThingsURL
        let drawThingsUp = runBlocking { () -> Bool in
            guard let client = DrawThingsClient(string: drawThingsURL) else { return false }
            return await client.probe(timeout: 1)
        }
        print("Draw Things:     \(drawThingsURL) \(drawThingsUp ? "(answering)" : "(not answering)")")

        let installed = LaunchAgent.isInstalled
        print("Start at login:  \(installed ? (LaunchAgent.isLoaded ? "installed, loaded" : "installed, not loaded") : "not installed")")

        if let token = config.token, let port = UInt16(exactly: config.port) {
            let target = tailnet.first ?? "127.0.0.1"
            let code = runBlocking { await localHello(host: target, port: port, token: token) }
            switch code {
            case 200?: print("Server:          running")
            case nil: print("Server:          not running")
            case let status?: print("Server:          answered HTTP \(status)")
            }
        }

        let fm = FileManager.default
        let vaults = (try? fm.contentsOfDirectory(atPath: paths.vaultsDirectory.path))?.filter { VaultID($0) != nil } ?? []
        let inbox = InboxStore(paths: paths)
        let inboxCount = vaults.compactMap(VaultID.init).map { inbox.count($0) }.reduce(0, +)
        print("Mirrored vaults: \(vaults.count)")
        let history = MirrorHistory(paths: paths)
        let trash = vaults.compactMap(VaultID.init).map { history.trashUsage($0) }
        let trashFiles = trash.reduce(0) { $0 + $1.files }
        let trashBytes = trash.reduce(Int64(0)) { $0 + $1.bytes }
        let trashSize = ByteCountFormatter.string(fromByteCount: trashBytes, countStyle: .file)
        print("Recent deletes:  \(trashFiles) files, \(trashSize) (kept \(MirrorHistory.trashDays) days)")
        print("Inbox items:     \(inboxCount)")
        if installed {
            print("Log:             \(LaunchAgent.logURL.path)")
        }
    }

    static func localHello(host: String, port: UInt16, token: String) async -> Int? {
        let hostField = host.contains(":") ? "[\(host)]" : host
        guard let url = URL(string: "http://\(hostField):\(port)/v1/hello") else { return nil }
        var request = URLRequest(url: url)
        request.timeoutInterval = 3
        for (name, value) in RequestSignature.headers(token: token, method: "GET", path: "/v1/hello") {
            request.setValue(value, forHTTPHeaderField: name)
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 3
        configuration.connectionProxyDictionary = [:]
        let session = URLSession(configuration: configuration)
        defer { session.finishTasksAndInvalidate() }
        do {
            let (_, response) = try await session.data(for: request)
            return (response as? HTTPURLResponse)?.statusCode
        } catch {
            return nil
        }
    }

    // MARK: config

    static func config(_ options: Options) throws {
        let paths = HarborPaths.standard()
        let store = ConfigStore(paths: paths)
        var config = try store.load()
        var changed = false
        var portChanged = false

        if let url = options["drawthings"] {
            guard let parsed = HarborConfig.validDrawThingsURL(url) else {
                fail("\(url) isn't an http:// or https:// address. Example: http://127.0.0.1:7860")
            }
            var normalized = parsed.absoluteString
            while normalized.hasSuffix("/") { normalized.removeLast() }
            config.drawThingsURL = normalized
            changed = true
        }
        if let portText = options["port"] {
            guard let port = Int(portText), HarborConfig.validPort(port) else {
                fail("The port must be a number from 1 to 65535.")
            }
            portChanged = port != config.port
            config.port = port
            changed = true
        }
        if let name = options["name"] {
            let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
            config.name = trimmed.isEmpty ? nil : trimmed
            changed = true
        }

        if changed {
            try paths.createDirectories()
            try store.save(config)
        }
        print("Draw Things: \(config.drawThingsURL)")
        print("Port:        \(config.port)")
        print("Name:        \(config.name ?? MachineName.current())")
        guard changed else { return }
        if portChanged {
            if LaunchAgent.restart() {
                print("Restarted Harbor on the new port. Pair the phone again: harbor pair")
            } else {
                print("Restart harbor serve to use the new port, then pair the phone again: harbor pair")
            }
        } else {
            print("Saved. Harbor picks this up right away.")
        }
    }

    // MARK: install / uninstall

    static func install(_ options: Options) throws {
        let paths = HarborPaths.standard()
        try paths.createDirectories()
        guard let current = currentExecutable() else {
            fail("Couldn't find the harbor binary. Run it by its full path, such as .build/release/harbor install.")
        }

        var executable = current
        if !options.has("in-place") {
            // macOS doesn't let a LaunchAgent run programs from Desktop, Documents or Downloads,
            // so Harbor runs from its own copy in Application Support.
            let destination = paths.binDirectory.appendingPathComponent("harbor")
            if destination.standardizedFileURL.path != current.standardizedFileURL.path {
                let fm = FileManager.default
                try FileOps.ensureDirectory(paths.binDirectory)
                let staged = paths.binDirectory.appendingPathComponent("harbor.new")
                try? fm.removeItem(at: staged)
                try fm.copyItem(at: current, to: staged)
                _ = chmod(staged.path, 0o755)
                try FileOps.atomicRename(staged, to: destination)
            }
            executable = destination
        }

        var environment: [String: String] = [:]
        if let home = ProcessInfo.processInfo.environment["HARBOR_HOME"], !home.isEmpty {
            environment["HARBOR_HOME"] = home
        }
        var arguments = LaunchAgent.defaultArguments
        if options.has("allow-lan") {
            printError("\n" + ListenPlan.lanWarning + "\n")
            arguments.append("--allow-lan")
        }
        if let problem = try LaunchAgent.install(executablePath: executable.path, environment: environment,
                                                 arguments: arguments) {
            fail("launchctl couldn't start Harbor: \(problem)")
        }
        print("Harbor starts at login and is running now (\(executable.path)).")
        print("Log: \(LaunchAgent.logURL.path)")
        if (try? ConfigStore(paths: paths).load())?.token == nil {
            print("Next: harbor pair")
        }
        if !options.has("in-place") {
            print("After you rebuild Harbor, run harbor install again to update that copy.")
        }
    }

    static func uninstall(_ options: Options) throws {
        try LaunchAgent.uninstall()
        print("Harbor no longer starts at login.")
        print("Your mirror and inbox are still in \(HarborPaths.standard().root.path). Delete that folder to remove them.")
    }

    static func currentExecutable() -> URL? {
        if let url = Bundle.main.executableURL {
            return url.resolvingSymlinksInPath()
        }
        guard let first = CommandLine.arguments.first, first.contains("/") else { return nil }
        let cwd = URL(fileURLWithPath: FileManager.default.currentDirectoryPath, isDirectory: true)
        return URL(fileURLWithPath: first, relativeTo: cwd).standardizedFileURL.resolvingSymlinksInPath()
    }
}
