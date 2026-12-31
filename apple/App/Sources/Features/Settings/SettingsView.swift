import SwiftUI
import FinanceDomain
import FinancePersistence
import FinanceStore
import FinancePresentation

/// Profile: the open profile, appearance, display, accessibility, learning, data and storage, and
/// about. Preferences that belong to the profile (theme, motion, text size, learning mode, review
/// before posting) are saved in it as before; appearance and display preferences that belong to
/// the device (Market Adaptive, accent, hide balances, chart defaults, swipe to confirm, haptics)
/// are saved on this device. Nothing is sent anywhere.
struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @State private var confirmingDelete = false
    @State private var message: String?
    @State private var name = ""
    @State private var nameError: DomainError?
    @State private var nameSaved = false
    @State private var showingSetup = false
    @State private var customizingHome = false
    @State private var backup = BackupFlow()

    var body: some View {
        let settings = model.settings
        List { Group {
            Section("Profile") {
                TextField("Display name", text: $name)
                    .onChange(of: name) { nameError = nil; nameSaved = false }
                    .onSubmit(saveName)
                FieldError(error: nameError, field: "displayName")
                Button("Save name", action: saveName).disabled(name == model.document?.profile.displayName)
                if nameSaved { Text("Profile saved").font(.footnote).foregroundStyle(Palette.textSecondary) }
                Picker("Experience with personal finance", selection: Binding(
                    get: { model.document?.profile.experienceLevel ?? .beginner },
                    set: { _ = model.updateProfile(experienceLevel: $0) })) {
                    Text("Beginner").tag(Profile.Experience.beginner)
                    Text("Intermediate").tag(Profile.Experience.intermediate)
                    Text("Advanced").tag(Profile.Experience.advanced)
                }
                LabeledContent("Focus", value: LearningCatalog.standard.focus(model.document?.profile.focus)?.label ?? "not chosen")
                Button("Run setup again") { showingSetup = true }
                Button("Back to start screen") { model.quitToStart() }
            }
            AppearanceSettingsSection(profileTheme: settings.theme)
            DisplaySettingsSection()
            Section {
                Button("Customize Home…") { customizingHome = true }
                    .accessibilityIdentifier("settings.customizeHome")
                Toggle("Show levels and points", isOn: Binding(get: { model.planning.gamificationEnabled }, set: { _ = model.setGamification($0) }))
            } header: {
                Text("Home and progress")
            } footer: {
                Text("Turning off levels and points hides them; your achievements and records are kept.")
            }
            Section {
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
                Toggle("Haptic feedback", isOn: Binding(get: { ThemeManager.shared.preferences.haptics }, set: { on in ThemeManager.shared.update { $0.haptics = on } }))
            } header: {
                Text("Accessibility")
            } footer: {
                Text("Motion and text size are saved with this profile. Larger text sizes set a minimum, so a larger system text size still applies; Full motion can’t turn animations back on if Reduce Motion is on for the whole device. Dynamic Type, VoiceOver and Increase Contrast follow the device’s Accessibility settings: with Increase Contrast on, Finance Sandbox uses stronger text, separator and gain and loss colours. Gains and losses always show a sign and an arrow as well as a colour.")
            }
            Section {
                Picker("Learning mode", selection: Binding(get: { settings.mode }, set: { mode in model.updateSettings { $0.mode = mode } })) {
                    Text("Guided").tag(FinancePersistence.Settings.Mode.guided)
                    Text("Independent").tag(FinancePersistence.Settings.Mode.independent)
                }
                Toggle(isOn: Binding(get: { settings.confirmTransactions }, set: { on in model.updateSettings { $0.confirmTransactions = on } })) {
                    VStack(alignment: .leading) {
                        Text("Review transactions before posting")
                        Text("Shows a summary step before money moves or an order is placed.").font(.footnote).foregroundStyle(Palette.textSecondary)
                    }
                }
            } header: {
                Text("Learning")
            } footer: {
                Text(settings.mode == .guided ? "Guided: inline explanations appear next to balances, budgets and transactions." : "Independent: inline explanations are hidden. They remain available in lessons.")
            }
            Section {
                LabeledContent("Saving", value: model.saveStatus.label)
                LabeledContent("Stored", value: "On this device only")
                LabeledContent("Profiles on this device", value: "\(model.slots.count)")
                NavigationLink("Checkpoints") { CheckpointsView() }
            } header: {
                Text("Data and storage")
            } footer: {
                Text("Finance Sandbox has no account and no cloud: every profile, checkpoint and setting stays on this device. Export a backup to keep a copy or move to another device.")
            }
            BackupSection(scopeProfile: model.activeProfile?.id, flow: backup)
            Section("Ledger") {
                let report = Ledger.reconcile(model.ledger)
                LabeledContent("Integrity check", value: report.ok ? "Balanced" : "\(report.issues.count) issues")
                LabeledContent("Posted transactions", value: "\(report.postedTransactionCount)")
            }
            AboutSection()
            Section {
                Button("Delete this profile…", role: .destructive) { confirmingDelete = true }
            } footer: {
                Text("Deletion removes the profile’s files from this app. It is not a forensic erase of the device’s storage.")
            }
            if let message { Text(message).font(.footnote) }
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle("Profile")
        .backupPresentations(backup)
        .onAppear { if name.isEmpty { name = model.document?.profile.displayName ?? "" } }
        .sheet(isPresented: $showingSetup) { OnboardingView(rerun: true) }
        .sheet(isPresented: $customizingHome) { CustomizeHomeView() }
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

/// System, Light, Dark or Market Adaptive; the accent colour; standard or performance accent.
/// With a profile open, System/Light/Dark are saved in the profile as before (and mirrored on the
/// device for the start screen); Market Adaptive and the accent are device preferences.
struct AppearanceSettingsSection: View {
    @Environment(AppModel.self) private var model
    let profileTheme: FinancePersistence.Settings.Theme?

    var body: some View {
        let theme = ThemeManager.shared
        let prefs = theme.preferences
        let current: AppearancePreference = prefs.appearance == .marketAdaptive ? .marketAdaptive : {
            switch profileTheme {
            case .light?: return .light
            case .dark?: return .dark
            case .system?: return .system
            case nil: return prefs.appearance
            }
        }()
        Section {
            Picker("Appearance", selection: Binding(get: { current }, set: { choose($0) })) {
                ForEach(AppearancePreference.allCases) { Text($0.title).tag($0) }
            }
            .accessibilityIdentifier("settings.appearance")
            if current == .marketAdaptive {
                ExchangeStatusRow()
                if model.document != nil {
                    LabeledContent {
                        Text(MarketData.isTradingDay(model.today) ? "Trading day (\(model.today.formatted(.short)))" : "Weekend (\(model.today.formatted(.short)))")
                    } label: {
                        Label(ContentStandards.Simulation.simulatedMarket, systemImage: "gamecontroller")
                    }
                }
            }
            VStack(alignment: .leading, spacing: Spacing.s) {
                Text("Accent colour")
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 64), spacing: Spacing.s)], spacing: Spacing.s) {
                    ForEach(AccentChoice.allCases) { accent in
                        AccentSwatch(accent: accent, selected: prefs.accent == accent) {
                            theme.update { $0.accent = accent }
                        }
                    }
                }
            }
            .padding(.vertical, Spacing.xs)
            Picker("Accent behaviour", selection: Binding(get: { prefs.accentMode }, set: { mode in theme.update { $0.accentMode = mode } })) {
                ForEach(AccentMode.allCases) { Text($0.title).tag($0) }
            }
        } header: {
            Text("Appearance")
        } footer: {
            Text(footer(current, prefs.accentMode))
        }
    }

    private func footer(_ appearance: AppearancePreference, _ mode: AccentMode) -> String {
        var parts: [String] = []
        if appearance == .marketAdaptive {
            parts.append("Market Adaptive is light while U.S. stock exchanges are in their regular session (9:30 a.m. to 4 p.m. New York time, with holidays and early closes) and dark outside it, using this device’s clock. That is the real exchange calendar; the simulated market follows the simulation’s own date. Unscheduled closures aren’t known to the app.")
        }
        parts.append(mode == .performance
            ? "Follow today’s performance: buttons and highlights turn the gain colour when your simulated investments are up since the previous close and the loss colour when they’re down, and use your accent otherwise."
            : "The accent colours buttons, navigation and highlights. Gains and losses keep their own colours whatever the accent.")
        return parts.joined(separator: " ")
    }

    private func choose(_ appearance: AppearancePreference) {
        ThemeManager.shared.update { $0.appearance = appearance }
        guard model.document != nil else { return }
        switch appearance {
        case .system: model.updateSettings { $0.theme = .system }
        case .light: model.updateSettings { $0.theme = .light }
        case .dark: model.updateSettings { $0.theme = .dark }
        case .marketAdaptive: break
        }
    }
}

private struct AccentSwatch: View {
    let accent: AccentChoice
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: Spacing.xs) {
                Circle()
                    .fill(Color.dynamic(light: accent.light, dark: accent.dark))
                    .frame(width: 36, height: 36)
                    .overlay {
                        if selected {
                            Image(systemName: "checkmark").font(.caption.weight(.bold))
                                .foregroundStyle(Color.dynamic(light: accent.foreground(for: .light), dark: accent.foreground(for: .dark)))
                                .transition(.scale(scale: 0.5).combined(with: .opacity))
                        }
                    }
                    .overlay(Circle().strokeBorder(selected ? Palette.textPrimary : Color.clear, lineWidth: 2).padding(-4))
                    .motion(Motion.interaction, value: selected)
                Text(accent.title).font(.caption2).foregroundStyle(Palette.textPrimary).lineLimit(2).multilineTextAlignment(.center)
            }
            .frame(minWidth: Layout.minTouch, minHeight: Layout.minTouch)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(accent.title)
        .accessibilityAddTraits(selected ? [.isSelected, .isButton] : .isButton)
        .haptic(.selectionChange, trigger: selected) { _, new in new }
    }
}

/// Device display preferences.
private struct DisplaySettingsSection: View {
    var body: some View {
        let theme = ThemeManager.shared
        let prefs = theme.preferences
        Section {
            Toggle("Hide balances", isOn: Binding(get: { prefs.hideBalances }, set: { on in theme.update { $0.hideBalances = on } }))
            Picker("Default chart timeframe", selection: Binding(get: { prefs.defaultChartRange }, set: { r in theme.update { $0.defaultChartRange = r } })) {
                ForEach(ChartRange.allCases.filter { $0 != .oneDay }) { Text($0.spokenLabel.capitalized).tag($0) }
            }
            Picker("Charts", selection: Binding(get: { prefs.chartStyle }, set: { s in theme.update { $0.chartStyle = s } })) {
                ForEach(ChartStyle.allCases) { Text($0.title).tag($0) }
            }
            Toggle("Swipe up to confirm orders", isOn: Binding(get: { prefs.swipeToConfirm }, set: { on in theme.update { $0.swipeToConfirm = on } }))
        } header: {
            Text("Display")
        } footer: {
            Text("Hide balances masks account totals, holdings and activity amounts until you turn it off (prices stay visible). Charts open on the default timeframe when the history covers it. Advanced charts add moving averages; the simulator has no intraday, candlestick or volume data. The order review always has a Place order button as well as the swipe.")
        }
    }
}

/// Version, the educational disclaimer and legal notes.
private struct AboutSection: View {
    var body: some View {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "—"
        let build = info?["CFBundleVersion"] as? String ?? "—"
        Section {
            LabeledContent("Version", value: "\(version) (\(build))")
            DisclosureGroup("Educational disclaimer") {
                Text(ContentStandards.Simulation.disclaimer).font(.footnote).foregroundStyle(Palette.textSecondary)
            }
            DisclosureGroup("Legal") {
                Text("Every fund, company, bank and price in Finance Sandbox is fictional and generated for teaching. Finance Sandbox isn’t a broker or bank, isn’t affiliated with any, and doesn’t hold, buy or sell real assets. The design is original to Finance Sandbox.")
                    .font(.footnote).foregroundStyle(Palette.textSecondary)
            }
        } header: {
            Text("About Finance Sandbox")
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
                .font(.caption).foregroundStyle(Palette.textSecondary)
                .accessibilityLabel("All changes saved on this device")
        case .failed(let message):
            Label("Save failed", systemImage: "exclamationmark.triangle.fill")
                .font(.caption).foregroundStyle(Palette.negative)
                .help(message)
                .accessibilityLabel("Save failed: \(message)")
        }
    }
}
