// State for the share sheet card: reads the inbox public key, seals each attachment in turn
// (off the main thread, one at a time to stay inside the extension's memory limit) and reports progress.

import Foundation
import Observation
import UIKit

@MainActor
@Observable
final class ShareModel {
    enum Phase: Equatable {
        case preparing
        /// No inbox public key in the App Group yet: the app has never been unlocked with this build.
        case needsSetup
        /// Nothing in the selection is something the vault can keep.
        case nothingToSeal
        case sealing
        case finished
        case failed(String)
    }

    private(set) var phase: Phase = .preparing
    let total: Int
    let summary: String
    private(set) var processed = 0
    private(set) var sealedCount = 0
    private(set) var tooLargeCount = 0
    private(set) var unsupportedCount = 0
    private(set) var failedCount = 0

    var progress: Double { total == 0 ? 0 : Double(processed) / Double(total) }
    /// 1-based position of the item being sealed, for "Sealing 2 of 5".
    var currentPosition: Int { min(processed + 1, max(total, 1)) }

    private let jobs: [ShareJob]
    private let onComplete: @MainActor () -> Void
    private let onCancel: @MainActor () -> Void
    @ObservationIgnored private var work: Task<Void, Never>? = nil

    init(jobs: [ShareJob], onComplete: @escaping @MainActor () -> Void, onCancel: @escaping @MainActor () -> Void) {
        self.jobs = jobs
        self.total = jobs.count
        self.summary = ShareItemClassifier.summary(kinds: jobs.map { $0.choice?.kind })
        self.onComplete = onComplete
        self.onCancel = onCancel
    }

    /// Every attachment of every input item, classified from its registered types.
    static func jobs(from context: NSExtensionContext?) -> [ShareJob] {
        let items = (context?.inputItems ?? []).compactMap { $0 as? NSExtensionItem }
        return items.flatMap { $0.attachments ?? [] }.map { provider in
            ShareJob(
                provider: provider,
                choice: ShareItemClassifier.choose(registeredTypeIdentifiers: provider.registeredTypeIdentifiers),
                suggestedName: provider.suggestedName
            )
        }
    }

    func start() {
        guard work == nil else { return }
        work = Task { [weak self] in
            await self?.run()
        }
    }

    /// "Done" / "Close": hands control back to the host app.
    func finish() {
        work?.cancel()
        onComplete()
    }

    /// "Cancel" while sealing. Items already sealed stay in the inbox (each write is atomic).
    func cancel() {
        work?.cancel()
        onCancel()
    }

    private func run() async {
        ShareSealer.removeAllScratch()

        guard let keyURL = AppGroup.publicKeyURL,
              let inbox = AppGroup.inboxDirectory,
              let publicKey = try? Data(contentsOf: keyURL),
              publicKey.count == 32 else {
            phase = .needsSetup
            ShareHaptics.warning()
            return
        }
        guard jobs.contains(where: { $0.choice != nil }) else {
            unsupportedCount = total
            phase = .nothingToSeal
            ShareHaptics.warning()
            return
        }
        do {
            try FileManager.default.createDirectory(at: inbox, withIntermediateDirectories: true)
        } catch {
            phase = .failed("Sanctum's inbox isn't available right now. Nothing was copied.")
            ShareHaptics.error()
            return
        }

        phase = .sealing
        let scratch = ShareSealer.makeScratchDirectory()
        for job in jobs {
            if Task.isCancelled { break }
            let outcome = await ShareSealer.process(job, recipientPublicKey: publicKey, inbox: inbox, scratch: scratch)
            switch outcome {
            case .sealed: sealedCount += 1
            case .tooLarge: tooLargeCount += 1
            case .unsupported: unsupportedCount += 1
            case .failed: failedCount += 1
            }
            processed += 1
        }
        ShareSealer.removeAllScratch()
        guard !Task.isCancelled else { return }

        phase = .finished
        if sealedCount > 0 {
            ShareHaptics.success()
        } else {
            ShareHaptics.warning()
        }
    }
}

/// Feedback generators are main-actor objects.
@MainActor
enum ShareHaptics {
    static func tap() { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
    static func success() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
    static func warning() { UINotificationFeedbackGenerator().notificationOccurred(.warning) }
    static func error() { UINotificationFeedbackGenerator().notificationOccurred(.error) }
}
