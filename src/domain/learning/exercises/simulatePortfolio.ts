/**
 * Runs a portfolio plan through the scenario year in isolated challenge
 * accounts. The opening purchases and the trades made at the low point are
 * real, balanced investment postings made through the transaction processor;
 * month-end values use the scenario's scripted prices.
 */
import { addDays, addMonths, endOfMonth, monthKey, type SimDate } from '../../core/dates';
import { applyRatio, ratioBps, type BasisPoints, type Cents } from '../../core/money';
import { fail, ok, type Result } from '../../core/result';
import { classForKind } from '../../ledger/accounts';
import { openAccount } from '../../ledger/ledger';
import { processCommand, type CommandInput, type FinancialCommand } from '../../ledger/processor';
import type { Account, AccountKind, LedgerState } from '../../ledger/types';
import { extendedValue, SHARE_SCALE } from '../../holdings/positions';
import { findInstrument, isTradingDay } from '../../scenarios/marketData';
import { PORTFOLIO_CHALLENGE, type DropResponse, type PortfolioDefinition, type PortfolioSubmission } from './portfolioChallenge';
import { isStockClass } from './portfolioMix';
import { scratchLedger } from './scratchLedger';

export interface PortfolioTrade {
  instrumentId: string;
  side: 'buy' | 'sell';
  quantityUnits: number;
  priceCents: Cents;
  amount: Cents;
  transactionId: string;
}

export interface MonthPoint {
  date: SimDate;
  value: Cents;
  stockShareBps: BasisPoints;
}

export interface PortfolioOutcome {
  challengeId: string;
  accountIds: { cash: string; holdings: string };
  purchases: PortfolioTrade[];
  /** Cash left after the opening purchases. */
  uninvested: Cents;
  /** Index 0 is the start, after the purchases; then one point per month-end close. */
  months: MonthPoint[];
  peak: { date: SimDate; value: Cents };
  low: { date: SimDate; value: Cents };
  /** Largest fall from a previous high, at month-end closes. */
  maxDrawdownBps: BasisPoints;
  dropResponse: DropResponse;
  dropTrades: PortfolioTrade[];
  /** Interest paid in cash by the money market fund. */
  payouts: Cents;
  ending: { value: Cents; gain: Cents; cash: Cents; holdings: Array<{ instrumentId: string; quantityUnits: number; value: Cents }> };
  period: { from: SimDate; to: SimDate };
}

export interface SimulatePortfolioOptions {
  challengeId: string;
  recordedAt: string;
}

/** The last trading day of a scenario month (1-based, counted from the start month). */
export function monthClose(definition: PortfolioDefinition, month: number): SimDate {
  let date = endOfMonth(addMonths(monthKey(definition.startDate), month - 1));
  while (!isTradingDay(date)) date = addDays(date, -1);
  return date;
}

/** Scenario prices per instrument: index 0 is the start price, then each month-end close. */
export function scenarioPrices(definition: PortfolioDefinition): Map<string, Cents[]> {
  const table = new Map<string, Cents[]>();
  for (const instrument of definition.instruments) {
    const prices = [instrument.startPriceCents];
    for (const bps of instrument.monthlyReturnsBps) prices.push(Math.max(1, applyRatio(prices.at(-1)!, 10_000 + bps, 10_000)));
    table.set(instrument.instrumentId, prices);
  }
  return table;
}

function challengeAccount(challengeId: string, suffix: string, name: string, kind: AccountKind, openedOn: SimDate, parentAccountId?: string): Account {
  return {
    id: `${challengeId}:${suffix}`, name, class: classForKind(kind), kind, scope: 'challenge', challengeId,
    status: 'open', currency: 'USD', openedOn, institution: 'Sandbox Brokerage (challenge)', ...(parentAccountId ? { parentAccountId } : {}),
  };
}

const unitsFor = (amount: Cents, priceCents: Cents) => Math.floor((amount * SHARE_SCALE) / priceCents);

export function simulatePortfolio(
  initial: LedgerState,
  submission: PortfolioSubmission,
  options: SimulatePortfolioOptions,
  definition: PortfolioDefinition = PORTFOLIO_CHALLENGE,
): Result<{ ledger: LedgerState; outcome: PortfolioOutcome }> {
  const { challengeId, recordedAt } = options;
  const start = definition.startDate;
  const ids = { cash: `${challengeId}:brokerage`, holdings: `${challengeId}:holdings` };
  let ledger = initial;
  for (const account of [
    challengeAccount(challengeId, 'brokerage', 'Challenge Brokerage Account', 'brokerage_cash', start),
    challengeAccount(challengeId, 'holdings', 'Challenge Brokerage Account — holdings', 'securities', start, ids.cash),
  ]) {
    if (ledger.accounts[account.id]) return fail('INVALID_STATE', 'This attempt has already been simulated');
    const opened = openAccount(ledger, account);
    if (!opened.ok) return opened;
    ledger = opened.value;
  }

  const source = { context: 'exercise' as const, challengeId, attemptId: challengeId };
  let sequence = 0;
  const post = (command: CommandInput, date: SimDate): Result<string> => {
    sequence += 1;
    const full = { ...command, idempotencyKey: `${challengeId}:${sequence}`, source, date } as FinancialCommand;
    const result = processCommand(ledger, full, { recordedAt, today: date });
    if (!result.ok) return result;
    ledger = result.value.ledger;
    return ok(result.value.transaction.id);
  };

  const prices = scenarioPrices(definition);
  const priceAt = (instrumentId: string, month: number) => prices.get(instrumentId)![month]!;
  const units = new Map<string, number>();
  let cash = definition.capital;

  const trade = (instrumentId: string, side: 'buy' | 'sell', quantityUnits: number, month: number, date: SimDate, why: string): Result<PortfolioTrade | null> => {
    if (quantityUnits <= 0) return ok(null);
    const priceCents = priceAt(instrumentId, month);
    const amount = extendedValue(quantityUnits, priceCents);
    if (amount <= 0) return ok(null);
    const symbol = findInstrument(instrumentId)?.symbol ?? instrumentId;
    const posted = post({
      kind: side === 'buy' ? 'investment_buy' : 'investment_sell',
      cashAccountId: ids.cash, securitiesAccountId: ids.holdings, instrumentId, quantityUnits, priceCents, fee: 0,
      description: `${side === 'buy' ? 'Buy' : 'Sell'} ${symbol} (${why})`,
    }, date);
    if (!posted.ok) return posted;
    units.set(instrumentId, (units.get(instrumentId) ?? 0) + (side === 'buy' ? quantityUnits : -quantityUnits));
    cash += side === 'buy' ? -amount : amount;
    return ok({ instrumentId, side, quantityUnits, priceCents, amount, transactionId: posted.value });
  };

  const opening = post({ kind: 'opening_balance', accountId: ids.cash, amount: definition.capital, description: 'Scenario capital to invest' }, start);
  if (!opening.ok) return opening;

  const purchases: PortfolioTrade[] = [];
  for (const instrument of definition.instruments) {
    const amount = submission.allocations[instrument.instrumentId] ?? 0;
    if (amount <= 0) continue;
    const bought = trade(instrument.instrumentId, 'buy', unitsFor(Math.min(amount, cash), instrument.startPriceCents), 0, start, 'opening purchase');
    if (!bought.ok) return bought;
    if (bought.value) purchases.push(bought.value);
  }
  const uninvested = cash;

  const valueAt = (month: number) => {
    let value = cash;
    let stocks = 0;
    for (const [instrumentId, held] of units) {
      if (held <= 0) continue;
      const v = extendedValue(held, priceAt(instrumentId, month));
      value += v;
      const assetClass = findInstrument(instrumentId)?.assetClass;
      if (assetClass && isStockClass(assetClass)) stocks += v;
    }
    return { value, stockShareBps: ratioBps(stocks, value) };
  };

  const months: MonthPoint[] = [{ date: start, ...valueAt(0) }];
  const dropTrades: PortfolioTrade[] = [];
  let payouts = 0;
  const monthCount = Math.min(...definition.instruments.map((i) => i.monthlyReturnsBps.length));
  for (let month = 1; month <= monthCount; month += 1) {
    const date = monthClose(definition, month);
    for (const instrument of definition.instruments) {
      const held = units.get(instrument.instrumentId) ?? 0;
      if (!instrument.monthlyPayoutBps || held <= 0) continue;
      const amount = applyRatio(extendedValue(held, priceAt(instrument.instrumentId, month)), instrument.monthlyPayoutBps, 10_000);
      if (amount <= 0) continue;
      const paid = post({ kind: 'dividend', cashAccountId: ids.cash, instrumentId: instrument.instrumentId, amount, description: `${findInstrument(instrument.instrumentId)?.symbol ?? instrument.instrumentId} interest dividend` }, date);
      if (!paid.ok) return paid;
      cash += amount;
      payouts += amount;
    }
    if (month === definition.dropMonth && submission.dropResponse !== 'hold') {
      const trades = submission.dropResponse === 'sell_to_cash' ? sellToCashTrades(units) : rebalanceTrades(submission, definition, units, cash, month, priceAt, valueAt(month).value);
      for (const t of trades) {
        const done = trade(t.instrumentId, t.side, t.quantityUnits === 'all-cash' ? unitsFor(cash, priceAt(t.instrumentId, month)) : t.quantityUnits, month, date, submission.dropResponse === 'rebalance' ? 'rebalancing at the low point' : 'selling stocks at the low point');
        if (!done.ok) return done;
        if (done.value) dropTrades.push(done.value);
      }
    }
    months.push({ date, ...valueAt(month) });
  }

  let peak = months[0]!;
  let low = months[0]!;
  let maxDrawdownBps = 0;
  let runningHigh = months[0]!;
  for (const point of months) {
    if (point.value > peak.value) peak = point;
    if (point.value < low.value) low = point;
    if (point.value > runningHigh.value) runningHigh = point;
    maxDrawdownBps = Math.max(maxDrawdownBps, ratioBps(runningHigh.value - point.value, runningHigh.value));
  }
  const last = months.at(-1)!;
  const holdings = [...units.entries()]
    .filter(([, held]) => held > 0)
    .map(([instrumentId, quantityUnits]) => ({ instrumentId, quantityUnits, value: extendedValue(quantityUnits, priceAt(instrumentId, monthCount)) }))
    .sort((a, b) => b.value - a.value);
  const outcome: PortfolioOutcome = {
    challengeId,
    accountIds: ids,
    purchases,
    uninvested,
    months,
    peak: { date: peak.date, value: peak.value },
    low: { date: low.date, value: low.value },
    maxDrawdownBps,
    dropResponse: submission.dropResponse,
    dropTrades,
    payouts,
    ending: { value: last.value, gain: last.value - definition.capital, cash, holdings },
    period: { from: start, to: last.date },
  };
  return ok({ ledger, outcome });
}

type PlannedTrade = { instrumentId: string; side: 'buy' | 'sell'; quantityUnits: number | 'all-cash' };

/** Sell every stock fund and company, then put the proceeds (and any cash) in the money market fund. */
function sellToCashTrades(units: ReadonlyMap<string, number>): PlannedTrade[] {
  const trades: PlannedTrade[] = [];
  for (const [instrumentId, held] of units) {
    const assetClass = findInstrument(instrumentId)?.assetClass;
    if (held > 0 && assetClass && isStockClass(assetClass)) trades.push({ instrumentId, side: 'sell', quantityUnits: held });
  }
  if (trades.length) trades.push({ instrumentId: 'SBXM', side: 'buy', quantityUnits: 'all-cash' });
  return trades;
}

/**
 * Trades back to the opening weights: each instrument's share of the money,
 * and the uninvested share left as cash. Sells come first so their proceeds
 * fund the buys; buys are trimmed if the cash runs short.
 */
function rebalanceTrades(
  submission: PortfolioSubmission,
  definition: PortfolioDefinition,
  units: ReadonlyMap<string, number>,
  cash: Cents,
  month: number,
  priceAt: (instrumentId: string, month: number) => Cents,
  totalValue: Cents,
): PlannedTrade[] {
  const sells: PlannedTrade[] = [];
  const buys: Array<{ instrumentId: string; amount: Cents }> = [];
  let available = cash;
  for (const instrument of definition.instruments) {
    const id = instrument.instrumentId;
    const price = priceAt(id, month);
    const target = applyRatio(totalValue, submission.allocations[id] ?? 0, definition.capital);
    const current = extendedValue(units.get(id) ?? 0, price);
    if (current > target) {
      const quantityUnits = Math.min(units.get(id) ?? 0, unitsFor(current - target, price));
      if (quantityUnits > 0) {
        sells.push({ instrumentId: id, side: 'sell', quantityUnits });
        available += extendedValue(quantityUnits, price);
      }
    } else if (target > current) {
      buys.push({ instrumentId: id, amount: target - current });
    }
  }
  const keepCash = applyRatio(totalValue, Math.max(0, definition.capital - Object.values(submission.allocations).reduce((t, v) => t + v, 0)), definition.capital);
  const spendable = Math.max(0, available - keepCash);
  const wanted = buys.reduce((t, b) => t + b.amount, 0);
  const planned: PlannedTrade[] = [...sells];
  for (const b of buys) {
    const amount = wanted > spendable ? applyRatio(b.amount, spendable, wanted) : b.amount;
    const quantityUnits = unitsFor(amount, priceAt(b.instrumentId, month));
    if (quantityUnits <= 0) continue;
    planned.push({ instrumentId: b.instrumentId, side: 'buy', quantityUnits });
  }
  return planned;
}

/** Runs the same opening portfolio with each drop response on scratch ledgers, for comparison. Nothing is recorded. */
export function compareDropResponses(submission: PortfolioSubmission, definition: PortfolioDefinition = PORTFOLIO_CHALLENGE): Record<DropResponse, Cents> | null {
  const out: Partial<Record<DropResponse, Cents>> = {};
  for (const response of ['hold', 'rebalance', 'sell_to_cash'] as const) {
    const ledger = scratchLedger(definition.startDate);
    if (!ledger) return null;
    const result = simulatePortfolio(ledger, { ...submission, dropResponse: response }, { challengeId: `compare-${response}`, recordedAt: `${definition.startDate}T00:00:00.000Z` }, definition);
    if (!result.ok) return null;
    out[response] = result.value.outcome.ending.value;
  }
  return out as Record<DropResponse, Cents>;
}

/** The scenario's month-end values for a plan, without recording anything: used for previews. */
export function previewPortfolio(submission: PortfolioSubmission, definition: PortfolioDefinition = PORTFOLIO_CHALLENGE): PortfolioOutcome | null {
  const ledger = scratchLedger(definition.startDate);
  if (!ledger) return null;
  const result = simulatePortfolio(ledger, submission, { challengeId: 'preview', recordedAt: `${definition.startDate}T00:00:00.000Z` }, definition);
  return result.ok ? result.value.outcome : null;
}
