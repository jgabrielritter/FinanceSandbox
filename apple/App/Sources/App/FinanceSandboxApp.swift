import SwiftUI

@main
struct FinanceSandboxApp: App {
    @State private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .task { if model.phase == .loading { model.load() } }
        }
        #if os(macOS)
        .defaultSize(width: 1100, height: 760)
        .commands { AppCommands() }
        #endif
    }
}

#if os(macOS)
/// Mac menu commands. Sections are reached with ⌘1–⌘4 from the sidebar's own shortcuts.
struct AppCommands: Commands {
    var body: some Commands {
        CommandGroup(after: .newItem) {
            Button("New Transaction…") { NotificationCenter.default.post(name: .newTransaction, object: nil) }
                .keyboardShortcut("n", modifiers: [.command, .shift])
        }
    }
}
#endif

extension Notification.Name {
    static let newTransaction = Notification.Name("FinanceSandbox.newTransaction")
}
