/**
 * Property: for any card history saved without issuer charges (as releases
 * before the credit module saved it), the version 1 → 2 upgrade posts exactly
 * the interest and late fees the clock would have posted day by day, and
 * upgrading data that already has them adds nothing.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays } from '@/domain/core/dates';
import { reconcile } from '@/domain/ledger/ledger';
import { processCommand, type FinancialCommand } from '@/domain/ledger/processor';
import type { LedgerState } from '@/domain/ledger/types';
import { activityFor, CARD, cardScenario, RECORDED_AT, scenarioEnd, scenarioLedger, type CardScenario } from '@/domain/testing/cardScenario';
import { PROPERTY_TIMEOUT, propertyParams } from '@/domain/testing/property';
import type { AppState } from '../appState';
import { createInitialState, postDueCardCharges } from '../operations';
import { migrate, type PersistedDocument } from './index';

const NOW = '2026-12-15T09:00:00.000Z';

const charges = (ledger: LedgerState) => ledger.transactions
  .filter((t) => (t.type === 'interest_charged' || t.type === 'fee') && t.entries.some((e) => e.accountId === CARD))
  .map((t) => ({ key: t.idempotencyKey, type: t.type, date: t.effectiveDate, amount: t.entries[0]!.amount }));

/** What a release without issuer charges saved: the learner's activity only, decided from charge-free statements. */
function withoutCharges(s: CardScenario): { ledger: LedgerState; activity: Array<{ day: string; command: FinancialCommand }> } {
  let ledger = scenarioLedger(s);
  const activity: Array<{ day: string; command: FinancialCommand }> = [];
  for (let i = 0; i <= s.days; i += 1) {
    const day = addDays(s.openedOn, i);
    for (const command of activityFor(ledger, s, day)) {
      const result = processCommand(ledger, command, { recordedAt: RECORDED_AT, today: day });
      if (!result.ok) continue;
      ledger = result.value.ledger;
      activity.push({ day, command });
    }
  }
  return { ledger, activity };
}

/** The same activity with the clock posting issuer charges each day first. Null if the charges made some activity impossible. */
function withClock(s: CardScenario, activity: Array<{ day: string; command: FinancialCommand }>): LedgerState | null {
  let ledger = scenarioLedger(s);
  for (let i = 0; i <= s.days; i += 1) {
    const day = addDays(s.openedOn, i);
    ledger = postDueCardCharges(ledger, day, RECORDED_AT).ledger;
    for (const { command } of activity.filter((a) => a.day === day)) {
      const result = processCommand(ledger, command, { recordedAt: RECORDED_AT, today: day });
      if (!result.ok) return null;
      ledger = result.value.ledger;
    }
  }
  return ledger;
}

function v1Document(ledger: LedgerState, today: string): PersistedDocument {
  const base = createInitialState(NOW);
  const { drafts: _drafts, ...learning } = base.learning;
  return { ...base, schemaVersion: 1, ledger, clock: { today }, learning } as unknown as PersistedDocument;
}

describe('version 1 → 2 backfill (property)', () => {
  it('posts the same charges as the clock, for any card history', () => {
    fc.assert(fc.property(cardScenario(0.4), (s) => {
      const saved = withoutCharges(s);
      const clock = withClock(s, saved.activity);
      // Charges raise the balance, so a later payment or purchase the learner made can become invalid
      // in the charged history; such histories cannot have happened with the clock, so they are skipped.
      fc.pre(clock !== null);
      const result = migrate(v1Document(saved.ledger, scenarioEnd(s)), { now: NOW });
      if (result.kind !== 'migrated') throw new Error(`expected migrated, got ${result.kind}`);
      const upgraded = (result.doc as unknown as AppState).ledger;
      expect(reconcile(upgraded).issues).toEqual([]);
      expect(charges(upgraded)).toEqual(charges(clock!));
      // Nothing the learner did is touched; charges are only appended.
      expect(upgraded.transactions.slice(0, saved.ledger.transactions.length)).toEqual(saved.ledger.transactions);
      expect(result.steps[0]!.notes.filter((n) => n.startsWith('Interest') || n.startsWith('Late fee'))).toHaveLength(charges(clock!).length);
    }), propertyParams(150));
  }, PROPERTY_TIMEOUT);

  it('adds nothing to a card history that already has its charges', () => {
    fc.assert(fc.property(cardScenario(0.4), (s) => {
      const saved = withoutCharges(s);
      const clock = withClock(s, saved.activity);
      fc.pre(clock !== null);
      const result = migrate(v1Document(clock!, scenarioEnd(s)), { now: NOW });
      if (result.kind !== 'migrated') throw new Error('expected migrated');
      expect((result.doc as unknown as AppState).ledger).toEqual(clock);
    }), propertyParams(100));
  }, PROPERTY_TIMEOUT);
});

describe('migration runner (property)', () => {
  const KINDS = ['current', 'migrated', 'newer', 'unrecognized', 'failed'];

  it('never throws, whatever is in storage', () => {
    fc.assert(fc.property(fc.jsonValue(), (raw) => {
      expect(KINDS).toContain(migrate(raw, { now: NOW }).kind);
    }), propertyParams(1_000));
  }, PROPERTY_TIMEOUT);

  it('never throws on damaged version 1 saves', () => {
    const base = createInitialState(NOW) as unknown as Record<string, unknown>;
    const damaged = fc.record({
      drop: fc.subarray(Object.keys(base)),
      replace: fc.dictionary(fc.constantFrom(...Object.keys(base)), fc.jsonValue(), { maxKeys: 3 }),
    });
    fc.assert(fc.property(damaged, ({ drop, replace }) => {
      const doc: Record<string, unknown> = { ...base, ...replace, schemaVersion: 1 };
      for (const key of drop) if (key !== 'schemaVersion') delete doc[key];
      expect(KINDS).toContain(migrate(doc, { now: NOW }).kind);
    }), propertyParams(500));
  }, PROPERTY_TIMEOUT);
});
