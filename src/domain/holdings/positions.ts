import { applyRatio, type Cents } from '../core/money';
import type { AccountId, LedgerState } from '../ledger/types';

/** Quantities are stored as integer units of 1/10,000 of a share to support fractional shares without floats. */
export const SHARE_SCALE = 10_000;

export function sharesToUnits(shares: number): number {
  const units = Math.round(shares * SHARE_SCALE);
  if (!Number.isSafeInteger(units)) throw new Error('Share quantity out of range');
  return units;
}

export function formatShares(units: number): string {
  return (units / SHARE_SCALE).toLocaleString('en-US', { maximumFractionDigits: 4 });
}

export interface Position {
  securitiesAccountId: AccountId;
  instrumentId: string;
  quantityUnits: number;
  /** Total cost basis (average-cost method), in cents. */
  costBasis: Cents;
}

/** Cost of a quantity at a unit price, rounded half-to-even to the cent. */
export function extendedValue(quantityUnits: number, priceCents: Cents): Cents {
  return applyRatio(priceCents, quantityUnits, SHARE_SCALE);
}

/** Projects positions from posted investment transactions. */
export function computePositions(ledger: LedgerState): Position[] {
  const map = new Map<string, Position>();
  for (const transaction of ledger.transactions) {
    if (transaction.status !== 'posted') continue;
    if (transaction.type !== 'investment_buy' && transaction.type !== 'investment_sell') continue;
    const details = transaction.details;
    if (!details?.instrumentId || details.quantityUnits === undefined) continue;
    const securitiesEntry = transaction.entries.find((e) => ledger.accounts[e.accountId]?.kind === 'securities');
    if (!securitiesEntry) continue;
    const key = `${securitiesEntry.accountId}|${details.instrumentId}`;
    const position = map.get(key) ?? { securitiesAccountId: securitiesEntry.accountId, instrumentId: details.instrumentId, quantityUnits: 0, costBasis: 0 };
    if (transaction.type === 'investment_buy') {
      position.quantityUnits += details.quantityUnits;
      position.costBasis += securitiesEntry.amount;
    } else {
      position.quantityUnits -= details.quantityUnits;
      position.costBasis -= details.costBasisRemoved ?? securitiesEntry.amount;
    }
    map.set(key, position);
  }
  return [...map.values()].filter((p) => p.quantityUnits !== 0 || p.costBasis !== 0);
}

/** Average-cost basis removed when selling part of a position. */
export function costBasisForSale(position: Position, quantityUnits: number): Cents {
  if (quantityUnits === position.quantityUnits) return position.costBasis;
  return applyRatio(position.costBasis, quantityUnits, position.quantityUnits);
}

/**
 * Parses a share quantity typed by a learner ("2", "1.5", "0.0001") into share
 * units without floating-point arithmetic. Returns null for anything else,
 * including more than four decimal places.
 */
export function parseShares(input: string): number | null {
  const match = /^(\d{1,7})?(?:\.(\d{1,4}))?$/.exec(input.trim().replace(/,/g, ''));
  if (!match || (match[1] === undefined && match[2] === undefined)) return null;
  const whole = Number(match[1] ?? '0');
  const fraction = Number((match[2] ?? '').padEnd(4, '0'));
  return whole * SHARE_SCALE + fraction;
}
