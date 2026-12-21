// On-device photo editing with Core Image. One Metal-backed CIContext is created once and reused.
// Pipeline: geometry → auto → tone → colour → look (split tone) → detail → vignette → grain → portrait blur → cut-out.

import CoreImage
import CoreImage.CIFilterBuiltins
import ImageIO
import Metal
import UIKit
import UniformTypeIdentifiers

enum PhotoEditError: LocalizedError {
    case decodeFailed
    case renderFailed
    case noSubject

    var errorDescription: String? {
        switch self {
        case .decodeFailed: return "This photo couldn't be opened for editing."
        case .renderFailed: return "The edit couldn't be rendered. Try a smaller change."
        case .noSubject: return "Couldn't find a clear subject in this photo."
        }
    }
}

final class PhotoEditEngine: @unchecked Sendable {
    static let shared = PhotoEditEngine()

    /// What the recipe is replayed on: the pixels plus analysis that is expensive to recompute.
    struct Source: @unchecked Sendable {
        var image: CIImage
        /// From `CIImage.autoAdjustmentFilters`, computed once per source.
        var autoFilters: [CIFilter]? = nil
        /// Foreground mask (white = subject) with the same extent as `image`.
        var subjectMask: CIImage? = nil
    }

    struct EncodedImage: Sendable {
        var data: Data
        var uti: UTType
        var pixelWidth: Int
        var pixelHeight: Int
    }

    let context: CIContext
    private let outputColorSpace: CGColorSpace

    private init() {
        if let device = MTLCreateSystemDefaultDevice() {
            context = CIContext(mtlDevice: device)
        } else {
            context = CIContext()
        }
        outputColorSpace = CGColorSpace(name: CGColorSpace.displayP3) ?? CGColorSpaceCreateDeviceRGB()
    }

    // MARK: Loading

    /// Fast, orientation-corrected decode at most `maxPixelSize` on the long edge (ImageIO thumbnailing).
    func decodeImage(from data: Data, maxPixelSize: Int) -> CGImage? {
        let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let imageSource = CGImageSourceCreateWithData(data as CFData, sourceOptions) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
        ]
        return CGImageSourceCreateThumbnailAtIndex(imageSource, 0, options as CFDictionary)
    }

    /// Full-resolution image with EXIF orientation applied and its origin at zero.
    func fullImage(from data: Data) -> CIImage? {
        guard let image = CIImage(data: data, options: [.applyOrientationProperty: true]) else { return nil }
        return Self.zeroOrigin(image)
    }

    func autoFilters(for image: CIImage) -> [CIFilter] {
        image.autoAdjustmentFilters(options: [.redEye: false])
    }

    // MARK: Subject (Vision)

    /// Foreground instance mask, scaled to the image. Nil when Vision finds no subject.
    func subjectMask(for image: CIImage) throws -> CIImage? {
        try SubjectMasker.mask(for: image)
    }

    // MARK: Rendering

    /// Applies the whole recipe. `includeCrop: false` keeps the full rotated frame (for the crop tool).
    func render(_ recipe: EditRecipe, source: Source, includeCrop: Bool = true) -> CIImage {
        var image = applyGeometry(recipe, to: source.image, includeCrop: includeCrop)
        let mask = source.subjectMask.map { applyGeometry(recipe, to: $0, includeCrop: includeCrop) }
        let extent = image.extent

        if recipe.autoEnhance, let filters = source.autoFilters {
            for template in filters {
                guard let filter = template.copy() as? CIFilter else { continue }
                filter.setValue(image, forKey: kCIInputImageKey)
                if let output = filter.outputImage { image = output }
            }
        }

        image = applyTone(recipe, to: image)
        image = applyColor(recipe, to: image)
        if let preset = recipe.preset, preset.toneAmount > 0, recipe.presetIntensity > 0 {
            image = splitTone(image, preset: preset, amount: preset.toneAmount * recipe.presetIntensity)
        }
        image = applyDetail(recipe, to: image, extent: extent)

        let vignette = recipe.effectiveValue(.vignette)
        if vignette != 0 {
            let filter = CIFilter.vignetteEffect()
            filter.inputImage = image
            filter.center = CGPoint(x: extent.midX, y: extent.midY)
            filter.radius = Float(hypot(extent.width, extent.height) * 0.42)
            filter.intensity = Float(vignette)
            filter.falloff = 0.6
            image = filter.outputImage ?? image
        }

        let grain = recipe.effectiveValue(.grain)
        if grain > 0 { image = addGrain(image, amount: grain) }

        if recipe.portraitBlur > 0.001, let mask {
            image = portraitBlur(image, subjectMask: mask, amount: recipe.portraitBlur)
        }
        if recipe.removeBackground, let mask {
            let cutout = CIFilter.blendWithMask()
            cutout.inputImage = image
            cutout.backgroundImage = CIImage(color: .clear).cropped(to: extent)
            cutout.maskImage = mask
            image = cutout.outputImage ?? image
        }
        return image.cropped(to: extent)
    }

    func makeCGImage(_ image: CIImage) -> CGImage? {
        let extent = image.extent.integral
        guard !extent.isEmpty, !extent.isInfinite else { return nil }
        return context.createCGImage(image, from: extent, format: .RGBA8, colorSpace: outputColorSpace)
    }

    /// Replays the recipe on the original bytes at full resolution and encodes the result
    /// (PNG with transparency for cut-outs, HEIC otherwise, JPEG as a fallback).
    func renderFullResolution(_ recipe: EditRecipe, originalData: Data) throws -> EncodedImage {
        guard let image = fullImage(from: originalData) else { throw PhotoEditError.decodeFailed }
        var source = Source(image: image)
        if recipe.autoEnhance { source.autoFilters = autoFilters(for: image) }
        if recipe.needsSubjectMask {
            guard let mask = try subjectMask(for: image) else { throw PhotoEditError.noSubject }
            source.subjectMask = mask
        }
        var output = render(recipe, source: source)
        if recipe.upscale2x { output = upscale(output) }
        guard let encoded = encode(output, transparent: recipe.removeBackground) else { throw PhotoEditError.renderFailed }
        return encoded
    }

    func encode(_ image: CIImage, transparent: Bool) -> EncodedImage? {
        let extent = image.extent.integral
        guard !extent.isEmpty, !extent.isInfinite else { return nil }
        let output = Self.zeroOrigin(image.cropped(to: extent))
        let width = Int(extent.width), height = Int(extent.height)
        if transparent {
            guard let data = context.pngRepresentation(of: output, format: .RGBA8, colorSpace: outputColorSpace, options: [:]) else {
                return nil
            }
            return EncodedImage(data: data, uti: .png, pixelWidth: width, pixelHeight: height)
        }
        let quality = CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String)
        let options: [CIImageRepresentationOption: Any] = [quality: 0.92]
        if let data = context.heifRepresentation(of: output, format: .RGBA8, colorSpace: outputColorSpace, options: options) {
            return EncodedImage(data: data, uti: .heic, pixelWidth: width, pixelHeight: height)
        }
        if let data = context.jpegRepresentation(of: output, colorSpace: outputColorSpace, options: options) {
            return EncodedImage(data: data, uti: .jpeg, pixelWidth: width, pixelHeight: height)
        }
        return nil
    }

    /// 2× Lanczos, capped so the long edge stays within 8192 px.
    func upscale(_ image: CIImage) -> CIImage {
        let longEdge = max(image.extent.width, image.extent.height)
        guard longEdge > 0 else { return image }
        let scale = min(2, 8192 / longEdge)
        guard scale > 1.05 else { return image }
        let filter = CIFilter.lanczosScaleTransform()
        filter.inputImage = image
        filter.scale = Float(scale)
        filter.aspectRatio = 1
        return filter.outputImage.map(Self.zeroOrigin) ?? image
    }

    // MARK: Geometry

    func applyGeometry(_ recipe: EditRecipe, to image: CIImage, includeCrop: Bool) -> CIImage {
        var output = image
        let turns = ((recipe.quarterTurns % 4) + 4) % 4
        for _ in 0..<turns { output = output.oriented(.left) }
        if recipe.isFlipped { output = output.oriented(.upMirrored) }
        output = Self.zeroOrigin(output)
        if abs(recipe.straightenDegrees) > 0.01 {
            output = straighten(output, degrees: recipe.straightenDegrees)
        }
        if includeCrop, recipe.hasCrop {
            let extent = output.extent
            let normalized = recipe.cropRectNormalized(for: extent.size)
            // Normalised rect is top-left based; Core Image is bottom-left based.
            let rect = CGRect(x: extent.minX + normalized.minX * extent.width,
                              y: extent.minY + (1 - normalized.maxY) * extent.height,
                              width: normalized.width * extent.width,
                              height: normalized.height * extent.height)
                .integral
                .intersection(extent)
            if !rect.isEmpty { output = Self.zeroOrigin(output.cropped(to: rect)) }
        }
        return output
    }

    /// Rotates about the centre and zooms just enough that no empty corners show (as in Photos).
    private func straighten(_ image: CIImage, degrees: Double) -> CIImage {
        let extent = image.extent
        guard extent.width > 0, extent.height > 0 else { return image }
        let theta = CGFloat(degrees * .pi / 180)
        let angle = abs(theta)
        let zoom = cos(angle) + max(extent.width / extent.height, extent.height / extent.width) * sin(angle)
        let transform = CGAffineTransform(translationX: -extent.midX, y: -extent.midY)
            .concatenating(CGAffineTransform(rotationAngle: theta))
            .concatenating(CGAffineTransform(scaleX: zoom, y: zoom))
            .concatenating(CGAffineTransform(translationX: extent.midX, y: extent.midY))
        return image.clampedToExtent().transformed(by: transform).cropped(to: extent)
    }

    static func zeroOrigin(_ image: CIImage) -> CIImage {
        let extent = image.extent
        guard !extent.isInfinite, extent.origin != .zero else { return image }
        return image.transformed(by: CGAffineTransform(translationX: -extent.minX, y: -extent.minY))
    }

    // MARK: Stages

    private func applyTone(_ recipe: EditRecipe, to input: CIImage) -> CIImage {
        var image = input
        let exposure = recipe.effectiveValue(.exposure)
        if exposure != 0 {
            let filter = CIFilter.exposureAdjust()
            filter.inputImage = image
            filter.ev = Float(exposure * 1.6)
            image = filter.outputImage ?? image
        }

        let brilliance = recipe.effectiveValue(.brilliance)
        let highlights = recipe.effectiveValue(.highlights)
        let shadows = recipe.effectiveValue(.shadows)
        // Brilliance: open the shadows and hold back the highlights together (or the reverse).
        let shadowAmount = min(max(shadows * 0.8 + brilliance * 0.5, -1), 1)
        let highlightAmount = min(max(1 - max(0, -highlights) * 0.8 - max(0, brilliance) * 0.3, 0), 1)
        if shadowAmount != 0 || highlightAmount < 1 {
            let filter = CIFilter.highlightShadowAdjust()
            filter.inputImage = image
            filter.shadowAmount = Float(shadowAmount)
            filter.highlightAmount = Float(highlightAmount)
            filter.radius = Float(max(1, max(image.extent.width, image.extent.height) / 400))
            image = filter.outputImage ?? image
        }

        let fade = (recipe.preset?.fade ?? 0) * recipe.presetIntensity
        let brightHighlights = max(0, highlights) + max(0, -brilliance) * 0.3
        if fade > 0 || brightHighlights > 0 {
            let lift = CGFloat(fade * 0.18)
            let top = CGFloat(min(1, 0.75 + brightHighlights * 0.12))
            let filter = CIFilter.toneCurve()
            filter.inputImage = image
            filter.point0 = CGPoint(x: 0, y: lift)
            filter.point1 = CGPoint(x: 0.25, y: 0.25 + lift * 0.6)
            filter.point2 = CGPoint(x: 0.5, y: 0.5 + lift * 0.25)
            filter.point3 = CGPoint(x: 0.75, y: top)
            filter.point4 = CGPoint(x: 1, y: 1 - CGFloat(fade) * 0.04)
            image = filter.outputImage ?? image
        }
        return image
    }

    private func applyColor(_ recipe: EditRecipe, to input: CIImage) -> CIImage {
        var image = input
        let contrast = recipe.effectiveValue(.contrast) - min(0, recipe.effectiveValue(.brilliance)) * 0.1
        let brightness = recipe.effectiveValue(.brightness)
        let saturation = recipe.effectiveValue(.saturation)
        if contrast != 0 || brightness != 0 || saturation != 0 {
            let filter = CIFilter.colorControls()
            filter.inputImage = image
            filter.contrast = Float(1 + contrast * 0.45)
            filter.brightness = Float(brightness * 0.22)
            filter.saturation = Float(max(0, 1 + saturation))
            image = filter.outputImage ?? image
        }

        let vibrance = recipe.effectiveValue(.vibrance)
        if vibrance != 0 {
            let filter = CIFilter.vibrance()
            filter.inputImage = image
            filter.amount = Float(vibrance)
            image = filter.outputImage ?? image
        }

        let warmth = recipe.effectiveValue(.warmth)
        let tint = recipe.effectiveValue(.tint)
        if warmth != 0 || tint != 0 {
            // Telling Core Image the light was bluer than it was warms the picture, as in Lightroom.
            let filter = CIFilter.temperatureAndTint()
            filter.inputImage = image
            filter.neutral = CIVector(x: CGFloat(6500 + warmth * 2600), y: CGFloat(tint * 60))
            filter.targetNeutral = CIVector(x: 6500, y: 0)
            image = filter.outputImage ?? image
        }
        return image
    }

    private func applyDetail(_ recipe: EditRecipe, to input: CIImage, extent: CGRect) -> CIImage {
        var image = input
        let longEdge = max(extent.width, extent.height)
        let definition = recipe.effectiveValue(.definition)
        if definition > 0 {
            let filter = CIFilter.unsharpMask()
            filter.inputImage = image
            filter.radius = Float(max(2, longEdge / 120))
            filter.intensity = Float(definition * 0.6)
            image = filter.outputImage ?? image
        }
        let sharpness = recipe.effectiveValue(.sharpness)
        if sharpness > 0 {
            let filter = CIFilter.sharpenLuminance()
            filter.inputImage = image
            filter.sharpness = Float(sharpness * 0.9)
            filter.radius = Float(max(1, longEdge / 1500))
            image = filter.outputImage ?? image
        }
        return image
    }

    /// Tints shadows and highlights separately, blended by luminance.
    private func splitTone(_ image: CIImage, preset: FilterPreset, amount: Double) -> CIImage {
        func tinted(_ tone: ToneColor?) -> CIImage {
            guard let tone else { return image }
            let filter = CIFilter.colorMatrix()
            filter.inputImage = image
            filter.biasVector = CIVector(x: CGFloat((tone.red - 0.5) * amount),
                                         y: CGFloat((tone.green - 0.5) * amount),
                                         z: CGFloat((tone.blue - 0.5) * amount),
                                         w: 0)
            return filter.outputImage ?? image
        }
        let luminance = CIFilter.colorControls()
        luminance.inputImage = image
        luminance.saturation = 0
        guard let mask = luminance.outputImage else { return image }
        let blend = CIFilter.blendWithMask()
        blend.inputImage = tinted(preset.highlightTone)
        blend.backgroundImage = tinted(preset.shadowTone)
        blend.maskImage = mask
        return blend.outputImage?.cropped(to: image.extent) ?? image
    }

    /// Film grain: monochrome noise soft-light blended. Grain size follows resolution so preview matches export.
    private func addGrain(_ image: CIImage, amount: Double) -> CIImage {
        guard let noise = CIFilter.randomGenerator().outputImage else { return image }
        let extent = image.extent
        let scale = max(1, max(extent.width, extent.height) / 1800)
        let gain = CGFloat(amount * 0.45)
        let matrix = CIFilter.colorMatrix()
        matrix.inputImage = noise.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        matrix.rVector = CIVector(x: gain, y: 0, z: 0, w: 0)
        matrix.gVector = CIVector(x: gain, y: 0, z: 0, w: 0)
        matrix.bVector = CIVector(x: gain, y: 0, z: 0, w: 0)
        matrix.aVector = CIVector(x: 0, y: 0, z: 0, w: 0)
        matrix.biasVector = CIVector(x: 0.5 - gain / 2, y: 0.5 - gain / 2, z: 0.5 - gain / 2, w: 1)
        guard let grain = matrix.outputImage?.cropped(to: extent) else { return image }
        let blend = CIFilter.softLightBlendMode()
        blend.inputImage = grain
        blend.backgroundImage = image
        return blend.outputImage?.cropped(to: extent) ?? image
    }

    /// Blurs everything but the subject, with a softened mask edge.
    private func portraitBlur(_ image: CIImage, subjectMask: CIImage, amount: Double) -> CIImage {
        let extent = image.extent
        let longEdge = max(extent.width, extent.height)
        let invert = CIFilter.colorInvert()
        invert.inputImage = subjectMask
        guard let backgroundMask = invert.outputImage else { return image }
        let soften = CIFilter.gaussianBlur()
        soften.inputImage = backgroundMask.clampedToExtent()
        soften.radius = Float(max(1, longEdge / 400))
        let mask = soften.outputImage?.cropped(to: extent) ?? backgroundMask
        let blur = CIFilter.maskedVariableBlur()
        blur.inputImage = image.clampedToExtent()
        blur.mask = mask
        blur.radius = Float(amount * longEdge / 70)
        return blur.outputImage?.cropped(to: extent) ?? image
    }
}
