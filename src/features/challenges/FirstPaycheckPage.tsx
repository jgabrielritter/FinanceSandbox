import { useEffect, useRef, useState } from 'react';
import { formatMoney, formatPercentFromBps, ratioBps } from '@/domain/core/money';
import { FIRST_PAYCHECK, emptySubmission, firstPaycheckTakeHome, summarizePlan, type AllocationCategoryId, type FirstPaycheckSubmission } from '@/domain/learning/exercises/firstPaycheck';
import { MASTERY_LABELS } from '@/domain/learning/exercises/evaluateFirstPaycheck';
import type { ExerciseAttempt } from '@/domain/learning/progress';
import { useApi, useAppState } from '@/app/SimulationProvider';
import { Button } from '@/ui/Button';
import { Explain } from '@/ui/Explain';
import { RadioGroup, SelectField, TextAreaField, TextField } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Badge, Callout, DetailList, PageHeader, Section } from '@/ui/Layout';
import { ChallengeTag } from '@/ui/Simulated';
import { Steps } from '@/ui/Steps';
import { useToast } from '@/ui/Toast';
import { usePageTitle } from '@/features/shared/usePageTitle';
import { AttemptResults, CompareAttempts } from './AttemptResults';
import { CentsInput, OptionPicker } from './PlanFields';

const STEPS = ['Brief', 'Take-home pay', 'Build the budget', 'Emergency fund', 'Reasoning', 'Review & run'];
const def = FIRST_PAYCHECK;

function PlanTotals({ submission }: { submission: FirstPaycheckSubmission }) {
  const plan = summarizePlan(submission);
  const share = (v: number) => formatPercentFromBps(ratioBps(v, plan.takeHome));
  return (
    <aside aria-label="Plan totals" className="order-first flex flex-col gap-3 lg:order-last rounded-[var(--radius-panel)] border border-rule bg-surface p-5 lg:sticky lg:top-6">
      <p className="font-serif text-lg font-semibold text-ink">Plan totals</p>
      <DetailList
        items={[
          ['Take-home pay', <span className="num">{formatMoney(plan.takeHome)}</span>],
          ['Needs', <span className="num">{formatMoney(plan.needs)} ({share(plan.needs)})</span>],
          ['Debt payments', <span className="num">{formatMoney(plan.debt)} ({share(plan.debt)})</span>],
          ['Savings', <span className="num">{formatMoney(plan.savings)} ({share(plan.savings)})</span>],
          ['Wants', <span className="num">{formatMoney(plan.wants)} ({share(plan.wants)})</span>],
          ['Total planned', <span className="num font-semibold">{formatMoney(plan.totalPlanned)}</span>],
        ]}
      />
      <p role="status" className={`flex items-center gap-2 rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium ${plan.surplus < 0 ? 'bg-negative-soft text-negative' : plan.surplus === 0 ? 'bg-positive-soft text-positive' : 'bg-sunken text-ink'}`}>
        <Icon name={plan.surplus < 0 ? 'alert' : 'check'} size={18} />
        {plan.surplus < 0 ? `Over by ${formatMoney(-plan.surplus)}` : plan.surplus === 0 ? 'Every dollar is assigned' : `${formatMoney(plan.surplus)} left to assign`}
      </p>
    </aside>
  );
}

function Hints({ used, onReveal }: { used: number; onReveal: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      {def.hints.slice(0, used).map((h, i) => <Callout key={h} tone="info" title={`Hint ${i + 1}`}>{h}</Callout>)}
      {used < def.hints.length ? <Button variant="ghost" size="sm" icon="lightbulb" className="self-start" onClick={onReveal}>Show a hint ({def.hints.length - used} left)</Button> : null}
    </div>
  );
}

export function FirstPaycheckPage() {
  usePageTitle(def.title);
  const api = useApi();
  const toast = useToast();
  const attempts = useAppState((s) => s.learning.attempts.filter((a) => a.exerciseId === def.id));
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [submission, setSubmission] = useState<FirstPaycheckSubmission>(() => emptySubmission());
  const [startedAt, setStartedAt] = useState(() => new Date().toISOString());
  const [viewing, setViewing] = useState<ExerciseAttempt | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string>();
  const [compare, setCompare] = useState<[string, string] | null>(null);
  const [newLine, setNewLine] = useState({ name: '', group: 'wants' as 'needs' | 'wants' });
  const [newLineError, setNewLineError] = useState<string>();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const takeHome = firstPaycheckTakeHome();
  const plan = summarizePlan(submission);

  useEffect(() => { headingRef.current?.focus(); }, [step, viewing]);

  const go = (target: number) => {
    setStep(target);
    setMaxStep((m) => Math.max(m, target));
  };
  const setAllocation = (id: AllocationCategoryId, amount: number) => setSubmission((s) => ({ ...s, allocations: { ...s.allocations, [id]: amount } }));

  const unanswered = def.reasoning.filter((q) => !submission.answers[q.id]);
  const rationaleShort = submission.rationale.trim().length < def.rationaleMinLength;
  const missingNeeds = def.categories.filter((c) => c.group === 'needs' && submission.allocations[c.id] === 0);

  const run = async () => {
    setSubmitting(true);
    setSubmitError(undefined);
    const result = await api.submitFirstPaycheck(submission, startedAt);
    setSubmitting(false);
    if (!result.ok) return setSubmitError(result.error.message);
    setViewing(result.value);
    toast({ tone: result.value.evaluation.passed ? 'success' : 'info', title: `Attempt ${result.value.number} scored ${result.value.evaluation.score}/100`, body: MASTERY_LABELS[result.value.evaluation.level] });
  };

  const retry = (from?: ExerciseAttempt) => {
    setSubmission(from ? structuredClone(from.submission) : emptySubmission());
    setStartedAt(new Date().toISOString());
    setViewing(null);
    setStep(from ? 2 : 0);
    setMaxStep(from ? STEPS.length - 1 : 0);
  };

  const addCustomLine = () => {
    const name = newLine.name.trim();
    if (name.length < 2) return setNewLineError('Enter a name of at least 2 characters');
    if (submission.customLines.some((l) => l.name.toLowerCase() === name.toLowerCase())) return setNewLineError('You already have a line with this name');
    setNewLineError(undefined);
    setSubmission((s) => ({ ...s, customLines: [...s.customLines, { id: `custom-${s.customLines.length + 1}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, group: newLine.group, amount: 0 }] }));
    setNewLine({ name: '', group: newLine.group });
  };

  const history = attempts.length ? (
    <Section id="attempts" title="Your attempts" description="Every attempt is saved with its plan, its simulated month and its feedback.">
      <ul className="divide-y divide-rule">
        {[...attempts].reverse().map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span>
              <span className="font-medium text-ink">Attempt {a.number}</span>{' '}
              <span className="num text-sm text-muted">{a.evaluation.score}/100, {MASTERY_LABELS[a.evaluation.level]}</span>
            </span>
            <span className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setViewing(a)} aria-label={`View results of attempt ${a.number}`}>View results</Button>
              <Button size="sm" variant="ghost" onClick={() => retry(a)} aria-label={`Start a new attempt based on attempt ${a.number}`}>Revise this plan</Button>
            </span>
          </li>
        ))}
      </ul>
      {attempts.length >= 2 ? (
        <div className="mt-5 flex flex-col gap-4 border-t border-rule pt-5">
          <div className="flex flex-wrap items-end gap-3">
            {[0, 1].map((slot) => (
              <SelectField
                key={slot}
                label={slot === 0 ? 'Compare attempt' : 'With attempt'}
                value={(compare ?? [attempts.at(-2)!.id, attempts.at(-1)!.id])[slot]}
                onChange={(e) => {
                  const current = compare ?? [attempts.at(-2)!.id, attempts.at(-1)!.id];
                  const next: [string, string] = slot === 0 ? [e.target.value, current[1]] : [current[0], e.target.value];
                  setCompare(next);
                }}
                className="w-40"
              >
                {attempts.map((a) => <option key={a.id} value={a.id}>Attempt {a.number}</option>)}
              </SelectField>
            ))}
          </div>
          {(() => {
            const [ia, ib] = compare ?? [attempts.at(-2)!.id, attempts.at(-1)!.id];
            const a = attempts.find((x) => x.id === ia);
            const b = attempts.find((x) => x.id === ib);
            return a && b ? <CompareAttempts a={a} b={b} /> : null;
          })()}
        </div>
      ) : null}
    </Section>
  ) : null;

  if (viewing) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title={def.title}
          meta={<ChallengeTag />}
          description="Results are calculated from real postings in this attempt’s isolated challenge accounts."
          actions={
            <>
              <Button variant="secondary" onClick={() => retry(viewing)} icon="undo">Revise this plan</Button>
              <Button onClick={() => retry()} icon="play">Start over</Button>
            </>
          }
        />
        <h2 ref={headingRef} tabIndex={-1} className="sr-only">Results for attempt {viewing.number}</h2>
        <AttemptResults attempt={viewing} />
        {history}
      </div>
    );
  }

  const nav = (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-5">
      {step > 0 ? <Button variant="secondary" onClick={() => go(step - 1)}>Back</Button> : <span />}
      {step < STEPS.length - 1 ? <Button onClick={() => go(step + 1)}>Continue to {STEPS[step + 1]!.toLowerCase()}</Button> : null}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={def.title} meta={<><ChallengeTag /><Badge>Beginner</Badge></>} description="A controlled hypothetical scenario. Your plan runs through one simulated month in isolated challenge accounts." />
      <Steps steps={STEPS} current={step} maxReachable={maxStep} onSelect={go} />

      <div className={step >= 2 && step <= 3 ? 'grid gap-6 lg:grid-cols-[1fr_18rem]' : ''}>
        <Section className="flex flex-col gap-5">
          <h2 ref={headingRef} tabIndex={-1} className="font-serif text-2xl font-semibold text-ink outline-none">{STEPS[step]}</h2>

          {step === 0 ? (
            <div className="flex flex-col gap-5">
              <p className="max-w-prose text-ink">{def.persona.description}</p>
              <div>
                <p className="mb-2 font-medium text-ink">Your goals</p>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-ink">{def.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
              </div>
              <DetailList
                items={[
                  ['Salary (gross)', <span className="num">{formatMoney(def.grossAnnual)} a year</span>],
                  ['Starting savings', <span className="num">{formatMoney(def.startingSavings)}</span>],
                  ['Student loan', <span className="num">{formatMoney(def.studentLoan.balance)} at {formatPercentFromBps(def.studentLoan.aprBps, 2)} APR, minimum {formatMoney(def.studentLoan.minimumPayment)}/mo</span>],
                  ['Credit card', <span className="num">{formatMoney(def.creditCard.limit)} limit at {formatPercentFromBps(def.creditCard.aprBps, 2)} APR, unused</span>],
                ]}
              />
              <details className="rounded-[var(--radius-control)] border border-rule p-4">
                <summary className="cursor-pointer font-medium text-ink">Scenario assumptions</summary>
                <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm text-muted">{def.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
              </details>
              <Callout tone="info">There is no single correct lifestyle. Your plan is evaluated on whether it fits your income, covers obligations, builds savings and explains its trade-offs.</Callout>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="flex flex-col gap-5">
              <p className="max-w-prose text-ink">Jordan’s salary is quoted in gross terms. Before building the budget, convert it to monthly take-home pay.</p>
              <table className="w-full max-w-xl text-sm">
                <caption className="sr-only">Estimated monthly take-home pay for a $65,000 salary</caption>
                <tbody>
                  <tr className="border-b border-rule"><th scope="row" className="py-2 text-left font-medium">Gross monthly pay</th><td className="num py-2 text-right">{formatMoney(takeHome.grossMonthly)}</td></tr>
                  {takeHome.deductions.map((d) => (
                    <tr key={d.id} className="border-b border-rule"><th scope="row" className="py-2 text-left font-normal text-muted">{d.label}</th><td className="num py-2 text-right text-negative">−{formatMoney(Math.round(d.annual / 12))}</td></tr>
                  ))}
                  <tr><th scope="row" className="py-2 text-left font-semibold">Monthly take-home pay</th><td className="num py-2 text-right font-semibold">{formatMoney(takeHome.netMonthly)}</td></tr>
                </tbody>
              </table>
              <p className="text-sm text-muted">Monthly deduction lines are rounded; the take-home total is computed from annual figures. {takeHome.assumptions.provenance}</p>
              <Explain conceptId="gross-vs-net" />
            </div>
          ) : null}

          {step === 2 ? (
            <div className="flex flex-col gap-6">
              <p className="max-w-prose text-ink">Assign Jordan’s {formatMoney(takeHome.netMonthly)} of monthly take-home pay. Amounts are per month.</p>
              {def.categories.map((c) => (
                <div key={c.id} className="flex flex-col gap-1 border-t border-rule pt-5 first:border-0 first:pt-0">
                  {c.options ? (
                    <OptionPicker category={c} value={submission.allocations[c.id]} onChange={(v) => setAllocation(c.id, v)} />
                  ) : (
                    <CentsInput label={c.label} hint={c.description} value={submission.allocations[c.id]} onChange={(v) => setAllocation(c.id, v)} />
                  )}
                  {c.id === 'debt' && submission.allocations.debt < def.studentLoan.minimumPayment ? (
                    <p className="flex items-center gap-1.5 text-sm text-warning"><Icon name="alert" size={16} />Below the required minimum of {formatMoney(def.studentLoan.minimumPayment)}.</p>
                  ) : null}
                </div>
              ))}
              <fieldset className="flex flex-col gap-3 border-t border-rule pt-5">
                <legend className="font-medium text-ink">Other budget lines (optional)</legend>
                {submission.customLines.map((line) => (
                  <div key={line.id} className="flex flex-wrap items-end gap-3">
                    <CentsInput label={`${line.name} (${line.group})`} value={line.amount} onChange={(v) => setSubmission((s) => ({ ...s, customLines: s.customLines.map((l) => (l.id === line.id ? { ...l, amount: v } : l)) }))} />
                    <Button variant="ghost" size="sm" onClick={() => setSubmission((s) => ({ ...s, customLines: s.customLines.filter((l) => l.id !== line.id) }))} aria-label={`Remove ${line.name}`}>Remove</Button>
                  </div>
                ))}
                <div className="grid items-start gap-3 sm:grid-cols-[1fr_9rem_auto]">
                  <TextField label="New line name" value={newLine.name} onChange={(e) => { setNewLine({ ...newLine, name: e.target.value }); setNewLineError(undefined); }} error={newLineError} placeholder="For example: Gym membership" />
                  <SelectField label="Group" value={newLine.group} onChange={(e) => setNewLine({ ...newLine, group: e.target.value as 'needs' | 'wants' })}>
                    <option value="needs">Needs</option>
                    <option value="wants">Wants</option>
                  </SelectField>
                  <Button variant="secondary" icon="plus" className="sm:mt-7" onClick={addCustomLine}>Add line</Button>
                </div>
              </fieldset>
              <Hints used={submission.hintsUsed} onReveal={() => setSubmission((s) => ({ ...s, hintsUsed: s.hintsUsed + 1 }))} />
            </div>
          ) : null}

          {step === 3 ? (
            <div className="flex flex-col gap-5">
              <p className="max-w-prose text-ink">An emergency fund covers essential expenses — housing, utilities, groceries, transportation and minimum debt payments — if income stops or a surprise bill arrives.</p>
              <SelectField label="Emergency-fund target" value={String(submission.emergencyTargetMonths)} onChange={(e) => setSubmission((s) => ({ ...s, emergencyTargetMonths: Number(e.target.value) }))} className="max-w-60" hint="Many guidelines suggest 3–6 months of essential expenses.">
                {[1, 2, 3, 4, 5, 6].map((m) => <option key={m} value={m}>{m} month{m === 1 ? '' : 's'} of essentials</option>)}
              </SelectField>
              <DetailList
                items={[
                  ['Monthly essentials in your plan', <span className="num">{formatMoney(plan.essentials)}</span>],
                  ['Emergency-fund target', <span className="num">{formatMoney(plan.emergencyTarget)}</span>],
                  ['Already saved', <span className="num">{formatMoney(def.startingSavings)}</span>],
                  ['Planned monthly saving', <span className="num">{formatMoney(plan.savings)}</span>],
                  ['Time to reach the target', plan.monthsToTarget === null ? 'Never at this rate — add a savings amount' : plan.monthsToTarget === 0 ? 'Already reached' : `About ${plan.monthsToTarget} month${plan.monthsToTarget === 1 ? '' : 's'}`],
                ]}
              />
              <Callout tone="caution" title="A surprise is coming">Something unexpected will happen mid-month. Your emergency savings, if any, will be used first.</Callout>
              <Explain conceptId="emergency-fund" />
            </div>
          ) : null}

          {step === 4 ? (
            <div className="flex flex-col gap-6">
              {def.reasoning.map((q) => (
                <RadioGroup key={q.id} legend={q.prompt} name={q.id} value={submission.answers[q.id]} onChange={(v) => setSubmission((s) => ({ ...s, answers: { ...s.answers, [q.id]: v } }))} options={q.options.map((o) => ({ value: o.id, label: o.label }))} />
              ))}
              <TextAreaField
                label="In your own words: what trade-off did you make, and why?"
                hint={`At least ${def.rationaleMinLength} characters. Mention what you gave up and what you gained. ${submission.rationale.trim().length}/${def.rationaleMinLength}`}
                value={submission.rationale}
                onChange={(e) => setSubmission((s) => ({ ...s, rationale: e.target.value }))}
                rows={5}
              />
            </div>
          ) : null}

          {step === 5 ? (
            <div className="flex flex-col gap-5">
              <DetailList
                items={[
                  ['Total planned', <span className="num">{formatMoney(plan.totalPlanned)} of {formatMoney(plan.takeHome)}</span>],
                  [plan.surplus < 0 ? 'Deficit' : 'Unassigned', <span className={`num ${plan.surplus < 0 ? 'text-negative' : ''}`}>{formatMoney(Math.abs(plan.surplus))}</span>],
                  ['Housing', <span className="num">{formatMoney(submission.allocations.housing)}</span>],
                  ['Transportation', <span className="num">{formatMoney(submission.allocations.transportation)}</span>],
                  ['Student loan payment', <span className="num">{formatMoney(submission.allocations.debt)}</span>],
                  ['Emergency savings', <span className="num">{formatMoney(submission.allocations.emergency)}</span>],
                  ['Emergency target', `${submission.emergencyTargetMonths} months (${formatMoney(plan.emergencyTarget)})`],
                  ['Reasoning questions answered', `${def.reasoning.length - unanswered.length} of ${def.reasoning.length}`],
                ]}
              />
              {missingNeeds.length || unanswered.length || rationaleShort || plan.surplus < 0 ? (
                <Callout tone="caution" title="Before you run the month">
                  <ul className="list-disc pl-5">
                    {missingNeeds.length ? <li>No amount planned for: {missingNeeds.map((c) => c.label.toLowerCase()).join(', ')}.</li> : null}
                    {plan.surplus < 0 ? <li>Your plan spends {formatMoney(-plan.surplus)} more than take-home pay.</li> : null}
                    {unanswered.length ? <li>{unanswered.length} reasoning question{unanswered.length === 1 ? '' : 's'} unanswered.</li> : null}
                    {rationaleShort ? <li>Your trade-off explanation is shorter than {def.rationaleMinLength} characters.</li> : null}
                  </ul>
                  <p className="mt-1">You can still run it — the feedback will show the consequences.</p>
                </Callout>
              ) : (
                <Callout tone="success">Your plan is complete. Run the month to see what happens.</Callout>
              )}
              {submitError ? <Callout tone="danger" title="The month could not be simulated">{submitError}</Callout> : null}
              <Button onClick={() => void run()} loading={submitting} icon="play" className="self-start">Run the simulated month</Button>
            </div>
          ) : null}

          {nav}
        </Section>
        {step >= 2 && step <= 3 ? <PlanTotals submission={submission} /> : null}
      </div>
      {history}
    </div>
  );
}
