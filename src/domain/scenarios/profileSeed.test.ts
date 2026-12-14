import { describe, expect, it } from 'vitest';
import { dollars } from '../core/money';
import { computeBalances, reconcile } from '../ledger/ledger';
import { financialSnapshot, monthlyCashFlow, PROFILE_SCOPE } from '../identity/summary';
import { computeBudgetView } from '../budget/budget';
import { createProfileSeed, PROFILE_ACCOUNTS as A } from './profileSeed';

const seed = createProfileSeed('2026-12-14T00:00:00.000Z');

describe('profile seed', () => {
  it('builds a reconciled ledger entirely through postings', () => {
    const report = reconcile(seed.ledger);
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it('produces the documented starting balances', () => {
    const b = computeBalances(seed.ledger);
    expect(b[A.checking]).toMatchObject({ posted: dollars(2079.79), available: dollars(2014.8), pending: -dollars(64.99) });
    expect(b[A.savings]!.posted).toBe(dollars(4564.15));
    expect(b[A.card]!.posted).toBe(dollars(180.82));
    expect(b[A.wallet]!.posted).toBe(dollars(60));
  });

  it('values the fictional retirement holdings at the latest synthetic price', () => {
    const snapshot = financialSnapshot(seed.ledger, PROFILE_SCOPE, seed.today);
    const retirement = snapshot.accounts.find((v) => v.account.id === A.retirement)!;
    // 24 × 114.85 + 18 × 47.92 = 2756.40 + 862.56
    expect(retirement.holdingsValue).toBe(dollars(3618.96));
    expect(retirement.balance.posted).toBe(dollars(3600 - 2697.6 - 865.8));
    expect(snapshot.investmentCostBasis).toBe(dollars(2697.6 + 865.8));
    expect(snapshot.unrealizedGain).toBe(dollars(3618.96 - 3563.4));
    expect(snapshot.valuationAsOf).toBe('2026-11-30');
  });

  it('reports net worth as assets minus liabilities, all from the ledger', () => {
    const s = financialSnapshot(seed.ledger, PROFILE_SCOPE, seed.today);
    expect(s.cash).toBe(dollars(2079.79 + 4564.15 + 60));
    expect(s.liabilities).toBe(dollars(180.82) + computeBalances(seed.ledger)[A.studentLoan]!.posted);
    expect(s.netWorth).toBe(s.totalAssets - s.liabilities);
    expect(s.pendingOutflows).toBe(dollars(64.99));
  });

  it('computes November cash flow and budget actuals from postings', () => {
    const flow = monthlyCashFlow(seed.ledger, PROFILE_SCOPE, '2026-11');
    expect(flow.income).toBe(dollars(2011.87 * 2) + 1415);
    expect(flow.expensesByCategory.find((e) => e.accountId === 'sys:expense:housing')?.amount).toBe(dollars(1450));
    expect(flow.savedToSavings).toBe(dollars(300));
    const view = computeBudgetView(seed.ledger, PROFILE_SCOPE, seed.budget, '2026-11');
    const groceries = view.groups.flatMap((g) => g.lines).find((l) => l.category.id === 'groceries')!;
    expect(groceries.actual).toBe(dollars(86.42 + 104.77 + 91.36 + 112.9));
    const loan = view.groups.flatMap((g) => g.lines).find((l) => l.category.id === 'student-loan')!;
    expect(loan.actual).toBe(dollars(238.76));
    expect(loan.status).toBe('near_limit');
    expect(view.unallocated).toBe(view.plannedIncome - view.totalPlanned);
  });

  it('excludes opening balances from cash flow', () => {
    const flow = monthlyCashFlow(seed.ledger, PROFILE_SCOPE, '2026-11');
    expect(flow.incomeBySource.some((s) => s.accountId === 'sys:opening')).toBe(false);
  });
});
