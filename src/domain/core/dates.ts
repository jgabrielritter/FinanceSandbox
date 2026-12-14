/**
 * Simulation calendar dates are ISO strings (YYYY-MM-DD) with no time zone.
 * All arithmetic is done in UTC to avoid daylight-saving drift.
 */
export type SimDate = string;
/** Calendar month key, YYYY-MM. */
export type MonthKey = string;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

export function isSimDate(value: unknown): value is SimDate {
  if (typeof value !== 'string') return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return toSimDate(date) === value;
}

function toUtc(date: SimDate): Date {
  if (!isSimDate(date)) throw new Error(`Invalid simulation date: ${date}`);
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}

function toSimDate(date: Date): SimDate {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: SimDate, days: number): SimDate {
  return toSimDate(new Date(toUtc(date).getTime() + days * DAY_MS));
}

export function daysBetween(from: SimDate, to: SimDate): number {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / DAY_MS);
}

export function compareDates(a: SimDate, b: SimDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function monthKey(date: SimDate): MonthKey {
  return date.slice(0, 7);
}

export function startOfMonth(month: MonthKey): SimDate {
  return `${month}-01`;
}

export function endOfMonth(month: MonthKey): SimDate {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return toSimDate(new Date(Date.UTC(y, m, 0)));
}

export function addMonths(month: MonthKey, count: number): MonthKey {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const date = new Date(Date.UTC(y, m - 1 + count, 1));
  return toSimDate(date).slice(0, 7);
}

export function daysInMonth(month: MonthKey): number {
  return Number(endOfMonth(month).slice(8, 10));
}

export function isInMonth(date: SimDate, month: MonthKey): boolean {
  return date.startsWith(month);
}

const longFormatter = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const shortFormatter = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const monthFormatter = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const monthShortFormatter = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short' });

export function formatDate(date: SimDate, style: 'long' | 'short' = 'long'): string {
  return (style === 'long' ? longFormatter : shortFormatter).format(toUtc(date));
}

export function formatMonth(month: MonthKey, style: 'long' | 'short' = 'long'): string {
  const date = toUtc(startOfMonth(month));
  return (style === 'long' ? monthFormatter : monthShortFormatter).format(date);
}
