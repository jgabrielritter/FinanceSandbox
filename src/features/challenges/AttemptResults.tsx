import { formatDate } from '@/domain/core/dates';
import { formatMoney } from '@/domain/core/money';
import { MASTERY_LABELS, type CriterionResult } from '@/domain/learning/exercises/evaluateFirstPaycheck';
import { FIRST_PAYCHECK } from '@/domain/learning/exercises/firstPaycheck';
import type { TimelineOutcome } from '@/domain/learning/exercises/simulateMonth';
import type { ExerciseAttempt } from '@/domain/learning/progress';
import { Icon } from '@/ui/Icon';
import { Badge, Section } from '@/ui/Layout';
import { Meter } from '@/ui/Meter';
import { ChallengeTag, SpecimenStamp } from '@/ui/Simulated';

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

const VERDICT: Record<CriterionResult['verdict'], { label: string; tone: 'positive' | 'warning' | 'negative' }> = {
  strong: { label: 'Strong', tone: 'positive' },
  partial: { label: 'Partial', tone: 'warning' },
  needs_work: { label: 'Needs work', tone: 'negative' },
};

export function AttemptResults({ attempt }: { attempt: ExerciseAttempt }) {
  const { evaluation, outcome } = attempt;
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="result-heading" className="relative overflow-hidden rounded-[var(--radius-panel)] border border-rule bg-surface p-5 md:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="max-w-prose">
            <div className="mb-2 flex flex-wrap gap-2"><ChallengeTag /><Badge>Attempt {attempt.number}</Badge></div>
            <h2 id="result-heading" className="font-serif text-2xl font-semibold text-ink">{evaluation.headline}</h2>
            <p className="mt-2 text-muted">Mastery level: <span className="font-medium text-ink">{MASTERY_LABELS[evaluation.level]}</span>. Proficiency starts at 80 points; a plan that runs a deficit or misses the minimum loan payment cannot score above Developing.</p>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            <p className="font-serif text-ink"><span className="num text-5xl font-semibold">{evaluation.score}</span><span className="num text-xl text-muted">/{evaluation.maxScore}</span></p>
            {evaluation.passed ? <SpecimenStamp label="Proficient" animate /> : null}
          </div>
        </div>
      </section>

      <Section id="criteria" title="How your plan was evaluated" description="Each criterion explains why it scored the way it did. Benchmarks are guidelines, not rules about how to live.">
        <ul className="flex flex-col divide-y divide-rule">
          {evaluation.criteria.map((c) => (
            <li key={c.id} className="grid gap-2 py-4 md:grid-cols-[14rem_1fr]">
              <div className="flex flex-col gap-2">
                <span className="flex items-center justify-between gap-2"><span className="font-medium text-ink">{c.label}</span><span className="num text-sm text-ink">{c.score}/{c.max}</span></span>
                <Meter value={c.score} max={c.max} label={`${c.label} score`} valueText={`${c.score} of ${c.max} points`} tone={c.verdict === 'strong' ? 'positive' : c.verdict === 'partial' ? 'warning' : 'negative'} />
                <Badge tone={VERDICT[c.verdict].tone} className="self-start">{VERDICT[c.verdict].label}</Badge>
              </div>
              <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink">{c.feedback.map((f) => <li key={f}>{f}</li>)}</ul>
            </li>
          ))}
        </ul>
      </Section>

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

      <div className="grid gap-6 lg:grid-cols-2">
        <Section id="consequences" title="Consequences">
          <ul className="flex flex-col gap-2 text-sm text-ink">{evaluation.consequences.map((c) => <li key={c} className="flex gap-2"><Icon name="info" size={18} className="mt-0.5 shrink-0 text-muted" />{c}</li>)}</ul>
        </Section>
        <Section id="next-steps" title="Next steps">
          <ul className="flex flex-col gap-2 text-sm text-ink">{evaluation.nextSteps.map((c) => <li key={c} className="flex gap-2"><Icon name="lightbulb" size={18} className="mt-0.5 shrink-0 text-primary" />{c}</li>)}</ul>
        </Section>
      </div>

      <Section id="reasoning-feedback" title="Your reasoning answers">
        <ul className="flex flex-col gap-3">
          {evaluation.reasoning.map((r) => {
            const q = FIRST_PAYCHECK.reasoning.find((x) => x.id === r.questionId);
            const selected = q?.options.find((o) => o.id === r.selected);
            return (
              <li key={r.questionId} className="flex gap-3">
                <Icon name={r.correct ? 'check' : 'alert'} size={20} className={`mt-0.5 shrink-0 ${r.correct ? 'text-positive' : 'text-warning'}`} title={r.correct ? 'Correct' : 'Incorrect'} />
                <div className="text-sm">
                  <p className="font-medium text-ink">{q?.prompt}</p>
                  {selected ? <p className="text-muted">Your answer: {selected.label}</p> : null}
                  <p className="text-ink">{r.feedback}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </Section>
    </div>
  );
}

/** Side-by-side comparison of two attempts: plan choices, outcomes and scores. */
export function CompareAttempts({ a, b }: { a: ExerciseAttempt; b: ExerciseAttempt }) {
  const rows: Array<[string, (x: ExerciseAttempt) => string]> = [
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
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[28rem] text-sm">
        <caption className="sr-only">Comparison of attempt {a.number} and attempt {b.number}</caption>
        <thead>
          <tr className="border-b border-rule text-left">
            <th scope="col" className="py-2 font-medium text-muted">Measure</th>
            <th scope="col" className="py-2 text-right font-medium text-ink">Attempt {a.number}</th>
            <th scope="col" className="py-2 text-right font-medium text-ink">Attempt {b.number}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, get]) => {
            const va = get(a);
            const vb = get(b);
            return (
              <tr key={label} className="border-b border-rule last:border-0">
                <th scope="row" className="py-2 text-left font-normal text-muted">{label}</th>
                <td className="num py-2 text-right text-ink">{va}</td>
                <td className={`num py-2 text-right ${va !== vb ? 'font-semibold text-ink' : 'text-ink'}`}>{vb}{va !== vb ? <span className="sr-only"> (changed)</span> : null}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
