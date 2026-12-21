import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDate } from '@/domain/core/dates';
import { formatMoney, formatPercentFromBps, type Cents } from '@/domain/core/money';
import { MASTERY_LABELS } from '@/domain/learning/exercises/mastery';
import {
  DROP_RESPONSE_LABELS,
  PORTFOLIO_CHALLENGE,
  PORTFOLIO_LIMITS,
  emptyPortfolioSubmission,
  totalAllocated,
  validatePortfolioSubmission,
  type PortfolioSubmission,
} from '@/domain/learning/exercises/portfolioChallenge';
import { portfolioMix, type PortfolioMix } from '@/domain/learning/exercises/portfolioMix';
import { monthClose, previewPortfolio } from '@/domain/learning/exercises/simulatePortfolio';
import { isPortfolioAttempt, type PortfolioAttempt } from '@/domain/learning/progress';
import { ASSET_CLASS_LABELS, findInstrument, INSTRUMENT_TYPE_LABELS } from '@/domain/scenarios/marketData';
import { useApi, useAppState } from '@/app/SimulationProvider';
import { Button } from '@/ui/Button';
import { Explain } from '@/ui/Explain';
import { RadioGroup, TextAreaField } from '@/ui/Field';
import { Badge, Callout, DetailList, PageHeader, Section } from '@/ui/Layout';
import { Meter } from '@/ui/Meter';
import { ChallengeTag } from '@/ui/Simulated';
import { Steps } from '@/ui/Steps';
import { useToast } from '@/ui/Toast';
import { usePageTitle } from '@/features/shared/usePageTitle';
import { AttemptHistory, DraftStatus, Hints, ReplaceDraftDialog, RestoredDraftCallout } from './ExerciseParts';
import { CentsInput } from './PlanFields';
import { ComparePortfolioAttempts, PortfolioResults } from './PortfolioResults';
import { useExerciseDraft } from './useExerciseDraft';

const STEPS = ['Brief', 'Choose investments', 'Plan for a drop', 'Reasoning', 'Review & run'];
const LAST_STEP = STEPS.length - 1;
const def = PORTFOLIO_CHALLENGE;
const clampStep = (n: number) => Math.min(Math.max(n, 0), LAST_STEP);
const restoreSubmission = (s: unknown) => { const v = validatePortfolioSubmission(s, { draft: true }); return v.ok ? v.value : null; };
const pct = (bps: number) => formatPercentFromBps(bps);

function MixSummary({ mix }: { mix: PortfolioMix }) {
  const { min, max } = def.riskProfile.stockShareBps;
  const inBand = mix.stockShareBps >= min && mix.stockShareBps <= max;
  const rows: Array<[string, number, string]> = [
    ['Stocks', mix.stockShareBps, `Jordan’s profile: about ${pct(min)} to ${pct(max)}`],
    ['Bonds', mix.bondShareBps, 'Usually steadier than stocks'],
    ['Cash and money market', mix.cashShareBps, 'Barely moves; earns a little interest'],
  ];
  return (
    <div className="flex flex-col gap-4 rounded-[var(--radius-control)] border border-rule p-4" aria-live="polite">
      <p className="flex flex-wrap justify-between gap-2 text-sm">
        <span className="font-medium text-ink">Your mix</span>
        <span className="num text-muted">{formatMoney(mix.allocated)} invested · {formatMoney(mix.uninvested)} left</span>
      </p>
      <ul className="flex flex-col gap-3">
        {rows.map(([label, bps, hint]) => (
          <li key={label} className="flex flex-col gap-1">
            <span className="flex justify-between gap-3 text-sm"><span className="text-ink">{label}</span><span className="num text-ink">{pct(bps)}</span></span>
            <Meter value={bps} max={10_000} label={`${label} share`} valueText={pct(bps)} tone={label === 'Stocks' ? (inBand ? 'positive' : 'warning') : 'primary'} />
            <span className="text-xs text-muted">{hint}</span>
          </li>
        ))}
      </ul>
      <DetailList
        items={[
          ['Asset classes with 5% or more', mix.meaningfulClasses.length ? mix.meaningfulClasses.map((c) => ASSET_CLASS_LABELS[c]).join(', ') : 'None yet'],
          ['Largest single company', mix.largestStock ? `${mix.largestStock.instrument.symbol}: ${pct(mix.largestStock.weightBps)}` : 'None'],
          ['Yearly fund costs', mix.allocated > 0 ? `${formatPercentFromBps(mix.weightedExpenseRatioBps, 2)} of the invested money` : '—'],
        ]}
      />
    </div>
  );
}

export function PortfolioPage() {
  usePageTitle(def.title);
  const api = useApi();
  const toast = useToast();
  const attempts = useAppState((s) => s.learning.attempts.filter(isPortfolioAttempt));
  const draft = useExerciseDraft<PortfolioSubmission, PortfolioAttempt>({ exerciseId: def.id, lastStep: LAST_STEP, reviseStep: 1, empty: emptyPortfolioSubmission, restore: restoreSubmission });
  const { restored, storedDraft, step, maxStep, go, submission, setSubmission, editing, showRestored, setShowRestored, viewing, setViewing, viewAttempt, revise, startOver } = draft;
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string>();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) headingRef.current?.focus();
    opened.current = true;
  }, [step, viewing]);

  const { allocations, dropResponse } = submission;
  const mix = useMemo(() => portfolioMix({ allocations }, def), [allocations]);
  const total = totalAllocated(submission);
  const overBudget = total > def.capital;
  // The plan's value at the low point, on a scratch ledger (nothing is recorded). Only the drop is shown, not what follows.
  const lowPoint = useMemo(() => (overBudget ? null : previewPortfolio({ ...emptyPortfolioSubmission(), allocations, dropResponse: 'hold' })?.months[def.dropMonth] ?? null), [allocations, overBudget]);
  const dropDate = monthClose(def, def.dropMonth);

  const unanswered = def.reasoning.filter((q) => !submission.answers[q.id]);
  const rationaleShort = submission.rationale.trim().length < def.rationaleMinLength;
  const setAmount = (instrumentId: string, amount: Cents) => setSubmission((s) => ({ ...s, allocations: { ...s.allocations, [instrumentId]: amount } }));

  const run = async () => {
    setSubmitting(true);
    setSubmitError(undefined);
    const result = await draft.submit((p, startedAt) => api.submitPortfolio(p, startedAt));
    setSubmitting(false);
    if (!result.ok) return setSubmitError(result.error.message);
    toast({ tone: result.value.evaluation.passed ? 'success' : 'info', title: `Attempt ${result.value.number} scored ${result.value.evaluation.score}/${result.value.evaluation.maxScore}`, body: MASTERY_LABELS[result.value.evaluation.level] });
  };

  const history = (
    <AttemptHistory
      attempts={attempts}
      description="Every attempt is saved with its portfolio, its simulated year and its feedback."
      onView={viewAttempt}
      onRevise={revise}
      compare={(a, b) => <ComparePortfolioAttempts a={a} b={b} />}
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
        <PortfolioResults attempt={viewing} />
        {history}
        {confirmDialog}
      </div>
    );
  }

  const nav = (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-5">
      {step > 0 ? <Button variant="secondary" onClick={() => go(step - 1)}>Back</Button> : <span />}
      {step < LAST_STEP ? <Button onClick={() => go(step + 1)}>Continue to {STEPS[step + 1]!.toLowerCase()}</Button> : null}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={def.title} meta={<><ChallengeTag /><Badge>Intermediate</Badge></>} description="A controlled hypothetical scenario. Your portfolio is bought in isolated challenge accounts and run through a year that includes a market drop." />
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
                ['Money to invest', <span className="num">{formatMoney(def.capital)}</span>],
                ['Risk profile', `${def.riskProfile.label}: ${def.riskProfile.description}`],
                ['Emergency fund', 'Already in savings: four months of expenses'],
                ['Time horizon', 'About 12 years'],
              ]}
            />
            <details className="rounded-[var(--radius-control)] border border-rule p-4">
              <summary className="cursor-pointer font-medium text-ink">Scenario assumptions</summary>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm text-muted">{def.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
            </details>
            <Callout tone="info">There is more than one good portfolio. You are evaluated on diversification, fit to Jordan’s risk profile, putting the money to work and what you do in the drop, and on explaining your choices. This is a teaching scenario, not investment advice.</Callout>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
            <div className="flex flex-col gap-4">
              <p className="max-w-prose text-ink">Enter how much of the {formatMoney(def.capital)} goes into each investment. Anything left over stays as uninvested cash.</p>
              <ul className="flex flex-col divide-y divide-rule">
                {def.instruments.map((si) => {
                  const instrument = findInstrument(si.instrumentId)!;
                  return (
                    <li key={si.instrumentId} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-end sm:justify-between">
                      <div className="max-w-prose">
                        <p className="font-medium text-ink">{instrument.symbol} · {instrument.name}</p>
                        <p className="text-sm text-muted">
                          {INSTRUMENT_TYPE_LABELS[instrument.type]} · {ASSET_CLASS_LABELS[instrument.assetClass]} · {instrument.risk} risk · {instrument.expenseRatioBps !== undefined ? `${formatPercentFromBps(instrument.expenseRatioBps, 2)} a year` : 'no fund cost'}
                        </p>
                        <p className="text-sm text-muted">{instrument.holdingsSummary}</p>
                      </div>
                      <CentsInput label={`Amount in ${instrument.symbol}`} value={allocations[si.instrumentId] ?? 0} onChange={(v) => setAmount(si.instrumentId, v)} className="shrink-0" />
                    </li>
                  );
                })}
              </ul>
              {overBudget ? <Callout tone="danger" title="More than the money available">These amounts add up to {formatMoney(total)}, which is {formatMoney(total - def.capital)} more than Jordan has. Lower one or more amounts.</Callout> : null}
              <div className="flex flex-col gap-1">
                <Explain conceptId="diversification" />
                <Explain conceptId="expense-ratio" />
              </div>
              <Hints hints={def.hints} used={submission.hintsUsed} onReveal={() => setSubmission((s) => ({ ...s, hintsUsed: s.hintsUsed + 1 }))} />
            </div>
            <div className="lg:sticky lg:top-4 lg:self-start"><MixSummary mix={mix} /></div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-6">
            <p className="max-w-prose text-ink">Between February and May, stocks fall about 24% from their high. Decide now what Jordan will do at the low point; it will be carried out at the {formatDate(dropDate)} close.</p>
            {lowPoint ? (
              <p role="status" className="rounded-[var(--radius-control)] bg-sunken px-3 py-2 text-sm text-ink">
                With your mix, the portfolio would be worth <span className="num font-semibold">{formatMoney(lowPoint.value)}</span> on {formatDate(lowPoint.date)}, {lowPoint.value < def.capital ? `${formatMoney(def.capital - lowPoint.value)} below` : `${formatMoney(lowPoint.value - def.capital)} above`} the {formatMoney(def.capital)} invested, with {pct(lowPoint.stockShareBps)} in stocks.
              </p>
            ) : null}
            <RadioGroup
              legend="At the low point, Jordan will…"
              name="dropResponse"
              value={dropResponse}
              onChange={(v) => setSubmission((s) => ({ ...s, dropResponse: v }))}
              options={[
                { value: 'hold', label: DROP_RESPONSE_LABELS.hold, description: 'Make no trades and let the portfolio ride.' },
                { value: 'rebalance', label: DROP_RESPONSE_LABELS.rebalance, description: 'Sell what has held up and buy what has fallen, back to each investment’s starting share.' },
                { value: 'sell_to_cash', label: DROP_RESPONSE_LABELS.sell_to_cash, description: 'Sell every stock fund and company and move the money into SBXM, which barely moves.' },
              ]}
            />
            <Explain conceptId="asset-allocation" />
          </div>
        ) : null}

        {step === 3 ? (
          <div className="flex flex-col gap-6">
            {def.reasoning.map((q) => (
              <RadioGroup key={q.id} legend={q.prompt} name={q.id} value={submission.answers[q.id]} onChange={(v) => setSubmission((s) => ({ ...s, answers: { ...s.answers, [q.id]: v } }))} options={q.options.map((o) => ({ value: o.id, label: o.label }))} />
            ))}
            <TextAreaField
              label="In your own words: why this portfolio?"
              hint={`At least ${def.rationaleMinLength} characters. How does it fit Jordan, and why that plan for the drop? ${submission.rationale.trim().length}/${def.rationaleMinLength}`}
              value={submission.rationale}
              onChange={(e) => setSubmission((s) => ({ ...s, rationale: e.target.value }))}
              rows={5}
              maxLength={PORTFOLIO_LIMITS.rationaleMax}
            />
          </div>
        ) : null}

        {step === 4 ? (
          <div className="flex flex-col gap-5">
            <DetailList
              items={[
                ['Investments', Object.entries(allocations).filter(([, v]) => v > 0).map(([id, v]) => `${findInstrument(id)?.symbol ?? id} ${formatMoney(v)}`).join(', ') || 'None'],
                ['Mix', `${pct(mix.stockShareBps)} stocks, ${pct(mix.bondShareBps)} bonds, ${pct(mix.cashShareBps)} cash`],
                ['Uninvested cash', <span className="num">{formatMoney(mix.uninvested)}</span>],
                ['At the low point', DROP_RESPONSE_LABELS[dropResponse]],
                ['Reasoning questions answered', `${def.reasoning.length - unanswered.length} of ${def.reasoning.length}`],
              ]}
            />
            {overBudget ? (
              <Callout tone="danger" title="More than the money available">Go back to “Choose investments” and lower the amounts to {formatMoney(def.capital)} in total.</Callout>
            ) : unanswered.length || rationaleShort ? (
              <Callout tone="caution" title="Before you run the year">
                <ul className="list-disc pl-5">
                  {unanswered.length ? <li>{unanswered.length} reasoning question{unanswered.length === 1 ? '' : 's'} unanswered.</li> : null}
                  {rationaleShort ? <li>Your explanation is shorter than {def.rationaleMinLength} characters.</li> : null}
                </ul>
                <p className="mt-1">You can still run it. The feedback will show the consequences.</p>
              </Callout>
            ) : (
              <Callout tone="success">Your plan is complete. Run the year to see what happens.</Callout>
            )}
            {submitError ? <Callout tone="danger" title="The year could not be simulated">{submitError}</Callout> : null}
            <Button onClick={() => void run()} loading={submitting} disabled={overBudget} icon="play" className="self-start">Run the year</Button>
          </div>
        ) : null}

        {nav}
      </Section>
      {history}
      {confirmDialog}
    </div>
  );
}
