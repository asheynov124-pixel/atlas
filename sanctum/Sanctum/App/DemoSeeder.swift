import Foundation
import UIKit
import os

/// Fills an empty demo vault with ~36 photographic-feeling items, three albums, two Studio creations
/// and one break-in photo. Uses `Resources/DemoLibrary/*.jpg` first when bundled; otherwise everything is
/// painted procedurally, so the seeder works with an empty DemoLibrary folder.
enum DemoSeeder {
    private static let logger = Logger(subsystem: "app.sanctum", category: "demo")
    private static let photoCount = 33

    @MainActor
    static func seed(_ store: VaultStore) async {
        guard store.allItems.isEmpty else { return }

        let travel = store.createAlbum(named: "Travel", symbol: "airplane")
        let family = store.createAlbum(named: "Family", symbol: "heart")
        let moodboard = store.createAlbum(named: "Moodboard", symbol: "square.grid.2x2")

        let bundled = bundledJPEGs()
        let plans = DemoPlan.library(count: max(photoCount - bundled.count, 0), seedOffset: bundled.count)
        let now = Date()

        // Bundled photos first, newest first.
        var index = 0
        for url in bundled.prefix(photoCount) {
            guard let data = try? Data(contentsOf: url) else { continue }
            let metadata = ImportMetadata(
                kind: .photo,
                uti: "public.jpeg",
                source: .demo,
                createdAt: DemoPlan.date(forIndex: index, of: photoCount, now: now),
                originalFilename: url.lastPathComponent,
                albumIDs: index % 3 == 0 ? [travel.id] : []
            )
            await add(data, metadata, favorite: index % 5 == 1, to: store)
            index += 1
        }

        // Paint the rest off the main actor, in parallel, then seal them in order.
        let rendered = await renderPlans(plans)
        for plan in plans {
            guard let data = rendered[plan.seed] else { continue }
            var albums: Set<UUID> = []
            switch plan.album {
            case .travel: albums.insert(travel.id)
            case .family: albums.insert(family.id)
            case .moodboard: albums.insert(moodboard.id)
            case .none: break
            }
            let metadata = ImportMetadata(
                kind: .photo,
                uti: "public.jpeg",
                source: .demo,
                createdAt: DemoPlan.date(forIndex: index, of: photoCount, now: now),
                originalFilename: String(format: "IMG_%04d.JPG", 4200 + index * 7),
                location: plan.location,
                albumIDs: albums
            )
            await add(data, metadata, favorite: plan.isFavorite, to: store)
            index += 1
        }

        await seedStudioCreations(into: store, moodboard: moodboard.id, now: now)
        await seedIntruder(into: store, now: now)
    }

    // MARK: Pieces

    @MainActor
    private static func seedStudioCreations(into store: VaultStore, moodboard: UUID, now: Date) async {
        let creations: [(DemoArtSpec, GenerationMeta, TimeInterval)] = [
            (
                DemoArtSpec(style: .sunDisc, palette: .studioGold, width: 1024, height: 1024, seed: 9001),
                GenerationMeta(
                    providerID: "imageplayground",
                    model: "Image Playground",
                    prompt: "A quiet observatory above the clouds at golden hour",
                    parameters: ["style": "illustration"],
                    createdAt: now.addingTimeInterval(-3 * 3600)
                ),
                3 * 3600
            ),
            (
                DemoArtSpec(style: .bokeh, palette: .studioViolet, width: 896, height: 1152, seed: 9002),
                GenerationMeta(
                    providerID: "drawthings",
                    model: "FLUX.1 [schnell]",
                    prompt: "Soft violet city lights through rain on glass, shallow depth of field",
                    seed: 421_337,
                    parameters: ["steps": "4", "aspect": "3:4"],
                    createdAt: now.addingTimeInterval(-26 * 3600)
                ),
                26 * 3600
            ),
        ]
        let rendered = await renderSpecs(creations.map { $0.0 })
        for (spec, meta, age) in creations {
            guard let data = rendered[spec.seed] else { continue }
            let metadata = ImportMetadata(
                kind: .photo,
                uti: "public.jpeg",
                source: .studio,
                createdAt: now.addingTimeInterval(-age),
                originalFilename: nil,
                generation: meta,
                albumIDs: [moodboard]
            )
            await add(data, metadata, favorite: false, to: store)
        }
    }

    @MainActor
    private static func seedIntruder(into store: VaultStore, now: Date) async {
        let spec = DemoArtSpec(style: .intruder, palette: .intruder, width: 960, height: 1280, seed: 9100)
        let rendered = await renderSpecs([spec])
        guard let data = rendered[spec.seed] else { return }
        let metadata = ImportMetadata(
            kind: .photo,
            uti: "public.jpeg",
            source: .intruder,
            createdAt: now.addingTimeInterval(-2 * 86_400 - 5_400)
        )
        await add(data, metadata, favorite: false, to: store)
    }

    @MainActor
    private static func add(_ data: Data, _ metadata: ImportMetadata, favorite: Bool, to store: VaultStore) async {
        do {
            let item = try await store.add(data: data, metadata: metadata)
            if favorite { store.setFavorite([item.id], true) }
        } catch {
            logger.error("Demo item failed: \(String(describing: error), privacy: .public)")
        }
    }

    private static func renderPlans(_ plans: [DemoPlan]) async -> [Int: Data] {
        await renderSpecs(plans.map { $0.spec })
    }

    private static func renderSpecs(_ specs: [DemoArtSpec]) async -> [Int: Data] {
        await withTaskGroup(of: (Int, Data?).self) { group in
            for spec in specs {
                group.addTask(priority: .userInitiated) {
                    (spec.seed, DemoArt.jpeg(for: spec))
                }
            }
            var result: [Int: Data] = [:]
            for await (seed, data) in group {
                if let data { result[seed] = data }
            }
            return result
        }
    }

    private static func bundledJPEGs() -> [URL] {
        let inFolder = Bundle.main.urls(forResourcesWithExtension: "jpg", subdirectory: "DemoLibrary") ?? []
        let urls = inFolder.isEmpty
            ? (Bundle.main.urls(forResourcesWithExtension: "jpg", subdirectory: nil) ?? [])
            : inFolder
        return urls.sorted { $0.lastPathComponent < $1.lastPathComponent }
    }
}

// MARK: - Plan

/// What one procedural library photo looks like and where it lives.
private struct DemoPlan: Sendable {
    enum AlbumTag: Sendable { case travel, family, moodboard, none }

    let spec: DemoArtSpec
    let album: AlbumTag
    let isFavorite: Bool
    let location: GeoPoint?

    var seed: Int { spec.seed }

    /// Capture dates spread over the past ~14 months; the first two land today and yesterday.
    static func date(forIndex index: Int, of count: Int, now: Date) -> Date {
        let hour: TimeInterval = 3600
        switch index {
        case 0: return now.addingTimeInterval(-1.5 * hour)
        case 1: return now.addingTimeInterval(-27 * hour)
        default:
            let span: TimeInterval = 425 * 24 * hour
            let fraction = Double(index) / Double(max(count, 1))
            let jitter = Double((index * 7_919) % 11) * hour
            return now.addingTimeInterval(-(fraction * span) - jitter)
        }
    }

    static func library(count: Int, seedOffset: Int) -> [DemoPlan] {
        let places: [GeoPoint] = [
            GeoPoint(latitude: 38.7223, longitude: -9.1393),    // Lisbon
            GeoPoint(latitude: 35.0116, longitude: 135.7681),   // Kyoto
            GeoPoint(latitude: 64.1466, longitude: -21.9426),   // Reykjavík
            GeoPoint(latitude: 46.5197, longitude: 6.6323),     // Lausanne
            GeoPoint(latitude: 36.3932, longitude: 25.4615),    // Santorini
        ]
        let styles: [DemoArtStyle] = [.dusk, .mountains, .ocean, .bokeh, .cityNight, .sunDisc]
        let palettes: [DemoPalette] = [.ember, .rose, .tide, .violet, .gold, .glacier, .neon, .peach]
        // Portrait, landscape, square, 4:5 — one panorama is slotted in below.
        let sizes: [(Int, Int)] = [(1200, 1600), (1600, 1200), (1400, 1400), (1280, 1600), (1600, 1066)]

        var plans: [DemoPlan] = []
        for i in 0..<count {
            let seed = 1000 + seedOffset + i
            let style = styles[(i * 5 + i / 6) % styles.count]
            let palette = palettes[(i * 3 + i / 4) % palettes.count]
            var size = sizes[(i * 2 + i / 5) % sizes.count]
            if i == 7 { size = (1600, 560) }   // the panorama
            let spec = DemoArtSpec(style: i == 7 ? .mountains : style, palette: palette, width: size.0, height: size.1, seed: seed)

            let album: AlbumTag
            switch spec.style {
            case .mountains, .ocean: album = i % 2 == 0 ? .travel : .none
            case .sunDisc, .dusk: album = i % 3 == 0 ? .family : .none
            case .bokeh, .cityNight: album = i % 2 == 1 ? .moodboard : .none
            case .intruder: album = .none
            }
            let location = album == .travel ? places[i % places.count] : nil
            plans.append(DemoPlan(spec: spec, album: album, isFavorite: i % 5 == 2 || i == 7, location: location))
        }
        return plans
    }
}
