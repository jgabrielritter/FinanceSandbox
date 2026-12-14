import { Link } from 'react-router';
import { getLesson } from '@/domain/learning/curriculum';
import type { Division } from '@/domain/learning/types';
import { useAppState } from '@/app/SimulationProvider';
import { ButtonLink } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Badge } from '@/ui/Layout';
import { EXERCISE_ROUTES } from '@/features/challenges/exerciseRoutes';

const LEVEL_LABELS = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', expert: 'Expert' } as const;

/** Modules of a division with per-lesson status; planned modules are listed but not linkable. */
export function ModuleList({ division }: { division: Division }) {
  const lessons = useAppState((s) => s.learning.lessons);
  const attempts = useAppState((s) => s.learning.attempts);
  return (
    <ol className="flex flex-col gap-6">
      {division.modules.map((module) => {
        const moduleLessons = module.lessonIds.map((id) => getLesson(id)).filter((l) => l !== undefined);
        const done = moduleLessons.filter((l) => lessons[l.id]?.status === 'completed').length;
        const exerciseAttempts = module.exerciseId ? attempts.filter((a) => a.exerciseId === module.exerciseId) : [];
        const best = exerciseAttempts.reduce((m, a) => Math.max(m, a.evaluation.score), 0);
        const exercise = module.exerciseId ? EXERCISE_ROUTES[module.exerciseId] : undefined;
        return (
          <li key={module.id} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-serif text-lg font-semibold text-ink">{module.title}</h3>
              <div className="flex flex-wrap gap-2">
                <Badge>{LEVEL_LABELS[module.level]}</Badge>
                {module.status === 'planned' ? <Badge>Planned for phase {module.plannedPhase}</Badge> : <Badge tone="primary">{done} of {moduleLessons.length} lessons done</Badge>}
              </div>
            </div>
            <p className="max-w-prose text-sm text-muted">{module.summary}</p>
            {module.status === 'planned' ? (
              module.topics?.length ? <p className="text-sm text-muted">Topics: {module.topics.join('; ')}.</p> : null
            ) : (
              <ol className="divide-y divide-rule rounded-[var(--radius-control)] border border-rule">
                {moduleLessons.map((lesson, i) => {
                  const status = lessons[lesson.id]?.status;
                  return (
                    <li key={lesson.id}>
                      <Link to={`/learn/lesson/${lesson.id}`} className="flex items-center gap-3 px-3 py-3 hover:bg-sunken">
                        <span className={`flex size-7 shrink-0 items-center justify-center rounded-full border text-xs ${status === 'completed' ? 'border-primary bg-primary text-on-primary' : 'border-rule-strong text-muted'}`} aria-hidden="true">
                          {status === 'completed' ? <Icon name="check" size={14} /> : i + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-ink">{lesson.title}</span>
                          <span className="block text-sm text-muted">{lesson.summary}</span>
                        </span>
                        <span className="hidden shrink-0 text-xs text-muted sm:block">{lesson.estimatedMinutes} min</span>
                        <span className="sr-only">{status === 'completed' ? 'Completed' : status === 'in_progress' ? 'In progress' : 'Not started'}</span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )}
            {exercise ? (
              <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-control)] bg-sunken px-3 py-3">
                <Icon name="star" className="text-stamp" />
                <p className="flex-1 text-sm text-ink">
                  Module challenge: {exercise.blurb}
                  {exerciseAttempts.length ? <span className="text-muted"> Best score so far: {best}/100.</span> : null}
                </p>
                <ButtonLink to={exercise.to} size="sm" variant="secondary" aria-label={`${exerciseAttempts.length ? 'Open challenge' : 'Start challenge'}: ${module.title}`}>{exerciseAttempts.length ? 'Open challenge' : 'Start challenge'}</ButtonLink>
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
