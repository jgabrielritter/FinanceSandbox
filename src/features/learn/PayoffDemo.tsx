import { useId, useState } from 'react';
import { dollars, formatMoney, formatPercentFromBps, parseMoney, toDecimalString } from '@/domain/core/money';
import { CARD_DEFAULTS, projectPayoff, type PayoffProjection } from '@/domain/credit/statements';
import { MoneyField } from '@/ui/Field';
import { SimulatedTag } from '@/ui/Simulated';
import { ScrollRegion } from '@/ui/ScrollRegion';

const duration = (p: PayoffProjection) => {
  if (p.months === null) return 'Never: the payment doesn’t cover the interest';
  const years = Math.floor(p.months / 12);
  const months = p.months % 12;
  return [years ? `${years} year${years === 1 ? '' : 's'}` : '', months ? `${months} month${months === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ') || '0 months';
};

/**
 * Compares paying only the minimum with a fixed monthly payment. The
 * projection is computed in the domain (projectPayoff); this only collects
 * inputs and renders the result.
 */
export function PayoffDemo({ balanceCents, aprBps, minimumFloorCents, fixedPaymentCents }: { balanceCents: number; aprBps: number; minimumFloorCents: number; fixedPaymentCents: number }) {
  const [balanceText, setBalanceText] = useState(toDecimalString(balanceCents));
  const [paymentText, setPaymentText] = useState(toDecimalString(fixedPaymentCents));
  const balance = parseMoney(balanceText);
  const payment = parseMoney(paymentText);
  const balanceOk = balance !== null && balance > 0 && balance <= dollars(100_000);
  const paymentOk = payment !== null && payment > 0 && payment <= dollars(100_000);
  const used = balanceOk ? balance : balanceCents;
  const policy = { minimumFloor: minimumFloorCents, minimumPaymentBps: CARD_DEFAULTS.minimumPaymentBps };
  const minimum = projectPayoff(used, aprBps, { type: 'minimum', policy });
  const fixed = projectPayoff(used, aprBps, { type: 'fixed', amount: paymentOk ? payment : fixedPaymentCents });
  const captionId = useId();
  const rows: Array<[string, PayoffProjection]> = [['Minimum payments only', minimum], [`Fixed ${formatMoney(paymentOk ? payment : fixedPaymentCents)} a month`, fixed]];
  return (
    <figure className="rounded-[var(--radius-panel)] border border-rule bg-surface p-5" aria-labelledby={captionId}>
      <figcaption id={captionId} className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-serif text-lg font-semibold text-ink">Payoff comparison at {formatPercentFromBps(aprBps, 2)} APR</span>
        <SimulatedTag>Projection</SimulatedTag>
      </figcaption>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <MoneyField label="Card balance" value={balanceText} onChange={(e) => setBalanceText(e.target.value)} error={balanceOk || balanceText === '' ? undefined : 'Enter a balance between $1 and $100,000'} />
        <MoneyField label="Fixed monthly payment" value={paymentText} onChange={(e) => setPaymentText(e.target.value)} error={paymentOk || paymentText === '' ? undefined : 'Enter a payment between $1 and $100,000'} />
      </div>
      <ScrollRegion label="Payoff comparison" className="mt-4">
        <table className="w-full min-w-[28rem] text-sm">
          <caption className="sr-only">Time and interest to pay off {formatMoney(used)}</caption>
          <thead>
            <tr className="border-b border-rule text-left text-xs text-muted">
              <th scope="col" className="py-1.5 font-medium">Plan</th>
              <th scope="col" className="py-1.5 font-medium">First payment</th>
              <th scope="col" className="py-1.5 font-medium">Time to pay off</th>
              <th scope="col" className="py-1.5 text-right font-medium">Total interest</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, p]) => (
              <tr key={label} className="border-b border-rule last:border-0">
                <th scope="row" className="py-2 pr-3 text-left font-medium text-ink">{label}</th>
                <td className="num py-2 pr-3">{formatMoney(p.firstPayment)}</td>
                <td className="py-2 pr-3">{duration(p)}</td>
                <td className="num py-2 text-right">{p.months === null ? 'Keeps growing' : formatMoney(p.totalInterest)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <p className="mt-3 text-sm text-muted">
        Assumes no new purchases and interest at APR ÷ 12 each month (a simplification of daily interest). The minimum is the larger of {formatMoney(minimumFloorCents)} or 1% of the balance plus that month’s interest.
      </p>
    </figure>
  );
}
