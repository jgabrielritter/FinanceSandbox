import SwiftUI
import FinanceDomain
import FinancePersistence
import FinanceStore

/// Settings for the open profile: saves and checkpoints, backups, ledger check, and leaving or deleting the profile.
struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @State private var confirmingDelete = false
    @State private var message: String?
    @State private var name = ""
    @State private var nameError: DomainError?
    @State private var nameSaved = false
    @State private var showingSetup = false

    var body: some View {
        let settings = model.settings
        List {
            Section("Profile") {
                TextField("Display name", text: $name)
                    .onChange(of: name) { nameError = nil; nameSaved = false }
                    .onSubmit(saveName)
                FieldError(error: nameError, field: "displayName")
                Button("Save name", action: saveName).disabled(name == model.document?.profile.displayName)
                if nameSaved { Text("Profile saved").font(.footnote).foregroundStyle(.secondary) }
                Picker("Experience with personal finance", selection: Binding(
                    get: { model.document?.profile.experienceLevel ?? .beginner },
                    set: { _ = model.updateProfile(experienceLevel: $0) })) {
                    Text("Beginner").tag(Profile.Experience.beginner)
                    Text("Intermediate").tag(Profile.Experience.intermediate)
                    Text("Advanced").tag(Profile.Experience.advanced)
                }
                LabeledContent("Focus", value: LearningCatalog.standard.focus(model.document?.profile.focus)?.label ?? "not chosen")
                Button("Run setup again") { showingSetup = true }
                LabeledContent("Saving", value: model.saveStatus.label)
                NavigationLink("Checkpoints") { CheckpointsView() }
                Button("Back to start screen") { model.quitToStart() }
            }
            Section("Learning") {
                Picker("Learning mode", selection: Binding(get: { settings.mode }, set: { mode in model.updateSettings { $0.mode = mode } })) {
                    Text("Guided").tag(FinancePersistence.Settings.Mode.guided)
                    Text("Independent").tag(FinancePersistence.Settings.Mode.independent)
                }
                Text(settings.mode == .guided ? "Show inline explanations next to balances, budgets and transactions." : "Hide inline explanations. They remain available in lessons.")
                    .font(.footnote).foregroundStyle(.secondary)
                Toggle(isOn: Binding(get: { settings.confirmTransactions }, set: { on in model.updateSettings { $0.confirmTransactions = on } })) {
                    VStack(alignment: .leading) {
                        Text("Review transactions before posting")
                        Text("Shows a summary step before money moves.").font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }
            Section {
                Picker("Theme", selection: Binding(get: { settings.theme }, set: { theme in model.updateSettings { $0.theme = theme } })) {
                    Text("Match system").tag(FinancePersistence.Settings.Theme.system)
                    Text("Light").tag(FinancePersistence.Settings.Theme.light)
                    Text("Dark").tag(FinancePersistence.Settings.Theme.dark)
                }
                Picker("Motion", selection: Binding(get: { settings.motion }, set: { motion in model.updateSettings { $0.motion = motion } })) {
                    Text("Match system").tag(FinancePersistence.Settings.Motion.system)
                    Text("Reduce motion").tag(FinancePersistence.Settings.Motion.reduce)
                    Text("Full motion").tag(FinancePersistence.Settings.Motion.full)
                }
                Picker("Text size", selection: Binding(get: { settings.textSize }, set: { size in model.updateSettings { $0.textSize = size } })) {
                    Text("Default").tag(FinancePersistence.Settings.TextSize.default)
                    Text("Large").tag(FinancePersistence.Settings.TextSize.large)
                    Text("Larger").tag(FinancePersistence.Settings.TextSize.larger)
                }
            } header: {
                Text("Display & accessibility")
            } footer: {
                Text("Saved with this profile. Larger text sizes set a minimum, so a larger system text size still applies. Full motion cannot turn animations back on if Reduce Motion is on for the whole device.")
            }
            BackupSection(scopeProfile: model.activeProfile?.id)
            Section("Ledger") {
                let report = Ledger.reconcile(model.ledger)
                LabeledContent("Integrity check", value: report.ok ? "Balanced" : "\(report.issues.count) issues")
                LabeledContent("Posted transactions", value: "\(report.postedTransactionCount)")
            }
            Section {
                Button("Delete this profile…", role: .destructive) { confirmingDelete = true }
            } footer: {
                Text("Deletion removes the profile’s files from this app. It is not a forensic erase of the device’s storage.")
            }
            if let message { Text(message).font(.footnote) }
        }
        .navigationTitle("Settings")
        .onAppear { if name.isEmpty { name = model.document?.profile.displayName ?? "" } }
        .sheet(isPresented: $showingSetup) { OnboardingView(rerun: true) }
        .confirmationDialog("Delete “\(model.activeProfile?.displayName ?? "")”?", isPresented: $confirmingDelete, titleVisibility: .visible) {
            Button("Delete profile and its checkpoints", role: .destructive) {
                if let id = model.activeProfile?.id, case .failure(let e) = model.deleteProfile(id) { message = e.description }
            }
        } message: {
            Text("This can’t be undone unless you have an exported backup.")
        }
    }

    private func saveName() {
        switch model.updateProfile(displayName: name) {
        case .success: nameSaved = true; name = model.document?.profile.displayName ?? name
        case .failure(let e): nameError = e
        }
    }
}

extension AppModel.SaveStatus {
    var label: String {
        switch self {
        case .idle: return "Not open"
        case .saving: return "Saving…"
        case .saved(let date): return "Saved \(date.formatted(date: .omitted, time: .shortened))"
        case .failed: return "Save failed"
        }
    }
}

/// A small save indicator for toolbars. "Saved" appears only after the database commit.
struct SaveStatusView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        switch model.saveStatus {
        case .idle: EmptyView()
        case .saving:
            Label("Saving…", systemImage: "arrow.triangle.2.circlepath").labelStyle(.titleAndIcon).font(.caption)
        case .saved:
            Label(model.saveStatus.label, systemImage: "checkmark.circle")
                .symbolRenderingMode(.hierarchical)
                .font(.caption).foregroundStyle(.secondary)
                .accessibilityLabel("All changes saved on this device")
        case .failed(let message):
            Label("Save failed", systemImage: "exclamationmark.triangle.fill")
                .font(.caption).foregroundStyle(.red)
                .help(message)
                .accessibilityLabel("Save failed: \(message)")
        }
    }
}
