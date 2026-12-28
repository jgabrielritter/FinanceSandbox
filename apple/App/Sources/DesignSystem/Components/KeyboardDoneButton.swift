import SwiftUI
#if os(iOS)
import UIKit
#endif

/// A Done button above the keyboard, and drag-to-dismiss on the form.
///
/// Number fields use the decimal pad, which has no return key, so without this there is no way to
/// put the keyboard away and reach what it covers. Apply it **once per screen** (on the content inside
/// the screen's `NavigationStack`, next to `.navigationTitle`): SwiftUI shows one button for every
/// keyboard toolbar declared in the focused field's hierarchy.
struct KeyboardDoneButton: ViewModifier {
    func body(content: Content) -> some View {
        #if os(iOS)
        content
            .scrollDismissesKeyboard(.interactively)
            .toolbar {
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("Done") {
                        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                    }
                    .fontWeight(.semibold)
                    .accessibilityHint("Hides the keyboard")
                    .accessibilityIdentifier("keyboard.done")
                }
            }
        #else
        content
        #endif
    }
}

extension View {
    /// See `KeyboardDoneButton`. Once per screen.
    func keyboardDoneButton() -> some View { modifier(KeyboardDoneButton()) }
}
