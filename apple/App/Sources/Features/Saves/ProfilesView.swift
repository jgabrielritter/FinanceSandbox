import SwiftUI
import FinanceDomain
import FinanceStore

/// Load Game: every profile on this device, with its progress. Rename and delete live here too.
struct ProfilesView: View {
    @Environment(AppModel.self) private var model
    @State private var renaming: ProfileSlot?
    @State private var newName = ""
    @State private var deleting: ProfileSlot?
    @State private var error: String?

    var body: some View {
        List { Group {
            ForEach(model.slots) { slot in
                Button {
                    if case .failure(let e) = model.play(slot.id) { error = e.description }
                } label: {
                    ProfileRow(slot: slot).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .contextMenu {
                    Button("Rename…") { newName = slot.profile.displayName; renaming = slot }
                    Button("Delete…", role: .destructive) { deleting = slot }
                }
                .swipeActions {
                    Button("Delete", role: .destructive) { deleting = slot }
                    Button("Rename") { newName = slot.profile.displayName; renaming = slot }
                }
            }
            let damaged = model.damagedProfiles
            if !damaged.isEmpty {
                Section("Needs attention") {
                    ForEach(damaged) { item in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(item.problem).font(.footnote)
                            Button("Restore the copy from the last successful open") {
                                if case .failure(let e) = model.recover(item.id) { error = e.description }
                            }
                        }
                    }
                }
            }
        }.listRowBackground(Palette.surface) }
        .overlay {
            if model.slots.isEmpty { ContentUnavailableView("No saved games", systemImage: "tray", description: Text("Start a new game from the start screen.")) }
        }
        .themedList()
        .navigationTitle("Load Game")
        .alert("Rename profile", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })) {
            TextField("Name", text: $newName)
            Button("Save") {
                if let slot = renaming, case .failure(let e) = model.renameProfile(slot.id, to: newName) { error = e.description }
                renaming = nil
            }
            Button("Cancel", role: .cancel) { renaming = nil }
        }
        .confirmationDialog("Delete “\(deleting?.profile.displayName ?? "")”?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible) {
            Button("Delete profile and its checkpoints", role: .destructive) {
                if let slot = deleting, case .failure(let e) = model.deleteProfile(slot.id) { error = e.description }
                deleting = nil
            }
        } message: {
            Text("Its simulation, checkpoints and recovery copy are removed from this device. Other profiles are not affected. This can’t be undone without an exported backup.")
        }
        .alert("Something went wrong", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("OK", role: .cancel) {}
        } message: { Text(error ?? "") }
    }
}

struct ProfileRow: View {
    let slot: ProfileSlot

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(slot.profile.displayName).font(.headline)
            if let s = slot.summary {
                Text("Net worth \(MoneyFormat.string(s.netWorth)) · simulated date \(s.simulationDate.formatted())")
                    .font(.subheadline)
                Text("\(s.lessonsCompleted) lessons completed · \(slot.checkpointCount) checkpoints")
                    .font(.caption).foregroundStyle(Palette.textSecondary)
            }
            Text("Last played \(slot.profile.lastPlayedAt.formatted(date: .abbreviated, time: .shortened))")
                .font(.caption).foregroundStyle(Palette.textSecondary)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}
