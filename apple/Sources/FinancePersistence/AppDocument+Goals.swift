import FinanceDomain

/// Savings goals: create, edit and delete.
///
/// A goal is a target for the posted balance of one of the learner's own cash accounts. Progress is
/// always read from the ledger (`FinancialSummary.goalProgress`); a goal stores no money of its own,
/// so it can never disagree with the account. Several goals may point at the same account; the
/// screens say so rather than inventing a split of the balance.
extension AppDocument {
    public static let maxGoals = 10
    public static let goalTargetMax: Cents = 10_000_000_00
    /// Accounts a goal can track: the learner's own cash (not cards, loans or holdings).
    public static let goalAccountKinds: Set<AccountKind> = [.checking, .savings, .cash, .brokerageCash, .retirementCash]

    /// Accounts a new or edited goal may use, in name order.
    public var goalAccounts: [Account] {
        ledger.accounts.values
            .filter { $0.scope == .profile && $0.status == .open && Self.goalAccountKinds.contains($0.kind) }
            .sorted { $0.name < $1.name }
    }

    private func validateGoal(name rawName: String, accountId: AccountId, target: Cents, targetDate: SimDate?) -> DomainResult<String> {
        let name = rawName.trimmingCharacters(in: .whitespacesAndNewlines)
        if name.isEmpty { return .failure(DomainError(.validation, "Enter a name for the goal", field: "name")) }
        if name.utf16.count > 40 { return .failure(DomainError(.validation, "Keep goal names to 40 characters or fewer", field: "name")) }
        if !target.isSafe || target <= .zero || target > Self.goalTargetMax {
            return .failure(DomainError(.invalidAmount, "Enter a target between $0.01 and $10,000,000", field: "target"))
        }
        guard goalAccounts.contains(where: { $0.id == accountId }) else {
            return .failure(DomainError(.accountKindNotAllowed, "Choose one of your cash accounts for this goal", field: "accountId"))
        }
        if let targetDate, targetDate < today { return .failure(DomainError(.invalidDate, "Choose a target date that isn’t in the past", field: "targetDate")) }
        return .success(name)
    }

    @discardableResult
    public mutating func createGoal(name: String, accountId: AccountId, target: Cents, targetDate: SimDate? = nil, now: String) -> DomainResult<SavingsGoal> {
        if goals.count >= Self.maxGoals { return .failure(DomainError(.validation, "You can have up to \(Self.maxGoals) goals")) }
        switch validateGoal(name: name, accountId: accountId, target: target, targetDate: targetDate) {
        case .failure(let error): return .failure(error)
        case .success(let clean):
            var n = 1
            while goals.contains(where: { $0.id == "goal-custom-\(n)" }) { n += 1 }
            let goal = SavingsGoal(id: "goal-custom-\(n)", name: clean, accountId: accountId, target: target, targetDate: targetDate, createdOn: today)
            goals.append(goal)
            appendAudit(at: now, type: "goal.created", summary: "Goal “\(clean)” created: \(target.rawValue) cents in \(accountId)")
            return .success(goal)
        }
    }

    public mutating func updateGoal(_ id: String, name: String, accountId: AccountId, target: Cents, targetDate: SimDate?, now: String) -> DomainResult<SavingsGoal> {
        guard let index = goals.firstIndex(where: { $0.id == id }) else { return .failure(DomainError(.notFound, "That goal no longer exists")) }
        switch validateGoal(name: name, accountId: accountId, target: target, targetDate: targetDate) {
        case .failure(let error): return .failure(error)
        case .success(let clean):
            var goal = goals[index]
            goal.name = clean
            goal.accountId = accountId
            goal.target = target
            goal.targetDate = targetDate
            if goal == goals[index] { return .success(goal) }
            goals[index] = goal
            appendAudit(at: now, type: "goal.updated", summary: "Goal “\(clean)” updated: \(target.rawValue) cents in \(accountId)")
            return .success(goal)
        }
    }

    /// The emergency fund goal set up during first-run setup can be edited but not deleted.
    public mutating func deleteGoal(_ id: String, now: String) -> DomainResult<Void> {
        if id == Self.emergencyGoalId { return .failure(DomainError(.validation, "The emergency fund goal can be changed but not removed")) }
        guard let index = goals.firstIndex(where: { $0.id == id }) else { return .failure(DomainError(.notFound, "That goal no longer exists")) }
        let goal = goals.remove(at: index)
        appendAudit(at: now, type: "goal.deleted", summary: "Goal “\(goal.name)” deleted")
        return .success(())
    }
}
