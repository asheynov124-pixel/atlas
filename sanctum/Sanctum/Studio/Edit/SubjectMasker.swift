// Foreground subject segmentation with Vision (iOS 17+). Runs entirely on device.

import CoreImage
import Vision

enum SubjectMasker {
    /// A mask with the same extent as `image` (white = subject), or nil when no subject is found.
    /// Throws when Vision cannot run (for example in the Simulator).
    static func mask(for image: CIImage) throws -> CIImage? {
        let request = VNGenerateForegroundInstanceMaskRequest()
        let handler = VNImageRequestHandler(ciImage: image, options: [:])
        try handler.perform([request])
        guard let observation = request.results?.first, !observation.allInstances.isEmpty else { return nil }
        let buffer = try observation.generateScaledMaskForImage(forInstances: observation.allInstances, from: handler)
        var mask = CIImage(cvPixelBuffer: buffer)

        // Align the mask to the image's extent in case Vision returned a different size.
        let target = image.extent
        let current = mask.extent
        if current.width > 0, current.height > 0, current.size != target.size {
            mask = mask.transformed(by: CGAffineTransform(scaleX: target.width / current.width,
                                                          y: target.height / current.height))
        }
        let origin = mask.extent.origin
        if origin != target.origin {
            mask = mask.transformed(by: CGAffineTransform(translationX: target.minX - origin.x, y: target.minY - origin.y))
        }
        return mask.cropped(to: target)
    }
}
