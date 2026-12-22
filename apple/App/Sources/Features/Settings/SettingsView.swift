import SwiftUI
import FinanceDomain
import FinanceStore

/// Settings for the open profile: saves and checkpoints, backups, ledger check, and leaving or deleting the profile.
struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @State private var confirmingDelete = false
    @State private var message: String?

    var body: some View {
        List {
            Section("Profile") {
                LabeledContent("Name", value: model.activeProfile?.displayName ?? "")
                LabeledContent("Saving", value: model.saveStatus.label)
                NavigationLink("Checkpoints") { CheckpointsView() }
                Button("Back to start screen") { model.quitToStart() }
            }
            BackupSection(scopeProfile: model.activeProfile?.id)
            Section("Ledger") {
                let report = Ledger.reconcile(model.ledger)
                LabeledContent("Integrity check", value: report.ok ? "Balanced" : "\(report.issues.count) issues")
                LabeledContent("Posted transactions", value: "\(report.postedTransactionCount)")
            }
            Section {
                Text("This native app runs banking, cards, loans, budgeting, investing and the simulation clock. Lessons and exercises are still in the current Finance Sandbox app; your progress in them is kept in your save and is not changed here.")
                    .font(.footnote)
            } header: {
                Text("Native migration")
            }
            Section {
                Button("Delete this profile…", role: .destructive) { confirmingDelete = true }
            } footer: {
                Text("Deletion removes the profile’s files from this app. It is not a forensic erase of the device’s storage.")
            }
            if let message { Text(message).font(.footnote) }
        }
        .navigationTitle("Settings")
        .confirmationDialog("Delete “\(model.activeProfile?.displayName ?? "")”?", isPresented: $confirmingDelete, titleVisibility: .visible) {
            Button("Delete profile and its checkpoints", role: .destructive) {
                if let id = model.activeProfile?.id, case .failure(let e) = model.deleteProfile(id) { message = e.description }
            }
        } message: {
            Text("This can’t be undone unless you have an exported backup.")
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
