import SwiftUI
import FinanceDomain
import FinancePersistence
import FinancePresentation

/// The learner's fictional job: employer, take-home pay per paycheck and schedule. Changes apply
/// from the next payday; paychecks already received stay as they were.
struct EmploymentView: View {
    @Environment(AppModel.self) private var model
    @State private var employer = ""
    @State private var amount = ""
    @State private var schedule: AppDocument.PaySchedule = .everyTwoWeeks
    @State private var error: DomainError?
    @State private var savedNote: String?
    @State private var loaded = false

    var body: some View {
        Form { Group {
            if let job = model.employment {
                Section {
                    TextField("Employer", text: $employer)
                        .accessibilityIdentifier("job.employer")
                    FieldError(error: error?.field == "employer" ? error : nil, field: "employer")
                    CentsTextField(label: "Take-home pay per paycheck", text: $amount)
                        .accessibilityIdentifier("job.amount")
                    FieldError(error: error?.field == "amount" ? error : nil, field: "amount")
                    Picker("Pay schedule", selection: $schedule) {
                        ForEach(AppDocument.PaySchedule.allCases, id: \.self) { Text($0.label).tag($0) }
                    }
                } footer: {
                    Text("Take-home pay is what lands in your account after simulated taxes and deductions. Changes start on your next payday; paychecks you already received don’t change.")
                }
                Section("Schedule") {
                    LabeledContent("Next payday", value: job.nextPayday.formatted())
                    LabeledContent("Paid into", value: model.ledger.accounts[job.accountId]?.name ?? job.accountId)
                    LabeledContent("About a year of take-home pay") { MoneyText(amount: job.takeHomePerYear) }
                }
                if let savedNote { Section { Label(savedNote, systemImage: "checkmark.circle").foregroundStyle(Palette.positive) } }
                if let error, error.field == nil { Section { FieldError(error: error, field: "general") } }
            } else {
                Text("This simulation has no job set up.").foregroundStyle(Palette.textSecondary)
            }
        }.listRowBackground(Palette.surface) }.themedList()
        .navigationTitle("Job and paycheck")
        .keyboardDoneButton()
        .toolbar {
            if model.employment != nil {
                ToolbarItem(placement: .confirmationAction) { Button("Save") { save() }.accessibilityIdentifier("job.save") }
            }
        }
        .onAppear(perform: load)
    }

    private func load() {
        guard !loaded, let job = model.employment else { return }
        loaded = true
        employer = job.employer
        amount = MoneyMath.toDecimalString(job.takeHomePerPaycheck)
        schedule = job.schedule ?? .everyTwoWeeks
    }

    private func save() {
        savedNote = nil
        guard let cents = MoneyMath.parse(amount) else {
            error = DomainError(.invalidAmount, "Enter an amount such as 2011.87", field: "amount")
            return
        }
        switch model.updateEmployment(employer: employer, takeHomePerPaycheck: cents, schedule: schedule) {
        case .failure(let e): error = e
        case .success(let job):
            error = nil
            savedNote = "Saved. Your next paycheck on \(job.nextPayday.formatted()) uses these details."
            AccessibilityAnnouncer.announce(savedNote ?? "")
        }
    }
}
