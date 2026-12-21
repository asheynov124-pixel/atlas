import SwiftUI
import UIKit
import Vision
import VisionKit

/// Pair with Harbor: scan the QR that `harbor pair` prints, or paste its `sanctum-harbor://` line.
/// Verifies the Mac answers `/v1/hello` with the token before saving anything.
struct HarborPairingPanel: View {
    /// The vault this pairing is saved for. Each vault keeps its own Mac (`HarborSettings`).
    let slot: VaultSlot
    var onPaired: (HarborPairing, HarborHello) -> Void

    @State private var linkText = ""
    @State private var isScanning = false
    @State private var isVerifying = false
    @State private var message: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Eyebrow("Pair your Mac")
            Text("On your Mac, run “harbor pair” in Terminal. Scan the code it shows, or paste the line that starts with sanctum-harbor://. Both devices need Tailscale switched on.")
                .font(SanctumFont.body(15))
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)

            if HarborQRScanner.isAvailable {
                Button {
                    Haptics.tap()
                    message = nil
                    isScanning = true
                } label: {
                    Label("Scan the code", systemImage: "qrcode.viewfinder")
                }
                .buttonStyle(SanctumButtonStyle(kind: .primary))
                .disabled(isVerifying)
                .accessibilityIdentifier("harbor.pair.scan")
            }

            TextField("", text: $linkText,
                      prompt: Text("sanctum-harbor://pair?…").foregroundStyle(Theme.textTertiary),
                      axis: .vertical)
                .font(SanctumFont.mono(14))
                .foregroundStyle(Theme.textPrimary)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .lineLimit(1 ... 4)
                .padding(14)
                .background(Theme.surfaceRaised, in: RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: Theme.cornerSmall, style: .continuous)
                        .strokeBorder(Theme.hairline, lineWidth: 1)
                )
                .accessibilityLabel(Text("Pairing link"))
                .accessibilityIdentifier("harbor.pair.link")

            HStack(spacing: 12) {
                Button {
                    if let pasted = UIPasteboard.general.string {
                        linkText = pasted
                        Haptics.tap()
                    }
                } label: {
                    Label("Paste", systemImage: "doc.on.clipboard")
                }
                .buttonStyle(SanctumButtonStyle(kind: .secondary))
                .disabled(isVerifying)

                Button {
                    Task { await pair(linkText) }
                } label: {
                    if isVerifying {
                        ProgressView().tint(Theme.textPrimary)
                    } else {
                        Text("Pair")
                    }
                }
                .buttonStyle(SanctumButtonStyle(kind: .secondary))
                .disabled(isVerifying || linkText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                .accessibilityIdentifier("harbor.pair.confirm")
            }

            if let message {
                Text(message)
                    .font(SanctumFont.body(14))
                    .foregroundStyle(Theme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(18)
        .sanctumCard()
        .sheet(isPresented: $isScanning) {
            NavigationStack {
                HarborQRScanner { code in
                    isScanning = false
                    linkText = code
                    Task { await pair(code) }
                }
                .ignoresSafeArea()
                .navigationTitle("Scan Harbor's code")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { isScanning = false }
                    }
                }
            }
        }
    }

    private func pair(_ text: String) async {
        guard !isVerifying else { return }
        guard let pairing = HarborPairing.parse(text) else {
            Haptics.error()
            message = HarborError.invalidLink.errorDescription
            return
        }
        isVerifying = true
        defer { isVerifying = false }
        message = nil
        do {
            let client = try HarborClient(pairing: pairing)
            let hello = try await client.hello()
            try HarborSettings.save(pairing, displayName: hello.name, slot: slot)
            linkText = ""
            Haptics.success()
            onPaired(pairing, hello)
        } catch is CancellationError {
            return
        } catch {
            Haptics.error()
            message = MirrorEngine.message(for: error)
        }
    }
}

/// VisionKit QR scanner. Check `isAvailable` first (needs a supported device and camera permission).
struct HarborQRScanner: UIViewControllerRepresentable {
    var onCode: (String) -> Void

    static var isAvailable: Bool {
        DataScannerViewController.isSupported && DataScannerViewController.isAvailable
    }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(
            recognizedDataTypes: [.barcode(symbologies: [.qr])],
            qualityLevel: .balanced,
            recognizesMultipleItems: false,
            isHighFrameRateTrackingEnabled: false,
            isPinchToZoomEnabled: true,
            isGuidanceEnabled: true,
            isHighlightingEnabled: true
        )
        scanner.delegate = context.coordinator
        return scanner
    }

    func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
        context.coordinator.onCode = onCode
        if !scanner.isScanning, !context.coordinator.hasDelivered {
            try? scanner.startScanning()
        }
    }

    static func dismantleUIViewController(_ scanner: DataScannerViewController, coordinator: Coordinator) {
        scanner.stopScanning()
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(onCode: onCode)
    }

    @MainActor
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        var onCode: (String) -> Void
        private(set) var hasDelivered = false

        init(onCode: @escaping (String) -> Void) {
            self.onCode = onCode
        }

        func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem],
                         allItems: [RecognizedItem]) {
            guard !hasDelivered else { return }
            for item in addedItems {
                guard case .barcode(let barcode) = item,
                      let payload = barcode.payloadStringValue,
                      HarborPairing.parse(payload) != nil else { continue }
                hasDelivered = true
                dataScanner.stopScanning()
                Haptics.success()
                onCode(payload)
                return
            }
        }
    }
}
