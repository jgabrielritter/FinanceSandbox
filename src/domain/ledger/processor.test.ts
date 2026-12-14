import { describe, expect, it } from 'vitest';
import { dollars } from '../core/money';
import { computePositions, sharesToUnits } from '../holdings/positions';
import { ctx, fundedLedger, key, profileSource, run } from '../testing/fixtures';
import { getBalance, reconcile, reversalFor } from './ledger';
import { accruedLoanInterest, cancelPending, processCommand, reverse, settleDuePending, type FinancialCommand } from './processor';
import { SPENDING_CATEGORIES, SYS } from './systemAccounts';

const exec = (ledger = fundedLedger(), command: FinancialCommand) => processCommand(ledger, command, ctx);

describe('transaction processor', () => {
  it('deposits virtual funds', () => {
    const ledger = run(fundedLedger(), { kind: 'deposit', accountId: 'chk', amount: dollars(250), idempotencyKey: key(), source: profileSource });
    expect(getBalance(ledger, 'chk').posted).toBe(dollars(2250));
    expect(reconcile(ledger).ok).toBe(true);
  });

  it('transfers between accounts without changing total cash', () => {
    const before = fundedLedger();
    const after = run(before, { kind: 'transfer', fromAccountId: 'chk', toAccountId: 'sav', amount: dollars(300.55), idempotencyKey: key(), source: profileSource });
    expect(getBalance(after, 'chk').posted).toBe(dollars(1699.45));
    expect(getBalance(after, 'sav').posted).toBe(dollars(5300.55));
    expect(getBalance(after, 'chk').posted + getBalance(after, 'sav').posted).toBe(dollars(7000));
  });

  it('blocks overdrafts and transfers to the same account', () => {
    const over = exec(undefined, { kind: 'transfer', fromAccountId: 'chk', toAccountId: 'sav', amount: dollars(2000.01), idempotencyKey: key(), source: profileSource });
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error.code).toBe('INSUFFICIENT_FUNDS');
    const same = exec(undefined, { kind: 'transfer', fromAccountId: 'chk', toAccountId: 'chk', amount: 100, idempotencyKey: key(), source: profileSource });
    expect(same.ok).toBe(false);
  });

  it('records income and expenses against categories', () => {
    let ledger = run(fundedLedger(), { kind: 'income', accountId: 'chk', amount: dollars(2011.87), payer: 'Employer', idempotencyKey: key(), source: profileSource });
    ledger = run(ledger, { kind: 'expense', fromAccountId: 'chk', amount: dollars(84.12), categoryAccountId: SPENDING_CATEGORIES.groceries, payee: 'Market', idempotencyKey: key(), source: profileSource });
    expect(getBalance(ledger, 'chk').posted).toBe(dollars(2000 + 2011.87 - 84.12));
    expect(getBalance(ledger, SYS.salary).posted).toBe(dollars(2011.87));
    expect(getBalance(ledger, SPENDING_CATEGORIES.groceries).posted).toBe(dollars(84.12));
  });

  it('charges expenses to a credit card up to its limit', () => {
    const ledger = run(fundedLedger(), { kind: 'expense', fromAccountId: 'card', amount: dollars(600), categoryAccountId: SPENDING_CATEGORIES.other, payee: 'Shop', idempotencyKey: key(), source: profileSource });
    expect(getBalance(ledger, 'card').posted).toBe(dollars(1000));
    const over = exec(ledger, { kind: 'expense', fromAccountId: 'card', amount: 1, categoryAccountId: SPENDING_CATEGORIES.other, payee: 'Shop', idempotencyKey: key(), source: profileSource });
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error.code).toBe('CREDIT_LIMIT_EXCEEDED');
  });

  it('pays a credit card and refuses overpayment', () => {
    const ledger = run(fundedLedger(), { kind: 'credit_card_payment', fromAccountId: 'chk', cardAccountId: 'card', amount: dollars(150), idempotencyKey: key(), source: profileSource });
    expect(getBalance(ledger, 'card').posted).toBe(dollars(250));
    const over = exec(ledger, { kind: 'credit_card_payment', fromAccountId: 'chk', cardAccountId: 'card', amount: dollars(250.01), idempotencyKey: key(), source: profileSource });
    expect(over.ok).toBe(false);
  });

  it('splits loan payments into principal and interest and advances the interest date', () => {
    const ledger = fundedLedger();
    expect(accruedLoanInterest(ledger, 'loan', '2026-12-01')).toBe(9945);
    const result = exec(ledger, { kind: 'loan_payment', fromAccountId: 'chk', loanAccountId: 'loan', amount: dollars(238.76), idempotencyKey: key(), source: profileSource });
    if (!result.ok) throw new Error(result.error.message);
    const { transaction, ledger: after } = result.value;
    expect(transaction.details).toMatchObject({ interest: 9945, principal: 23876 - 9945, interestDays: 30 });
    expect(getBalance(after, 'loan').posted).toBe(dollars(22000) - (23876 - 9945));
    expect(getBalance(after, SYS.interestExpense).posted).toBe(9945);
    expect(getBalance(after, 'chk').posted).toBe(dollars(2000) - 23876);
    const terms = after.accounts.loan!.terms;
    expect(terms?.type === 'loan' && terms.interestPaidThrough).toBe('2026-12-01');
    expect(accruedLoanInterest(after, 'loan', '2026-12-01')).toBe(0);
    expect(reconcile(after).ok).toBe(true);
  });

  it('requires a loan payment to cover accrued interest', () => {
    const result = exec(undefined, { kind: 'loan_payment', fromAccountId: 'chk', loanAccountId: 'loan', amount: dollars(50), idempotencyKey: key(), source: profileSource });
    expect(result.ok).toBe(false);
  });

  it('schedules future bill payments as pending and settles them when due', () => {
    let ledger = run(fundedLedger(), {
      kind: 'bill_payment', fromAccountId: 'chk', amount: dollars(89.99), categoryAccountId: SPENDING_CATEGORIES.utilities, payee: 'Power Co.', scheduledDate: '2026-12-05', idempotencyKey: key(), source: profileSource,
    });
    expect(getBalance(ledger, 'chk')).toMatchObject({ posted: dollars(2000), available: dollars(1910.01) });
    const early = settleDuePending(ledger, { ...ctx, today: '2026-12-04' });
    expect(early.settled).toHaveLength(0);
    const due = settleDuePending(ledger, { ...ctx, today: '2026-12-05' });
    expect(due.settled).toHaveLength(1);
    ledger = due.ledger;
    expect(getBalance(ledger, 'chk')).toMatchObject({ posted: dollars(1910.01), available: dollars(1910.01) });
  });

  it('counts scheduled payments against available funds', () => {
    const ledger = run(fundedLedger(), {
      kind: 'bill_payment', fromAccountId: 'chk', amount: dollars(1500), categoryAccountId: SPENDING_CATEGORIES.housing, payee: 'Landlord', scheduledDate: '2026-12-10', idempotencyKey: key(), source: profileSource,
    });
    const transfer = exec(ledger, { kind: 'transfer', fromAccountId: 'chk', toAccountId: 'sav', amount: dollars(600), idempotencyKey: key(), source: profileSource });
    expect(transfer.ok).toBe(false);
  });

  it('cancels a scheduled payment', () => {
    const scheduled = exec(undefined, {
      kind: 'bill_payment', fromAccountId: 'chk', amount: dollars(10), categoryAccountId: SPENDING_CATEGORIES.utilities, payee: 'Water', scheduledDate: '2026-12-09', idempotencyKey: key(), source: profileSource,
    });
    if (!scheduled.ok) throw new Error('expected ok');
    const cancelled = cancelPending(scheduled.value.ledger, scheduled.value.transaction.id);
    if (!cancelled.ok) throw new Error('expected ok');
    expect(getBalance(cancelled.value.ledger, 'chk').available).toBe(dollars(2000));
  });

  it('does not double-post a retried request', () => {
    const command: FinancialCommand = { kind: 'deposit', accountId: 'chk', amount: dollars(10), idempotencyKey: key(), source: profileSource };
    const first = exec(undefined, command);
    if (!first.ok) throw new Error('expected ok');
    const retry = exec(first.value.ledger, command);
    if (!retry.ok) throw new Error('expected ok');
    expect(retry.value.duplicate).toBe(true);
    expect(getBalance(retry.value.ledger, 'chk').posted).toBe(dollars(2010));
    const conflict = exec(first.value.ledger, { ...command, amount: dollars(11) });
    expect(conflict.ok).toBe(false);
  });

  it('reverses a posted expense with a compensating entry, preserving history', () => {
    const spent = exec(undefined, { kind: 'expense', fromAccountId: 'chk', amount: dollars(40), categoryAccountId: SPENDING_CATEGORIES.dining, payee: 'Cafe', idempotencyKey: key(), source: profileSource });
    if (!spent.ok) throw new Error('expected ok');
    const reversed = reverse(spent.value.ledger, spent.value.transaction.id, { idempotencyKey: key(), reason: 'Duplicate charge' }, ctx);
    if (!reversed.ok) throw new Error(reversed.error.message);
    const after = reversed.value.ledger;
    expect(getBalance(after, 'chk').posted).toBe(dollars(2000));
    expect(after.transactions.find((t) => t.id === spent.value.transaction.id)?.status).toBe('posted');
    expect(reversalFor(after, spent.value.transaction.id)?.type).toBe('reversal');
    const again = reverse(after, spent.value.transaction.id, { idempotencyKey: key(), reason: 'again' }, ctx);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe('ALREADY_REVERSED');
  });

  it('refuses a reversal that would overdraw an account', () => {
    let ledger = run(fundedLedger(), { kind: 'deposit', accountId: 'sav', amount: dollars(100), idempotencyKey: 'dep', source: profileSource });
    const deposit = ledger.transactions.at(-1)!;
    ledger = run(ledger, { kind: 'transfer', fromAccountId: 'sav', toAccountId: 'chk', amount: dollars(5100), idempotencyKey: key(), source: profileSource });
    const result = reverse(ledger, deposit.id, { idempotencyKey: key(), reason: 'test' }, ctx);
    expect(result.ok).toBe(false);
  });

  it('does not allow reversing loan payments or trades', () => {
    const paid = exec(undefined, { kind: 'loan_payment', fromAccountId: 'chk', loanAccountId: 'loan', amount: dollars(300), idempotencyKey: key(), source: profileSource });
    if (!paid.ok) throw new Error('expected ok');
    const result = reverse(paid.value.ledger, paid.value.transaction.id, { idempotencyKey: key(), reason: 'x' }, ctx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('NOT_REVERSIBLE');
  });

  it('buys and sells securities with average-cost basis and realized gains', () => {
    let ledger = run(fundedLedger(), { kind: 'deposit', accountId: 'brk', amount: dollars(1000), idempotencyKey: key(), source: profileSource });
    ledger = run(ledger, { kind: 'investment_buy', cashAccountId: 'brk', securitiesAccountId: 'brk:sec', instrumentId: 'FUND', quantityUnits: sharesToUnits(10), priceCents: dollars(50), fee: 0, idempotencyKey: key(), source: { context: 'brokerage' } });
    ledger = run(ledger, { kind: 'investment_buy', cashAccountId: 'brk', securitiesAccountId: 'brk:sec', instrumentId: 'FUND', quantityUnits: sharesToUnits(5), priceCents: dollars(56), fee: 0, idempotencyKey: key(), source: { context: 'brokerage' } });
    expect(getBalance(ledger, 'brk').posted).toBe(dollars(1000 - 500 - 280));
    expect(computePositions(ledger)[0]).toMatchObject({ quantityUnits: sharesToUnits(15), costBasis: dollars(780) });

    ledger = run(ledger, { kind: 'investment_sell', cashAccountId: 'brk', securitiesAccountId: 'brk:sec', instrumentId: 'FUND', quantityUnits: sharesToUnits(6), priceCents: dollars(60), fee: dollars(1), idempotencyKey: key(), source: { context: 'brokerage' } });
    // Average cost = 52/share; basis removed 312; proceeds 360; gain 48; fee 1.
    const sale = ledger.transactions.at(-1)!;
    expect(sale.details).toMatchObject({ costBasisRemoved: dollars(312), realizedGain: dollars(48) });
    expect(getBalance(ledger, 'brk').posted).toBe(dollars(220 + 359));
    expect(getBalance(ledger, SYS.realizedGains).posted).toBe(dollars(48));
    expect(computePositions(ledger)[0]).toMatchObject({ quantityUnits: sharesToUnits(9), costBasis: dollars(468) });
    expect(reconcile(ledger).ok).toBe(true);

    const oversell = exec(ledger, { kind: 'investment_sell', cashAccountId: 'brk', securitiesAccountId: 'brk:sec', instrumentId: 'FUND', quantityUnits: sharesToUnits(10), priceCents: dollars(60), fee: 0, idempotencyKey: key(), source: { context: 'brokerage' } });
    expect(oversell.ok).toBe(false);
  });

  it('records interest, dividends and fees explicitly', () => {
    let ledger = run(fundedLedger(), { kind: 'interest_earned', accountId: 'sav', amount: 1644, idempotencyKey: key(), source: { context: 'system' } });
    ledger = run(ledger, { kind: 'fee', accountId: 'chk', amount: 500, reason: 'Paper statement', idempotencyKey: key(), source: profileSource });
    ledger = run(ledger, { kind: 'interest_charged', accountId: 'card', amount: 766, idempotencyKey: key(), source: { context: 'system' } });
    ledger = run(ledger, { kind: 'dividend', cashAccountId: 'brk', instrumentId: 'FUND', amount: 312, idempotencyKey: key(), source: { context: 'brokerage' } });
    expect(getBalance(ledger, 'sav').posted).toBe(dollars(5000) + 1644);
    expect(getBalance(ledger, 'chk').posted).toBe(dollars(2000) - 500);
    expect(getBalance(ledger, 'card').posted).toBe(dollars(400) + 766);
    expect(getBalance(ledger, 'brk').posted).toBe(312);
    expect(reconcile(ledger).ok).toBe(true);
  });

  it('rejects invalid amounts at the boundary', () => {
    for (const amount of [0, -1, 1.5, Number.NaN]) {
      const result = exec(undefined, { kind: 'deposit', accountId: 'chk', amount, idempotencyKey: key(), source: profileSource });
      expect(result.ok).toBe(false);
    }
  });

  it('keeps the trial balance at zero after a long random-but-deterministic sequence', () => {
    let ledger = fundedLedger();
    const amounts = [1234, 99, 50000, 7, 31415, 2718, 100, 4500];
    amounts.forEach((amount, i) => {
      const cmd: FinancialCommand = i % 2 === 0
        ? { kind: 'transfer', fromAccountId: 'sav', toAccountId: 'chk', amount, idempotencyKey: key(), source: profileSource }
        : { kind: 'expense', fromAccountId: 'chk', amount, categoryAccountId: SPENDING_CATEGORIES.other, payee: 'x', idempotencyKey: key(), source: profileSource };
      ledger = run(ledger, cmd);
    });
    const report = reconcile(ledger);
    expect(report.ok).toBe(true);
    expect(report.totalDebits).toBe(report.totalCredits);
  });
});
