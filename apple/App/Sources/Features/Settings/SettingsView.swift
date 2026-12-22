import SwiftUI
import UniformTypeIdentifiers
import FinanceDomain
import FinancePersistence

/// Data export and import (Files app and share sheet), the kept backup, and what is native so far.
struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @State private var exporting = false
    @State private var importing = false
    @State private var exportDocument: ExportDocument?
    @State private var message: String?

    var body: some View {
        List {
            Section("Data") {
                Button("Export simulation…") {
                    if let data = try? model.exportFile() {
                        exportDocument = ExportDocument(data: data)
                        exporting = true
                    }
                }
                Button("Import a Finance Sandbox export…") { importing = true }
                if let backup = model.backup() {
                    LabeledContent("Kept copy", value: "\(backup.reason.rawValue), \(backup.savedAt.prefix(10))")
                    ShareLink(item: backup.content, preview: SharePreview("Finance Sandbox backup")) { Label("Share the kept copy", systemImage: "square.and.arrow.up") }
                }
                if let message { Text(message).font(.footnote) }
            }
            Section("Ledger") {
                let report = Ledger.reconcile(model.ledger)
                LabeledContent("Integrity check", value: report.ok ? "Balanced" : "\(report.issues.count) issues")
                LabeledContent("Posted transactions", value: "\(report.postedTransactionCount)")
            }
            Section {
                Text("This native app runs banking, cards, loans, budgeting and the simulation clock. Lessons, exercises, investing and account sync are still in the current Finance Sandbox app; your progress in them is kept in your saved data and is not changed here.")
                    .font(.footnote)
            } header: {
                Text("Native migration")
            }
        }
        .navigationTitle("Settings")
        .fileExporter(isPresented: $exporting, document: exportDocument, contentType: .json, defaultFilename: "finance-sandbox-export.json") { result in
            if case .failure(let error) = result { message = "Export failed: \(error.localizedDescription)" }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
            guard case .success(let url) = result else { return }
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url) else { message = "That file could not be read."; return }
            switch model.importFile(data) {
            case .success: message = "Imported. Your previous simulation is kept as the backup copy."
            case .failure(let error): message = error.description
            }
        }
    }
}

struct ExportDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    var data: Data

    init(data: Data) { self.data = data }
    init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}
