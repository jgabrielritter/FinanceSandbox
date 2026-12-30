import SwiftUI
import UniformTypeIdentifiers
import FinanceDomain
import FinanceStore

extension UTType {
    /// Finance Sandbox backup files (.fsbackup). Declared in project.yml.
    static let financeSandboxBackup = UTType(filenameExtension: Backup.fileExtension, conformingTo: .data) ?? .data
}

/// UI tests pass `--ui-testing-backup-folder <name>` so a backup is written to, and read back from, a
/// scratch folder in the temporary directory instead of going through the system Files picker, which
/// runs outside the app and can't be driven reliably by a UI test. Everything else on the export and
/// restore screens runs as normal. Debug builds only: a Release build always uses the Files picker.
enum BackupTestFolder {
    static var url: URL? {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        guard let i = args.firstIndex(of: "--ui-testing-backup-folder"), i + 1 < args.count else { return nil }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("ui-backups-\(args[i + 1])", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
        #else
        return nil
        #endif
    }

    static var file: URL? { url?.appendingPathComponent("backup.\(Backup.fileExtension)") }
}

/// What the backup buttons asked to show. The buttons live in a List row, but the sheets and the
/// Files picker are attached outside the List (`backupPresentations`): presentation modifiers on
/// content inside a lazy List don't present reliably on iOS 26 (the export sheet never opened).
@MainActor
@Observable
final class BackupFlow {
    var exportScope: AppModel.ExportScope?
    var importing = false
    var importRequest: ImportRequest?
}

/// Export and import of backup files through the system share and Files interfaces. Nothing is uploaded.
/// The screen that shows this section also applies `.backupPresentations(flow)` to its List.
struct BackupSection: View {
    @Environment(AppModel.self) private var model
    /// The open profile, or nil before one is open (only "everything" can be exported then).
    let scopeProfile: UUID?
    let flow: BackupFlow

    var body: some View {
        Section {
            if let id = scopeProfile {
                Button("Back up this profile…") { flow.exportScope = .profile(id, includeCheckpoints: true) }
            }
            if !model.slots.isEmpty {
                Button("Back up all profiles…") { flow.exportScope = .everything }
            }
            Button("Restore from a backup file…") {
                if let file = BackupTestFolder.file, let data = try? Data(contentsOf: file) { flow.importRequest = ImportRequest(data: data) } else { flow.importing = true }
            }
        } header: {
            Text("Backups")
        } footer: {
            Text("A backup is a file you keep, for example in Files or iCloud Drive. Finance Sandbox never uploads it. With a password, the file is encrypted with AES-256-GCM; without one, anyone with the file can read it.")
        }
    }
}

private struct BackupPresentations: ViewModifier {
    @Bindable var flow: BackupFlow

    func body(content: Content) -> some View {
        content
            .sheet(item: Binding(get: { flow.exportScope.map(ExportRequest.init) }, set: { flow.exportScope = $0?.scope })) { request in
                ExportBackupView(scope: request.scope)
            }
            .fileImporter(isPresented: $flow.importing, allowedContentTypes: [.financeSandboxBackup, .json, .data]) { result in
                guard case .success(let url) = result else { return }
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                if let data = try? Data(contentsOf: url) { flow.importRequest = ImportRequest(data: data) }
            }
            .sheet(item: $flow.importRequest) { request in
                ImportBackupView(data: request.data)
            }
    }
}

extension View {
    /// The export sheet, Files picker and restore sheet for a `BackupSection`, attached outside the List.
    func backupPresentations(_ flow: BackupFlow) -> some View { modifier(BackupPresentations(flow: flow)) }
}

private struct ExportRequest: Identifiable {
    let scope: AppModel.ExportScope
    var id: String { String(describing: scope) }
}

struct ImportRequest: Identifiable {
    let data: Data
    let id = UUID()
}

struct ExportBackupView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let scope: AppModel.ExportScope
    @State private var usePassword = true
    @State private var password = ""
    @State private var confirmation = ""
    @State private var working = false
    @State private var file: BackupFile?
    @State private var exporting = false
    @State private var message: String?

    private var passwordProblem: String? {
        guard usePassword else { return nil }
        if password.count < 8 { return "Use at least 8 characters." }
        if password != confirmation { return "The passwords don’t match." }
        return nil
    }

    var body: some View {
        NavigationStack {
            Form { Group {
                Section {
                    Toggle("Protect with a password", isOn: $usePassword)
                    if usePassword {
                        SecureField("Password", text: $password)
                        SecureField("Confirm password", text: $confirmation)
                        if let passwordProblem, !password.isEmpty { Label(passwordProblem, systemImage: "exclamationmark.circle").font(.footnote).foregroundStyle(Palette.negative) }
                    }
                } footer: {
                    Text(usePassword
                         ? "The password can’t be recovered. Without it, this backup can’t be opened."
                         : "This backup will not be encrypted. It contains only fictional practice data, but anyone with the file can open it.")
                }
                if let message { Text(message).font(.footnote) }
            }.listRowBackground(Palette.surface) }.themedList()
            .navigationTitle("Back up")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    if working { ProgressView() } else {
                        Button("Create file") { Task { await create() } }.disabled(passwordProblem != nil)
                    }
                }
            }
            .fileExporter(isPresented: $exporting, document: file, contentType: .financeSandboxBackup, defaultFilename: "Finance Sandbox backup.\(Backup.fileExtension)") { result in
                switch result {
                case .success: dismiss()
                case .failure(let error): message = "The file was not saved: \(error.localizedDescription)"
                }
            }
        }
    }

    private func create() async {
        working = true
        defer { working = false }
        do {
            let data = try await model.exportBackup(scope, password: usePassword ? password : nil)
            if let testFile = BackupTestFolder.file {
                try data.write(to: testFile, options: .atomic)
                dismiss()
                return
            }
            file = BackupFile(data: data)
            exporting = true
        } catch {
            message = Self.text(for: error)
        }
    }
}

/// Reads a backup, shows what is in it, and lets the learner choose how each profile comes back.
/// Nothing on the device is replaced without an explicit choice.
struct ImportBackupView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let data: Data
    @State private var password = ""
    @State private var result: Backup.ReadResult?
    @State private var choices: [UUID: Choice] = [:]
    @State private var keepCurrent = true
    @State private var working = false
    @State private var message: String?

    enum Choice: Hashable { case skip, asNew, replace }

    var body: some View {
        NavigationStack {
            Form { Group {
                if let result {
                    Section {
                        LabeledContent("Encrypted", value: result.encrypted ? "Yes" : "No")
                        if let created = result.createdAt { LabeledContent("Created", value: created.formatted(date: .abbreviated, time: .shortened)) }
                        if result.legacyExport { Text("This is an export from the earlier version of Finance Sandbox.").font(.footnote) }
                    }
                    ForEach(result.profiles) { entry in
                        Section(entry.profile.displayName) {
                            let summary = SaveSummary.of(entry.document)
                            Text("Net worth \(MoneyFormat.string(summary.netWorth)) on \(summary.simulationDate.formatted()) · \(entry.checkpoints.count) checkpoints")
                                .font(.caption)
                            Picker("Restore as", selection: binding(for: entry)) {
                                Text("A new profile").tag(Choice.asNew)
                                if model.profileExists(entry.id) { Text("Replace the existing profile").tag(Choice.replace) }
                                Text("Don’t restore").tag(Choice.skip)
                            }
                        }
                    }
                    if choices.values.contains(.replace) {
                        Section {
                            Toggle("Keep the replaced profile’s current progress as a checkpoint", isOn: $keepCurrent)
                        }
                    }
                } else if Backup.needsPassword(data) {
                    Section {
                        SecureField("Backup password", text: $password)
                    } footer: { Text("This backup is encrypted.") }
                }
                if let message { Text(message).font(.footnote) }
            }.listRowBackground(Palette.surface) }.themedList()
            .navigationTitle("Restore backup")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    if working { ProgressView() } else if result == nil {
                        Button("Open") { Task { await open() } }
                    } else {
                        Button("Restore") { restore() }.disabled(choices.values.allSatisfy { $0 == .skip })
                    }
                }
            }
            .task { if !Backup.needsPassword(data) { await open() } }
        }
    }

    private func binding(for entry: Backup.ProfileEntry) -> Binding<Choice> {
        Binding(get: { choices[entry.id] ?? .asNew }, set: { choices[entry.id] = $0 })
    }

    private func open() async {
        working = true
        defer { working = false }
        do {
            let read = try await model.readBackup(data, password: password.isEmpty ? nil : password)
            result = read
            choices = Dictionary(uniqueKeysWithValues: read.profiles.map { ($0.id, Choice.asNew) })
            message = nil
        } catch {
            message = Self.text(for: error)
        }
    }

    private func restore() {
        guard let result else { return }
        var restored: [String] = []
        for entry in result.profiles {
            let mode: ProfileLibrary.RestoreMode
            switch choices[entry.id] ?? .asNew {
            case .skip: continue
            case .asNew: mode = .asNewProfile(name: entry.profile.displayName)
            case .replace: mode = .replace(entry.id, keepCurrentAs: keepCurrent ? "Before restoring a backup" : nil)
            }
            switch model.restoreBackup(entry, mode: mode) {
            case .success(let slot): restored.append(slot.profile.displayName)
            case .failure(let e):
                message = "“\(entry.profile.displayName)” was not restored: \(e.description)" + (restored.isEmpty ? "" : " Already restored: \(restored.joined(separator: ", ")).")
                return
            }
        }
        model.notice = "Restored \(restored.joined(separator: ", "))."
        dismiss()
    }
}

struct BackupFile: FileDocument {
    static var readableContentTypes: [UTType] { [.financeSandboxBackup] }
    var data: Data

    init(data: Data) { self.data = data }
    init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}

extension View {
    /// Our own errors carry learner-facing text; anything else falls back to the system description.
    static func text(for error: Error) -> String {
        if let e = error as? Backup.BackupError { return e.description }
        if let e = error as? StoreError { return e.description }
        return error.localizedDescription
    }
}
