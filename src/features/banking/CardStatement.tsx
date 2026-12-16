import { formatDate, formatMonth } from '@/domain/core/dates';
import { formatMoney, formatPercentFromBps } from '@/domain/core/money';
import { UTILIZATION_GUIDELINE_BPS, type CardStatement, type StatementStatus } from '@/domain/credit/statements';
import { useAppState } from '@/app/SimulationProvider';
import { selectCardSummary } from '@/services/selectors';
import { Explain } from '@/ui/Explain';
import { Badge, Callout, DetailList, Section } from '@/ui/Layout';
import { Meter } from '@/ui/Meter';
import { ScrollRegion } from '@/ui/ScrollRegion';

export const STATUS: Record<StatementStatus, { label: string; tone: 'neutral' | 'positive' | 'negative' | 'warning' | 'primary' }> = {
  no_balance: { label: 'Nothing owed', tone: 'neutral' },
  open: { label: 'Payment due', tone: 'primary' },
  paid_in_full: { label: 'Paid in full', tone: 'positive' },
  minimum_met: { label: 'Minimum met, balance carried', tone: 'warning' },
  missed: { label: 'Missed', tone: 'negative' },
};

export const statementLabel = (s: CardStatement) => (s.carriedIn ? 'Opening balance' : formatMonth(s.month));

const years = (months: number) => (months < 12 ? `${months} month${months === 1 ? '' : 's'}` : `${months} months (about ${Math.round(months / 12)} year${Math.round(months / 12) === 1 ? '' : 's'})`);

/** The statement view for a profile credit card. Every figure comes from the ledger through the card selector. */
export function CardStatementSection({ cardId, guided }: { cardId: string; guided: boolean }) {
  const summary = useAppState((s) => selectCardSummary(s, cardId));
  if (!summary) return null;
  const { latest, policy } = summary;
  const lateFee = Math.min(policy.lateFee, latest.minimumDue);

  const message = (() => {
    switch (latest.status) {
      case 'no_balance':
        return <Callout tone="success">Nothing was owed on this statement, so there is nothing to pay.</Callout>;
      case 'paid_in_full':
        return <Callout tone="success" title="Statement paid in full">Purchases in the current cycle won’t be charged interest while you keep paying each statement in full.</Callout>;
      case 'open':
        return (
          <Callout tone="info" title={`Due ${formatDate(latest.due)}`}>
            Pay <span className="num font-medium">{formatMoney(summary.statementRemaining)}</span> by then to pay this statement in full and avoid interest on purchases.{' '}
            {summary.minimumRemaining > 0
              ? <>The minimum is <span className="num font-medium">{formatMoney(summary.minimumRemaining)}</span>; paying less than that brings a late fee of {formatMoney(lateFee)}.</>
              : <>The minimum is already covered.</>}
          </Callout>
        );
      case 'minimum_met':
        return <Callout tone="caution" title="Part of the statement is still owed">The minimum was paid, so there is no late fee. Because the statement wasn’t paid in full, interest is charged on this cycle’s average daily balance when it closes on {formatDate(summary.currentCycle.close)}.</Callout>;
      case 'missed':
        return <Callout tone="danger" title="Minimum payment missed">Less than the minimum was paid by {formatDate(latest.due)}, so a late fee was charged and this cycle is charged interest. Pay at least the next minimum on time to avoid another fee.</Callout>;
    }
  })();

  return (
    <Section id="card-statement" title="Statement" description="Statements close on the last day of each month. Payment is due 25 days later.">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-serif text-lg font-semibold text-ink">{latest.carriedIn ? 'Opening balance' : `${formatMonth(latest.month)} statement`}</h3>
            <Badge tone={STATUS[latest.status].tone}>{STATUS[latest.status].label}</Badge>
          </div>
          <DetailList
            items={[
              ['Statement closed', formatDate(latest.close)],
              ['Statement balance', <span className="num">{formatMoney(latest.closingBalance)}</span>],
              ['Minimum payment', <span className="num">{formatMoney(latest.minimumDue)}</span>],
              ['Payment due', formatDate(latest.due)],
              ['Paid since the statement closed', <span className="num">{formatMoney(latest.paidByDue)}</span>],
            ]}
          />
          {message}
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="font-serif text-lg font-semibold text-ink">Utilization</h3>
          <Meter
            value={summary.utilization.bps}
            max={10_000}
            tone={summary.utilization.bps > UTILIZATION_GUIDELINE_BPS ? 'warning' : 'positive'}
            label="Current credit utilization"
            valueText={`${formatPercentFromBps(summary.utilization.bps)} of the ${formatMoney(policy.creditLimit)} limit`}
          />
          <p className="text-sm text-ink">
            Now: <span className="num font-medium">{formatPercentFromBps(summary.utilization.bps)}</span> ({formatMoney(summary.balance)} of {formatMoney(policy.creditLimit)}).
            At the last statement: <span className="num font-medium">{formatPercentFromBps(latest.utilizationBps)}</span>, the figure issuers usually report.
          </p>
          <p className="text-sm text-muted">Keeping utilization under {formatPercentFromBps(UTILIZATION_GUIDELINE_BPS)} is a common rule of thumb. Finance Sandbox does not calculate a credit score.</p>
          <DetailList
            items={[
              ['Current cycle', `${formatDate(summary.currentCycle.start, 'short')} to ${formatDate(summary.currentCycle.close)}`],
              ['New charges this cycle', <span className="num">{formatMoney(summary.newCharges)}</span>],
              ['Available credit', <span className="num">{formatMoney(summary.availableCredit)}</span>],
            ]}
          />
        </div>
      </div>

      {summary.payoff ? (
        <div className="mt-6 border-t border-rule pt-5">
          <h3 className="font-serif text-lg font-semibold text-ink">Minimum payments vs. paying in full</h3>
          <p className="mt-2 max-w-prose text-sm text-ink">
            {summary.payoff.minimumOnly.months === null
              ? 'Paying only the minimum would not pay off this balance.'
              : <>Paying only the minimum on the <span className="num">{formatMoney(summary.payoff.inFull)}</span> statement balance, with no new purchases, would take about {years(summary.payoff.minimumOnly.months)} and cost about <span className="num font-medium">{formatMoney(summary.payoff.minimumOnly.totalInterest)}</span> in interest.</>}{' '}
            Paying it in full by the due date costs nothing in interest.
          </p>
          <p className="mt-1 text-xs text-muted">Projection, simplified: interest at {formatPercentFromBps(policy.aprBps, 2)} APR ÷ 12 each month, and this card’s minimum-payment rule.</p>
        </div>
      ) : null}

      <div className="mt-6 border-t border-rule pt-5">
        <h3 className="font-serif text-lg font-semibold text-ink">Statement history</h3>
        <ScrollRegion label="Statement history" className="mt-2">
          <table className="w-full min-w-[36rem] text-sm">
            <caption className="sr-only">Credit card statements, newest first</caption>
            <thead>
              <tr className="border-b border-rule text-left text-xs text-muted">
                <th scope="col" className="py-2 pr-3 font-medium">Statement</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Balance</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Interest</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Fees</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Minimum</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Paid by due date</th>
                <th scope="col" className="py-2 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {summary.history.map((s) => (
                <tr key={`${s.month}-${s.carriedIn}`} className="border-b border-rule last:border-0">
                  <th scope="row" className="py-2 pr-3 text-left font-medium text-ink">{statementLabel(s)}</th>
                  <td className="num py-2 pr-3 text-right">{formatMoney(s.closingBalance)}</td>
                  <td className="num py-2 pr-3 text-right">{formatMoney(s.interest)}</td>
                  <td className="num py-2 pr-3 text-right">{formatMoney(s.fees)}</td>
                  <td className="num py-2 pr-3 text-right">{formatMoney(s.minimumDue)}</td>
                  <td className="num py-2 pr-3 text-right">{s.status === 'open' ? `${formatMoney(s.paidByDue)} so far` : formatMoney(s.paidByDue)}</td>
                  <td className="py-2 text-right"><Badge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </div>

      {guided ? (
        <div className="mt-5 flex flex-col gap-3">
          <Explain conceptId="statement-balance" />
          <Explain conceptId="grace-period" />
          <Explain conceptId="minimum-payment" />
          <Explain conceptId="credit-utilization" />
        </div>
      ) : null}
    </Section>
  );
}
