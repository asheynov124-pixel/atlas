import SwiftUI

/// How a `MediaGrid` groups its items.
enum MediaGridGrouping: Equatable, Sendable {
    /// Sections per calendar day with pinned serif headers (Library, albums).
    case day
    /// One flat run of cells (search results, Recently Deleted).
    case none
}

/// Column counts the pinch gesture snaps between, densest first.
enum MediaGridColumns {
    static let steps: [Int] = [7, 5, 4, 3]

    static func normalized(_ value: Int) -> Int {
        steps.min(by: { abs($0 - value) < abs($1 - value) }) ?? 4
    }

    /// One step towards bigger cells (fewer columns), or nil at the limit.
    static func fewer(than value: Int) -> Int? {
        guard let index = steps.firstIndex(of: normalized(value)), index + 1 < steps.count else { return nil }
        return steps[index + 1]
    }

    /// One step towards smaller cells (more columns), or nil at the limit.
    static func more(than value: Int) -> Int? {
        guard let index = steps.firstIndex(of: normalized(value)), index > 0 else { return nil }
        return steps[index - 1]
    }
}

/// Instant placeholder colour for a cell, from the item's average colour.
enum MediaPlaceholder {
    static func color(for item: MediaItem) -> Color {
        guard let hex = item.placeholderHex, let rgb = parse(hex) else { return Theme.surfaceRaised }
        return Color(red: rgb.red, green: rgb.green, blue: rgb.blue)
    }

    private static func parse(_ hex: String) -> (red: Double, green: Double, blue: Double)? {
        var text = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.hasPrefix("#") { text.removeFirst() }
        guard text.count == 6, let value = UInt32(text, radix: 16) else { return nil }
        return (Double((value >> 16) & 0xFF) / 255, Double((value >> 8) & 0xFF) / 255, Double(value & 0xFF) / 255)
    }
}

/// Human labels shared by grid cells, the viewer and the info sheet.
enum MediaDescriptions {
    static func kindName(_ kind: MediaKind) -> String {
        switch kind {
        case .photo: return "Photo"
        case .livePhoto: return "Live Photo"
        case .video: return "Video"
        case .gif: return "GIF"
        case .audio: return "Audio"
        }
    }

    static func sourceName(_ source: MediaSource) -> String {
        switch source {
        case .photosLibrary: return "From Photos"
        case .camera: return "Private Camera"
        case .files: return "From Files"
        case .studio: return "Made in Studio"
        case .intruder: return "Break-in photo"
        case .demo: return "Sample"
        }
    }

    static func itemCount(_ count: Int) -> String {
        count == 1 ? "1 item" : "\(count.formatted()) items"
    }

    static func isStudio(_ item: MediaItem) -> Bool {
        item.source == .studio || item.generation != nil
    }

    /// "29 days" left before an item in Recently Deleted is purged.
    static func daysLeft(_ item: MediaItem, now: Date = Date()) -> String? {
        guard let deletedAt = item.deletedAt else { return nil }
        let expiry = deletedAt.addingTimeInterval(30 * 86_400)
        let days = Int((expiry.timeIntervalSince(now) / 86_400).rounded(.up))
        if days <= 0 { return "Today" }
        return days == 1 ? "1 day" : "\(days) days"
    }
}

/// One cell position in a grid section: the item's id and its index in the grid's item array.
struct MediaGridEntry: Hashable {
    let id: UUID
    let index: Int
}

struct MediaGridSection: Identifiable {
    let id: String
    let title: String?
    let entries: [MediaGridEntry]
}

/// Remembers the last day grouping so selection changes and re-renders do not regroup thousands of items.
final class MediaGridLayoutCache {
    private var keyIDs: [UUID] = []
    private var keyGrouping: MediaGridGrouping?
    private var keyDay: Date?
    private var cached: [MediaGridSection] = []

    func sections(for items: [MediaItem], grouping: MediaGridGrouping) -> [MediaGridSection] {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: Date())
        let ids = items.map(\.id)
        if ids == keyIDs, keyGrouping == grouping, keyDay == today { return cached }

        let sections: [MediaGridSection]
        switch grouping {
        case .none:
            let entries = ids.enumerated().map { MediaGridEntry(id: $0.element, index: $0.offset) }
            sections = [MediaGridSection(id: "all", title: nil, entries: entries)]
        case .day:
            sections = Self.groupByDay(items, calendar: calendar)
        }
        keyIDs = ids
        keyGrouping = grouping
        keyDay = today
        cached = sections
        return sections
    }

    private static func groupByDay(_ items: [MediaItem], calendar: Calendar) -> [MediaGridSection] {
        var result: [MediaGridSection] = []
        var currentDay: Date?
        var entries: [MediaGridEntry] = []

        func flush() {
            guard let day = currentDay, let first = entries.first else { return }
            result.append(MediaGridSection(id: "\(Int(day.timeIntervalSince1970))-\(first.index)",
                                           title: Format.dayHeader(day),
                                           entries: entries))
        }

        for (index, item) in items.enumerated() {
            let day = calendar.startOfDay(for: item.createdAt)
            if day != currentDay {
                flush()
                currentDay = day
                entries = []
            }
            entries.append(MediaGridEntry(id: item.id, index: index))
        }
        flush()
        return result
    }
}

/// Drag-to-select bookkeeping. A reference type so updating it never invalidates the grid.
final class MediaGridDragState {
    var frames: [Int: CGRect] = [:]
    var isHorizontal: Bool?
    var anchorIndex: Int?
    var lastIndex: Int?
    var adds = true
    var baseline: Set<UUID> = []

    func index(at point: CGPoint) -> Int? {
        frames.first(where: { $0.value.contains(point) })?.key
    }

    func reset() {
        isHorizontal = nil
        anchorIndex = nil
        lastIndex = nil
        baseline = []
    }
}

/// Pinch bookkeeping: the magnification at which the last column step happened.
final class MediaGridPinchState {
    var baseline: CGFloat = 1
}
