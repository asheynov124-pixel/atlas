import Foundation
import AVFoundation
import ObjectiveC

/// Feeds AVFoundation decrypted bytes straight from an SNC1 blob, so videos play without plaintext on disk.
///
/// The asset URL uses the custom scheme `sanctum-snc://<uuid>/<variant>`; AVFoundation cannot load it itself
/// and asks this delegate instead. Data is served in ~1 MiB slices on a serial queue; each slice is a separate
/// queue hop, so cancellations delivered on the same queue are honoured between slices.
final class DecryptingResourceLoader: NSObject, AVAssetResourceLoaderDelegate {
    static let scheme = "sanctum-snc"
    private static let sliceSize: Int64 = 1 << 20
    nonisolated(unsafe) private static var associationKey: UInt8 = 0

    let queue = DispatchQueue(label: "app.sanctum.decrypting-resource-loader", qos: .userInitiated)
    private let reader: SNC1Reader
    private let contentType: String

    init(reader: SNC1Reader, contentType: String) {
        self.reader = reader
        self.contentType = contentType
        super.init()
    }

    static func assetURL(for id: UUID, variant: BlobVariant) -> URL? {
        var components = URLComponents()
        components.scheme = scheme
        components.host = id.uuidString.lowercased()
        components.path = "/" + variant.rawValue
        return components.url
    }

    /// Builds a player item whose asset reads through `reader`. The loader is retained by the item and asset
    /// (AVAssetResourceLoader only keeps a weak reference to its delegate).
    static func makePlayerItem(url: URL, reader: SNC1Reader, contentType: String) -> AVPlayerItem {
        let loader = DecryptingResourceLoader(reader: reader, contentType: contentType)
        let asset = AVURLAsset(url: url)
        asset.resourceLoader.setDelegate(loader, queue: loader.queue)
        let item = AVPlayerItem(asset: asset)
        objc_setAssociatedObject(asset, &associationKey, loader, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
        objc_setAssociatedObject(item, &associationKey, loader, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
        return item
    }

    // MARK: AVAssetResourceLoaderDelegate

    func resourceLoader(_ resourceLoader: AVAssetResourceLoader,
                        shouldWaitForLoadingOfRequestedResource loadingRequest: AVAssetResourceLoadingRequest) -> Bool {
        guard loadingRequest.request.url?.scheme == Self.scheme else { return false }
        let totalLength = reader.plaintextLength

        if let info = loadingRequest.contentInformationRequest {
            info.contentType = contentType
            info.contentLength = totalLength
            info.isByteRangeAccessSupported = true
        }

        guard let dataRequest = loadingRequest.dataRequest else {
            loadingRequest.finishLoading()
            return true
        }

        let start = dataRequest.currentOffset > 0 ? dataRequest.currentOffset : dataRequest.requestedOffset
        let end: Int64
        if dataRequest.requestsAllDataToEndOfResource {
            end = totalLength
        } else {
            end = min(totalLength, dataRequest.requestedOffset + Int64(dataRequest.requestedLength))
        }
        queue.async { [weak self] in
            self?.serve(loadingRequest, dataRequest: dataRequest, from: start, to: end)
        }
        return true
    }

    func resourceLoader(_ resourceLoader: AVAssetResourceLoader, didCancel loadingRequest: AVAssetResourceLoadingRequest) {
        // Nothing to tear down: `serve` checks `isCancelled` before every slice.
    }

    // MARK: Serving

    private func serve(_ request: AVAssetResourceLoadingRequest, dataRequest: AVAssetResourceLoadingDataRequest,
                       from offset: Int64, to end: Int64) {
        guard !request.isCancelled, !request.isFinished else { return }
        guard offset < end else {
            request.finishLoading()
            return
        }
        let length = Int(min(end - offset, Self.sliceSize))
        do {
            let data = try reader.read(offset: offset, length: length)
            guard !data.isEmpty else {
                request.finishLoading()
                return
            }
            guard !request.isCancelled else { return }
            dataRequest.respond(with: data)
            let next = offset + Int64(data.count)
            queue.async { [weak self] in
                self?.serve(request, dataRequest: dataRequest, from: next, to: end)
            }
        } catch {
            request.finishLoading(with: error)
        }
    }
}
