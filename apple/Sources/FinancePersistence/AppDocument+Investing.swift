import Foundation
import FinanceDomain

/// Investing operations on the save document, ported from the investing section of
/// `src/services/simulationApi.ts`. The rules are `Investing` in FinanceDomain; this adds the audit
/// lines and the first-order milestone the web app records. The caller saves.
extension AppDocument {
    var investingState: Investing.State {
        get { Investing.State(ledger: ledger, investing: investing, today: today) }
        set { ledger = newValue.ledger; investing = newValue.investing }
    }

    /// Opens the simulated brokerage account (no money moves). Returns whether it was opened now.
    @discardableResult
    public mutating func openBrokerage(now: String) -> DomainResult<Bool> {
        switch Investing.openBrokerage(investingState) {
        case .failure(let error): return .failure(error)
        case .success(let result):
            guard result.opened else { return .success(false) }
            investingState = result.state
            appendAudit(at: now, type: "brokerage.opened", summary: "Simulated brokerage account opened")
            return .success(true)
        }
    }

    /// Places a market or limit order. The key makes a retry return the same order and change nothing.
    public mutating func placeOrder(_ request: OrderRequest, key: String, now: String) -> DomainResult<Order> {
        switch Investing.placeOrder(investingState, request, requestKey: key, now: now) {
        case .failure(let error): return .failure(error)
        case .success(let result):
            if result.duplicate { return .success(result.order) }
            investingState = result.state
            appendAudit(at: now, type: "order.\(result.order.status.rawValue)", summary: Investing.summarize(result.order))
            recordMilestone(Milestone.firstInvestmentOrder, now: now)
            return .success(result.order)
        }
    }

    public mutating func cancelOrder(_ orderId: String, now: String) -> DomainResult<Order> {
        switch Investing.cancelOrder(investingState, orderId: orderId) {
        case .failure(let error): return .failure(error)
        case .success(let result):
            investingState = result.state
            appendAudit(at: now, type: "order.cancelled", summary: Investing.summarize(result.order))
            return .success(result.order)
        }
    }

    /// Saves the target mix for an account; an empty list clears it.
    public mutating func setTargets(_ account: InvestAccount, lines: [TargetLine]) -> DomainResult<Void> {
        Investing.setTargets(investingState, account: account, lines: lines).map { investingState = $0 }
    }

    /// Places the market orders that bring an account back to its target, all or none.
    public mutating func rebalance(_ account: InvestAccount, key: String, now: String) -> DomainResult<[Order]> {
        switch Investing.rebalance(investingState, account: account, requestKey: key, now: now) {
        case .failure(let error): return .failure(error)
        case .success(let result):
            if result.duplicate { return .success(result.orders) }
            investingState = result.state
            for order in result.orders { appendAudit(at: now, type: "order.\(order.status.rawValue)", summary: Investing.summarize(order)) }
            appendAudit(at: now, type: "portfolio.rebalanced", summary: "\(account == .retirement ? "Retirement plan" : "Brokerage account") rebalanced to its target with \(result.orders.count) orders")
            return .success(result.orders)
        }
    }

    public mutating func setWatching(_ instrumentId: String, watching: Bool) -> DomainResult<Void> {
        Investing.setWatching(investing, instrumentId: instrumentId, watching: watching).map { investing = $0 }
    }
}
