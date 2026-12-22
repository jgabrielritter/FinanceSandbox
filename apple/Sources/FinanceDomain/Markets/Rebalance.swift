/// Target allocations and rebalancing (`src/domain/markets/rebalance.ts`).
public enum Rebalancing {
    public static let fullWeight = 10_000
    public static let maxTargetLines = 10
    /// Trades smaller than this are skipped.
    public static let minTrade: Cents = 100

    /// Checks a target before it is saved. An empty list clears the target.
    public static func checkTarget(_ account: InvestAccount, _ lines: [TargetLine]) -> DomainResult<[TargetLine]> {
        if lines.count > maxTargetLines { return fail(.validation, "A target can list up to 10 investments", field: "targets") }
        var seen = Set<String>()
        var kept: [TargetLine] = []
        for line in lines {
            guard let instrument = MarketData.instrument(line.instrumentId) else { return fail(.notFound, "Choose investments from the list", field: "targets") }
            if !account.offers(instrument) { return fail(.validation, "The retirement plan offers funds only, so \(instrument.symbol) cannot be part of its target", field: "targets") }
            if seen.contains(instrument.id) { return fail(.validation, "\(instrument.symbol) is listed twice", field: "targets") }
            if line.weightBps < 0 || line.weightBps > fullWeight { return fail(.validation, "Each share must be between 0% and 100%", field: "targets") }
            seen.insert(instrument.id)
            if line.weightBps > 0 { kept.append(TargetLine(instrumentId: instrument.id, weightBps: line.weightBps)) }
        }
        let total = kept.reduce(0) { $0 + $1.weightBps }
        if !kept.isEmpty && total != fullWeight {
            return fail(.validation, "The shares add up to \(percent(total))%; make them add up to 100%", field: "targets")
        }
        return .success(kept)
    }

    /// `(total / 100).toFixed(2).replace(/\.?0+$/, '')`.
    static func percent(_ bps: Int) -> String {
        var text = MoneyMath.formatFixed(Double(bps) / 100, digits: 2)
        // The JS pattern strips trailing zeros and then a bare dot; on "100.00" it also strips the integer's zeros only after a dot.
        if let dot = text.firstIndex(of: ".") {
            while text.hasSuffix("0") && text.index(before: text.endIndex) > dot { text.removeLast() }
            if text.hasSuffix(".") { text.removeLast() }
        }
        return text
    }

    public struct DriftLine: Hashable, Sendable {
        public var instrumentId: String
        public var value: Cents
        public var currentBps: Int
        public var targetBps: Int
        /// Target value less current value: positive means buy.
        public var gap: Cents
    }

    public struct Plan: Hashable, Sendable {
        public var total: Cents
        public var lines: [DriftLine]
        public var maxDriftBps: Int
        /// Sells first, then buys.
        public var orders: [OrderRequest]
    }

    static func floorDiv(_ a: Int, _ b: Int) -> Int {
        let q = a / b
        return (a % b != 0 && (a < 0) != (b < 0)) ? q - 1 : q
    }

    static func ceilDiv(_ a: Int, _ b: Int) -> Int { -floorDiv(-a, b) }

    public static func plan(_ ledger: LedgerState, _ orders: [Order], account: InvestAccount, target: [TargetLine], today: SimDate) -> Plan {
        var reservedShares: [String: Int] = [:]
        for o in orders where o.status == .open && o.side == .sell && o.investAccount == account {
            reservedShares[o.instrumentId, default: 0] += o.quantityUnits
        }
        // `held` keeps first-seen order, like a JS Map.
        var heldOrder: [String] = []
        var held: [String: Int] = [:]
        for p in Holdings.positions(ledger) where p.securitiesAccountId == account.holdingsAccountId {
            let free = p.quantityUnits - (reservedShares[p.instrumentId] ?? 0)
            if free > 0 {
                if held[p.instrumentId] == nil { heldOrder.append(p.instrumentId) }
                held[p.instrumentId] = free
            }
        }
        let cash = Orders.buyingPower(ledger, orders, today: today, account: account).available
        func priceOf(_ id: String) -> Cents { MarketData.latestPrice(id, today)?.priceCents ?? .zero }
        func valueOf(_ id: String, _ units: Int) -> Cents { Holdings.extendedValue(quantityUnits: units, priceCents: priceOf(id)) }

        var ids: [String] = []
        for id in heldOrder + target.map(\.instrumentId) where !ids.contains(id) { ids.append(id) }
        ids = ids.filter { priceOf($0) > .zero }
        let holdingsValue = ids.reduce(Cents.zero) { $0 + valueOf($1, held[$1] ?? 0) }
        let total = holdingsValue + cash
        let unsorted = ids.map { id -> DriftLine in
            let value = valueOf(id, held[id] ?? 0)
            let targetBps = target.first { $0.instrumentId == id }?.weightBps ?? 0
            return DriftLine(instrumentId: id, value: value, currentBps: MoneyMath.ratioBps(value, total), targetBps: targetBps, gap: MoneyMath.applyRatio(total, targetBps, fullWeight) - value)
        }
        // Stable sort, like Array.prototype.sort.
        let lines = unsorted.enumerated().sorted { a, b in
            if a.element.targetBps != b.element.targetBps { return a.element.targetBps > b.element.targetBps }
            if a.element.value != b.element.value { return a.element.value > b.element.value }
            return a.offset < b.offset
        }.map(\.element)
        let maxDrift = lines.reduce(0) { max($0, abs($1.currentBps - $1.targetBps)) }

        var sells: [OrderRequest] = []
        var proceeds = Cents.zero
        for line in lines where line.gap <= -minTrade {
            let units = held[line.instrumentId] ?? 0
            let quantity = line.targetBps == 0 ? units : min(units, floorDiv(-line.gap.rawValue * Holdings.shareScale, priceOf(line.instrumentId).rawValue))
            guard quantity > 0 else { continue }
            proceeds += valueOf(line.instrumentId, quantity)
            sells.append(request(account, line.instrumentId, .sell, quantity))
        }

        let wanted = lines.filter { $0.gap >= minTrade }
        let wantedTotal = wanted.reduce(0) { $0 + $1.gap.rawValue }
        let spendable = (cash + proceeds).rawValue
        var buys: [OrderRequest] = []
        var spent = 0
        for line in wanted {
            let amount = wantedTotal > spendable ? floorDiv(line.gap.rawValue * spendable, wantedTotal) : line.gap.rawValue
            let price = priceOf(line.instrumentId).rawValue
            var quantity = floorDiv(min(amount, spendable - spent) * Holdings.shareScale, price)
            while quantity > 0 && spent + ceilDiv(quantity * price, Holdings.shareScale) > spendable { quantity -= 1 }
            if quantity <= 0 || valueOf(line.instrumentId, quantity) < minTrade { continue }
            spent += ceilDiv(quantity * price, Holdings.shareScale)
            buys.append(request(account, line.instrumentId, .buy, quantity))
        }
        return Plan(total: total, lines: lines, maxDriftBps: maxDrift, orders: sells + buys)
    }

    static func request(_ account: InvestAccount, _ instrumentId: String, _ side: Order.Side, _ quantity: Int) -> OrderRequest {
        OrderRequest(account: account == .retirement ? .retirement : nil, instrumentId: instrumentId, side: side, type: .market, quantityUnits: quantity)
    }
}
