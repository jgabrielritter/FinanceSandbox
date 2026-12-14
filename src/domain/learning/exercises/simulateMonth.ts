/**
 * Runs the learner's plan through one simulated month using isolated
 * challenge accounts. Every outcome is a real, balanced ledger posting made
 * through the transaction processor — consequences are never fabricated.
 */
import { addDays, type SimDate } from '../../core/dates';
import { allocate, formatMoney, simpleInterest, type Cents } from '../../core/money';
import { fail, ok, type Result } from '../../core/result';
import { classForKind } from '../../ledger/accounts';
import { computeBalances, openAccount } from '../../ledger/ledger';
import { processCommand, type CommandInput, type FinancialCommand } from '../../ledger/processor';
import { SPENDING_CATEGORIES } from '../../ledger/systemAccounts';
import type { Account, AccountKind, AccountTerms, LedgerState } from '../../ledger/types';
import { estimateTakeHome } from '../../paycheck/takeHome';
import { FIRST_PAYCHECK, type FirstPaycheckDefinition, type FirstPaycheckSubmission } from './firstPaycheck';

export type TimelineOutcome = 'received' | 'paid' | 'transferred' | 'paid_with_card' | 'partially_funded' | 'missed' | 'covered_by_savings' | 'covered_mixed';

export interface TimelineEvent {
  date: SimDate;
  label: string;
  amount: Cents;
  outcome: TimelineOutcome;
  explanation: string;
  transactionIds: string[];
}

export interface MonthOutcome {
  challengeId: string;
  accountIds: { checking: string; savings: string; card: string; loan: string };
  timeline: TimelineEvent[];
  ending: { checking: Cents; savings: Cents; card: Cents; loan: Cents };
  loanInterestPaid: Cents;
  loanPrincipalPaid: Cents;
  /** Projected interest on the card balance over the next 30 days if not paid off. */
  cardInterestProjection: Cents;
  surpriseCoveredBy: 'savings' | 'checking' | 'credit_card' | 'mixed' | 'unpaid';
  missedObligations: string[];
}

export interface SimulateOptions {
  challengeId: string;
  recordedAt: string;
}

function challengeAccount(challengeId: string, suffix: string, name: string, kind: AccountKind, openedOn: SimDate, terms?: AccountTerms): Account {
  return {
    id: `${challengeId}:${suffix}`,
    name,
    class: classForKind(kind),
    kind,
    scope: 'challenge',
    challengeId,
    status: 'open',
    currency: 'USD',
    openedOn,
    institution: 'Sandbox Bank (challenge)',
    ...(terms ? { terms } : {}),
  };
}

export function simulateFirstPaycheckMonth(
  initial: LedgerState,
  submission: FirstPaycheckSubmission,
  options: SimulateOptions,
  definition: FirstPaycheckDefinition = FIRST_PAYCHECK,
): Result<{ ledger: LedgerState; outcome: MonthOutcome }> {
  const { challengeId, recordedAt } = options;
  const openedOn = '2026-12-01';
  const ids = { checking: `${challengeId}:checking`, savings: `${challengeId}:savings`, card: `${challengeId}:card`, loan: `${challengeId}:loan` };
  const accounts: Account[] = [
    challengeAccount(challengeId, 'checking', 'Challenge Checking', 'checking', openedOn),
    challengeAccount(challengeId, 'savings', 'Challenge Savings', 'savings', openedOn, { type: 'deposit', apyBps: 0 }),
    challengeAccount(challengeId, 'card', 'Challenge Credit Card', 'credit_card', openedOn, { type: 'credit_card', aprBps: definition.creditCard.aprBps, creditLimit: definition.creditCard.limit, minimumPayment: 25_00 }),
    challengeAccount(challengeId, 'loan', 'Challenge Student Loan', 'loan', openedOn, {
      type: 'loan',
      aprBps: definition.studentLoan.aprBps,
      originalPrincipal: definition.studentLoan.balance,
      termMonths: definition.studentLoan.termMonths,
      scheduledPayment: definition.studentLoan.minimumPayment,
      interestPaidThrough: definition.studentLoan.interestPaidThrough,
      loanType: 'student',
    }),
  ];

  let ledger = initial;
  for (const account of accounts) {
    if (ledger.accounts[account.id]) return fail('INVALID_STATE', 'This attempt has already been simulated');
    const opened = openAccount(ledger, account);
    if (!opened.ok) return opened;
    ledger = opened.value;
  }

  const source = { context: 'exercise' as const, challengeId, attemptId: challengeId };
  let sequence = 0;
  const post = (command: CommandInput, date: SimDate): Result<string> => {
    sequence += 1;
    const full = { ...command, idempotencyKey: `${challengeId}:${sequence}`, source, date } as FinancialCommand;
    const result = processCommand(ledger, full, { recordedAt, today: date });
    if (!result.ok) return result;
    ledger = result.value.ledger;
    return ok(result.value.transaction.id);
  };
  const available = (accountId: string) => computeBalances(ledger)[accountId]?.available ?? 0;
  const posted = (accountId: string) => computeBalances(ledger)[accountId]?.posted ?? 0;
  const cardRoom = () => definition.creditCard.limit - posted(ids.card);

  for (const [accountId, amount] of [[ids.savings, definition.startingSavings], [ids.loan, definition.studentLoan.balance]] as const) {
    const result = post({ kind: 'opening_balance', accountId, amount, description: 'Scenario starting balance' }, openedOn);
    if (!result.ok) return result;
  }

  const timeline: TimelineEvent[] = [];
  const missed: string[] = [];
  const day = (n: number): SimDate => addDays(definition.startDate, n - 1);
  const a = submission.allocations;

  const spend = (label: string, category: string, amount: Cents, date: SimDate, kind: 'expense' | 'bill_payment' = 'expense'): Result<void> => {
    if (amount <= 0) return ok(undefined);
    if (available(ids.checking) >= amount) {
      const result = post({ kind, fromAccountId: ids.checking, amount, categoryAccountId: category, payee: label, description: label }, date);
      if (!result.ok) return result;
      timeline.push({ date, label, amount, outcome: 'paid', explanation: 'Paid from checking.', transactionIds: [result.value] });
      return ok(undefined);
    }
    if (cardRoom() >= amount) {
      const result = post({ kind: 'expense', fromAccountId: ids.card, amount, categoryAccountId: category, payee: label, description: `${label} (credit card)` }, date);
      if (!result.ok) return result;
      timeline.push({ date, label, amount, outcome: 'paid_with_card', explanation: 'Checking could not cover this, so it went on the credit card and became debt.', transactionIds: [result.value] });
      return ok(undefined);
    }
    missed.push(label);
    timeline.push({ date, label, amount, outcome: 'missed', explanation: 'Neither checking nor the card had room. In real life this could mean late fees or going without.', transactionIds: [] });
    return ok(undefined);
  };

  type Step = { date: SimDate; run: () => Result<void> };
  const steps: Step[] = [];
  const takeHome = estimateTakeHome(definition.grossAnnual).netMonthly;

  steps.push({ date: day(1), run: () => {
    const result = post({ kind: 'income', accountId: ids.checking, amount: takeHome, payer: 'Employer (fictional)', description: 'Paycheck — one month of take-home pay' }, day(1));
    if (!result.ok) return result;
    timeline.push({ date: day(1), label: 'Take-home pay deposited', amount: takeHome, outcome: 'received', explanation: 'Net pay after the estimated taxes and deductions.', transactionIds: [result.value] });
    return ok(undefined);
  } });
  steps.push({ date: day(1), run: () => spend('Rent', SPENDING_CATEGORIES.housing, a.housing, day(1), 'bill_payment') });
  steps.push({ date: day(2), run: () => {
    const planned = a.emergency;
    if (planned <= 0) return ok(undefined);
    const amount = Math.min(planned, Math.max(0, available(ids.checking)));
    if (amount <= 0) {
      timeline.push({ date: day(2), label: 'Emergency savings transfer', amount: planned, outcome: 'missed', explanation: 'There was no money left in checking to save.', transactionIds: [] });
      return ok(undefined);
    }
    const result = post({ kind: 'transfer', fromAccountId: ids.checking, toAccountId: ids.savings, amount, description: 'Pay yourself first — emergency savings' }, day(2));
    if (!result.ok) return result;
    timeline.push({
      date: day(2), label: 'Emergency savings transfer', amount, outcome: amount < planned ? 'partially_funded' : 'transferred',
      explanation: amount < planned ? `Only part of the planned ${planned / 100} could be saved.` : 'Saved at the start of the month, before discretionary spending.',
      transactionIds: [result.value],
    });
    return ok(undefined);
  } });
  steps.push({ date: day(2), run: () => spend('Transportation', SPENDING_CATEGORIES.transportation, a.transportation, day(2)) });
  steps.push({ date: day(5), run: () => spend('Utilities & phone', SPENDING_CATEGORIES.utilities, a.utilities, day(5), 'bill_payment') });
  steps.push({ date: day(5), run: () => {
    const amount = a.debt;
    const label = 'Student loan payment';
    const minimum = definition.studentLoan.minimumPayment;
    if (amount <= 0 || available(ids.checking) < amount) {
      missed.push(label);
      timeline.push({ date: day(5), label, amount: Math.max(amount, minimum), outcome: 'missed', explanation: 'The required payment was not made. Lenders can charge late fees and report missed payments to credit bureaus.', transactionIds: [] });
      return ok(undefined);
    }
    const result = post({ kind: 'loan_payment', fromAccountId: ids.checking, loanAccountId: ids.loan, amount, description: label }, day(5));
    if (!result.ok) {
      missed.push(label);
      timeline.push({ date: day(5), label, amount, outcome: 'missed', explanation: result.error.message, transactionIds: [] });
      return ok(undefined);
    }
    const txn = ledger.transactions.find((t) => t.id === result.value)!;
    const interest = txn.details?.interest ?? 0;
    const principal = txn.details?.principal ?? 0;
    if (amount < minimum) missed.push('Full minimum loan payment');
    timeline.push({
      date: day(5), label, amount, outcome: amount < minimum ? 'partially_funded' : 'paid',
      explanation: `${formatMoney(interest)} went to interest and ${formatMoney(principal)} reduced the principal.${amount < minimum ? ' This is below the required minimum.' : ''}`,
      transactionIds: [result.value],
    });
    return ok(undefined);
  } });
  allocate(a.groceries, [1, 1, 1, 1]).forEach((amount, i) => {
    const date = day(3 + i * 7);
    steps.push({ date, run: () => spend(`Groceries (week ${i + 1})`, SPENDING_CATEGORIES.groceries, amount, date) });
  });
  for (const line of submission.customLines) {
    const date = line.group === 'needs' ? day(6) : day(12);
    steps.push({ date, run: () => spend(line.name, line.group === 'needs' ? SPENDING_CATEGORIES.other : SPENDING_CATEGORIES.personal, line.amount, date) });
  }
  allocate(a.discretionary, [1, 1, 1]).forEach((amount, i) => {
    const date = day(8 + i * 7);
    steps.push({ date, run: () => spend(`Discretionary spending (${i + 1} of 3)`, SPENDING_CATEGORIES.entertainment, amount, date) });
  });

  let surpriseCoveredBy: MonthOutcome['surpriseCoveredBy'] = 'unpaid';
  const surpriseDate = day(definition.surpriseExpense.day);
  steps.push({ date: surpriseDate, run: () => {
    const total = definition.surpriseExpense.amount;
    const label = definition.surpriseExpense.description;
    const transactionIds: string[] = [];
    const fromSavings = Math.min(total, Math.max(0, available(ids.savings)));
    if (fromSavings > 0) {
      const moved = post({ kind: 'transfer', fromAccountId: ids.savings, toAccountId: ids.checking, amount: fromSavings, description: 'Emergency fund withdrawal' }, surpriseDate);
      if (!moved.ok) return moved;
      transactionIds.push(moved.value);
    }
    const fromChecking = Math.min(total, Math.max(0, available(ids.checking)));
    if (fromChecking > 0) {
      const paid = post({ kind: 'expense', fromAccountId: ids.checking, amount: fromChecking, categoryAccountId: SPENDING_CATEGORIES.health, payee: 'Dental clinic (fictional)', description: label }, surpriseDate);
      if (!paid.ok) return paid;
      transactionIds.push(paid.value);
    }
    const remainder = total - fromChecking;
    let onCard = 0;
    if (remainder > 0 && cardRoom() >= remainder) {
      const charged = post({ kind: 'expense', fromAccountId: ids.card, amount: remainder, categoryAccountId: SPENDING_CATEGORIES.health, payee: 'Dental clinic (fictional)', description: `${label} (credit card)` }, surpriseDate);
      if (!charged.ok) return charged;
      transactionIds.push(charged.value);
      onCard = remainder;
    }
    const unpaid = remainder - onCard;
    const fromOtherChecking = Math.max(0, fromChecking - fromSavings);
    if (unpaid > 0) {
      surpriseCoveredBy = 'unpaid';
      missed.push(label);
    } else if (fromSavings === total) surpriseCoveredBy = 'savings';
    else if (onCard === total) surpriseCoveredBy = 'credit_card';
    else if (fromOtherChecking === total) surpriseCoveredBy = 'checking';
    else surpriseCoveredBy = 'mixed';
    const explanation = {
      savings: 'Your emergency fund covered the full cost — no new debt.',
      checking: 'Leftover checking money covered it, but that money was not set aside on purpose.',
      credit_card: 'With no cash available, the full cost went on the credit card.',
      mixed: `Covered by ${fromSavings > 0 ? `${formatMoney(fromSavings)} of savings` : 'no savings'}${fromOtherChecking > 0 ? `, ${formatMoney(fromOtherChecking)} of leftover checking` : ''}${onCard > 0 ? ` and ${formatMoney(onCard)} of credit-card debt` : ''}.`,
      unpaid: 'Part of the bill could not be paid at all.',
    }[surpriseCoveredBy];
    timeline.push({
      date: surpriseDate, label, amount: total,
      outcome: surpriseCoveredBy === 'savings' ? 'covered_by_savings' : surpriseCoveredBy === 'credit_card' ? 'paid_with_card' : surpriseCoveredBy === 'unpaid' ? 'missed' : surpriseCoveredBy === 'checking' ? 'paid' : 'covered_mixed',
      explanation, transactionIds,
    });
    return ok(undefined);
  } });

  // Stable sort by date keeps the authored priority order within a day.
  const ordered = steps.map((s, i) => ({ ...s, i })).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.i - y.i));
  for (const step of ordered) {
    const result = step.run();
    if (!result.ok) return result;
  }

  const loanTxn = timeline.find((e) => e.label === 'Student loan payment' && e.transactionIds.length > 0);
  const loanDetails = loanTxn ? ledger.transactions.find((t) => t.id === loanTxn.transactionIds[0])?.details : undefined;
  const ending = { checking: posted(ids.checking), savings: posted(ids.savings), card: posted(ids.card), loan: posted(ids.loan) };
  return ok({
    ledger,
    outcome: {
      challengeId,
      accountIds: ids,
      timeline,
      ending,
      loanInterestPaid: loanDetails?.interest ?? 0,
      loanPrincipalPaid: loanDetails?.principal ?? 0,
      cardInterestProjection: simpleInterest(ending.card, definition.creditCard.aprBps, 30),
      surpriseCoveredBy,
      missedObligations: [...new Set(missed)],
    },
  });
}

