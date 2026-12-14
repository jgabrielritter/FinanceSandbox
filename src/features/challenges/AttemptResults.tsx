import { formatDate } from '@/domain/core/dates';
import { formatMoney } from '@/domain/core/money';
import { MASTERY_LABELS } from '@/domain/learning/exercises/evaluateFirstPaycheck';
import { FIRST_PAYCHECK } from '@/domain/learning/exercises/firstPaycheck';
import type { TimelineOutcome } from '@/domain/learning/exercises/simulateMonth';
import type { FirstPaycheckAttempt } from '@/domain/learning/progress';
import { Badge, Section } from '@/ui/Layout';
import { CompareTable, CriteriaSection, OutcomeLists, ReasoningSection, ResultSummary } from './ExerciseParts';

const OUTCOME: Record<TimelineOutcome, { label: string; tone: 'positive' | 'warning' | 'negative' | 'neutral' | 'primary' }> = {
  received: { label: 'Received', tone: 'positive' },
  paid: { label: 'Paid', tone: 'neutral' },
  transferred: { label: 'Saved', tone: 'primary' },
  paid_with_card: { label: 'Charged to card', tone: 'warning' },
  partially_funded: { label: 'Partly funded', tone: 'warning' },
  missed: { label: 'Missed', tone: 'negative' },
  covered_by_savings: { label: 'Covered by savings', tone: 'positive' },
  covered_mixed: { label: 'Partly covered', tone: 'warning' },
};

export function AttemptResults({ attempt }: { attempt: FirstPaycheckAttempt }) {
  const { evaluation, outcome } = attempt;
  return (
    <div className="flex flex-col gap-6">
      <ResultSummary number={attempt.number} evaluation={evaluation} rule="Proficiency starts at 80 points; a plan that runs a deficit or misses the minimum loan payment cannot score above Developing." />
      <CriteriaSection criteria={evaluation.criteria} />

      <Section id="month" title="What happened during the month" description={`Every row below is a real posting in this attempt’s isolated challenge ledger (${FIRST_PAYCHECK.month}).`}>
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
      <ReasoningSection reasoning={evaluation.reasoning} questions={FIRST_PAYCHECK.reasoning} />
    </div>
  );
}

/** Side-by-side comparison of two attempts: plan choices, outcomes and scores. */
export function CompareAttempts({ a, b }: { a: FirstPaycheckAttempt; b: FirstPaycheckAttempt }) {
  const rows: Array<[string, (x: FirstPaycheckAttempt) => string]> = [
    ['Score', (x) => `${x.evaluation.score}/100 (${MASTERY_LABELS[x.evaluation.level]})`],
    ['Housing', (x) => formatMoney(x.submission.allocations.housing)],
    ['Transportation', (x) => formatMoney(x.submission.allocations.transportation)],
    ['Student loan payment', (x) => formatMoney(x.submission.allocations.debt)],
    ['Emergency savings', (x) => formatMoney(x.submission.allocations.emergency)],
    ['Discretionary', (x) => formatMoney(x.submission.allocations.discretionary)],
    ['Planned surplus or deficit', (x) => (x.evaluation.plan.surplus < 0 ? `−${formatMoney(-x.evaluation.plan.surplus)}` : formatMoney(x.evaluation.plan.surplus))],
    ['Emergency target', (x) => `${x.submission.emergencyTargetMonths} months, ${formatMoney(x.evaluation.plan.emergencyTarget)}`],
    ['Surprise expense covered by', (x) => ({ savings: 'Savings', checking: 'Checking', credit_card: 'Credit card', mixed: 'Mixed sources', unpaid: 'Unpaid' })[x.outcome.surpriseCoveredBy]],
    ['Ending checking', (x) => formatMoney(x.outcome.ending.checking)],
    ['Ending savings', (x) => formatMoney(x.outcome.ending.savings)],
    ['Card balance owed', (x) => formatMoney(x.outcome.ending.card)],
    ['Loan interest paid', (x) => formatMoney(x.outcome.loanInterestPaid)],
  ];
  return <CompareTable a={a} b={b} rows={rows} />;
}
