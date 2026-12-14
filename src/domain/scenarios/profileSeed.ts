/**
 * Seed for the learner's persistent simulated profile. Balances are never
 * written directly: the seed opens accounts and posts commands through the
 * transaction processor, so the starting state is itself an auditable ledger
 * history. All names and figures are fictional.
 */
import { dollars, type Cents } from '../core/money';
import type { SimDate } from '../core/dates';
import { classForKind } from '../ledger/accounts';
import { createLedger, openAccount } from '../ledger/ledger';
import { processCommand, type CommandInput, type FinancialCommand } from '../ledger/processor';
import { SPENDING_CATEGORIES, systemAccounts } from '../ledger/systemAccounts';
import type { Account, AccountKind, AccountTerms, LedgerState } from '../ledger/types';
import { defaultSpendingCategories, type BudgetCategory, type BudgetState } from '../budget/budget';
import type { SavingsGoal } from '../identity/summary';
import { sharesToUnits } from '../holdings/positions';
import { estimateTakeHome } from '../paycheck/takeHome';

export const SEED_VERSION = 1;
export const SEED_START_DATE: SimDate = '2026-12-01';
export const INSTITUTION = 'Sandbox Bank';

export const PROFILE_ACCOUNTS = {
  checking: 'pf:checking',
  savings: 'pf:savings',
  wallet: 'pf:wallet',
  card: 'pf:card',
  studentLoan: 'pf:student-loan',
  retirement: 'pf:retirement',
  retirementHoldings: 'pf:retirement:holdings',
} as const;

export interface Payee {
  id: string;
  name: string;
  categoryAccountId: string;
}

export const PAYEES: Payee[] = [
  { id: 'rent', name: 'Maplewood Apartments', categoryAccountId: SPENDING_CATEGORIES.housing },
  { id: 'power', name: 'Riverside Power & Light', categoryAccountId: SPENDING_CATEGORIES.utilities },
  { id: 'internet', name: 'Lumen Fiber Internet', categoryAccountId: SPENDING_CATEGORIES.utilities },
  { id: 'phone', name: 'Northwind Mobile', categoryAccountId: SPENDING_CATEGORIES.utilities },
  { id: 'insurance', name: 'Keystone Renters Insurance', categoryAccountId: SPENDING_CATEGORIES.insurance },
  { id: 'gym', name: 'Summit Fitness', categoryAccountId: SPENDING_CATEGORIES.health },
  { id: 'streaming', name: 'Streamline Media', categoryAccountId: SPENDING_CATEGORIES.subscriptions },
];

export interface ProfileSeed {
  ledger: LedgerState;
  budget: BudgetState;
  goals: SavingsGoal[];
  today: SimDate;
}

function profileAccount(id: string, name: string, kind: AccountKind, extra: { mask?: string; terms?: AccountTerms; parentAccountId?: string; institution?: string } = {}): Account {
  return {
    id,
    name,
    class: classForKind(kind),
    kind,
    scope: 'profile',
    status: 'open',
    currency: 'USD',
    openedOn: '2026-10-01',
    institution: extra.institution ?? INSTITUTION,
    ...extra,
  };
}

function must<T>(result: { ok: true; value: T } | { ok: false; error: { message: string } }, context: string): T {
  if (!result.ok) throw new Error(`Seed failed (${context}): ${result.error.message}`);
  return result.value;
}

export function createProfileSeed(recordedAt: string): ProfileSeed {
  let ledger = createLedger();
  for (const account of systemAccounts('2026-01-01')) ledger = must(openAccount(ledger, account), account.id);
  const A = PROFILE_ACCOUNTS;
  const accounts: Account[] = [
    profileAccount(A.checking, 'Everyday Checking', 'checking', { mask: '4821' }),
    profileAccount(A.savings, 'High-Yield Savings', 'savings', { mask: '7730', terms: { type: 'deposit', apyBps: 400 } }),
    profileAccount(A.wallet, 'Cash on hand', 'cash', { institution: 'Wallet' }),
    profileAccount(A.card, 'Sandbox Rewards Card', 'credit_card', { mask: '1194', terms: { type: 'credit_card', aprBps: 2299, creditLimit: dollars(3000), minimumPayment: dollars(35) } }),
    profileAccount(A.studentLoan, 'Student Loan', 'loan', {
      mask: '0057',
      institution: 'Sandbox Lending',
      terms: { type: 'loan', aprBps: 550, originalPrincipal: dollars(22000), termMonths: 120, scheduledPayment: dollars(238.76), interestPaidThrough: '2026-11-05', loanType: 'student' },
    }),
    profileAccount(A.retirement, 'Workplace Retirement Plan', 'retirement_cash', { mask: '3310', institution: 'Sandbox Retirement Services' }),
    profileAccount(A.retirementHoldings, 'Workplace Retirement Plan — holdings', 'securities', { parentAccountId: A.retirement, institution: 'Sandbox Retirement Services' }),
  ];
  for (const account of accounts) ledger = must(openAccount(ledger, account), account.id);

  let n = 0;
  const post = (command: CommandInput, date: SimDate) => {
    n += 1;
    const full = { ...command, date, idempotencyKey: `seed:${SEED_VERSION}:${n}`, source: { context: 'seed' } } as FinancialCommand;
    ledger = must(processCommand(ledger, full, { recordedAt, today: date }), `${command.kind} on ${date}`).ledger;
  };
  const spend = (date: SimDate, amount: Cents, category: string, payee: string, from: string = A.checking) =>
    post({ kind: 'expense', fromAccountId: from, amount, categoryAccountId: category, payee }, date);
  const bill = (date: SimDate, amount: Cents, payeeId: string) => {
    const payee = PAYEES.find((p) => p.id === payeeId)!;
    post({ kind: 'bill_payment', fromAccountId: A.checking, amount, categoryAccountId: payee.categoryAccountId, payee: payee.name }, date);
  };

  // Opening balances as of Nov 1, 2026.
  post({ kind: 'opening_balance', accountId: A.checking, amount: dollars(2640), description: 'Opening balance' }, '2026-11-01');
  post({ kind: 'opening_balance', accountId: A.savings, amount: dollars(4250), description: 'Opening balance' }, '2026-11-01');
  post({ kind: 'opening_balance', accountId: A.wallet, amount: dollars(60), description: 'Opening balance' }, '2026-11-01');
  post({ kind: 'opening_balance', accountId: A.card, amount: dollars(412.37), description: 'Opening balance' }, '2026-11-01');
  post({ kind: 'opening_balance', accountId: A.studentLoan, amount: dollars(18650), description: 'Opening balance' }, '2026-11-01');
  post({ kind: 'opening_balance', accountId: A.retirement, amount: dollars(3600), description: 'Opening balance (prior contributions)' }, '2026-11-01');
  post({ kind: 'investment_buy', cashAccountId: A.retirement, securitiesAccountId: A.retirementHoldings, instrumentId: 'SBXT', quantityUnits: sharesToUnits(24), priceCents: dollars(112.4), fee: 0, description: 'Buy SBXT (fictional fund)' }, '2026-11-02');
  post({ kind: 'investment_buy', cashAccountId: A.retirement, securitiesAccountId: A.retirementHoldings, instrumentId: 'SBXB', quantityUnits: sharesToUnits(18), priceCents: dollars(48.1), fee: 0, description: 'Buy SBXB (fictional fund)' }, '2026-11-02');

  const paycheck = estimateTakeHome(dollars(65000)).netPerPaycheck;
  // November activity.
  bill('2026-11-01', dollars(1450), 'rent');
  post({ kind: 'transfer', fromAccountId: A.checking, toAccountId: A.savings, amount: dollars(300), description: 'Monthly savings transfer' }, '2026-11-02');
  spend('2026-11-03', dollars(86.42), SPENDING_CATEGORIES.groceries, 'Greenleaf Market');
  post({ kind: 'loan_payment', fromAccountId: A.checking, loanAccountId: A.studentLoan, amount: dollars(238.76) }, '2026-11-05');
  bill('2026-11-06', dollars(64.99), 'internet');
  spend('2026-11-07', dollars(42.18), SPENDING_CATEGORIES.dining, 'Corner Bistro', A.card);
  spend('2026-11-09', dollars(95), SPENDING_CATEGORIES.transportation, 'Metro Transit pass');
  spend('2026-11-10', dollars(104.77), SPENDING_CATEGORIES.groceries, 'Greenleaf Market');
  post({ kind: 'income', accountId: A.checking, amount: paycheck, payer: 'Brightpath Analytics (fictional employer)', description: 'Payroll deposit' }, '2026-11-14');
  bill('2026-11-15', dollars(48), 'phone');
  spend('2026-11-15', dollars(15.99), SPENDING_CATEGORIES.subscriptions, 'Streamline Media', A.card);
  bill('2026-11-16', dollars(18.5), 'insurance');
  spend('2026-11-17', dollars(91.36), SPENDING_CATEGORIES.groceries, 'Greenleaf Market');
  spend('2026-11-20', dollars(58.4), SPENDING_CATEGORIES.entertainment, 'Riverside Cinema', A.card);
  bill('2026-11-21', dollars(72.13), 'power');
  post({ kind: 'credit_card_payment', fromAccountId: A.checking, cardAccountId: A.card, amount: dollars(412.37), description: 'Card statement payment' }, '2026-11-22');
  spend('2026-11-24', dollars(112.9), SPENDING_CATEGORIES.groceries, 'Greenleaf Market');
  spend('2026-11-26', dollars(64.25), SPENDING_CATEGORIES.dining, 'Harvest Table', A.card);
  post({ kind: 'income', accountId: A.checking, amount: paycheck, payer: 'Brightpath Analytics (fictional employer)', description: 'Payroll deposit' }, '2026-11-28');
  spend('2026-11-29', dollars(38.75), SPENDING_CATEGORIES.personal, 'Oak & Thread');
  post({ kind: 'interest_earned', accountId: A.savings, amount: 1415, description: 'Monthly interest (4.00% APY, simplified)' }, '2026-11-30');
  // December 1.
  bill('2026-12-01', dollars(1450), 'rent');

  const today = SEED_START_DATE;
  // Scheduled (pending) bill: posts when the simulation clock reaches Dec 6.
  n += 1;
  ledger = must(processCommand(ledger, {
    kind: 'bill_payment', fromAccountId: A.checking, amount: dollars(64.99), categoryAccountId: SPENDING_CATEGORIES.utilities, payee: 'Lumen Fiber Internet', scheduledDate: '2026-12-06',
    idempotencyKey: `seed:${SEED_VERSION}:${n}`, source: { context: 'seed' },
  }, { recordedAt, today }), 'scheduled internet').ledger;

  const categories: BudgetCategory[] = [
    ...defaultSpendingCategories(),
    { id: 'emergency-savings', name: 'Emergency savings', group: 'savings', target: { type: 'savings', accountId: A.savings }, builtIn: true },
    { id: 'student-loan', name: 'Student loan', group: 'debt', target: { type: 'debt', accountId: A.studentLoan }, builtIn: true },
    { id: 'credit-card', name: 'Credit card payment', group: 'debt', target: { type: 'debt', accountId: A.card }, builtIn: true },
  ];
  const novemberLines: Array<[string, number]> = [
    ['housing', 1450], ['utilities', 190], ['groceries', 420], ['transportation', 95], ['insurance', 20], ['health', 0],
    ['dining', 120], ['entertainment', 80], ['subscriptions', 20], ['personal', 60], ['emergency-savings', 300], ['student-loan', 238.76], ['credit-card', 412.37],
  ];
  const budget: BudgetState = {
    categories,
    plans: {
      '2026-11': {
        month: '2026-11',
        plannedIncome: paycheck * 2,
        lines: novemberLines.filter(([, v]) => v > 0).map(([categoryId, amount]) => ({ categoryId, planned: dollars(amount) })),
        updatedAt: recordedAt,
      },
    },
  };

  const goals: SavingsGoal[] = [{ id: 'goal-emergency', name: 'Emergency fund', accountId: A.savings, target: dollars(10000), targetDate: '2027-12-31', createdOn: '2026-11-01' }];
  return { ledger, budget, goals, today };
}

