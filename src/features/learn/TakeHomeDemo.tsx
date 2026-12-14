import { useId, useState } from 'react';
import { estimateTakeHome } from '@/domain/paycheck/takeHome';
import { dollars, formatMoney, formatPercentFromBps, parseMoney } from '@/domain/core/money';
import { MoneyField } from '@/ui/Field';
import { SimulatedTag } from '@/ui/Simulated';

/**
 * Interactive take-home calculator. All arithmetic lives in the domain
 * (estimateTakeHome); this component only collects the salary and renders.
 */
export function TakeHomeDemo({ grossAnnualCents }: { grossAnnualCents: number }) {
  const [text, setText] = useState(String(grossAnnualCents / 100));
  const parsed = parseMoney(text);
  const valid = parsed !== null && parsed > 0 && parsed <= dollars(1_000_000);
  const estimate = estimateTakeHome(valid ? parsed : grossAnnualCents);
  const captionId = useId();
  return (
    <figure className="rounded-[var(--radius-panel)] border border-rule bg-surface p-5" aria-labelledby={captionId}>
      <figcaption id={captionId} className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-serif text-lg font-semibold text-ink">Take-home pay estimate</span>
        <SimulatedTag>Estimate</SimulatedTag>
      </figcaption>
      <div className="mt-4 grid gap-6 md:grid-cols-[14rem_1fr]">
        <MoneyField
          label="Annual gross salary"
          value={text}
          onChange={(e) => setText(e.target.value)}
          error={valid || text === '' ? undefined : 'Enter a salary between $1 and $1,000,000'}
          hint="Try a different salary to see how deductions change."
        />
        <table className="w-full text-sm">
          <caption className="sr-only">Annual deductions and take-home pay for a gross salary of {formatMoney(estimate.grossAnnual)}</caption>
          <thead>
            <tr className="border-b border-rule text-left text-xs text-muted">
              <th scope="col" className="py-1.5 font-medium">Line</th>
              <th scope="col" className="py-1.5 text-right font-medium">Per year</th>
              <th scope="col" className="py-1.5 text-right font-medium">Per month</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-rule">
              <th scope="row" className="py-2 text-left font-medium text-ink">Gross pay</th>
              <td className="num py-2 text-right">{formatMoney(estimate.grossAnnual)}</td>
              <td className="num py-2 text-right">{formatMoney(estimate.grossMonthly)}</td>
            </tr>
            {estimate.deductions.map((line) => (
              <tr key={line.id} className="border-b border-rule">
                <th scope="row" className="py-2 text-left font-normal text-muted">
                  {line.label}
                  <span className="block text-xs">{line.explanation}</span>
                </th>
                <td className="num py-2 text-right align-top text-negative">−{formatMoney(line.annual)}</td>
                <td className="num py-2 text-right align-top text-negative">−{formatMoney(Math.round(line.annual / 12))}</td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="py-2 text-left font-semibold text-ink">Take-home pay</th>
              <td className="num py-2 text-right font-semibold">{formatMoney(estimate.netAnnual)}</td>
              <td className="num py-2 text-right font-semibold">{formatMoney(estimate.netMonthly)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-muted">
        Deductions total {formatPercentFromBps(estimate.effectiveRateBps, 1)} of gross pay. Each of 26 biweekly paychecks would be about {formatMoney(estimate.netPerPaycheck)}.{' '}
        {estimate.assumptions.label}: {estimate.assumptions.provenance}
      </p>
    </figure>
  );
}
