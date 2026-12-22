/**
 * Read-only view of the learner's brokerage account: holdings at the latest
 * synthetic close, allocation by asset class, realized results and
 * plain-language observations about diversification and cost. Everything is
 * derived from the ledger, the order list and the price series.
 */
import { addDays, type SimDate } from '../core/dates';
import { applyRatio, formatMoney, ratioBps, type BasisPoints, type Cents } from '../core/money';
import { computePositions, extendedValue } from '../holdings/positions';
import type { LedgerState } from '../ledger/types';
import { ASSET_CLASS_LABELS, findInstrument, latestPrice, priceChange, type AssetClass, type Instrument, type PriceObservation } from '../scenarios/marketData';
import { estimatedAnnualIncome } from './distributions';
import { accountOf, buyingPower, hasAccount, INVEST_ACCOUNTS, type BuyingPower, type InvestAccount, type Order } from './orders';

export interface Holding {
  instrument: Instrument;
  quantityUnits: number;
  costBasis: Cents;
  price?: PriceObservation;
  marketValue: Cents;
  unrealizedGain: Cents;
  /** Share of the holdings' total value. */
  weightBps: BasisPoints;
  /** Change in value since the previous close. */
  dayChange?: Cents;
}

export interface AllocationSlice {
  key: AssetClass | 'cash';
  label: string;
  value: Cents;
  weightBps: BasisPoints;
}

export interface PortfolioInsight {
  id: 'concentration' | 'single-asset-class' | 'idle-cash' | 'fees' | 'no-bonds';
  tone: 'info' | 'caution';
  title: string;
  body: string;
}

export interface PortfolioView {
  account: InvestAccount;
  opened: boolean;
  asOf: SimDate;
  buyingPower: BuyingPower;
  holdings: Holding[];
  holdingsValue: Cents;
  costBasis: Cents;
  unrealizedGain: Cents;
  /** Sum of gains and losses locked in by sales. */
  realizedGain: Cents;
  /** Dividends and money market interest paid into the account so far. */
  dividendsReceived: Cents;
  /** A year of payouts at today's values and the funds' stated yields. */
  estimatedAnnualIncome: Cents;
  /** Cash plus holdings. */
  totalValue: Cents;
  allocation: AllocationSlice[];
  /** Value-weighted annual fund cost, in basis points of the holdings. */
  weightedExpenseRatioBps: BasisPoints;
  openOrders: Order[];
  closedOrders: Order[];
  insights: PortfolioInsight[];
}

export function portfolioView(ledger: LedgerState, allOrders: readonly Order[], today: SimDate, account: InvestAccount = 'brokerage'): PortfolioView {
  const ids = INVEST_ACCOUNTS[account];
  const orders = allOrders.filter((o) => accountOf(o) === account);
  const opened = hasAccount(ledger, account);
  const power = buyingPower(ledger, orders, today, account);
  const positions = computePositions(ledger).filter((p) => p.securitiesAccountId === ids.holdings && p.quantityUnits > 0);

  const holdings: Holding[] = [];
  for (const position of positions) {
    const instrument = findInstrument(position.instrumentId);
    if (!instrument) continue;
    const price = latestPrice(instrument.id, today);
    const marketValue = price ? extendedValue(position.quantityUnits, price.priceCents) : position.costBasis;
    const previous = price ? latestPrice(instrument.id, addDays(price.asOf, -1)) : undefined;
    holdings.push({
      instrument,
      quantityUnits: position.quantityUnits,
      costBasis: position.costBasis,
      ...(price ? { price } : {}),
      marketValue,
      unrealizedGain: marketValue - position.costBasis,
      weightBps: 0,
      ...(previous && price ? { dayChange: marketValue - extendedValue(position.quantityUnits, previous.priceCents) } : {}),
    });
  }
  const holdingsValue = holdings.reduce((t, h) => t + h.marketValue, 0);
  for (const h of holdings) h.weightBps = ratioBps(h.marketValue, holdingsValue);
  holdings.sort((a, b) => b.marketValue - a.marketValue || a.instrument.symbol.localeCompare(b.instrument.symbol));

  const costBasis = holdings.reduce((t, h) => t + h.costBasis, 0);
  const totalValue = holdingsValue + power.cash;

  const byClass = new Map<AssetClass, Cents>();
  for (const h of holdings) byClass.set(h.instrument.assetClass, (byClass.get(h.instrument.assetClass) ?? 0) + h.marketValue);
  const allocation: AllocationSlice[] = [...byClass.entries()]
    .map(([key, value]) => ({ key, label: ASSET_CLASS_LABELS[key], value, weightBps: ratioBps(value, totalValue) }));
  if (power.cash > 0) allocation.push({ key: 'cash', label: account === 'brokerage' ? 'Brokerage cash' : 'Plan cash', value: power.cash, weightBps: ratioBps(power.cash, totalValue) });
  allocation.sort((a, b) => b.value - a.value);

  let realizedGain = 0;
  let dividendsReceived = 0;
  for (const t of ledger.transactions) {
    if (t.status !== 'posted') continue;
    if (t.type === 'investment_sell' && t.entries.some((e) => e.accountId === ids.holdings)) realizedGain += t.details?.realizedGain ?? 0;
    if (t.type === 'dividend') dividendsReceived += t.entries.find((e) => e.accountId === ids.cash && e.direction === 'debit')?.amount ?? 0;
  }

  const funds = holdings.filter((h) => h.instrument.expenseRatioBps !== undefined);
  const weightedExpenseRatioBps = holdingsValue > 0
    ? Math.round(funds.reduce((t, h) => t + h.marketValue * (h.instrument.expenseRatioBps ?? 0), 0) / holdingsValue)
    : 0;

  const view: PortfolioView = {
    account,
    opened,
    asOf: today,
    buyingPower: power,
    holdings,
    holdingsValue,
    costBasis,
    unrealizedGain: holdingsValue - costBasis,
    realizedGain,
    dividendsReceived,
    estimatedAnnualIncome: holdings.reduce((t, h) => t + estimatedAnnualIncome(h.instrument, h.marketValue), 0),
    totalValue,
    allocation,
    weightedExpenseRatioBps,
    openOrders: orders.filter((o) => o.status === 'open'),
    closedOrders: orders.filter((o) => o.status !== 'open').slice().reverse(),
    insights: [],
  };
  view.insights = portfolioInsights(view);
  return view;
}

/** Observations, not advice: each one names a principle the lessons teach. */
export function portfolioInsights(view: PortfolioView): PortfolioInsight[] {
  const insights: PortfolioInsight[] = [];
  if (view.holdingsValue <= 0) return insights;
  const stocks = view.holdings.filter((h) => h.instrument.type === 'stock');
  const biggestStock = stocks[0];
  if (biggestStock && biggestStock.weightBps > 2_000) {
    insights.push({
      id: 'concentration', tone: 'caution', title: `${biggestStock.instrument.symbol} is ${Math.round(biggestStock.weightBps / 100)}% of your holdings`,
      body: 'A single company can fall sharply for reasons that have nothing to do with the wider market. Funds spread that risk across hundreds or thousands of companies.',
    });
  }
  const classes = new Set(view.holdings.map((h) => h.instrument.assetClass));
  if (classes.size === 1) {
    insights.push({
      id: 'single-asset-class', tone: 'info', title: `Everything is in ${ASSET_CLASS_LABELS[[...classes][0]!].toLowerCase()}`,
      body: 'Different asset classes tend to rise and fall at different times. Mixing them changes how bumpy the ride is.',
    });
  }
  if (!classes.has('bonds') && !classes.has('cash_equivalent') && classes.size > 1) {
    insights.push({
      id: 'no-bonds', tone: 'info', title: 'No bonds or cash equivalents',
      body: 'An all-stock portfolio can grow more over long periods but drops further in bad years. Bonds usually move less.',
    });
  }
  if (view.totalValue > 0 && view.buyingPower.cash > 0 && ratioBps(view.buyingPower.cash, view.totalValue) > 5_000) {
    insights.push({
      id: 'idle-cash', tone: 'info', title: 'Most of this account is uninvested cash',
      body: 'Cash in an investment account is safe from market swings, but it does not grow with the market either.',
    });
  }
  if (view.weightedExpenseRatioBps > 0) {
    const yearly = applyRatio(view.holdingsValue, view.weightedExpenseRatioBps, 10_000);
    insights.push({
      id: 'fees', tone: 'info', title: `Fund costs: about ${(view.weightedExpenseRatioBps / 100).toFixed(2)}% a year`,
      body: `At today’s value that is about ${formatMoney(yearly)} a year, taken out of the funds’ prices rather than billed to you. Low-cost index funds keep this small; over decades, small percentages still add up.`,
    });
  }
  return insights;
}

/** One instrument's quote for lists: latest close and change over the last month. */
export interface Quote {
  instrument: Instrument;
  price?: PriceObservation;
  dayChange?: { change: Cents; changeBps: number };
  monthChange?: { change: Cents; changeBps: number };
}

export function quote(instrument: Instrument, today: SimDate): Quote {
  const price = latestPrice(instrument.id, today);
  if (!price) return { instrument };
  const day = priceChange(instrument.id, addDays(price.asOf, -1), price.asOf);
  const month = priceChange(instrument.id, addDays(price.asOf, -30), price.asOf);
  return {
    instrument,
    price,
    ...(day ? { dayChange: { change: day.change, changeBps: day.changeBps } } : {}),
    ...(month ? { monthChange: { change: month.change, changeBps: month.changeBps } } : {}),
  };
}
