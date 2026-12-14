/**
 * Fixed-rate installment loan math. The level payment uses floating-point
 * exponentiation once and is rounded to the cent; the schedule itself is built
 * in integer cents so it always pays the balance to exactly zero.
 */
import { applyRatio, type BasisPoints, type Cents } from '../core/money';

export function levelPayment(principal: Cents, aprBps: BasisPoints, termMonths: number): Cents {
  if (termMonths <= 0) throw new Error('Term must be positive');
  if (aprBps === 0) return Math.ceil(principal / termMonths);
  const r = aprBps / 10_000 / 12;
  const payment = (principal * r) / (1 - (1 + r) ** -termMonths);
  return Math.round(payment);
}

export interface AmortizationRow {
  period: number;
  payment: Cents;
  interest: Cents;
  principal: Cents;
  balance: Cents;
}

/** Monthly schedule using a 1/12 periodic rate. The final payment absorbs rounding. */
export function amortizationSchedule(principal: Cents, aprBps: BasisPoints, termMonths: number): AmortizationRow[] {
  const payment = levelPayment(principal, aprBps, termMonths);
  const rows: AmortizationRow[] = [];
  let balance = principal;
  for (let period = 1; period <= termMonths && balance > 0; period += 1) {
    const interest = applyRatio(balance, aprBps, 120_000);
    const due = period === termMonths ? balance + interest : Math.min(payment, balance + interest);
    const principalPart = due - interest;
    balance -= principalPart;
    rows.push({ period, payment: due, interest, principal: principalPart, balance });
  }
  return rows;
}

export function totalInterest(schedule: readonly AmortizationRow[]): Cents {
  return schedule.reduce((total, row) => total + row.interest, 0);
}
