/** Pieces every multi-step exercise page shares: draft status, attempt history and results framing. */
import { useState, type ReactNode } from 'react';
import type { ExerciseDraft } from '@/domain/learning/drafts';
import { MASTERY_LABELS, type CriterionResult, type MasteryLevel, type ReasoningResult } from '@/domain/learning/exercises/evaluateFirstPaycheck';
import type { KnowledgeCheckOption } from '@/domain/learning/types';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { SelectField } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Badge, Callout, Section } from '@/ui/Layout';
import { Meter } from '@/ui/Meter';
import { ChallengeTag, SpecimenStamp } from '@/ui/Simulated';
import { formatSavedAt } from '@/features/shared/formatSavedAt';
import { ScrollRegion } from '@/ui/ScrollRegion';

export function DraftStatus({ error, stored, unsaved }: { error?: string; stored?: ExerciseDraft; unsaved: boolean }) {
  return (
    <p className="flex items-center gap-1.5 text-sm text-muted">
      {error ? (
        <span className="text-negative">Draft not saved: {error}</span>
      ) : stored && !unsaved ? (
        <><Icon name="check" size={16} />Draft saved at {formatSavedAt(stored.savedAt)}. You can leave and come back.</>
      ) : unsaved ? (
        'Saving draft…'
      ) : (
        'Your plan is saved as a draft in this browser as you work.'
      )}
    </p>
  );
}

export function RestoredDraftCallout({ draft, stepName, onContinue, onStartOver }: { draft: ExerciseDraft; stepName: string; onContinue: () => void; onStartOver: () => void }) {
  return (
    <Callout tone="info" title="Your draft is restored">
      <p>
        You left off at “{stepName}”{draft.basedOnAttempt ? `, revising attempt ${draft.basedOnAttempt}` : ''}. Last saved at {formatSavedAt(draft.savedAt)}.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={onContinue}>Continue</Button>
        <Button size="sm" variant="ghost" onClick={onStartOver}>Discard draft and start over</Button>
      </div>
    </Callout>
  );
}

export function ReplaceDraftDialog({ request, stored, onClose }: { request: { title: string; confirmLabel: string; action: () => void } | null; stored?: ExerciseDraft; onClose: () => void }) {
  return (
    <Dialog
      open={request !== null}
      onClose={onClose}
      title={request?.title ?? ''}
      description={stored ? `Your unsubmitted plan was last saved at ${formatSavedAt(stored.savedAt)}. Once it is discarded or replaced, it can’t be recovered.` : 'Your unsubmitted plan will be discarded or replaced. It can’t be recovered.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Keep my draft</Button>
          <Button variant="danger" onClick={() => { const action = request?.action; onClose(); action?.(); }}>{request?.confirmLabel}</Button>
        </>
      }
    >
      <p className="text-sm text-ink">Submitted attempts are not affected.</p>
    </Dialog>
  );
}

export function Hints({ hints, used, onReveal }: { hints: string[]; used: number; onReveal: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      {hints.slice(0, used).map((h, i) => <Callout key={h} tone="info" title={`Hint ${i + 1}`}>{h}</Callout>)}
      {used < hints.length ? <Button variant="ghost" size="sm" icon="lightbulb" className="self-start" onClick={onReveal}>Show a hint ({hints.length - used} left)</Button> : null}
    </div>
  );
}

interface HistoryAttempt {
  id: string;
  number: number;
  evaluation: { score: number; maxScore: number; level: MasteryLevel };
}

/** Saved attempts with view, revise and side-by-side comparison. */
export function AttemptHistory<A extends HistoryAttempt>({ attempts, description, onView, onRevise, compare }: {
  attempts: A[];
  description: string;
  onView: (a: A) => void;
  onRevise: (a: A) => void;
  compare: (a: A, b: A) => ReactNode;
}) {
  const [pair, setPair] = useState<[string, string] | null>(null);
  if (!attempts.length) return null;
  const current: [string, string] = pair ?? [attempts.at(-2)?.id ?? '', attempts.at(-1)!.id];
  const a = attempts.find((x) => x.id === current[0]);
  const b = attempts.find((x) => x.id === current[1]);
  return (
    <Section id="attempts" title="Your attempts" description={description}>
      <ul className="divide-y divide-rule">
        {[...attempts].reverse().map((x) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span>
              <span className="font-medium text-ink">Attempt {x.number}</span>{' '}
              <span className="num text-sm text-muted">{x.evaluation.score}/{x.evaluation.maxScore}, {MASTERY_LABELS[x.evaluation.level]}</span>
            </span>
            <span className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => onView(x)} aria-label={`View results of attempt ${x.number}`}>View results</Button>
              <Button size="sm" variant="ghost" onClick={() => onRevise(x)} aria-label={`Start a new attempt based on attempt ${x.number}`}>Revise this plan</Button>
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
                value={current[slot]}
                onChange={(e) => setPair(slot === 0 ? [e.target.value, current[1]] : [current[0], e.target.value])}
                className="w-40"
              >
                {attempts.map((x) => <option key={x.id} value={x.id}>Attempt {x.number}</option>)}
              </SelectField>
            ))}
          </div>
          {a && b ? compare(a, b) : null}
        </div>
      ) : null}
    </Section>
  );
}

/** Two attempts side by side; a changed value is marked for screen readers too. */
export function CompareTable<A extends { number: number }>({ a, b, rows }: { a: A; b: A; rows: Array<[string, (x: A) => string]> }) {
  return (
    <ScrollRegion label="Attempt comparison">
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
    </ScrollRegion>
  );
}

const VERDICT: Record<CriterionResult['verdict'], { label: string; tone: 'positive' | 'warning' | 'negative' }> = {
  strong: { label: 'Strong', tone: 'positive' },
  partial: { label: 'Partial', tone: 'warning' },
  needs_work: { label: 'Needs work', tone: 'negative' },
};

export function ResultSummary({ number, evaluation, rule }: { number: number; evaluation: { headline: string; level: MasteryLevel; score: number; maxScore: number; passed: boolean }; rule: string }) {
  return (
    <section aria-labelledby="result-heading" className="relative overflow-hidden rounded-[var(--radius-panel)] border border-rule bg-surface p-5 md:p-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="max-w-prose">
          <div className="mb-2 flex flex-wrap gap-2"><ChallengeTag /><Badge>Attempt {number}</Badge></div>
          <h2 id="result-heading" className="font-serif text-2xl font-semibold text-ink">{evaluation.headline}</h2>
          <p className="mt-2 text-muted">Mastery level: <span className="font-medium text-ink">{MASTERY_LABELS[evaluation.level]}</span>. {rule}</p>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <p className="font-serif text-ink"><span className="num text-5xl font-semibold">{evaluation.score}</span><span className="num text-xl text-muted">/{evaluation.maxScore}</span></p>
          {evaluation.passed ? <SpecimenStamp label="Proficient" animate /> : null}
        </div>
      </div>
    </section>
  );
}

export function CriteriaSection({ criteria }: { criteria: CriterionResult[] }) {
  return (
    <Section id="criteria" title="How your plan was evaluated" description="Each criterion explains why it scored the way it did. Benchmarks are guidelines, not rules about how to live.">
      <ul className="flex flex-col divide-y divide-rule">
        {criteria.map((c) => (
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
  );
}

export function OutcomeLists({ consequences, nextSteps }: { consequences: string[]; nextSteps: string[] }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Section id="consequences" title="Consequences">
        <ul className="flex flex-col gap-2 text-sm text-ink">{consequences.map((c) => <li key={c} className="flex gap-2"><Icon name="info" size={18} className="mt-0.5 shrink-0 text-muted" />{c}</li>)}</ul>
      </Section>
      <Section id="next-steps" title="Next steps">
        <ul className="flex flex-col gap-2 text-sm text-ink">{nextSteps.map((c) => <li key={c} className="flex gap-2"><Icon name="lightbulb" size={18} className="mt-0.5 shrink-0 text-primary" />{c}</li>)}</ul>
      </Section>
    </div>
  );
}

export function ReasoningSection({ reasoning, questions }: { reasoning: ReasoningResult[]; questions: Array<{ id: string; prompt: string; options: KnowledgeCheckOption[] }> }) {
  return (
    <Section id="reasoning-feedback" title="Your reasoning answers">
      <ul className="flex flex-col gap-3">
        {reasoning.map((r) => {
          const q = questions.find((x) => x.id === r.questionId);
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
  );
}
