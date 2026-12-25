import SwiftUI

/// Night shift: restyle selected photos on your Mac with Draw Things. Presented as a sheet (own NavigationStack).
struct NightShiftView: View {
    let itemIDs: [UUID]
    /// The vault open when the sheet appeared. Its own Mac and job list; polling and requests stay with it.
    let slot: VaultSlot

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss

    @State private var selectedStyleID: String = NightShiftStyle.presets[0].id
    @State private var intensity: Double = 0.5
    @State private var isSubmitting = false
    @State private var isCollecting = false
    @State private var message: String? = nil
    @State private var jobs: [NightShiftJobRecord] = []
    @State private var statuses: [String: HarborJobStatus] = [:]
    @State private var missingJobs: Set<String> = []
    @State private var hello: HarborHello? = nil
    @State private var isPaired: Bool
    @State private var submitTask: Task<Void, Never>? = nil

    init(itemIDs: [UUID], slot: VaultSlot) {
        self.itemIDs = itemIDs
        self.slot = slot
        _isPaired = State(initialValue: HarborSettings.isPaired(slot: slot))
    }
    private var selectedStyle: NightShiftStyle {
        NightShiftStyle.presets.first { $0.id == selectedStyleID } ?? NightShiftStyle.presets[0]
    }
    private var eligibleCount: Int {
        guard let store = app.store else { return 0 }
        return NightShiftClient.eligibleIDs(itemIDs, store: store).count
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    header
                    if app.store == nil {
                        lockedNote
                    } else if !isPaired {
                        pairPrompt
                    } else {
                        if !itemIDs.isEmpty {
                            summary
                            styleGallery
                            intensityCard
                            startButton
                        }
                        jobsSection
                        collectButton
                    }
                    if let message {
                        Text(message)
                            .font(SanctumFont.body(14))
                            .foregroundStyle(Theme.danger)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    privacyNote
                }
                .padding(Theme.gutter)
            }
            .refreshable { await collect() }
            .sanctumBackground()
            .navigationTitle("Night shift")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .accessibilityIdentifier("harbor.nightshift.view")
            .task {
                reloadJobs()
                await loadHello()
                await pollJobs()
            }
            .onDisappear { submitTask?.cancel() }
        }
    }

    // MARK: Sections

    private var header: some View {
        VStack(alignment: .leading, spacing: 10) {
            LocalityBadge(locality: .yourComputer)
            Text("Night shift")
                .font(SanctumFont.display(32))
                .foregroundStyle(Theme.textPrimary)
            Text("Your Mac restyles these with Draw Things while you sleep. Each result comes back sealed — only this vault can open it.")
                .font(SanctumFont.body(16))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var lockedNote: some View {
        Text("Unlock Sanctum to use Night shift.")
            .font(SanctumFont.body(15))
            .foregroundStyle(Theme.textSecondary)
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .sanctumCard()
    }

    private var pairPrompt: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Night shift runs on your own Mac. Pair it first.")
                .font(SanctumFont.body(15))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
            NavigationLink {
                MacMirrorView(slot: slot)
            } label: {
                Label("Pair your Mac", systemImage: "laptopcomputer")
                    .font(SanctumFont.body(17, weight: .semibold))
                    .foregroundStyle(Color.black)
                    .frame(maxWidth: .infinity, minHeight: 54)
                    .background(Capsule().fill(Theme.accent))
            }
            .buttonStyle(.plain)
        }
        .padding(18)
        .sanctumCard()
        .onAppear { isPaired = HarborSettings.isPaired(slot: slot) }
    }

    private var summary: some View {
        let eligible = eligibleCount
        let skipped = itemIDs.count - eligible
        return VStack(alignment: .leading, spacing: 6) {
            Text(eligible == 1 ? "1 photo" : "\(eligible) photos")
                .font(SanctumFont.title(24))
                .foregroundStyle(Theme.textPrimary)
            if skipped > 0 {
                Text("\(skipped) \(skipped == 1 ? "item isn't" : "items aren't") a photo and will stay as \(skipped == 1 ? "it is" : "they are").")
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textTertiary)
            }
            if eligible > NightShiftClient.maxItemsPerJob {
                Text("The first \(NightShiftClient.maxItemsPerJob) go tonight.")
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.textTertiary)
            }
            if let hello, !hello.drawThings {
                Label("Draw Things isn't answering on \(hello.name). Open it and turn on its API server.",
                      systemImage: "exclamationmark.triangle.fill")
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.cloud)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 4)
            }
        }
    }

    private var styleGallery: some View {
        VStack(alignment: .leading, spacing: 12) {
            Eyebrow("Style")
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                ForEach(NightShiftStyle.presets) { style in
                    styleCard(style)
                }
            }
        }
    }

    private func styleCard(_ style: NightShiftStyle) -> some View {
        let isSelected = style.id == selectedStyleID
        return Button {
            Haptics.tap()
            withAnimation(Theme.snappy) { selectedStyleID = style.id }
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                ZStack {
                    LinearGradient(colors: [swatchColor(style.swatch.0), swatchColor(style.swatch.1)],
                                   startPoint: .topLeading, endPoint: .bottomTrailing)
                    Image(systemName: style.symbol)
                        .font(.system(size: 26, weight: .semibold))
                        .foregroundStyle(Color.white.opacity(0.9))
                        .shadow(color: .black.opacity(0.35), radius: 6, y: 2)
                }
                .frame(height: 84)
                .clipShape(RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous))

                VStack(alignment: .leading, spacing: 2) {
                    Text(style.name)
                        .font(SanctumFont.body(15, weight: .semibold))
                        .foregroundStyle(Theme.textPrimary)
                        .lineLimit(1)
                    Text(style.blurb)
                        .font(SanctumFont.body(12))
                        .foregroundStyle(Theme.textTertiary)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.corner - 4, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Theme.corner - 4, style: .continuous)
                    .strokeBorder(isSelected ? Theme.accent : Theme.hairline, lineWidth: isSelected ? 2 : 1)
            )
            .overlay(alignment: .topTrailing) {
                if isSelected {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(Theme.accent, Color.black)
                        .padding(14)
                }
            }
            .contentShape(RoundedRectangle(cornerRadius: Theme.corner - 4, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("\(style.name), \(style.blurb)"))
        .accessibilityAddTraits(isSelected ? AccessibilityTraits.isSelected : AccessibilityTraits())
        .accessibilityIdentifier("harbor.nightshift.style.\(style.id)")
    }

    private var intensityCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Eyebrow("Intensity")
                Spacer()
                Text(intensityLabel)
                    .font(SanctumFont.body(14, weight: .medium))
                    .foregroundStyle(Theme.accent)
            }
            Slider(value: $intensity, in: 0 ... 1) {
                Text("Intensity")
            } minimumValueLabel: {
                Text("Subtle").font(SanctumFont.body(12)).foregroundStyle(Theme.textTertiary)
            } maximumValueLabel: {
                Text("Bold").font(SanctumFont.body(12)).foregroundStyle(Theme.textTertiary)
            }
            .tint(Theme.accent)
            .accessibilityValue(Text(intensityLabel))
        }
        .padding(18)
        .sanctumCard()
    }

    private var intensityLabel: String {
        switch intensity {
        case ..<0.25: return "Subtle"
        case ..<0.45: return "Light"
        case ..<0.6: return "Balanced"
        case ..<0.8: return "Strong"
        default: return "Bold"
        }
    }

    private var startButton: some View {
        Button {
            submitTask = Task { await submit() }
        } label: {
            if isSubmitting {
                HStack(spacing: 10) {
                    ProgressView().tint(.black)
                    Text("Sealing and sending…")
                }
            } else {
                Label("Start tonight on your Mac", systemImage: "moon.zzz.fill")
            }
        }
        .buttonStyle(SanctumButtonStyle(kind: .primary))
        .disabled(isSubmitting || eligibleCount == 0 || hello?.drawThings == false)
        .accessibilityIdentifier("harbor.nightshift.start")
    }

    @ViewBuilder
    private var jobsSection: some View {
        if !jobs.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Eyebrow("On your Mac")
                ForEach(jobs) { job in
                    jobRow(job)
                }
            }
        }
    }

    private func jobRow(_ job: NightShiftJobRecord) -> some View {
        let status = statuses[job.id]
        let isMissing = missingJobs.contains(job.id)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(job.style?.name ?? "Restyle")
                        .font(SanctumFont.body(16, weight: .semibold))
                        .foregroundStyle(Theme.textPrimary)
                    Text("\(job.itemCount) \(job.itemCount == 1 ? "photo" : "photos") · \(job.submittedAt.formatted(.relative(presentation: .named)))")
                        .font(SanctumFont.body(13))
                        .foregroundStyle(Theme.textTertiary)
                }
                Spacer()
                Text(phaseText(status, isMissing: isMissing))
                    .font(SanctumFont.body(13, weight: .medium))
                    .foregroundStyle(phaseColor(status, isMissing: isMissing))
            }
            if let status, status.total > 0, !status.isFinished {
                ProgressView(value: Double(min(status.done, status.total)), total: Double(status.total))
                    .tint(Theme.accent)
            }
            if let detail = status?.message, status?.status == .failed {
                Text(detail)
                    .font(SanctumFont.body(13))
                    .foregroundStyle(Theme.textSecondary)
                    .lineLimit(3)
            }
            HStack {
                Spacer()
                if let status, !status.isFinished, !isMissing {
                    Button("Cancel") {
                        Task { await cancel(job) }
                    }
                    .buttonStyle(SanctumButtonStyle(kind: .plain))
                } else if isMissing || status?.status == .failed || status?.status == .cancelled {
                    Button("Dismiss") {
                        NightShiftClient.forget(job.id, slot: slot)
                        reloadJobs()
                    }
                    .buttonStyle(SanctumButtonStyle(kind: .plain))
                }
            }
        }
        .padding(16)
        .sanctumCard()
    }

    private var collectButton: some View {
        Button {
            Task { await collect() }
        } label: {
            if isCollecting {
                ProgressView().tint(Theme.textPrimary)
            } else {
                Label("Collect results", systemImage: "tray.and.arrow.down")
            }
        }
        .buttonStyle(SanctumButtonStyle(kind: .secondary))
        .disabled(isCollecting)
        .accessibilityIdentifier("harbor.nightshift.collect")
    }

    private var privacyNote: some View {
        Text("Previews (at most 1536 px, no location) travel to your Mac over Tailscale and are held in its memory only. Results also arrive by themselves the next time you unlock.")
            .font(SanctumFont.body(13))
            .foregroundStyle(Theme.textTertiary)
            .fixedSize(horizontal: false, vertical: true)
    }

    // MARK: Status text

    private func phaseText(_ status: HarborJobStatus?, isMissing: Bool) -> String {
        if isMissing { return "Gone from your Mac" }
        guard let status else { return "Checking…" }
        switch status.status {
        case .queued: return "Queued"
        case .running: return status.total > 0 ? "\(status.done) of \(status.total)" : "Working"
        case .done: return "Ready to collect"
        case .failed: return "Failed"
        case .cancelled: return "Cancelled"
        case .unknown: return "Unknown"
        }
    }

    private func phaseColor(_ status: HarborJobStatus?, isMissing: Bool) -> Color {
        if isMissing { return Theme.textTertiary }
        switch status?.status {
        case .done?: return Theme.success
        case .failed?: return Theme.danger
        case .running?: return Theme.accent
        default: return Theme.textSecondary
        }
    }

    // MARK: Actions

    private func reloadJobs() {
        jobs = NightShiftClient.jobs(for: slot)
    }

    private func loadHello() async {
        guard isPaired, let client = HarborClient.paired(slot: slot) else { return }
        hello = try? await client.hello()
    }

    /// Polls running jobs every few seconds while the sheet is open (the `.task` cancels it on dismissal).
    private func pollJobs() async {
        while !Task.isCancelled {
            await refreshStatuses()
            try? await Task.sleep(for: .seconds(6))
        }
    }

    private func refreshStatuses() async {
        guard isPaired else { return }
        for job in jobs {
            if Task.isCancelled { return }
            if let current = statuses[job.id], current.isFinished { continue }
            if missingJobs.contains(job.id) { continue }
            do {
                statuses[job.id] = try await NightShiftClient.status(jobID: job.id, slot: slot)
            } catch HarborError.notFound {
                missingJobs.insert(job.id)
            } catch {
                // Mac asleep or off Tailscale: keep the last known status.
            }
        }
    }

    private func submit() async {
        guard let store = app.store, !isSubmitting else { return }
        isSubmitting = true
        defer { isSubmitting = false }
        message = nil
        Haptics.tap()
        do {
            let record = try await NightShiftClient.submit(style: selectedStyle, intensity: intensity,
                                                           itemIDs: itemIDs, store: store)
            // The vault may have locked during the upload: then say nothing (the toast would sit over the lock
            // screen or the cover). The job is on record and shows the next time this screen opens.
            guard app.isShowing(store) else { return }
            reloadJobs()
            statuses[record.id] = HarborJobStatus(status: .queued, done: 0, total: record.itemCount, message: nil)
            Haptics.success()
            app.showToast("Your Mac has \(record.itemCount) \(record.itemCount == 1 ? "photo" : "photos") for tonight")
        } catch is CancellationError {
            return
        } catch {
            guard app.isShowing(store) else { return }
            Haptics.error()
            message = MirrorEngine.message(for: error)
        }
    }

    private func cancel(_ job: NightShiftJobRecord) async {
        do {
            try await NightShiftClient.cancel(jobID: job.id, slot: slot)
            statuses[job.id] = nil
            reloadJobs()
            Haptics.success()
        } catch {
            Haptics.error()
            message = MirrorEngine.message(for: error)
        }
    }

    private func collect() async {
        guard let store = app.store, isPaired, !isCollecting else { return }
        // The post-unlock import is already walking the same inbox; it brings these results in too.
        if InboxImporter.isRunning {
            app.showToast("Already bringing new items in")
            return
        }
        isCollecting = true
        defer { isCollecting = false }
        let count = await NightShiftClient.collectResults(store: store)
        guard app.isShowing(store) else { return }
        // Finished jobs whose results are in can go from the list.
        for job in jobs where statuses[job.id]?.status == .done {
            NightShiftClient.forget(job.id, slot: slot)
        }
        reloadJobs()
        if count > 0 {
            Haptics.success()
            app.showToast(count == 1 ? "1 restyle is in your vault" : "\(count) restyles are in your vault")
        } else if let message = InboxImporter.report(for: store).message {
            app.showToast(message)
        } else {
            app.showToast("Nothing new yet")
        }
    }

    private func swatchColor(_ hex: String) -> Color {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard digits.count == 6, let value = UInt64(digits, radix: 16) else { return Theme.surfaceRaised }
        return Color(red: Double((value >> 16) & 0xFF) / 255,
                     green: Double((value >> 8) & 0xFF) / 255,
                     blue: Double(value & 0xFF) / 255)
    }
}
