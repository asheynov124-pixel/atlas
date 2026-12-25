import Foundation

/// The facts duplicate detection needs about one item, decoupled from Vision so it can be unit-tested.
struct DuplicateCandidate: Sendable, Hashable {
    var id: UUID
    var kind: MediaKind
    var byteSize: Int64
    var pixelWidth: Int
    var pixelHeight: Int
    var createdAt: Date
    var isFavorite: Bool
    var albumCount: Int
    var sharpness: Float?
    /// Bursts only make sense for stills from a camera; Studio variants and videos are left alone.
    var allowsBurst: Bool

    init(id: UUID, kind: MediaKind, byteSize: Int64, pixelWidth: Int, pixelHeight: Int, createdAt: Date,
         isFavorite: Bool = false, albumCount: Int = 0, sharpness: Float? = nil, allowsBurst: Bool = true) {
        self.id = id
        self.kind = kind
        self.byteSize = byteSize
        self.pixelWidth = pixelWidth
        self.pixelHeight = pixelHeight
        self.createdAt = createdAt
        self.isFavorite = isFavorite
        self.albumCount = albumCount
        self.sharpness = sharpness
        self.allowsBurst = allowsBurst
    }

    init(item: MediaItem, sharpness: Float?) {
        self.init(id: item.id,
                  kind: item.kind,
                  byteSize: item.byteSize,
                  pixelWidth: item.pixelWidth,
                  pixelHeight: item.pixelHeight,
                  createdAt: item.createdAt,
                  isFavorite: item.isFavorite,
                  albumCount: item.albumIDs.count,
                  sharpness: sharpness,
                  allowsBurst: (item.kind == .photo || item.kind == .livePhoto) && item.source != .studio)
    }

    var pixelCount: Int { max(0, pixelWidth) * max(0, pixelHeight) }
}

/// A set of items that look the same. `itemIDs` lists the suggested keeper first.
struct DuplicateGroup: Identifiable, Hashable, Sendable {
    enum Kind: String, Sendable, Hashable {
        /// Same file size, same pixel size, feature distance < 0.05: the same picture twice.
        case exact
        /// Every pair is closer than 0.35, all taken within two minutes.
        case burst
    }

    let id: UUID
    var kind: Kind
    var itemIDs: [UUID]
    var keeperID: UUID
    var newestDate: Date

    var others: [UUID] { itemIDs.filter { $0 != keeperID } }
}

/// Exact duplicates (union-find) and near-duplicate bursts. Pure and nonisolated.
///
/// "Keep best" trashes everything in a group but one, so a burst must hold for every pair in it: a slow pan, where
/// each frame resembles the next but the last looks nothing like the first, is several groups, not one.
enum DuplicateFinder {
    static let exactThreshold: Float = 0.05
    static let burstThreshold: Float = 0.35
    static let burstWindow: TimeInterval = 120
    /// Guards against pathological inputs (thousands of identically sized files, endless bursts).
    static let maxBucketComparisons = 256
    static let maxBurstLookahead = 48
    static let maxBurstSize = 128

    /// `distance` returns the feature-print distance between two items, or nil if either has no print.
    static func groups(candidates: [DuplicateCandidate],
                       distance: (UUID, UUID) -> Float?,
                       shouldCancel: () -> Bool = { false }) -> [DuplicateGroup] {
        guard candidates.count > 1 else { return [] }
        var sets = DisjointSets(count: candidates.count)

        // Exact: same bytes and pixels, then confirm visually.
        struct BucketKey: Hashable { let bytes: Int64; let width: Int; let height: Int }
        var buckets: [BucketKey: [Int]] = [:]
        for (index, candidate) in candidates.enumerated() where candidate.byteSize > 0 {
            buckets[BucketKey(bytes: candidate.byteSize, width: candidate.pixelWidth, height: candidate.pixelHeight),
                    default: []].append(index)
        }
        for members in buckets.values where members.count > 1 {
            if shouldCancel() { return [] }
            let capped = Array(members.prefix(maxBucketComparisons))
            for a in 0..<capped.count {
                for b in (a + 1)..<capped.count {
                    let lhs = capped[a], rhs = capped[b]
                    if let d = distance(candidates[lhs].id, candidates[rhs].id), d < exactThreshold {
                        sets.union(lhs, rhs)
                    }
                }
            }
        }

        var exactSets: [Int: [Int]] = [:]
        for index in candidates.indices { exactSets[sets.find(index), default: []].append(index) }

        // Bursts: shots close in time that all look alike. Each shot joins the first open burst where it is near
        // every member, else it opens a new one.
        let burstOrder = candidates.indices
            .filter { candidates[$0].allowsBurst }
            .sorted { candidates[$0].createdAt < candidates[$1].createdAt }
        func looksLike(_ index: Int, all members: [Int]) -> Bool {
            members.allSatisfy { member in
                guard let d = distance(candidates[member].id, candidates[index].id) else { return false }
                return d < burstThreshold
            }
        }
        var bursts: [[Int]] = []
        var open: [Int] = []
        for (position, index) in burstOrder.enumerated() {
            if position % 64 == 0, shouldCancel() { return [] }
            let date = candidates[index].createdAt
            open.removeAll { date.timeIntervalSince(candidates[bursts[$0][0]].createdAt) > burstWindow }
            if let home = open.first(where: { bursts[$0].count < maxBurstSize && looksLike(index, all: bursts[$0]) }) {
                bursts[home].append(index)
            } else {
                if open.count >= maxBurstLookahead { open.removeFirst() }
                open.append(bursts.count)
                bursts.append([index])
            }
        }

        // An item is shown in one group only. Bursts of nothing but identical copies are left to the exact sets;
        // copies of a burst's shot saved with another date join that burst, but never tie two bursts together.
        var components: [(kind: DuplicateGroup.Kind, members: [Int])] = []
        var burstOf: [Int: Int] = [:]
        for burst in bursts where Set(burst.map { sets.find($0) }).count > 1 {
            for index in burst { burstOf[index] = components.count }
            components.append((kind: .burst, members: burst))
        }
        for members in exactSets.values where members.count > 1 {
            let touched = Set(members.compactMap { burstOf[$0] })
            let loose = members.filter { burstOf[$0] == nil }
            if touched.isEmpty {
                components.append((kind: .exact, members: members))
            } else if touched.count == 1, let home = touched.first {
                for index in loose where looksLike(index, all: components[home].members) {
                    components[home].members.append(index)
                }
            }
        }

        var groups: [DuplicateGroup] = []
        for component in components {
            let memberCandidates = component.members.map { candidates[$0] }
            guard let keeper = bestOf(memberCandidates) else { continue }
            let ordered = [keeper] + memberCandidates
                .filter { $0.id != keeper }
                .sorted { $0.createdAt < $1.createdAt }
                .map(\.id)
            let stableID = memberCandidates.map(\.id).min { $0.uuidString < $1.uuidString } ?? keeper
            groups.append(DuplicateGroup(id: stableID,
                                         kind: component.kind,
                                         itemIDs: ordered,
                                         keeperID: keeper,
                                         newestDate: memberCandidates.map(\.createdAt).max() ?? .distantPast))
        }
        return groups.sorted { lhs, rhs in
            if lhs.kind != rhs.kind { return lhs.kind == .exact }
            if lhs.newestDate != rhs.newestDate { return lhs.newestDate > rhs.newestDate }
            return lhs.id.uuidString < rhs.id.uuidString
        }
    }

    /// Same file size and pixel size. Inside a group of look-alikes that means the same original.
    static func isSameOriginal(_ lhs: DuplicateCandidate, _ rhs: DuplicateCandidate) -> Bool {
        lhs.byteSize > 0
            && lhs.byteSize == rhs.byteSize
            && lhs.pixelWidth == rhs.pixelWidth
            && lhs.pixelHeight == rhs.pixelHeight
    }

    static func isSameOriginal(_ lhs: MediaItem, _ rhs: MediaItem) -> Bool {
        isSameOriginal(DuplicateCandidate(item: lhs, sharpness: nil), DuplicateCandidate(item: rhs, sharpness: nil))
    }

    /// The one to keep: favourites first, then the largest pixel count and the sharpest frame
    /// (each normalised within the group), a little credit for album membership, then the bigger file
    /// and the earliest capture as tie-breakers. When the winner is a still whose Live Photo is in the group too,
    /// the Live Photo is kept: it holds the same still plus its motion.
    static func bestOf(_ group: [DuplicateCandidate]) -> UUID? {
        guard !group.isEmpty else { return nil }
        let maxPixels = Double(max(1, group.map(\.pixelCount).max() ?? 1))
        let maxSharpness = Double(group.compactMap(\.sharpness).max() ?? 0)

        func score(_ candidate: DuplicateCandidate) -> Double {
            var value = Double(candidate.pixelCount) / maxPixels
            if maxSharpness > 0, let sharpness = candidate.sharpness {
                value += Double(sharpness) / maxSharpness
            }
            if candidate.isFavorite { value += 3 }
            if candidate.albumCount > 0 { value += 0.25 }
            return value
        }

        func isWorse(_ lhs: DuplicateCandidate, _ rhs: DuplicateCandidate) -> Bool {
            let left = score(lhs), right = score(rhs)
            if abs(left - right) > 1e-9 { return left < right }
            if lhs.byteSize != rhs.byteSize { return lhs.byteSize < rhs.byteSize }
            if lhs.createdAt != rhs.createdAt { return lhs.createdAt > rhs.createdAt }
            return lhs.id.uuidString > rhs.id.uuidString
        }

        guard let best = group.max(by: isWorse) else { return nil }
        guard best.kind == .photo else { return best.id }
        let live = group.filter { $0.kind == .livePhoto && isSameOriginal($0, best) }
        return (live.max(by: isWorse) ?? best).id
    }

    static func bestOf(_ group: DuplicateGroup, candidates: [UUID: DuplicateCandidate]) -> UUID? {
        bestOf(group.itemIDs.compactMap { candidates[$0] })
    }
}

/// Nearest neighbours by feature-print distance. Pure and nonisolated.
enum SimilarFinder {
    /// Beyond this, "similar" stops meaning anything useful to a person.
    static let defaultMaxDistance: Float = 0.75

    static func nearest(to id: UUID,
                        among candidates: [UUID],
                        limit: Int,
                        maxDistance: Float = defaultMaxDistance,
                        distance: (UUID, UUID) -> Float?) -> [(id: UUID, distance: Float)] {
        guard limit > 0 else { return [] }
        var scored: [(id: UUID, distance: Float)] = []
        for other in candidates where other != id {
            guard let d = distance(id, other), d <= maxDistance else { continue }
            scored.append((id: other, distance: d))
        }
        scored.sort { lhs, rhs in
            if lhs.distance != rhs.distance { return lhs.distance < rhs.distance }
            return lhs.id.uuidString < rhs.id.uuidString
        }
        return Array(scored.prefix(limit))
    }
}

/// Union-find with path halving and union by size.
struct DisjointSets {
    private var parent: [Int]
    private var size: [Int]

    init(count: Int) {
        parent = Array(0..<count)
        size = Array(repeating: 1, count: count)
    }

    mutating func find(_ element: Int) -> Int {
        var node = element
        while parent[node] != node {
            parent[node] = parent[parent[node]]
            node = parent[node]
        }
        return node
    }

    mutating func union(_ lhs: Int, _ rhs: Int) {
        var a = find(lhs), b = find(rhs)
        guard a != b else { return }
        if size[a] < size[b] { swap(&a, &b) }
        parent[b] = a
        size[a] += size[b]
    }
}
