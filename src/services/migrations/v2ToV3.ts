/**
 * Version 2 → 3 (December 2026): the investing simulator.
 *
 * Adds `investing`, the brokerage order list and watchlist, with no orders and
 * the default watchlist. Nothing in the ledger changes: the brokerage account
 * is opened later, by the learner.
 */
import { fail, ok } from '@/domain/core/result';
import { emptyInvestingState } from '@/domain/markets/orders';
import type { MigrationStep, PersistedDocument } from './index';

function isV2Document(doc: PersistedDocument): boolean {
  const v = doc as Record<string, unknown>;
  const ledger = v.ledger as { accounts?: unknown; transactions?: unknown } | undefined;
  const learning = v.learning as { drafts?: unknown } | undefined;
  return (
    doc.schemaVersion === 2
    && typeof ledger === 'object' && ledger !== null
    && typeof ledger.accounts === 'object' && ledger.accounts !== null
    && Array.isArray(ledger.transactions)
    && typeof learning === 'object' && learning !== null
    && typeof learning.drafts === 'object' && learning.drafts !== null
    && typeof v.clock === 'object' && v.clock !== null
    && typeof v.profile === 'object' && v.profile !== null
  );
}

export const v2ToV3: MigrationStep = {
  from: 2,
  to: 3,
  description: 'Adds an empty list of brokerage orders and a starting watchlist for the investing simulator',
  migrate(doc) {
    if (!isV2Document(doc)) return fail('UNREADABLE', 'This is not a version 2 Finance Sandbox save');
    // Version 2 releases never wrote `investing`; keep one that is somehow already well formed rather than drop orders.
    const existing = doc.investing as { orders?: unknown; watchlist?: unknown } | undefined;
    if (existing && Array.isArray(existing.orders) && Array.isArray(existing.watchlist)) return ok({ doc: { ...doc, schemaVersion: 3 }, notes: [] });
    return ok({ doc: { ...doc, schemaVersion: 3, investing: emptyInvestingState() }, notes: ['Added the investing simulator (no orders yet)'] });
  },
};
