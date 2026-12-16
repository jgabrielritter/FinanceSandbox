/**
 * Version 1 → 2 (December 2026).
 *
 * 1. `learning.drafts` becomes required. Data saved before exercise drafts
 *    existed has no draft list; it gets an empty one.
 * 2. Card issuer charges are backfilled. Version 1 releases before the credit
 *    module did not post statement interest or late fees, so a profile whose
 *    clock had already passed a cycle close or a due date is missing those
 *    charges (KNOWN-ISSUES #19). The step replays the days on which the clock
 *    would have posted them, in date order, through the same helper the clock
 *    uses. Idempotency keys make this safe on data that already has them.
 *
 * The step never edits or removes a transaction. If the ledger fails its
 * integrity checks the backfill is skipped, and the loader then reports the
 * integrity problem as it would for current data.
 */
import { compareDates, formatDate, isSimDate, type SimDate } from '@/domain/core/dates';
import { formatMoney } from '@/domain/core/money';
import { fail, ok } from '@/domain/core/result';
import { cardChargeDays } from '@/domain/credit/statements';
import { rebuildProjection, reconcile } from '@/domain/ledger/ledger';
import type { LedgerState } from '@/domain/ledger/types';
import type { AppState } from '../appState';
import { postDueCardCharges } from '../operations';
import type { MigrationStep, PersistedDocument } from './index';

/** Structural check for a version 1 save, matching what version 1 releases accepted on load. */
function isV1Document(doc: PersistedDocument): boolean {
  const v = doc as Partial<Record<keyof AppState, unknown>>;
  const ledger = v.ledger as Partial<LedgerState> | undefined;
  const clock = v.clock as { today?: unknown } | undefined;
  return (
    doc.schemaVersion === 1
    && typeof ledger === 'object' && ledger !== null
    && typeof ledger.accounts === 'object' && ledger.accounts !== null
    && Array.isArray(ledger.transactions)
    && typeof clock === 'object' && clock !== null && isSimDate(clock.today)
    && typeof v.budget === 'object' && v.budget !== null
    && typeof v.learning === 'object' && v.learning !== null
    && typeof v.settings === 'object' && v.settings !== null
    && typeof v.profile === 'object' && v.profile !== null
  );
}

export const v1ToV2: MigrationStep = {
  from: 1,
  to: 2,
  description: 'Adds an empty exercise-draft list where missing and posts card interest and late fees the clock had skipped',
  migrate(doc, { now }) {
    if (!isV1Document(doc)) return fail('UNREADABLE', 'This is not a version 1 Finance Sandbox save');
    // Shape checked above; version 1 is AppState with `learning.drafts` optional.
    const state = doc as unknown as AppState;
    const notes: string[] = [];

    const learning = state.learning.drafts === undefined ? { ...state.learning, drafts: {} } : state.learning;
    if (learning !== state.learning) notes.push('Added an empty list of saved exercise drafts');

    let ledger = state.ledger;
    const report = reconcile(ledger);
    const projectionOnly = !report.ok && report.issues.every((issue) => issue.kind === 'projection_mismatch');
    if (projectionOnly) ledger = rebuildProjection(ledger);
    if (report.ok || projectionOnly) {
      const backfilled = backfillCardCharges(ledger, state.clock.today, now);
      ledger = backfilled.ledger;
      notes.push(...backfilled.notes);
    } else {
      notes.push('Card charges were not checked because the saved ledger failed its integrity checks');
    }

    const next: AppState = { ...state, schemaVersion: 2, learning, ledger };
    return ok({ doc: next as unknown as PersistedDocument, notes });
  },
};

function backfillCardCharges(ledger: LedgerState, through: SimDate, now: string): { ledger: LedgerState; notes: string[] } {
  const days = new Set<SimDate>();
  for (const account of Object.values(ledger.accounts)) {
    if (account.scope !== 'profile' || account.kind !== 'credit_card') continue;
    for (const day of cardChargeDays(ledger, account.id, through)) days.add(day);
  }
  let next = ledger;
  const notes: string[] = [];
  for (const day of [...days].sort(compareDates)) {
    const result = postDueCardCharges(next, day, now);
    next = result.ledger;
    for (const t of result.posted) {
      const cardEntry = t.entries.find((e) => next.accounts[e.accountId]?.kind === 'credit_card');
      const name = cardEntry ? next.accounts[cardEntry.accountId]!.name : 'the card';
      notes.push(`${t.type === 'fee' ? 'Late fee' : 'Interest'} of ${formatMoney(cardEntry?.amount ?? 0)} posted to ${name}, dated ${formatDate(t.effectiveDate)}`);
    }
  }
  return { ledger: next, notes };
}
