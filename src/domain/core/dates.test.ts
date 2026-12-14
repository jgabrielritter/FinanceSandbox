import { describe, expect, it } from 'vitest';
import { addDays, addMonths, daysBetween, endOfMonth, formatDate, isSimDate, monthKey } from './dates';

describe('simulation dates', () => {
  it('validates ISO dates', () => {
    expect(isSimDate('2026-12-01')).toBe(true);
    expect(isSimDate('2026-02-30')).toBe(false);
    expect(isSimDate('12/01/2026')).toBe(false);
  });

  it('does arithmetic across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-11-01', '2026-12-01')).toBe(30);
    expect(endOfMonth('2028-02')).toBe('2028-02-29');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(monthKey('2026-12-14')).toBe('2026-12');
  });

  it('formats without time-zone drift', () => {
    expect(formatDate('2026-12-01')).toBe('Dec 1, 2026');
  });
});
