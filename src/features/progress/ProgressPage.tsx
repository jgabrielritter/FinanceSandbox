import { Link } from 'react-router';
import { formatDate } from '@/domain/core/dates';
import { CARD_PAYDOWN_EXERCISE_ID, FIRST_PAYCHECK_EXERCISE_ID, LESSONS, PORTFOLIO_EXERCISE_ID } from '@/domain/learning/curriculum';

const EXERCISE_NAMES: Record<string, string> = {
  [FIRST_PAYCHECK_EXERCISE_ID]: 'First paycheck',
  [CARD_PAYDOWN_EXERCISE_ID]: 'Card paydown',
  [PORTFOLIO_EXERCISE_ID]: 'Diversified portfolio',
};
import { MASTERY_LABELS } from '@/domain/learning/exercises/mastery';
import { useAppState } from '@/app/SimulationProvider';
import { selectAchievements, selectDivisionProgress, selectRecommendations, selectSkills } from '@/services/selectors';
import { ButtonLink } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Badge, EmptyState, PageHeader, Section } from '@/ui/Layout';
import { Meter } from '@/ui/Meter';
import { Metric, MetricRow } from '@/ui/finance/MetricCard';
import { usePageTitle } from '@/features/shared/usePageTitle';

const day = (iso: string) => formatDate(iso.slice(0, 10));

export function ProgressPage() {
  usePageTitle('My progress');
  const learning = useAppState((s) => s.learning);
  const skills = useAppState(selectSkills);
  const achievements = useAppState(selectAchievements);
  const divisions = useAppState(selectDivisionProgress);
  const recommendations = useAppState(selectRecommendations);
  const completed = LESSONS.filter((l) => learning.lessons[l.id]?.status === 'completed');
  const earned = achievements.filter((a) => a.earnedAt);
  const best = learning.attempts.reduce((m, a) => Math.max(m, a.evaluation.score), 0);
  const practice = skills.filter((s) => s.hasEvidence && s.percent < 80);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="My progress" description="Everything here is derived from your lesson activity, exercise attempts and simulator use." />
      <MetricRow className="sm:grid-cols-4">
        <Metric label="Lessons completed" value={<span className="num">{completed.length} of {LESSONS.length}</span>} />
        <Metric label="Exercise attempts" value={<span className="num">{learning.attempts.length}</span>} />
        <Metric label="Best exercise score" value={<span className="num">{learning.attempts.length ? `${best}/100` : '—'}</span>} />
        <Metric label="Achievements" value={<span className="num">{earned.length} of {achievements.length}</span>} />
      </MetricRow>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Section id="skills" title="Skill mastery" description="Each skill shows your best evidence. Proficiency starts at 80%.">
          <ul className="flex flex-col gap-4">
            {skills.map((s) => (
              <li key={s.skill} className="flex flex-col gap-1.5">
                <span className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium text-ink">{s.label}</span>
                  <span className="text-sm text-muted">{s.hasEvidence ? <><span className="num text-ink">{s.percent}%</span> · {MASTERY_LABELS[s.level]}</> : 'No evidence yet'}</span>
                </span>
                <Meter value={s.percent} max={100} label={s.label} valueText={s.hasEvidence ? `${s.percent}%, ${MASTERY_LABELS[s.level]}` : 'No evidence yet'} tone={s.percent >= 80 ? 'positive' : 'primary'} />
                <span className="text-xs text-muted">{s.hasEvidence ? `Based on: ${[...new Set(s.evidence)].slice(-2).join('; ')}` : s.description}</span>
              </li>
            ))}
          </ul>
        </Section>
        <div className="flex flex-col gap-6">
          <Section id="practice" title="Areas to practice">
            {practice.length || recommendations.length ? (
              <ul className="flex flex-col gap-3">
                {practice.map((s) => <li key={s.skill} className="text-sm text-ink"><Icon name="alert" size={16} className="mr-1.5 inline text-warning" />{s.label} is at {s.percent}% — below proficiency.</li>)}
                {recommendations.map((r) => (
                  <li key={r.id}><Link to={r.to} className="font-medium text-primary hover:underline">{r.title}</Link><p className="text-sm text-muted">{r.description}</p></li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Nothing pending. Try comparing an alternative plan in the challenge.</p>}
          </Section>
          <Section id="divisions" title="Division progress">
            <ul className="flex flex-col gap-3">
              {divisions.map((d) => (
                <li key={d.divisionId} className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-ink">{d.title}</span>
                  {d.status === 'planned' ? <Badge>Planned</Badge> : <span className="num text-muted">{d.lessonsCompleted}/{d.lessonsTotal} lessons</span>}
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>

      <Section id="achievements" title="Achievements" description="Earned by doing, not by logging in.">
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {achievements.map((a) => (
            <li key={a.id} className={`flex flex-col gap-1 rounded-[var(--radius-control)] border p-3 ${a.earnedAt ? 'border-stamp bg-stamp-soft' : 'border-rule border-dashed'}`}>
              <span className="flex items-center gap-2 font-medium text-ink"><Icon name={a.earnedAt ? 'star' : 'lock'} size={18} className={a.earnedAt ? 'text-stamp' : 'text-muted'} />{a.title}</span>
              <span className="text-sm text-muted">{a.description}</span>
              <span className="text-xs text-muted">{a.earnedAt ? `Earned ${day(a.earnedAt)}` : 'Not yet earned'}</span>
            </li>
          ))}
        </ul>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section id="lessons" title="Lessons">
          <ul className="divide-y divide-rule">
            {LESSONS.map((l) => {
              const p = learning.lessons[l.id];
              return (
                <li key={l.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <Link to={`/learn/lesson/${l.id}`} className="text-ink hover:text-primary hover:underline">{l.title}</Link>
                  {p?.status === 'completed' ? <Badge tone="positive"><Icon name="check" size={12} />Completed {day(p.completedAt!)}</Badge> : p ? <Badge tone="primary">In progress</Badge> : <Badge>Not started</Badge>}
                </li>
              );
            })}
          </ul>
        </Section>
        <Section id="exercise-history" title="Exercise history">
          {learning.attempts.length ? (
            <ul className="divide-y divide-rule">
              {[...learning.attempts].reverse().map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="text-ink">{EXERCISE_NAMES[a.exerciseId]}, attempt {a.number}<span className="block text-xs text-muted">{day(a.submittedAt)}</span></span>
                  <span className="num text-right text-ink">{a.evaluation.score}/{a.evaluation.maxScore}<span className="block text-xs text-muted">{MASTERY_LABELS[a.evaluation.level]}</span></span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No attempts yet" body="Run a challenge to get scored feedback." action={<ButtonLink to="/challenges" size="sm">See the challenges</ButtonLink>} />
          )}
        </Section>
      </div>
    </div>
  );
}
