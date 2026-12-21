import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

// Procedural "photographs" for demo mode: dusk skies, sun discs, layered mountains, ocean horizons,
// bokeh and city nights, finished with a vignette and film grain. Deterministic per seed.
// Safe to call off the main thread (Core Graphics + ImageIO only).

enum DemoArtStyle: Sendable {
    case dusk, mountains, ocean, bokeh, cityNight, sunDisc, intruder
}

struct DemoRGB: Sendable {
    var r: CGFloat
    var g: CGFloat
    var b: CGFloat

    init(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) {
        self.r = r
        self.g = g
        self.b = b
    }

    func cg(_ alpha: CGFloat = 1) -> CGColor {
        CGColor(red: r, green: g, blue: b, alpha: alpha)
    }

    func mixed(with other: DemoRGB, _ t: CGFloat) -> DemoRGB {
        DemoRGB(r + (other.r - r) * t, g + (other.g - g) * t, b + (other.b - b) * t)
    }
}

struct DemoPalette: Sendable {
    let skyTop: DemoRGB
    let skyMid: DemoRGB
    let horizon: DemoRGB
    let sun: DemoRGB
    let land: DemoRGB

    static let ember = DemoPalette(skyTop: DemoRGB(0.10, 0.07, 0.16), skyMid: DemoRGB(0.55, 0.22, 0.20), horizon: DemoRGB(0.98, 0.58, 0.30), sun: DemoRGB(1.0, 0.86, 0.62), land: DemoRGB(0.07, 0.05, 0.07))
    static let rose = DemoPalette(skyTop: DemoRGB(0.16, 0.12, 0.26), skyMid: DemoRGB(0.72, 0.42, 0.52), horizon: DemoRGB(0.98, 0.74, 0.62), sun: DemoRGB(1.0, 0.93, 0.82), land: DemoRGB(0.12, 0.08, 0.13))
    static let tide = DemoPalette(skyTop: DemoRGB(0.05, 0.12, 0.22), skyMid: DemoRGB(0.20, 0.42, 0.58), horizon: DemoRGB(0.78, 0.80, 0.74), sun: DemoRGB(1.0, 0.96, 0.86), land: DemoRGB(0.04, 0.09, 0.13))
    static let violet = DemoPalette(skyTop: DemoRGB(0.07, 0.05, 0.18), skyMid: DemoRGB(0.32, 0.20, 0.52), horizon: DemoRGB(0.86, 0.50, 0.62), sun: DemoRGB(1.0, 0.84, 0.78), land: DemoRGB(0.06, 0.04, 0.10))
    static let gold = DemoPalette(skyTop: DemoRGB(0.20, 0.16, 0.18), skyMid: DemoRGB(0.70, 0.50, 0.30), horizon: DemoRGB(0.99, 0.80, 0.48), sun: DemoRGB(1.0, 0.95, 0.80), land: DemoRGB(0.13, 0.09, 0.06))
    static let glacier = DemoPalette(skyTop: DemoRGB(0.30, 0.42, 0.58), skyMid: DemoRGB(0.62, 0.74, 0.84), horizon: DemoRGB(0.92, 0.90, 0.86), sun: DemoRGB(1.0, 1.0, 0.96), land: DemoRGB(0.18, 0.24, 0.32))
    static let neon = DemoPalette(skyTop: DemoRGB(0.02, 0.03, 0.10), skyMid: DemoRGB(0.10, 0.10, 0.28), horizon: DemoRGB(0.55, 0.20, 0.48), sun: DemoRGB(0.98, 0.42, 0.62), land: DemoRGB(0.02, 0.02, 0.05))
    static let peach = DemoPalette(skyTop: DemoRGB(0.36, 0.40, 0.58), skyMid: DemoRGB(0.90, 0.66, 0.60), horizon: DemoRGB(1.0, 0.82, 0.66), sun: DemoRGB(1.0, 0.97, 0.90), land: DemoRGB(0.30, 0.22, 0.26))
    static let studioGold = DemoPalette(skyTop: DemoRGB(0.12, 0.10, 0.20), skyMid: DemoRGB(0.62, 0.46, 0.40), horizon: DemoRGB(0.99, 0.84, 0.56), sun: DemoRGB(1.0, 0.98, 0.88), land: DemoRGB(0.85, 0.80, 0.78))
    static let studioViolet = DemoPalette(skyTop: DemoRGB(0.05, 0.03, 0.12), skyMid: DemoRGB(0.24, 0.12, 0.40), horizon: DemoRGB(0.70, 0.40, 0.95), sun: DemoRGB(0.96, 0.70, 1.0), land: DemoRGB(0.03, 0.02, 0.06))
    static let intruder = DemoPalette(skyTop: DemoRGB(0.03, 0.04, 0.06), skyMid: DemoRGB(0.07, 0.09, 0.13), horizon: DemoRGB(0.20, 0.26, 0.34), sun: DemoRGB(0.55, 0.66, 0.80), land: DemoRGB(0.02, 0.02, 0.03))
}

struct DemoArtSpec: Sendable {
    let style: DemoArtStyle
    let palette: DemoPalette
    let width: Int
    let height: Int
    /// Also the identity of the picture within one seeding run.
    let seed: Int
}

/// SplitMix64 — tiny, deterministic, good enough for art.
struct SeededRandom {
    private var state: UInt64

    init(seed: Int) {
        state = UInt64(truncatingIfNeeded: seed) &* 0x9E37_79B9_7F4A_7C15 &+ 0xD1B5_4A32_D192_ED03
    }

    mutating func next() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }

    /// 0..<1
    mutating func unit() -> CGFloat {
        CGFloat(next() >> 11) / CGFloat(UInt64(1) << 53)
    }

    mutating func range(_ lower: CGFloat, _ upper: CGFloat) -> CGFloat {
        lower + (upper - lower) * unit()
    }

    mutating func chance(_ probability: CGFloat) -> Bool {
        unit() < probability
    }
}

enum DemoArt {
    /// Paints with Core Graphics and encodes with ImageIO, so it is safe on any thread.
    static func jpeg(for spec: DemoArtSpec) -> Data? {
        guard spec.width > 0, spec.height > 0,
              let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(
                data: nil,
                width: spec.width,
                height: spec.height,
                bitsPerComponent: 8,
                bytesPerRow: 0,
                space: space,
                bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
              ) else { return nil }
        let size = CGSize(width: spec.width, height: spec.height)
        // Paint top-down, like UIKit.
        context.translateBy(x: 0, y: size.height)
        context.scaleBy(x: 1, y: -1)
        context.setFillColor(spec.palette.land.cg())
        context.fill(CGRect(origin: .zero, size: size))

        var rng = SeededRandom(seed: spec.seed)
        let canvas = DemoCanvas(ctx: context, size: size, palette: spec.palette)
        switch spec.style {
        case .dusk: canvas.dusk(&rng)
        case .mountains: canvas.mountains(&rng)
        case .ocean: canvas.ocean(&rng)
        case .bokeh: canvas.bokeh(&rng)
        case .cityNight: canvas.cityNight(&rng)
        case .sunDisc: canvas.sunDisc(&rng)
        case .intruder: canvas.intruder(&rng)
        }
        canvas.vignette(strength: spec.style == .intruder ? 0.7 : 0.42)
        canvas.grain(&rng, amount: spec.style == .intruder ? 0.10 : 0.045)

        guard let image = context.makeImage() else { return nil }
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil) else {
            return nil
        }
        let options = [kCGImageDestinationLossyCompressionQuality: 0.86] as CFDictionary
        CGImageDestinationAddImage(destination, image, options)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return output as Data
    }
}

// MARK: - Painting

private struct DemoCanvas {
    let ctx: CGContext
    let size: CGSize
    let palette: DemoPalette

    private var w: CGFloat { size.width }
    private var h: CGFloat { size.height }
    private var minSide: CGFloat { min(size.width, size.height) }
    private static let space = CGColorSpaceCreateDeviceRGB()

    // Styles

    func dusk(_ rng: inout SeededRandom) {
        sky(stops: [(palette.skyTop, 0), (palette.skyMid, 0.5), (palette.horizon, 0.82), (palette.horizon.mixed(with: palette.sun, 0.3), 1)])
        let sun = CGPoint(x: w * rng.range(0.3, 0.7), y: h * rng.range(0.70, 0.80))
        glow(at: sun, radius: max(w, h) * 0.7, color: palette.sun, alpha: 0.55)
        for _ in 0..<Int(rng.range(4, 8)) {
            let y = h * rng.range(0.25, 0.65)
            let rect = CGRect(x: w * rng.range(-0.3, 0.6), y: y, width: w * rng.range(0.4, 0.9), height: h * rng.range(0.008, 0.03))
            ctx.setFillColor(palette.horizon.mixed(with: palette.skyMid, 0.5).cg(rng.range(0.10, 0.28)))
            ctx.fillEllipse(in: rect)
        }
        ridgeLayer(&rng, baseY: h * 0.86, amplitude: h * 0.05, color: palette.land, topColor: palette.land.mixed(with: palette.horizon, 0.18))
    }

    func sunDisc(_ rng: inout SeededRandom) {
        sky(stops: [(palette.skyTop, 0), (palette.skyMid, 0.55), (palette.horizon, 0.78)])
        let radius = minSide * rng.range(0.09, 0.14)
        let center = CGPoint(x: w * rng.range(0.38, 0.62), y: h * rng.range(0.46, 0.60))
        glow(at: center, radius: radius * 6, color: palette.horizon, alpha: 0.5)
        glow(at: center, radius: radius * 2.2, color: palette.sun, alpha: 0.6)
        ctx.setFillColor(palette.sun.cg())
        ctx.fillEllipse(in: CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
        // Haze bands drifting across the disc.
        for i in 0..<5 {
            let y = center.y + radius * (0.15 + CGFloat(i) * 0.18)
            ctx.setFillColor(palette.skyMid.mixed(with: palette.horizon, 0.5).cg(0.35))
            ctx.fill(CGRect(x: center.x - radius * 1.6, y: y, width: radius * 3.2, height: radius * 0.05 * CGFloat(i + 1)))
        }
        let groundTop = h * rng.range(0.76, 0.82)
        fillLinear(colors: [palette.land.mixed(with: palette.horizon, 0.25).cg(), palette.land.cg()], locations: [0, 1],
                   rect: CGRect(x: 0, y: groundTop, width: w, height: h - groundTop))
    }

    func mountains(_ rng: inout SeededRandom) {
        sky(stops: [(palette.skyTop, 0), (palette.skyMid, 0.45), (palette.horizon, 0.75)])
        let sun = CGPoint(x: w * rng.range(0.2, 0.8), y: h * rng.range(0.30, 0.50))
        glow(at: sun, radius: max(w, h) * 0.45, color: palette.sun, alpha: 0.45)
        ctx.setFillColor(palette.sun.cg(0.9))
        let sunRadius = minSide * 0.035
        ctx.fillEllipse(in: CGRect(x: sun.x - sunRadius, y: sun.y - sunRadius, width: sunRadius * 2, height: sunRadius * 2))
        let layers = 4
        for layer in 0..<layers {
            let depth = CGFloat(layer) / CGFloat(layers - 1)       // 0 = far, 1 = near
            let haze = 0.75 - depth * 0.7
            let color = palette.land.mixed(with: palette.horizon, haze)
            ridgeLayer(&rng,
                       baseY: h * (0.52 + depth * 0.30),
                       amplitude: h * (0.18 - depth * 0.07),
                       color: color,
                       topColor: color.mixed(with: palette.sun, 0.12 * (1 - depth)))
        }
    }

    func ocean(_ rng: inout SeededRandom) {
        let horizonY = h * rng.range(0.52, 0.62)
        fillLinear(colors: [palette.skyTop.cg(), palette.skyMid.cg(), palette.horizon.cg()], locations: [0, 0.6, 1],
                   rect: CGRect(x: 0, y: 0, width: w, height: horizonY))
        let sunX = w * rng.range(0.3, 0.7)
        let sun = CGPoint(x: sunX, y: horizonY - minSide * rng.range(0.02, 0.10))
        glow(at: sun, radius: max(w, h) * 0.5, color: palette.sun, alpha: 0.5)
        let sunRadius = minSide * 0.06
        ctx.saveGState()
        ctx.clip(to: CGRect(x: 0, y: 0, width: w, height: horizonY))
        ctx.setFillColor(palette.sun.cg(0.95))
        ctx.fillEllipse(in: CGRect(x: sun.x - sunRadius, y: sun.y - sunRadius, width: sunRadius * 2, height: sunRadius * 2))
        ctx.restoreGState()

        let water = CGRect(x: 0, y: horizonY, width: w, height: h - horizonY)
        fillLinear(colors: [palette.horizon.mixed(with: palette.land, 0.45).cg(), palette.land.cg()], locations: [0, 1], rect: water)
        // Sun path on the water.
        var y = horizonY + 2
        var spread = sunRadius * 1.2
        while y < h {
            let width = spread * rng.range(0.4, 1.4)
            ctx.setFillColor(palette.sun.cg(max(0.05, 0.55 - (y - horizonY) / (h - horizonY) * 0.5)))
            ctx.fill(CGRect(x: sunX - width / 2 + rng.range(-spread, spread) * 0.3, y: y, width: width, height: max(1.5, h * 0.003)))
            y += h * rng.range(0.006, 0.014)
            spread *= 1.035
        }
        // Wave texture.
        for _ in 0..<160 {
            let wy = horizonY + (h - horizonY) * pow(rng.unit(), 1.6)
            let length = w * rng.range(0.02, 0.12) * (1 + (wy - horizonY) / (h - horizonY) * 2)
            ctx.setFillColor(palette.horizon.cg(rng.range(0.04, 0.12)))
            ctx.fill(CGRect(x: rng.range(-0.1, 1.0) * w, y: wy, width: length, height: max(1, h * 0.0018)))
        }
        // Soft horizon haze.
        fillLinear(colors: [palette.horizon.cg(0), palette.horizon.cg(0.35), palette.horizon.cg(0)], locations: [0, 0.5, 1],
                   rect: CGRect(x: 0, y: horizonY - h * 0.03, width: w, height: h * 0.06))
    }

    func bokeh(_ rng: inout SeededRandom) {
        fillLinear(colors: [palette.skyTop.cg(), palette.land.cg()], locations: [0, 1], rect: CGRect(origin: .zero, size: size))
        glow(at: CGPoint(x: w * rng.range(0.2, 0.8), y: h * rng.range(0.3, 0.7)), radius: max(w, h) * 0.6, color: palette.skyMid, alpha: 0.5)
        let colors = [palette.sun, palette.horizon, palette.skyMid.mixed(with: palette.sun, 0.5)]
        ctx.saveGState()
        ctx.setBlendMode(.screen)
        for _ in 0..<Int(rng.range(38, 60)) {
            let radius = minSide * rng.range(0.02, 0.12)
            let center = CGPoint(x: rng.unit() * w, y: rng.unit() * h)
            let color = colors[Int(rng.unit() * CGFloat(colors.count)) % colors.count]
            let alpha = rng.range(0.10, 0.42)
            if rng.chance(0.5) {
                glow(at: center, radius: radius * 1.3, color: color, alpha: alpha)
            } else {
                let rect = CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2)
                ctx.setFillColor(color.cg(alpha * 0.7))
                ctx.fillEllipse(in: rect)
                ctx.setStrokeColor(color.cg(min(1, alpha * 1.4)))
                ctx.setLineWidth(max(1, radius * 0.06))
                ctx.strokeEllipse(in: rect.insetBy(dx: radius * 0.03, dy: radius * 0.03))
            }
        }
        ctx.restoreGState()
    }

    func cityNight(_ rng: inout SeededRandom) {
        sky(stops: [(palette.skyTop, 0), (palette.skyMid, 0.6), (palette.horizon, 0.95)])
        let baseline = h * 0.9
        glow(at: CGPoint(x: w * 0.5, y: baseline), radius: max(w, h) * 0.6, color: palette.horizon, alpha: 0.45)
        var x: CGFloat = -w * 0.02
        while x < w {
            let buildingWidth = w * rng.range(0.05, 0.13)
            let buildingHeight = h * rng.range(0.14, 0.55)
            let rect = CGRect(x: x, y: baseline - buildingHeight, width: buildingWidth, height: buildingHeight + h)
            ctx.setFillColor(palette.land.mixed(with: palette.skyMid, rng.range(0.05, 0.2)).cg())
            ctx.fill(rect)
            // Windows.
            let cell = max(4, w * 0.011)
            var wy = rect.minY + cell
            while wy < baseline - cell {
                var wx = rect.minX + cell * 0.8
                while wx < rect.maxX - cell {
                    if rng.chance(0.32) {
                        let warm = rng.chance(0.7)
                        let color = warm ? DemoRGB(1.0, 0.82, 0.52) : DemoRGB(0.70, 0.82, 1.0)
                        ctx.setFillColor(color.cg(rng.range(0.45, 0.95)))
                        ctx.fill(CGRect(x: wx, y: wy, width: cell * 0.55, height: cell * 0.7))
                    }
                    wx += cell * 1.25
                }
                wy += cell * 1.5
            }
            x += buildingWidth + w * rng.range(0.0, 0.015)
        }
        // Street-level glow and reflections.
        fillLinear(colors: [palette.horizon.cg(0.0), palette.horizon.cg(0.30), palette.land.cg(0.9)], locations: [0, 0.3, 1],
                   rect: CGRect(x: 0, y: baseline - h * 0.03, width: w, height: h - baseline + h * 0.03))
        ctx.saveGState()
        ctx.setBlendMode(.screen)
        for _ in 0..<26 {
            let radius = minSide * rng.range(0.006, 0.02)
            glow(at: CGPoint(x: rng.unit() * w, y: baseline + rng.range(0, h - baseline)), radius: radius * 3,
                 color: rng.chance(0.6) ? DemoRGB(1.0, 0.78, 0.45) : palette.sun, alpha: rng.range(0.3, 0.7))
        }
        ctx.restoreGState()
    }

    func intruder(_ rng: inout SeededRandom) {
        fillLinear(colors: [palette.skyTop.cg(), palette.skyMid.cg(), palette.land.cg()], locations: [0, 0.55, 1],
                   rect: CGRect(origin: .zero, size: size))
        // A face lit only by the phone screen: soft, cool, out of focus.
        let headCenter = CGPoint(x: w * rng.range(0.45, 0.55), y: h * 0.44)
        let headRadius = w * 0.21
        glow(at: CGPoint(x: headCenter.x, y: h * 0.95), radius: w * 0.9, color: palette.horizon, alpha: 0.55)
        let shoulders = CGMutablePath()
        shoulders.move(to: CGPoint(x: w * 0.02, y: h))
        shoulders.addCurve(to: CGPoint(x: headCenter.x, y: h * 0.70),
                           control1: CGPoint(x: w * 0.08, y: h * 0.78), control2: CGPoint(x: w * 0.3, y: h * 0.70))
        shoulders.addCurve(to: CGPoint(x: w * 0.98, y: h),
                           control1: CGPoint(x: w * 0.7, y: h * 0.70), control2: CGPoint(x: w * 0.92, y: h * 0.78))
        shoulders.closeSubpath()
        ctx.saveGState()
        ctx.addPath(shoulders)
        ctx.clip()
        fillLinear(colors: [palette.horizon.mixed(with: palette.land, 0.5).cg(), palette.land.cg()], locations: [0, 1],
                   rect: CGRect(x: 0, y: h * 0.68, width: w, height: h * 0.32))
        ctx.restoreGState()
        glow(at: headCenter, radius: headRadius * 1.25, color: palette.sun.mixed(with: palette.horizon, 0.4), alpha: 0.65)
        glow(at: CGPoint(x: headCenter.x, y: headCenter.y + headRadius * 0.35), radius: headRadius * 0.8, color: palette.sun, alpha: 0.25)
    }

    // Finishing

    func vignette(strength: CGFloat) {
        let center = CGPoint(x: w / 2, y: h / 2)
        let radius = sqrt(w * w + h * h) / 2
        guard let gradient = CGGradient(colorsSpace: Self.space,
                                        colors: [DemoRGB(0, 0, 0).cg(0), DemoRGB(0, 0, 0).cg(strength)] as CFArray,
                                        locations: [0.55, 1]) else { return }
        ctx.drawRadialGradient(gradient, startCenter: center, startRadius: 0, endCenter: center, endRadius: radius,
                               options: [.drawsAfterEndLocation])
    }

    func grain(_ rng: inout SeededRandom, amount: CGFloat) {
        let count = Int(w * h / 420)
        for _ in 0..<count {
            let bright = rng.chance(0.5)
            ctx.setFillColor(bright ? DemoRGB(1, 1, 1).cg(amount * rng.unit()) : DemoRGB(0, 0, 0).cg(amount * 1.5 * rng.unit()))
            let side: CGFloat = rng.chance(0.2) ? 2 : 1
            ctx.fill(CGRect(x: rng.unit() * w, y: rng.unit() * h, width: side, height: side))
        }
    }

    // Primitives

    private func sky(stops: [(DemoRGB, CGFloat)]) {
        fillLinear(colors: stops.map { $0.0.cg() }, locations: stops.map { $0.1 }, rect: CGRect(origin: .zero, size: size))
    }

    private func fillLinear(colors: [CGColor], locations: [CGFloat], rect: CGRect) {
        guard let gradient = CGGradient(colorsSpace: Self.space, colors: colors as CFArray, locations: locations) else { return }
        ctx.saveGState()
        ctx.clip(to: rect)
        ctx.drawLinearGradient(gradient,
                               start: CGPoint(x: rect.midX, y: rect.minY),
                               end: CGPoint(x: rect.midX, y: rect.maxY),
                               options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        ctx.restoreGState()
    }

    private func glow(at center: CGPoint, radius: CGFloat, color: DemoRGB, alpha: CGFloat) {
        guard radius > 0,
              let gradient = CGGradient(colorsSpace: Self.space,
                                        colors: [color.cg(alpha), color.cg(alpha * 0.35), color.cg(0)] as CFArray,
                                        locations: [0, 0.35, 1]) else { return }
        ctx.drawRadialGradient(gradient, startCenter: center, startRadius: 0, endCenter: center, endRadius: radius, options: [])
    }

    /// A mountain / hill silhouette by midpoint displacement, filled with a vertical gradient.
    private func ridgeLayer(_ rng: inout SeededRandom, baseY: CGFloat, amplitude: CGFloat, color: DemoRGB, topColor: DemoRGB) {
        var heights: [CGFloat] = [rng.range(-0.5, 0.5) * amplitude, rng.range(-0.5, 0.5) * amplitude]
        var displacement = amplitude
        for _ in 0..<8 {
            var next: [CGFloat] = []
            next.reserveCapacity(heights.count * 2)
            for i in 0..<(heights.count - 1) {
                next.append(heights[i])
                next.append((heights[i] + heights[i + 1]) / 2 + rng.range(-displacement, displacement))
            }
            next.append(heights[heights.count - 1])
            heights = next
            displacement *= 0.52
        }
        let path = CGMutablePath()
        path.move(to: CGPoint(x: 0, y: h))
        let last = CGFloat(heights.count - 1)
        var peak = h
        for (i, height) in heights.enumerated() {
            let y = baseY - height
            peak = min(peak, y)
            path.addLine(to: CGPoint(x: CGFloat(i) / last * w, y: y))
        }
        path.addLine(to: CGPoint(x: w, y: h))
        path.closeSubpath()
        ctx.saveGState()
        ctx.addPath(path)
        ctx.clip()
        fillLinear(colors: [topColor.cg(), color.cg()], locations: [0, 1], rect: CGRect(x: 0, y: peak, width: w, height: h - peak))
        ctx.restoreGState()
    }
}
