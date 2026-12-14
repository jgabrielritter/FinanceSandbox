import { useEffect, useRef, useState } from 'react';
import { formatMoney, formatPercentFromBps, ratioBps } from '@/domain/core/money';
import { FIRST_PAYCHECK, emptySubmission, firstPaycheckTakeHome, summarizePlan, type AllocationCategoryId, type FirstPaycheckSubmission } from '@/domain/learning/exercises/firstPaycheck';
import { MASTERY_LABELS } from '@/domain/learning/exercises/evaluateFirstPaycheck';
import { isFirstPaycheckAttempt, type FirstPaycheckAttempt } from '@/domain/learning/progress';
import { CUSTOM_LINE_NAME_MAX, MAX_CUSTOM_LINES, RATIONALE_MAX_LENGTH, validateFirstPaycheckSubmission } from '@/domain/learning/exercises/validateSubmission';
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
import { AttemptHistory, DraftStatus, Hints, ReplaceDraftDialog, RestoredDraftCallout } from './ExerciseParts';
import { CentsInput, OptionPicker } from './PlanFields';
import { useExerciseDraft } from './useExerciseDraft';

const STEPS = ['Brief', 'Take-home pay', 'Build the budget', 'Emergency fund', 'Reasoning', 'Review & run'];
const LAST_STEP = STEPS.length - 1;
const def = FIRST_PAYCHECK;
const clampStep = (n: number) => Math.min(Math.max(n, 0), LAST_STEP);
const restoreSubmission = (s: unknown) => { const v = validateFirstPaycheckSubmission(s); return v.ok ? v.value : null; };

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

export function FirstPaycheckPage() {
  usePageTitle(def.title);
  const api = useApi();
  const toast = useToast();
  const attempts = useAppState((s) => s.learning.attempts.filter(isFirstPaycheckAttempt));
  const draft = useExerciseDraft<FirstPaycheckSubmission, FirstPaycheckAttempt>({ exerciseId: def.id, lastStep: LAST_STEP, reviseStep: 2, empty: emptySubmission, restore: restoreSubmission });
  const { restored, storedDraft, step, maxStep, go, submission, setSubmission, editing, showRestored, setShowRestored, viewing, setViewing, viewAttempt, revise, startOver } = draft;
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string>();
  const [newLine, setNewLine] = useState({ name: '', group: 'wants' as 'needs' | 'wants' });
  const [newLineError, setNewLineError] = useState<string>();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const takeHome = firstPaycheckTakeHome();
  const plan = summarizePlan(submission);

  // Move focus to the new heading when the step or view changes, but not on first load:
  // the page opens at the top so the learner sees the brief, or the restored-draft notice.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) headingRef.current?.focus();
    opened.current = true;
  }, [step, viewing]);

  const setAllocation = (id: AllocationCategoryId, amount: number) => setSubmission((s) => ({ ...s, allocations: { ...s.allocations, [id]: amount } }));

  const unanswered = def.reasoning.filter((q) => !submission.answers[q.id]);
  const rationaleShort = submission.rationale.trim().length < def.rationaleMinLength;
  const missingNeeds = def.categories.filter((c) => c.group === 'needs' && submission.allocations[c.id] === 0);

  const run = async () => {
    setSubmitting(true);
    setSubmitError(undefined);
    const result = await draft.submit((plan, startedAt) => api.submitFirstPaycheck(plan, startedAt));
    setSubmitting(false);
    if (!result.ok) return setSubmitError(result.error.message);
    toast({ tone: result.value.evaluation.passed ? 'success' : 'info', title: `Attempt ${result.value.number} scored ${result.value.evaluation.score}/100`, body: MASTERY_LABELS[result.value.evaluation.level] });
  };

  const addCustomLine = () => {
    const name = newLine.name.trim();
    if (name.length < 2 || name.length > CUSTOM_LINE_NAME_MAX) return setNewLineError(`Enter a name of 2–${CUSTOM_LINE_NAME_MAX} characters`);
    if (submission.customLines.length >= MAX_CUSTOM_LINES) return setNewLineError(`You can add up to ${MAX_CUSTOM_LINES} other lines`);
    if (submission.customLines.some((l) => l.name.toLowerCase() === name.toLowerCase())) return setNewLineError('You already have a line with this name');
    setNewLineError(undefined);
    setSubmission((s) => ({ ...s, customLines: [...s.customLines, { id: `custom-${s.customLines.length + 1}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, group: newLine.group, amount: 0 }] }));
    setNewLine({ name: '', group: newLine.group });
  };

  const history = (
    <AttemptHistory
      attempts={attempts}
      description="Every attempt is saved with its plan, its simulated month and its feedback."
      onView={viewAttempt}
      onRevise={revise}
      compare={(a, b) => <CompareAttempts a={a} b={b} />}
    />
  );
  const confirmDialog = <ReplaceDraftDialog request={draft.confirmReplace} stored={storedDraft} onClose={() => draft.setConfirmReplace(null)} />;

  if (viewing) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title={def.title}
          meta={<ChallengeTag />}
          description="Results are calculated from real postings in this attempt’s isolated challenge accounts."
          actions={
            <>
              {editing ? <Button variant="secondary" onClick={() => setViewing(null)} icon="undo">Back to your draft</Button> : null}
              <Button variant="secondary" onClick={() => revise(viewing)} icon="undo">Revise this plan</Button>
              <Button onClick={startOver} icon="play">Start over</Button>
            </>
          }
        />
        <h2 ref={headingRef} tabIndex={-1} className="sr-only">Results for attempt {viewing.number}</h2>
        <AttemptResults attempt={viewing} />
        {history}
        {confirmDialog}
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
      {showRestored && restored ? (
        <RestoredDraftCallout draft={restored} stepName={STEPS[clampStep(restored.step)]!} onContinue={() => { setShowRestored(false); headingRef.current?.focus(); }} onStartOver={startOver} />
      ) : null}
      <div className="flex flex-col gap-2">
        <Steps steps={STEPS} current={step} maxReachable={maxStep} onSelect={go} />
        <DraftStatus error={draft.draftError} stored={storedDraft} unsaved={draft.unsaved} />
      </div>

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
              <Hints hints={def.hints} used={submission.hintsUsed} onReveal={() => setSubmission((s) => ({ ...s, hintsUsed: s.hintsUsed + 1 }))} />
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
                maxLength={RATIONALE_MAX_LENGTH}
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
      {confirmDialog}
    </div>
  );
}
