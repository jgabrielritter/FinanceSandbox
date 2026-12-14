import { formatDate } from '@/domain/core/dates';
import { formatMoney, formatPercentFromBps } from '@/domain/core/money';
import { CARD_PAYDOWN, type CardPaydownSubmission } from '@/domain/learning/exercises/cardPaydown';
import { MASTERY_LABELS } from '@/domain/learning/exercises/evaluateFirstPaycheck';
import type { CardTimelineOutcome } from '@/domain/learning/exercises/simulateCardPaydown';
import type { CardPaydownAttempt } from '@/domain/learning/progress';
import { Badge, Section } from '@/ui/Layout';
import { STATUS, statementLabel } from '@/features/banking/CardStatement';
import { CompareTable, CriteriaSection, OutcomeLists, ReasoningSection, ResultSummary } from './ExerciseParts';
import { ScrollRegion } from '@/ui/ScrollRegion';

const OUTCOME: Record<CardTimelineOutcome, { label: string; tone: 'positive' | 'warning' | 'negative' | 'neutral' | 'primary' }> = {
  received: { label: 'Received', tone: 'positive' },
  paid: { label: 'Paid', tone: 'neutral' },
  charged_to_card: { label: 'Charged to card', tone: 'warning' },
  card_payment: { label: 'Card payment', tone: 'primary' },
  partial_payment: { label: 'Below minimum', tone: 'negative' },
  missed: { label: 'Missed', tone: 'negative' },
  interest: { label: 'Interest', tone: 'warning' },
  late_fee: { label: 'Late fee', tone: 'negative' },
};

export const PLAN_LABELS: Record<CardPaydownSubmission['plan'], string> = {
  minimum: 'Minimum due',
  fixed: 'Fixed amount',
  statement: 'Statement balance in full',
};
export const TIMING_LABELS: Record<CardPaydownSubmission['timing'], string> = {
  after_statement: 'Soon after the statement arrives',
  due_date: 'On the due date',
};
export const EVERYDAY_LABELS: Record<CardPaydownSubmission['everyday'], string> = {
  card: 'On the credit card',
  debit: 'From checking (debit)',
};

export const planSummary = (s: CardPaydownSubmission) => (s.plan === 'fixed' ? `${formatMoney(s.fixedAmount)} a month (at least the minimum)` : PLAN_LABELS[s.plan]);

export function CardPaydownResults({ attempt }: { attempt: CardPaydownAttempt }) {
  const { evaluation, outcome } = attempt;
  return (
    <div className="flex flex-col gap-6">
      <ResultSummary number={attempt.number} evaluation={evaluation} rule="Proficiency starts at 80 points; missing a minimum payment caps the level at Developing." />
      <CriteriaSection criteria={evaluation.criteria} />

      <Section id="statements" title="Statements" description="Each statement is derived from this attempt’s challenge ledger, using the same rules as your own simulated card.">
        <ScrollRegion label="Statements">
          <table className="w-full min-w-[40rem] text-sm">
            <caption className="sr-only">Statements during the challenge</caption>
            <thead>
              <tr className="border-b border-rule text-left">
                <th scope="col" className="py-2 font-medium text-muted">Statement</th>
                <th scope="col" className="py-2 text-right font-medium text-muted">Balance</th>
                <th scope="col" className="py-2 text-right font-medium text-muted">Interest</th>
                <th scope="col" className="py-2 text-right font-medium text-muted">Fees</th>
                <th scope="col" className="py-2 text-right font-medium text-muted">Minimum</th>
                <th scope="col" className="py-2 text-right font-medium text-muted">Paid by due date</th>
                <th scope="col" className="py-2 text-right font-medium text-muted">Utilization</th>
                <th scope="col" className="py-2 text-right font-medium text-muted">Status</th>
              </tr>
            </thead>
            <tbody>
              {outcome.statements.map((s) => (
                <tr key={s.month} className="border-b border-rule last:border-0">
                  <th scope="row" className="py-2 text-left font-normal text-ink">{statementLabel(s)}<span className="block text-xs text-muted">Due {formatDate(s.due, 'short')}</span></th>
                  <td className="num py-2 text-right">{formatMoney(s.closingBalance)}</td>
                  <td className="num py-2 text-right">{formatMoney(s.interest)}</td>
                  <td className="num py-2 text-right">{formatMoney(s.fees)}</td>
                  <td className="num py-2 text-right">{formatMoney(s.minimumDue)}</td>
                  <td className="num py-2 text-right">{s.status === 'open' ? 'Due after the challenge' : formatMoney(s.paidByDue)}</td>
                  <td className="num py-2 text-right">{formatPercentFromBps(s.utilizationBps)}</td>
                  <td className="py-2 text-right"><Badge tone={STATUS[s.status].tone}>{s.status === 'open' ? 'Final statement' : STATUS[s.status].label}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </Section>

      <Section id="timeline" title="What happened, day by day" description={`Every row with an amount is a real posting in this attempt’s isolated challenge ledger (${formatDate(outcome.period.from)} to ${formatDate(outcome.period.to)}).`}>
        <ol className="flex flex-col">
          {outcome.timeline.map((e, i) => (
            <li key={`${e.date}-${e.label}-${i}`} className="grid grid-cols-[4.5rem_1fr_auto] gap-3 border-b border-rule py-3 last:border-0">
              <span className="num text-sm text-muted">{formatDate(e.date, 'short')}</span>
              <span>
                <span className="block font-medium text-ink">{e.label}</span>
                <span className="block text-sm text-muted">{e.explanation}</span>
              </span>
              <span className="flex flex-col items-end gap-1">
                <span className="num text-ink">{formatMoney(e.amount)}</span>
                <Badge tone={OUTCOME[e.outcome].tone}>{OUTCOME[e.outcome].label}</Badge>
              </span>
            </li>
          ))}
        </ol>
      </Section>

      <OutcomeLists consequences={evaluation.consequences} nextSteps={evaluation.nextSteps} />
      <ReasoningSection reasoning={evaluation.reasoning} questions={CARD_PAYDOWN.reasoning} />
    </div>
  );
}

export function CompareCardAttempts({ a, b }: { a: CardPaydownAttempt; b: CardPaydownAttempt }) {
  const rows: Array<[string, (x: CardPaydownAttempt) => string]> = [
    ['Score', (x) => `${x.evaluation.score}/${x.evaluation.maxScore} (${MASTERY_LABELS[x.evaluation.level]})`],
    ['Payment plan', (x) => planSummary(x.submission)],
    ['Payment day', (x) => TIMING_LABELS[x.submission.timing]],
    ['Groceries and fuel', (x) => EVERYDAY_LABELS[x.submission.everyday]],
    ['Cushion kept at payment time', (x) => formatMoney(x.submission.buffer)],
    ['Interest paid', (x) => formatMoney(x.outcome.totals.interest)],
    ['Late fees', (x) => formatMoney(x.outcome.totals.fees)],
    ['Card balance at the end', (x) => formatMoney(x.outcome.ending.card)],
    ['Final utilization', (x) => formatPercentFromBps(x.outcome.finalUtilizationBps)],
    ['Lowest checking balance', (x) => formatMoney(x.outcome.lowestChecking.amount)],
  ];
  return <CompareTable a={a} b={b} rows={rows} />;
}
