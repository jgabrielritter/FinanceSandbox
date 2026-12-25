import SwiftUI
import FinanceDomain
import FinanceStore

/// Named checkpoints of the open profile: create, rename, restore and delete.
struct CheckpointsView: View {
    @Environment(AppModel.self) private var model
    @State private var checkpoints: [Checkpoint] = []
    @State private var creating = false
    @State private var name = ""
    @State private var renaming: Checkpoint?
    @State private var restoring: Checkpoint?
    @State private var keepCurrent = true
    @State private var deleting: Checkpoint?
    @State private var message: String?

    var body: some View {
        List { Group {
            Section {
                Button("Save a checkpoint…") { name = defaultName(); creating = true }
                    .accessibilityIdentifier("checkpoints.create")
            } footer: {
                Text("A checkpoint is a named copy of this profile you can go back to. Your progress already saves automatically after every change.")
            }
            Section("Checkpoints") {
                ForEach(checkpoints) { c in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(c.name).font(.headline)
                        Text("Saved \(c.createdAt.formatted(date: .abbreviated, time: .shortened)) · \(model.activeProfile?.displayName ?? "")")
                            .font(.caption).foregroundStyle(Palette.textSecondary)
                        if let s = c.summary {
                            Text("Net worth \(MoneyFormat.string(s.netWorth)) on \(s.simulationDate.formatted()) · \(s.lessonsCompleted) lessons completed")
                                .font(.caption)
                        }
                    }
                    .accessibilityElement(children: .combine)
                    .contextMenu {
                        Button("Restore…") { keepCurrent = true; restoring = c }
                        Button("Rename…") { name = c.name; renaming = c }
                        Button("Delete…", role: .destructive) { deleting = c }
                    }
                    .swipeActions {
                        Button("Delete", role: .destructive) { deleting = c }
                        Button("Restore") { keepCurrent = true; restoring = c }.tint(Palette.accent)
                    }
                }
                if checkpoints.isEmpty { Text("No checkpoints yet.").foregroundStyle(Palette.textSecondary) }
            }
            if let message { Text(message).font(.footnote) }
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle("Checkpoints")
        .onAppear(perform: reload)
        .alert("Save a checkpoint", isPresented: $creating) {
            TextField("Name", text: $name)
            Button("Save") {
                switch model.createCheckpoint(name: name) {
                case .success(let c): message = "Saved “\(c.name)”."
                case .failure(let e): message = e.description
                }
                reload()
            }
            Button("Cancel", role: .cancel) {}
        }
        .alert("Rename checkpoint", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })) {
            TextField("Name", text: $name)
            Button("Save") {
                if let c = renaming, case .failure(let e) = model.renameCheckpoint(c, to: name) { message = e.description }
                renaming = nil
                reload()
            }
            Button("Cancel", role: .cancel) { renaming = nil }
        }
        .sheet(item: $restoring) { c in
            NavigationStack {
                Form { Group {
                    Section {
                        Text("Restoring puts this profile back to how it was at “\(c.name)”. Transactions, lessons and progress after that point will no longer be in the profile.")
                        Toggle("Keep my current progress as a checkpoint first", isOn: $keepCurrent)
                    }
                }.listRowBackground(Palette.surface) }.themedList()
                .navigationTitle("Restore checkpoint?")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { restoring = nil } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Restore") {
                            let keepName = keepCurrent ? "Before restoring “\(c.name)”" : nil
                            if case .failure(let e) = model.restore(c, keepCurrentAs: keepName) { message = "Nothing was changed: \(e.description)" } else { message = model.notice }
                            restoring = nil
                            reload()
                        }
                    }
                }
            }
        }
        .confirmationDialog("Delete “\(deleting?.name ?? "")”?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible) {
            Button("Delete checkpoint", role: .destructive) {
                if let c = deleting, case .failure(let e) = model.deleteCheckpoint(c) { message = e.description }
                deleting = nil
                reload()
            }
        } message: { Text("The profile itself is not changed.") }
    }

    private func reload() { checkpoints = model.checkpoints() }

    private func defaultName() -> String { "Checkpoint, \(model.today.formatted())" }
}
