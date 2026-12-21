import Foundation
import Vision
import ImageIO
import CoreGraphics
import os

/// Raw on-device Vision output for one image.
struct VisionTokens: Sendable {
    var labels: [String] = []
    var textWords: [String] = []
    var faceCount: Int = 0
    var isSelfieLike: Bool = false
}

/// Runs classification, text recognition and face detection in one pass. Call off the main actor.
enum VisionTagger {
    static let minimumLabelConfidence: Float = 0.3
    static let maximumLabels = 8
    static let maximumTextWords = 60
    private static let logger = Logger(subsystem: "app.sanctum", category: "search")

    static func analyze(imageData: Data) -> VisionTokens {
        guard let source = CGImageSourceCreateWithData(imageData as CFData, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { return VisionTokens() }
        return analyze(image: image)
    }

    /// `image` must be upright (previews are stored orientation-corrected).
    static func analyze(image: CGImage) -> VisionTokens {
        let classify = VNClassifyImageRequest()
        let text = VNRecognizeTextRequest()
        text.recognitionLevel = .fast
        text.usesLanguageCorrection = false
        let faces = VNDetectFaceRectanglesRequest()

        let handler = VNImageRequestHandler(cgImage: image, orientation: .up, options: [:])
        do {
            try handler.perform([classify, text, faces])
        } catch {
            // Results of the requests that did succeed are still read below.
            logger.debug("Vision analysis incomplete: \(error.localizedDescription, privacy: .public)")
        }

        var tokens = VisionTokens()
        tokens.labels = (classify.results ?? [])
            .filter { $0.confidence >= minimumLabelConfidence }
            .sorted { $0.confidence > $1.confidence }
            .prefix(maximumLabels)
            .map { label(from: $0.identifier) }

        var words: [String] = []
        for observation in text.results ?? [] {
            guard let candidate = observation.topCandidates(1).first else { continue }
            words += SearchTokenizer.words(in: candidate.string).filter { SearchTokenizer.letterCount($0) >= 3 }
        }
        tokens.textWords = Array(SearchTokenizer.unique(words).prefix(maximumTextWords))

        let faceObservations = faces.results ?? []
        tokens.faceCount = faceObservations.count
        if faceObservations.count == 1, let face = faceObservations.first, image.height > image.width {
            // One large face in a portrait frame: what a front-camera shot looks like.
            tokens.isSelfieLike = face.boundingBox.width * face.boundingBox.height >= 0.08
        }
        return tokens
    }

    /// "outdoor/sky_blue" → "sky blue".
    static func label(from identifier: String) -> String {
        let last = identifier.split(separator: "/").last.map(String.init) ?? identifier
        return last.replacingOccurrences(of: "_", with: " ").lowercased()
    }
}
