import SwiftUI
import FinanceDomain
import FinanceStore

/// The game's start screen. Continue and Load Game appear only when this device has a saved profile.
struct StartView: View {
    @Environment(AppModel.self) private var model
    @State private var showingNewGame = false
    @State private var showingLoad = false
    @State private var showingSettings = false
    @State private var error: String?
    @ScaledMetric(relativeTo: .largeTitle) private var logoSize: CGFloat = 64

    var body: some View {
        NavigationStack {
            VStack(spacing: 24) {
                Spacer()
                VStack(spacing: 8) {
                    Image(systemName: "chart.line.uptrend.xyaxis.circle.fill")
                        .font(.system(size: logoSize))
                        .foregroundStyle(Palette.accent)
                        .accessibilityHidden(true)
                    Text("Finance Sandbox").font(.largeTitle.bold())
                    Text("Practice money decisions with fictional money. Everything is saved on this device.")
                        .font(.callout)
                        .foregroundStyle(Palette.textSecondary)
                        .multilineTextAlignment(.center)
                }
                if let notice = model.notice {
                    Text(notice).font(.footnote).padding().background(.thinMaterial, in: RoundedRectangle(cornerRadius: 12))
                }
                VStack(spacing: 12) {
                    if let last = model.lastActiveSlot {
                        Button {
                            if case .failure(let e) = model.continueLast() { error = e.description }
                        } label: {
                            VStack(spacing: 2) {
                                Text("Continue").font(.headline)
                                Text(last.profile.displayName + (last.summary.map { " · \($0.simulationDate.formatted())" } ?? ""))
                                    .font(.caption)
                            }
                            .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(PrimaryButtonStyle())
                        .accessibilityIdentifier("start.continue")
                    }
                    if model.lastActiveSlot == nil {
                        newGameButton.buttonStyle(PrimaryButtonStyle())
                    } else {
                        newGameButton.buttonStyle(SecondaryButtonStyle())
                    }
                    if !model.slots.isEmpty {
                        Button { showingLoad = true } label: { Text("Load Game").frame(maxWidth: .infinity) }
                            .buttonStyle(SecondaryButtonStyle())
                            .accessibilityIdentifier("start.loadGame")
                    }
                    Button { showingSettings = true } label: { Text("Settings").frame(maxWidth: .infinity) }
                        .buttonStyle(SecondaryButtonStyle())
                        .accessibilityIdentifier("start.settings")
                }
                .controlSize(.large)
                .frame(maxWidth: 360)
                Spacer()
            }
            .padding()
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Palette.background.ignoresSafeArea())
            .sheet(isPresented: $showingNewGame) { NewGameView() }
            .navigationDestination(isPresented: $showingLoad) { ProfilesView() }
            .navigationDestination(isPresented: $showingSettings) { StartSettingsView() }
            .alert("Couldn’t open that save", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
                Button("OK", role: .cancel) {}
            } message: { Text(error ?? "") }
        }
    }
}

extension StartView {
    fileprivate var newGameButton: some View {
        Button { showingNewGame = true } label: { Text("New Game").frame(maxWidth: .infinity) }
            .accessibilityIdentifier("start.newGame")
    }
}

/// New Game: names the profile, then starts the same fictional starting circumstances as the web app.
struct NewGameView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var name = "My Financial Journey"
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form { Group {
                Section {
                    TextField("Profile name", text: $name)
                        .accessibilityIdentifier("newGame.name")
                } footer: {
                    Text("You start with the standard fictional profile: a paycheck, a checking and savings account, a credit card, a student loan and bills. Nothing here is real money, and nothing leaves this device.")
                }
                if let error { Text(error).foregroundStyle(Palette.negative) }
            }.listRowBackground(Palette.surface) }.themedList()
            .navigationTitle("New Game")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Start") {
                        switch model.newGame(name: name) {
                        case .success: dismiss()
                        case .failure(let e): error = e.description
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                    .accessibilityIdentifier("newGame.start")
                }
            }
        }
    }
}

/// Settings reachable before a profile is open: backups for every profile, and deleting all data.
struct StartSettingsView: View {
    @Environment(AppModel.self) private var model
    @State private var confirmingDeleteAll = false
    @State private var message: String?
    @State private var backup = BackupFlow()

    var body: some View {
        List { Group {
            AppearanceSettingsSection(profileTheme: nil)
            BackupSection(scopeProfile: nil, flow: backup)
            Section {
                Button("Delete all data on this device…", role: .destructive) { confirmingDeleteAll = true }
            } footer: {
                Text("Removes every profile, checkpoint and recovery copy from this app. Backup files you exported are not touched. The files are deleted through the system; this is not a forensic erase.")
            }
            if let message { Text(message).font(.footnote) }
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle("Settings")
        .backupPresentations(backup)
        .confirmationDialog("Delete every profile on this device?", isPresented: $confirmingDeleteAll, titleVisibility: .visible) {
            Button("Delete all data", role: .destructive) {
                if case .failure(let e) = model.deleteAllData() { message = e.description } else { message = "All local data was deleted." }
            }
        } message: {
            Text("This can’t be undone unless you have an exported backup.")
        }
    }
}
