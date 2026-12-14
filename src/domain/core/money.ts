/**
 * Money primitives.
 *
 * All monetary amounts in Finance Sandbox are stored and computed as integer
 * minor units (cents). Floating-point values are only produced at the display
 * boundary (Intl formatting) and never fed back into calculations.
 */

/** Integer number of minor currency units (cents). */
export type Cents = number;

export type CurrencyCode = 'USD';

export const CURRENCY: CurrencyCode = 'USD';

export class MoneyError extends Error {
  override name = 'MoneyError';
}

export function isCents(value: unknown): value is Cents {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

/** Asserts that a value is a safe integer number of cents and returns it. */
export function assertCents(value: number, label = 'amount'): Cents {
  if (!isCents(value)) {
    throw new MoneyError(`${label} must be an integer number of cents (received ${String(value)})`);
  }
  return value;
}

/** Convenience for literals in code and tests: dollars(12.34) -> 1234. Only for authoring constants. */
export function dollars(amount: number): Cents {
  const result = Math.round(amount * 100);
  return assertCents(result, 'dollars');
}

const DECIMAL_PATTERN = /^(-)?(\d{1,13})(?:\.(\d{0,2}))?$/;

/**
 * Parses user-entered decimal text ("1,234.5", "$20", "19.99") into cents
 * without using floating-point arithmetic. Returns null when the text is not a
 * valid amount with at most two decimal places.
 */
export function parseMoney(input: string): Cents | null {
  const cleaned = input.trim().replace(/[$,\s]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null;
  const normalised = cleaned.startsWith('.') ? `0${cleaned}` : cleaned;
  const match = DECIMAL_PATTERN.exec(normalised);
  if (!match) return null;
  const [, sign, whole = '0', fraction = ''] = match;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) return null;
  return sign ? -cents : cents;
}

/** Formats cents as a plain decimal string suitable for an input value ("1234.50"). */
export function toDecimalString(amount: Cents): string {
  assertCents(amount);
  const negative = amount < 0;
  const abs = Math.abs(amount);
  const whole = Math.trunc(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

export interface FormatMoneyOptions {
  /** Show "+" for positive amounts (useful for transaction amounts). */
  signDisplay?: 'auto' | 'always' | 'exceptZero' | 'never';
  /** Drop cents when the amount is a whole number of dollars. */
  compact?: boolean;
  /** Round to whole dollars (for chart axes and summaries). */
  wholeDollars?: boolean;
}

const formatterCache = new Map<string, Intl.NumberFormat>();

function getFormatter(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = JSON.stringify(options);
  let formatter = formatterCache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', options);
    formatterCache.set(key, formatter);
  }
  return formatter;
}

/** Display-only formatting. Never parse the result back into a number. */
export function formatMoney(amount: Cents, options: FormatMoneyOptions = {}): string {
  assertCents(amount);
  const fractionDigits = options.wholeDollars || (options.compact && amount % 100 === 0) ? 0 : 2;
  if (options.compact && Math.abs(amount) >= 1_000_000_00) {
    return getFormatter({
      style: 'currency',
      currency: CURRENCY,
      notation: 'compact',
      maximumFractionDigits: 1,
      signDisplay: options.signDisplay ?? 'auto',
    }).format(amount / 100);
  }
  return getFormatter({
    style: 'currency',
    currency: CURRENCY,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
    signDisplay: options.signDisplay ?? 'auto',
  }).format(amount / 100);
}

/** Sums a list of cent amounts, asserting integer safety of the result. */
export function sum(amounts: readonly Cents[]): Cents {
  let total = 0;
  for (const amount of amounts) total += assertCents(amount);
  return assertCents(total, 'sum');
}

/** Integer division with round-half-to-even (banker's rounding) using BigInt. */
export function divideRoundHalfEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new MoneyError('Division by zero');
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  const negative = numerator < 0n;
  const absNumerator = negative ? -numerator : numerator;
  let quotient = absNumerator / denominator;
  const remainder = absNumerator % denominator;
  const twice = remainder * 2n;
  if (twice > denominator || (twice === denominator && quotient % 2n === 1n)) {
    quotient += 1n;
  }
  return negative ? -quotient : quotient;
}

/**
 * Multiplies an amount by a rational factor and rounds half-to-even.
 * Example: applyRatio(10000, 3, 4) -> 7500.
 */
export function applyRatio(amount: Cents, numerator: number, denominator: number): Cents {
  assertCents(amount);
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)) {
    throw new MoneyError('Ratio terms must be integers');
  }
  const result = divideRoundHalfEven(BigInt(amount) * BigInt(numerator), BigInt(denominator));
  return assertCents(Number(result), 'ratio result');
}

/** Rates are stored as integer basis points: 550 = 5.50%. */
export type BasisPoints = number;

export function formatRate(bps: BasisPoints, digits = 2): string {
  return `${(bps / 100).toFixed(digits)}%`;
}

/** Simple interest for a number of days on an actual/365 basis, rounded half-to-even. */
export function simpleInterest(principal: Cents, annualRateBps: BasisPoints, days: number): Cents {
  assertCents(principal, 'principal');
  if (!Number.isSafeInteger(annualRateBps) || annualRateBps < 0) throw new MoneyError('Rate must be non-negative basis points');
  if (!Number.isSafeInteger(days) || days < 0) throw new MoneyError('Days must be a non-negative integer');
  const result = divideRoundHalfEven(BigInt(principal) * BigInt(annualRateBps) * BigInt(days), 10_000n * 365n);
  return Number(result);
}

/**
 * Splits a total into parts proportional to integer weights using the
 * largest-remainder method, so the parts always sum exactly to the total.
 */
export function allocate(total: Cents, weights: readonly number[]): Cents[] {
  assertCents(total);
  if (weights.length === 0) return [];
  if (weights.some((w) => !Number.isSafeInteger(w) || w < 0)) throw new MoneyError('Weights must be non-negative integers');
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weightSum === 0) throw new MoneyError('Weights must not all be zero');
  const big = BigInt(total);
  const bigSum = BigInt(weightSum);
  const raw = weights.map((w) => {
    const product = big * BigInt(w);
    return { floor: product / bigSum, remainder: product % bigSum };
  });
  const parts = raw.map((r) => r.floor);
  let leftover = big - parts.reduce((a, b) => a + b, 0n);
  const order = raw
    .map((r, index) => ({ index, remainder: r.remainder < 0n ? -r.remainder : r.remainder }))
    .sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
  const step = leftover >= 0n ? 1n : -1n;
  for (let i = 0; leftover !== 0n; i = (i + 1) % order.length) {
    const target = order[i]!;
    parts[target.index] = parts[target.index]! + step;
    leftover -= step;
  }
  return parts.map(Number);
}

/** Percentage of part relative to whole in basis points (rounded half-to-even); 0 when whole is 0. */
export function ratioBps(part: Cents, whole: Cents): BasisPoints {
  if (whole === 0) return 0;
  return Number(divideRoundHalfEven(BigInt(part) * 10_000n, BigInt(whole)));
}

export function formatPercentFromBps(bps: BasisPoints, digits = 0): string {
  return `${(bps / 100).toFixed(digits)}%`;
}
