import { describe, expect, it } from 'vitest';
import { dollars } from '../core/money';
import { baseLedger, ctx, fundedLedger, key } from '../testing/fixtures';
import { computeBalances, getBalance, rebuildProjection, reconcile, recordTransaction, runningBalances, settlePending, voidPending, type TransactionDraft } from './ledger';
import { SYS } from './systemAccounts';

const draft = (overrides: Partial<TransactionDraft> = {}): TransactionDraft => ({
  type: 'deposit',
  description: 'Test deposit',
  effectiveDate: '2026-12-01',
  idempotencyKey: key(),
  source: { context: 'banking' },
  entries: [
    { accountId: 'chk', direction: 'debit', amount: 10000 },
    { accountId: SYS.funding, direction: 'credit', amount: 10000 },
  ],
  ...overrides,
});

describe('ledger posting', () => {
  it('posts balanced entries and updates natural-sign balances', () => {
    const result = recordTransaction(baseLedger(), draft(), ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(getBalance(result.value.ledger, 'chk').posted).toBe(10000);
    expect(getBalance(result.value.ledger, SYS.funding).posted).toBe(10000);
    expect(result.value.transaction.status).toBe('posted');
    expect(result.value.transaction.id).toBe('txn_000001');
  });

  it('rejects unbalanced transactions without changing state', () => {
    const ledger = baseLedger();
    const result = recordTransaction(ledger, draft({ entries: [
      { accountId: 'chk', direction: 'debit', amount: 10000 },
      { accountId: SYS.funding, direction: 'credit', amount: 9999 },
    ] }), ctx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('UNBALANCED_TRANSACTION');
    expect(ledger.transactions).toHaveLength(0);
  });

  it('rejects fractional, zero and negative amounts', () => {
    for (const amount of [0, -100, 10.5]) {
      const result = recordTransaction(baseLedger(), draft({ entries: [
        { accountId: 'chk', direction: 'debit', amount },
        { accountId: SYS.funding, direction: 'credit', amount },
      ] }), ctx);
      expect(result.ok).toBe(false);
    }
  });

  it('rejects unknown accounts and single-entry transactions', () => {
    expect(recordTransaction(baseLedger(), draft({ entries: [{ accountId: 'chk', direction: 'debit', amount: 1 }] }), ctx).ok).toBe(false);
    expect(recordTransaction(baseLedger(), draft({ entries: [
      { accountId: 'nope', direction: 'debit', amount: 1 },
      { accountId: SYS.funding, direction: 'credit', amount: 1 },
    ] }), ctx).ok).toBe(false);
  });

  it('is idempotent: the same key and content returns the original transaction', () => {
    const d = draft();
    const first = recordTransaction(baseLedger(), d, ctx);
    if (!first.ok) throw new Error('expected ok');
    const second = recordTransaction(first.value.ledger, d, ctx);
    if (!second.ok) throw new Error('expected ok');
    expect(second.value.duplicate).toBe(true);
    expect(second.value.transaction.id).toBe(first.value.transaction.id);
    expect(second.value.ledger.transactions).toHaveLength(1);
    expect(getBalance(second.value.ledger, 'chk').posted).toBe(10000);
  });

  it('rejects a reused idempotency key with different content', () => {
    const d = draft();
    const first = recordTransaction(baseLedger(), d, ctx);
    if (!first.ok) throw new Error('expected ok');
    const conflict = recordTransaction(first.value.ledger, { ...d, description: 'Different' }, ctx);
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('isolates challenge accounts from the profile and from other challenges', () => {
    const mixProfile = recordTransaction(baseLedger(), draft({
      source: { context: 'exercise', challengeId: 'ch1' },
      entries: [
        { accountId: 'ch1:chk', direction: 'debit', amount: 100 },
        { accountId: 'chk', direction: 'credit', amount: 100 },
      ],
    }), ctx);
    expect(mixProfile.ok).toBe(false);
    if (!mixProfile.ok) expect(mixProfile.error.code).toBe('SCOPE_VIOLATION');

    const mixChallenges = recordTransaction(baseLedger(), draft({
      source: { context: 'exercise', challengeId: 'ch1' },
      entries: [
        { accountId: 'ch1:chk', direction: 'debit', amount: 100 },
        { accountId: 'ch2:chk', direction: 'credit', amount: 100 },
      ],
    }), ctx);
    expect(mixChallenges.ok).toBe(false);

    const undeclared = recordTransaction(baseLedger(), draft({
      entries: [
        { accountId: 'ch1:chk', direction: 'debit', amount: 100 },
        { accountId: SYS.funding, direction: 'credit', amount: 100 },
      ],
    }), ctx);
    expect(undeclared.ok).toBe(false);

    const valid = recordTransaction(baseLedger(), draft({
      source: { context: 'exercise', challengeId: 'ch1' },
      entries: [
        { accountId: 'ch1:chk', direction: 'debit', amount: 100 },
        { accountId: SYS.funding, direction: 'credit', amount: 100 },
      ],
    }), ctx);
    expect(valid.ok).toBe(true);
  });

  it('keeps pending transactions out of posted balances but reduces available', () => {
    const funded = fundedLedger();
    const pending = recordTransaction(funded, draft({
      type: 'bill_payment',
      status: 'pending',
      effectiveDate: '2026-12-05',
      entries: [
        { accountId: 'sys:expense:utilities', direction: 'debit', amount: dollars(120) },
        { accountId: 'chk', direction: 'credit', amount: dollars(120) },
      ],
    }), ctx);
    if (!pending.ok) throw new Error(pending.error.message);
    const balance = getBalance(pending.value.ledger, 'chk');
    expect(balance.posted).toBe(dollars(2000));
    expect(balance.pending).toBe(-dollars(120));
    expect(balance.available).toBe(dollars(1880));

    const settled = settlePending(pending.value.ledger, pending.value.transaction.id, { ...ctx, today: '2026-12-05' });
    if (!settled.ok) throw new Error(settled.error.message);
    expect(getBalance(settled.value.ledger, 'chk').posted).toBe(dollars(1880));
    expect(settled.value.transaction.postedOn).toBe('2026-12-05');
    expect(reconcile(settled.value.ledger).ok).toBe(true);

    // Posted transactions cannot be settled or voided again.
    expect(settlePending(settled.value.ledger, pending.value.transaction.id, ctx).ok).toBe(false);
    expect(voidPending(settled.value.ledger, pending.value.transaction.id, 'x').ok).toBe(false);
  });

  it('voided pending transactions never touch balances', () => {
    const funded = fundedLedger();
    const pending = recordTransaction(funded, draft({
      status: 'pending',
      entries: [
        { accountId: 'sys:expense:utilities', direction: 'debit', amount: 500 },
        { accountId: 'chk', direction: 'credit', amount: 500 },
      ],
    }), ctx);
    if (!pending.ok) throw new Error('expected ok');
    const voided = voidPending(pending.value.ledger, pending.value.transaction.id, 'Cancelled');
    if (!voided.ok) throw new Error('expected ok');
    expect(getBalance(voided.value.ledger, 'chk')).toMatchObject({ posted: dollars(2000), available: dollars(2000), pending: 0 });
    expect(voided.value.transaction.status).toBe('voided');
  });
});

describe('reconciliation', () => {
  it('passes for a healthy ledger and reports trial balance totals', () => {
    const report = reconcile(fundedLedger());
    expect(report.ok).toBe(true);
    expect(report.totalDebits).toBe(report.totalCredits);
    expect(report.postedTransactionCount).toBe(4);
  });

  it('detects a tampered balance projection and can rebuild it', () => {
    const ledger = fundedLedger();
    const tampered = { ...ledger, projection: { postedNet: { ...ledger.projection.postedNet, chk: 999_999_99 } } };
    const report = reconcile(tampered);
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.kind === 'projection_mismatch' && i.accountId === 'chk')).toBe(true);
    expect(reconcile(rebuildProjection(tampered)).ok).toBe(true);
  });

  it('detects a tampered (unbalanced) historical entry', () => {
    const ledger = fundedLedger();
    const [first, ...rest] = ledger.transactions;
    const broken = { ...first!, entries: [{ ...first!.entries[0]!, amount: first!.entries[0]!.amount + 1 }, ...first!.entries.slice(1)] };
    const report = reconcile({ ...ledger, transactions: [broken, ...rest] });
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.kind === 'unbalanced_transaction')).toBe(true);
  });

  it('computes running balances that end at the posted balance', () => {
    const ledger = fundedLedger();
    const rows = runningBalances(ledger, 'chk');
    expect(rows.at(-1)?.balance).toBe(computeBalances(ledger).chk?.posted);
  });
});
