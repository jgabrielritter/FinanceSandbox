/**
 * Selectors for the investing screens, kept out of ./selectors so the
 * portfolio code loads with those (code-split) pages, not with the dashboard.
 */
import { portfolioView, quote, type PortfolioView, type Quote } from '@/domain/markets/portfolio';
import { accountValueHistory, type ValuePoint } from '@/domain/markets/valueHistory';
import { INSTRUMENTS } from '@/domain/scenarios/marketData';
import type { AppState } from './appState';

const caches = new WeakMap<AppState, Map<string, unknown>>();

function memo<T>(state: AppState, key: string, compute: () => T): T {
  let cache = caches.get(state);
  if (!cache) {
    cache = new Map();
    caches.set(state, cache);
  }
  if (!cache.has(key)) cache.set(key, compute());
  return cache.get(key) as T;
}

export const selectPortfolio = (state: AppState): PortfolioView =>
  memo(state, 'portfolio', () => portfolioView(state.ledger, state.investing.orders, state.clock.today));

/** Latest close and recent change for every instrument, in catalogue order. */
export const selectQuotes = (state: AppState): Quote[] =>
  memo(state, `quotes:${state.clock.today}`, () => INSTRUMENTS.map((instrument) => quote(instrument, state.clock.today)));

/** The brokerage account's value at each close since it opened, next to the money put in. */
export const selectValueHistory = (state: AppState): ValuePoint[] =>
  memo(state, 'value-history', () => accountValueHistory(state.ledger, state.clock.today));
