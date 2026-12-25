import SwiftUI

/// Settings hook: one section with "Disguise" and "Panic" rows, in every vault. From the decoy the switches are only
/// on loan (`DeviceSwitchLoan`): the owner's choices come back when the real vault opens.
struct DisguiseSettingsSection: View {
    let store: VaultStore

    @Environment(AppModel.self) private var app
    // The stored switches, so these rows follow a change made on the next screen.
    @AppStorage(DisguiseSettings.calculatorCoverKey) private var storedCover = false
    @AppStorage(PanicSettings.faceDownKey) private var storedFaceDown = false
    @AppStorage(PanicSettings.shakeKey) private var storedShake = false

    private var switches: DeviceSwitches {
        let controls = VaultControls(lock: app.lock, store: store)
        var switches = controls.deviceSwitches
        if controls.isPrimary {
            switches.calculatorCover = storedCover
            switches.faceDown = storedFaceDown
            switches.shake = storedShake
        }
        return switches
    }

    var body: some View {
        Section {
            NavigationLink {
                DisguiseSettingsView(store: store)
            } label: {
                LabeledContent {
                    Text(switches.calculatorCover ? "Calculator" : "Off")
                        .foregroundStyle(Theme.textSecondary)
                } label: {
                    SettingsLabel("Disguise", symbol: "theatermask.and.paintbrush")
                }
            }
            .accessibilityIdentifier(AXID.settingsDisguise)

            NavigationLink {
                PanicSettingsView(store: store)
            } label: {
                LabeledContent {
                    Text(switches.faceDown || switches.shake ? "On" : "Off")
                        .foregroundStyle(Theme.textSecondary)
                } label: {
                    SettingsLabel("Panic", symbol: "hand.raised")
                }
            }
            .accessibilityIdentifier(AXID.settingsPanic)
        } header: {
            Eyebrow("Disguise")
        } footer: {
            Text("Make Sanctum look like something else, and get out of it fast.")
        }
        .listRowBackground(Theme.surface)
    }
}

/// Calculator cover and home-screen icon.
struct DisguiseSettingsView: View {
    let store: VaultStore

    @Environment(AppModel.self) private var app
    @State private var isCoverEnabled = false
    @State private var showsHowTo = false

    var body: some View {
        List {
            Section {
                Toggle(isOn: Binding(get: { isCoverEnabled }, set: { setCover($0) })) {
                    SettingsLabel("Calculator cover", symbol: "plusminus.circle")
                }
                .accessibilityIdentifier("disguise.coverToggle")

                Button {
                    showsHowTo = true
                } label: {
                    SettingsLabel("How to get in", symbol: "questionmark.circle")
                }
            } header: {
                Eyebrow("Lock screen")
            } footer: {
                Text("When Sanctum is locked it opens as a working calculator. Type your PIN and press = to unlock. Hold the number display for two seconds to see the normal lock screen and use Face ID. A wrong PIN only shows the number, but it still counts as a wrong attempt and can take a break-in photo.")
            }
            .listRowBackground(Theme.surface)

            Section {
                AppIconPicker()
            } header: {
                Eyebrow("Home Screen icon")
            } footer: {
                Text("iOS shows a short confirmation each time the icon changes. The name under the icon still reads \u{201C}Sanctum\u{201D}: iOS doesn't let an app rename itself. To hide the name too, put the icon in a folder or move it to the App Library.")
            }
            .listRowBackground(Theme.surface)

            Section {
                NavigationLink {
                    PanicSettingsView(store: store)
                } label: {
                    SettingsLabel("Panic: face down or shake", symbol: "hand.raised")
                }
            } footer: {
                Text("Lock Sanctum, or swap to a decoy vault, without touching the screen.")
            }
            .listRowBackground(Theme.surface)
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .sanctumBackground()
        .onAppear { isCoverEnabled = controls.deviceSwitches.calculatorCover }
        .navigationTitle("Disguise")
        .navigationBarTitleDisplayMode(.inline)
        .alert("Getting in", isPresented: $showsHowTo) {
            Button("Got it", role: .cancel) {}
        } message: {
            Text("Type your PIN on the calculator, then press =.\n\nOr hold the number display for two seconds to bring up the usual lock screen with Face ID.\n\nOnly a plain run of 4 to 12 digits followed by = is tried. Sums with + − × ÷, decimals and percentages never count as attempts.")
        }
    }

    private var controls: VaultControls { VaultControls(lock: app.lock, store: store) }

    private func setCover(_ isOn: Bool) {
        isCoverEnabled = isOn
        controls.changeDeviceSwitches { $0.calculatorCover = isOn }
        Haptics.tap()
        if isOn { showsHowTo = true }
    }
}
