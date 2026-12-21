import { describe, expect, it } from 'vitest';
import { addDays, compareDates } from '../core/dates';
import { closeOn, FORWARD_AFTER, HISTORY_START, INSTRUMENTS, isTradingDay, latestPrice, nextTradingDay, priceChange, priceHistory } from './marketData';

describe('synthetic market data', () => {
  it('marks every instrument as fictional and gives it a price model with trading-day anchors', () => {
    const symbols = new Set<string>();
    for (const instrument of INSTRUMENTS) {
      expect(instrument.fictional).toBe(true);
      expect(instrument.id).toBe(instrument.symbol);
      expect(symbols.has(instrument.symbol)).toBe(false);
      symbols.add(instrument.symbol);
      expect(instrument.priceModel.anchors.length).toBeGreaterThan(0);
      for (const anchor of instrument.priceModel.anchors) expect(isTradingDay(anchor.asOf)).toBe(true);
    }
  });

  it('passes exactly through every hand-authored anchor', () => {
    for (const instrument of INSTRUMENTS) {
      for (const anchor of instrument.priceModel.anchors) {
        expect(closeOn(instrument.id, anchor.asOf)?.priceCents).toBe(anchor.priceCents);
      }
    }
  });

  it('keeps the seed-day valuation: no generated close before the first trading day after the start', () => {
    // The simulation starts on Tuesday 2026-12-01; holdings there are valued at Monday's anchor.
    expect(latestPrice('SBXT', FORWARD_AFTER)).toMatchObject({ asOf: '2026-11-30', priceCents: 114_85 });
    expect(closeOn('SBXT', FORWARD_AFTER)).toBeUndefined();
    expect(closeOn('SBXT', '2026-12-02')).toBeDefined();
  });

  it('has a close on every weekday from a year before the start (except the start day itself), and none at weekends', () => {
    const history = priceHistory('SBXL', HISTORY_START, '2027-06-30');
    for (const point of history) expect(isTradingDay(point.asOf)).toBe(true);
    let expected = 0;
    for (let d = HISTORY_START; compareDates(d, '2027-06-30') <= 0; d = addDays(d, 1)) if (isTradingDay(d) && d !== FORWARD_AFTER) expected += 1;
    expect(history).toHaveLength(expected);
    expect(closeOn('SBXL', '2026-12-05')).toBeUndefined(); // a Saturday
    expect(latestPrice('SBXL', '2026-12-05')?.asOf).toBe('2026-12-04');
  });

  it('gives the same price for the same day however the series is reached (generated once, deterministically)', () => {
    const far = latestPrice('LRKS', '2027-09-15')!;
    const path = priceHistory('LRKS', '2026-12-01', '2027-09-15');
    expect(path.at(-1)).toEqual(far);
    // Pinned values: a change here changes every learner's portfolio, so it must be deliberate.
    expect(closeOn('SBXT', '2026-12-02')?.priceCents).toMatchInlineSnapshot(`11486`);
    expect(closeOn('LRKS', '2027-03-01')?.priceCents).toMatchInlineSnapshot(`4023`);
  });

  it('keeps prices positive and day-to-day moves within the model limits', () => {
    for (const instrument of INSTRUMENTS) {
      const history = priceHistory(instrument.id, HISTORY_START, '2028-12-31');
      for (let i = 1; i < history.length; i += 1) {
        const prev = history[i - 1]!.priceCents;
        const next = history[i]!.priceCents;
        expect(next).toBeGreaterThan(0);
        expect(Math.abs(next - prev)).toBeLessThanOrEqual(Math.ceil(prev * 0.4) + 1);
      }
    }
  });

  it('holds the money market fund at $1.00', () => {
    expect(new Set(priceHistory('SBXM', HISTORY_START, '2027-12-31').map((p) => p.priceCents))).toEqual(new Set([1_00]));
  });

  it('moves single stocks more than the bond fund', () => {
    const spread = (id: string) => {
      const prices = priceHistory(id, '2026-12-01', '2027-11-30').map((p) => p.priceCents);
      let total = 0;
      for (let i = 1; i < prices.length; i += 1) total += Math.abs(prices[i]! - prices[i - 1]!) / prices[i - 1]!;
      return total / (prices.length - 1);
    };
    expect(spread('LRKS')).toBeGreaterThan(spread('SBXT'));
    expect(spread('SBXT')).toBeGreaterThan(spread('SBXB'));
  });

  it('reports change between two dates and nothing for unknown instruments or dates before history', () => {
    const change = priceChange('SBXT', '2026-11-02', '2026-11-30')!;
    expect(change).toMatchObject({ change: 114_85 - 112_40 });
    expect(change.changeBps).toBe(Math.round(((114_85 - 112_40) / 112_40) * 10_000));
    expect(latestPrice('NOPE', '2026-12-01')).toBeUndefined();
    expect(latestPrice('SBXT', '2025-11-01')).toBeUndefined();
  });

  it('finds the next trading day across a weekend', () => {
    expect(nextTradingDay('2026-12-04')).toBe('2026-12-07');
    expect(nextTradingDay('2026-12-01')).toBe('2026-12-02');
  });
});
