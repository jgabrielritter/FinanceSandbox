import { formatDate } from '@/domain/core/dates';
import { FIRST_PAYCHECK } from '@/domain/learning/exercises/firstPaycheck';
import { MASTERY_LABELS } from '@/domain/learning/exercises/evaluateFirstPaycheck';
import { useAppState } from '@/app/SimulationProvider';
import { ButtonLink } from '@/ui/Button';
import { Badge, PageHeader, Section } from '@/ui/Layout';
import { ChallengeTag } from '@/ui/Simulated';
import { usePageTitle } from '@/features/shared/usePageTitle';
import { formatSavedAt } from '@/features/shared/formatSavedAt';

const PLANNED = [
  { title: 'Build a Diversified Portfolio', division: 'Investing', phase: 3 },
  { title: 'Execute a Risk-Managed Trade', division: 'Trading', phase: 4 },
  { title: 'Compare Three Properties', division: 'Real Estate', phase: 4 },
  { title: 'Analyze a Fictional Company', division: 'Corporate Finance', phase: 4 },
];

export function ChallengesPage() {
  usePageTitle('Challenges');
  const attempts = useAppState((s) => s.learning.attempts.filter((a) => a.exerciseId === FIRST_PAYCHECK.id));
  const best = attempts.reduce<(typeof attempts)[number] | undefined>((b, a) => (!b || a.evaluation.score > b.evaluation.score ? a : b), undefined);
  const last = attempts.at(-1);
  const draft = useAppState((s) => s.learning.drafts?.[FIRST_PAYCHECK.id]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Challenges" description="Scenario exercises with isolated challenge accounts. They never change your persistent profile, and you can retry as often as you like." />
      <Section id="first-paycheck">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="max-w-prose">
            <div className="mb-2 flex flex-wrap gap-2"><ChallengeTag /><Badge>Beginner</Badge><Badge>Personal Finance</Badge></div>
            <h2 className="font-serif text-2xl font-semibold text-ink">{FIRST_PAYCHECK.title}</h2>
            <p className="mt-2 text-ink">{FIRST_PAYCHECK.persona.description}</p>
            <ul className="mt-3 flex list-disc flex-col gap-1 pl-5 text-sm text-muted">{FIRST_PAYCHECK.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
          </div>
          <div className="flex shrink-0 flex-col gap-2 md:items-end">
            {best ? (
              <p className="text-sm text-muted">
                Best: <span className="num font-semibold text-ink">{best.evaluation.score}/100</span> ({MASTERY_LABELS[best.evaluation.level]})
                <br />
                {attempts.length} attempt{attempts.length === 1 ? '' : 's'}, last on {formatDate(last!.submittedAt.slice(0, 10))}
              </p>
            ) : <p className="text-sm text-muted">About 15 minutes</p>}
            {draft ? <p className="text-sm text-ink">Unsubmitted plan saved at {formatSavedAt(draft.savedAt)}</p> : null}
            <ButtonLink to="/challenges/first-paycheck" icon="play">{draft ? 'Continue your plan' : attempts.length ? 'Open challenge' : 'Start challenge'}</ButtonLink>
          </div>
        </div>
      </Section>
      <Section id="planned-challenges" title="Coming in later phases">
        <ul className="divide-y divide-rule">
          {PLANNED.map((p) => (
            <li key={p.title} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span><span className="font-medium text-ink">{p.title}</span><span className="block text-sm text-muted">{p.division}</span></span>
              <Badge>Phase {p.phase}</Badge>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
