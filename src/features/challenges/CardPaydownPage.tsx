import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDate } from '@/domain/core/dates';
import { formatMoney, formatPercentFromBps } from '@/domain/core/money';
import { CARD_PAYDOWN, CARD_PAYDOWN_LIMITS, emptyCardPaydownSubmission, validateCardPaydownSubmission, type CardPaydownSubmission } from '@/domain/learning/exercises/cardPaydown';
import { MASTERY_LABELS } from '@/domain/learning/exercises/evaluateFirstPaycheck';
import { PAY_AFTER_STATEMENT_DAYS, previewCardPlan } from '@/domain/learning/exercises/simulateCardPaydown';
import { isCardPaydownAttempt, type CardPaydownAttempt } from '@/domain/learning/progress';
import { useApi, useAppState } from '@/app/SimulationProvider';
import { Button } from '@/ui/Button';
import { Explain } from '@/ui/Explain';
import { RadioGroup, TextAreaField } from '@/ui/Field';
import { Badge, Callout, DetailList, PageHeader, Section } from '@/ui/Layout';
import { ChallengeTag } from '@/ui/Simulated';
import { Steps } from '@/ui/Steps';
import { useToast } from '@/ui/Toast';
import { usePageTitle } from '@/features/shared/usePageTitle';
import { PayoffDemo } from '@/features/learn/PayoffDemo';
import { CardPaydownResults, CompareCardAttempts, EVERYDAY_LABELS, TIMING_LABELS, planSummary } from './CardPaydownResults';
import { AttemptHistory, DraftStatus, Hints, ReplaceDraftDialog, RestoredDraftCallout } from './ExerciseParts';
import { CentsInput } from './PlanFields';
import { useExerciseDraft } from './useExerciseDraft';

const STEPS = ['Brief', 'Read the statement', 'Payment plan', 'Spending & cushion', 'Reasoning', 'Review & run'];
const LAST_STEP = STEPS.length - 1;
const def = CARD_PAYDOWN;
const clampStep = (n: number) => Math.min(Math.max(n, 0), LAST_STEP);
const restoreSubmission = (s: unknown) => { const v = validateCardPaydownSubmission(s); return v.ok ? v.value : null; };
const monthlyLeft = def.monthlyTakeHome - def.monthlyEssentials - def.monthlyEveryday;

export function CardPaydownPage() {
  usePageTitle(def.title);
  const api = useApi();
  const toast = useToast();
  const attempts = useAppState((s) => s.learning.attempts.filter(isCardPaydownAttempt));
  const draft = useExerciseDraft<CardPaydownSubmission, CardPaydownAttempt>({ exerciseId: def.id, lastStep: LAST_STEP, reviseStep: 2, empty: emptyCardPaydownSubmission, restore: restoreSubmission });
  const { restored, storedDraft, step, maxStep, go, submission, setSubmission, editing, showRestored, setShowRestored, viewing, setViewing, viewAttempt, revise, startOver } = draft;
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string>();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) headingRef.current?.focus();
    opened.current = true;
  }, [step, viewing]);

  // The opening statement and the plan's first payment, simulated on a scratch ledger (nothing is recorded).
  const { plan, fixedAmount, timing, everyday, buffer } = submission;
  const preview = useMemo(() => previewCardPlan({ ...emptyCardPaydownSubmission(), plan, fixedAmount, timing, everyday, buffer }), [plan, fixedAmount, timing, everyday, buffer]);
  const opening = preview?.opening;

  const unanswered = def.reasoning.filter((q) => !submission.answers[q.id]);
  const rationaleShort = submission.rationale.trim().length < def.rationaleMinLength;
  const fixedBelowMinimum = plan === 'fixed' && opening !== undefined && fixedAmount < opening.minimumDue;

  const run = async () => {
    setSubmitting(true);
    setSubmitError(undefined);
    const result = await draft.submit((p, startedAt) => api.submitCardPaydown(p, startedAt));
    setSubmitting(false);
    if (!result.ok) return setSubmitError(result.error.message);
    toast({ tone: result.value.evaluation.passed ? 'success' : 'info', title: `Attempt ${result.value.number} scored ${result.value.evaluation.score}/${result.value.evaluation.maxScore}`, body: MASTERY_LABELS[result.value.evaluation.level] });
  };

  const history = (
    <AttemptHistory
      attempts={attempts}
      description="Every attempt is saved with its plan, its three simulated statements and its feedback."
      onView={viewAttempt}
      onRevise={revise}
      compare={(a, b) => <CompareCardAttempts a={a} b={b} />}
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
        <CardPaydownResults attempt={viewing} />
        {history}
        {confirmDialog}
      </div>
    );
  }

  const firstPayment = preview?.firstPayment;
  const nav = (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-5">
      {step > 0 ? <Button variant="secondary" onClick={() => go(step - 1)}>Back</Button> : <span />}
      {step < LAST_STEP ? <Button onClick={() => go(step + 1)}>Continue to {STEPS[step + 1]!.toLowerCase()}</Button> : null}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={def.title} meta={<><ChallengeTag /><Badge>Beginner</Badge></>} description="A controlled hypothetical scenario. Your plan runs through three simulated statement cycles in isolated challenge accounts." />
      {showRestored && restored ? (
        <RestoredDraftCallout draft={restored} stepName={STEPS[clampStep(restored.step)]!} onContinue={() => { setShowRestored(false); headingRef.current?.focus(); }} onStartOver={startOver} />
      ) : null}
      <div className="flex flex-col gap-2">
        <Steps steps={STEPS} current={step} maxReachable={maxStep} onSelect={go} />
        <DraftStatus error={draft.draftError} stored={storedDraft} unsaved={draft.unsaved} />
      </div>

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
                ['Credit card', <span className="num">{formatMoney(def.card.balance)} owed on a {formatMoney(def.card.limit)} limit, {formatPercentFromBps(def.card.aprBps, 2)} APR</span>],
                ['Take-home pay', <span className="num">{formatMoney(def.monthlyTakeHome)} a month</span>],
                ['Essential bills', <span className="num">{formatMoney(def.monthlyEssentials)} a month</span>],
                ['Groceries and fuel', <span className="num">{formatMoney(def.monthlyEveryday)} a month</span>],
                ['Checking today', <span className="num">{formatMoney(def.startingChecking)}</span>],
              ]}
            />
            <details className="rounded-[var(--radius-control)] border border-rule p-4">
              <summary className="cursor-pointer font-medium text-ink">Scenario assumptions</summary>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm text-muted">{def.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
            </details>
            <Callout tone="info">There is more than one good plan. You are evaluated on avoiding fees, keeping interest low, bringing utilization down and keeping a cash cushion, and on explaining your choices.</Callout>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-5">
            <p className="max-w-prose text-ink">Alex’s statement just closed. Read it before choosing a plan.</p>
            {opening ? (
              <DetailList
                items={[
                  ['Statement closed', formatDate(opening.close)],
                  ['Statement balance', <span className="num">{formatMoney(opening.closingBalance)}</span>],
                  ['Minimum payment due', <span className="num">{formatMoney(opening.minimumDue)}</span>],
                  ['Payment due date', formatDate(opening.due)],
                  ['Credit limit', <span className="num">{formatMoney(def.card.limit)}</span>],
                  ['Utilization', <span className="num">{formatPercentFromBps(opening.utilizationBps)}</span>],
                ]}
              />
            ) : null}
            <table className="w-full max-w-xl text-sm">
              <caption className="mb-2 text-left font-medium text-ink">Alex’s month</caption>
              <tbody>
                <tr className="border-b border-rule"><th scope="row" className="py-2 text-left font-normal">Take-home pay</th><td className="num py-2 text-right">{formatMoney(def.monthlyTakeHome)}</td></tr>
                <tr className="border-b border-rule"><th scope="row" className="py-2 text-left font-normal text-muted">Essential bills</th><td className="num py-2 text-right text-negative">−{formatMoney(def.monthlyEssentials)}</td></tr>
                <tr className="border-b border-rule"><th scope="row" className="py-2 text-left font-normal text-muted">Groceries and fuel</th><td className="num py-2 text-right text-negative">−{formatMoney(def.monthlyEveryday)}</td></tr>
                <tr><th scope="row" className="py-2 text-left font-semibold">Left each month</th><td className="num py-2 text-right font-semibold">{formatMoney(monthlyLeft)}</td></tr>
              </tbody>
            </table>
            <div className="flex flex-col gap-3">
              <p className="max-w-prose text-ink">How long would this balance take to clear? The projection assumes no new purchases and the card’s APR, compounded monthly.</p>
              <PayoffDemo balanceCents={def.card.balance} aprBps={def.card.aprBps} minimumFloorCents={def.card.minimumFloor} fixedPaymentCents={monthlyLeft} />
            </div>
            <div className="flex flex-col gap-1">
              <Explain conceptId="statement-balance" />
              <Explain conceptId="minimum-payment" />
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-6">
            <RadioGroup
              legend="How much will Alex pay each month?"
              name="plan"
              value={plan}
              onChange={(v) => setSubmission((s) => ({ ...s, plan: v }))}
              options={[
                { value: 'minimum', label: 'The minimum due', description: 'Avoids late fees. The rest of the statement carries over and is charged interest.' },
                { value: 'fixed', label: 'A fixed amount', description: 'The same amount each month, or the minimum if that is higher.' },
                { value: 'statement', label: 'The full statement balance', description: 'Ends interest once a statement is paid in full. Can take a large share of checking.' },
              ]}
            />
            {plan === 'fixed' ? (
              <div className="flex flex-col gap-1">
                <CentsInput label="Monthly payment" hint={`Up to ${formatMoney(CARD_PAYDOWN_LIMITS.maxAmount)}.`} value={fixedAmount} onChange={(v) => setSubmission((s) => ({ ...s, fixedAmount: v }))} className="max-w-60" />
                {fixedBelowMinimum && opening ? <p className="text-sm text-warning">Below the first minimum of {formatMoney(opening.minimumDue)}: the minimum will be paid instead.</p> : null}
              </div>
            ) : null}
            <RadioGroup
              legend="When will Alex pay?"
              name="timing"
              value={timing}
              onChange={(v) => setSubmission((s) => ({ ...s, timing: v }))}
              options={[
                { value: 'after_statement', label: TIMING_LABELS.after_statement, description: `${PAY_AFTER_STATEMENT_DAYS} days after each statement closes, after rent and bills are paid.` },
                { value: 'due_date', label: TIMING_LABELS.due_date, description: 'On the last day the payment counts as on time.' },
              ]}
            />
            {firstPayment ? (
              <p role="status" className="rounded-[var(--radius-control)] bg-sunken px-3 py-2 text-sm text-ink">
                First payment with this plan: <span className="num font-semibold">{formatMoney(firstPayment.amount)}</span> on {formatDate(firstPayment.date)}
                {opening && firstPayment.amount < opening.closingBalance && plan === 'statement' ? ', less than the statement balance, to keep your cushion (set in the next step).' : '.'}
              </p>
            ) : null}
            <Explain conceptId="grace-period" />
            <Hints hints={def.hints} used={submission.hintsUsed} onReveal={() => setSubmission((s) => ({ ...s, hintsUsed: s.hintsUsed + 1 }))} />
          </div>
        ) : null}

        {step === 3 ? (
          <div className="flex flex-col gap-6">
            <RadioGroup
              legend="How will Alex pay for groceries and fuel?"
              name="everyday"
              value={everyday}
              onChange={(v) => setSubmission((s) => ({ ...s, everyday: v }))}
              options={[
                { value: 'card', label: EVERYDAY_LABELS.card, description: 'Keeps cash in checking longer, but adds to the card balance and to the utilization on the next statement.' },
                { value: 'debit', label: EVERYDAY_LABELS.debit, description: 'Nothing new goes on the card, but checking drops after each purchase.' },
              ]}
            />
            <CentsInput
              label="Cash cushion to keep in checking"
              hint="Payments above the minimum only use money above this amount. The minimum is always paid if checking can cover it."
              value={buffer}
              onChange={(v) => setSubmission((s) => ({ ...s, buffer: v }))}
              className="max-w-60"
            />
            <Callout tone="info" title="Spending continues after the payment">
              Groceries and fuel come out on the 7th, 14th and 21st. If they are paid from checking, the cushion you keep at payment time is what they are paid from.
            </Callout>
            <Explain conceptId="credit-utilization" />
          </div>
        ) : null}

        {step === 4 ? (
          <div className="flex flex-col gap-6">
            {def.reasoning.map((q) => (
              <RadioGroup key={q.id} legend={q.prompt} name={q.id} value={submission.answers[q.id]} onChange={(v) => setSubmission((s) => ({ ...s, answers: { ...s.answers, [q.id]: v } }))} options={q.options.map((o) => ({ value: o.id, label: o.label }))} />
            ))}
            <TextAreaField
              label="In your own words: why this plan?"
              hint={`At least ${def.rationaleMinLength} characters. What does it cost, and what does it protect? ${submission.rationale.trim().length}/${def.rationaleMinLength}`}
              value={submission.rationale}
              onChange={(e) => setSubmission((s) => ({ ...s, rationale: e.target.value }))}
              rows={5}
              maxLength={CARD_PAYDOWN_LIMITS.rationaleMax}
            />
          </div>
        ) : null}

        {step === 5 ? (
          <div className="flex flex-col gap-5">
            <DetailList
              items={[
                ['Payment plan', planSummary(submission)],
                ['Payment day', TIMING_LABELS[timing]],
                ['Groceries and fuel', EVERYDAY_LABELS[everyday]],
                ['Cash cushion', <span className="num">{formatMoney(buffer)}</span>],
                ['First payment', firstPayment ? <span className="num">{formatMoney(firstPayment.amount)} on {formatDate(firstPayment.date, 'short')}</span> : 'None'],
                ['Reasoning questions answered', `${def.reasoning.length - unanswered.length} of ${def.reasoning.length}`],
              ]}
            />
            {unanswered.length || rationaleShort ? (
              <Callout tone="caution" title="Before you run the three months">
                <ul className="list-disc pl-5">
                  {unanswered.length ? <li>{unanswered.length} reasoning question{unanswered.length === 1 ? '' : 's'} unanswered.</li> : null}
                  {rationaleShort ? <li>Your explanation is shorter than {def.rationaleMinLength} characters.</li> : null}
                </ul>
                <p className="mt-1">You can still run it. The feedback will show the consequences.</p>
              </Callout>
            ) : (
              <Callout tone="success">Your plan is complete. Run three statement cycles to see what happens.</Callout>
            )}
            {submitError ? <Callout tone="danger" title="The statements could not be simulated">{submitError}</Callout> : null}
            <Button onClick={() => void run()} loading={submitting} icon="play" className="self-start">Run three statement cycles</Button>
          </div>
        ) : null}

        {nav}
      </Section>
      {history}
      {confirmDialog}
    </div>
  );
}
