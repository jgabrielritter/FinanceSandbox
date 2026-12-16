import type { AppState } from '../appState';

/** Audit events that record no learner choice: they alone do not make a simulation worth keeping. */
const NOT_PROGRESS = new Set(['profile.created', 'onboarding.skipped', 'storage.unreadable', 'storage.upgraded', 'exercise.draft-dropped', 'simulation.reset']);

/**
 * Whether the learner has done anything in this simulation since it started
 * (or was last reset): a transaction, a lesson, an exercise, a draft, setup, a
 * budget edit. Used to decide whether signing in should offer to keep the
 * guest simulation.
 */
export function hasLearnerProgress(state: AppState): boolean {
  const learning = state.learning;
  if (Object.keys(learning.lessons).length || learning.attempts.length || Object.keys(learning.drafts).length || Object.keys(learning.milestones).length) return true;
  const start = state.audit.findLastIndex((event) => event.type === 'simulation.reset' || event.type === 'profile.created');
  if (state.audit.slice(start + 1).some((event) => !NOT_PROGRESS.has(event.type))) return true;
  // Budget edits are not audited; the seed's plans carry the time the simulation started.
  const startedAt = state.audit[start]?.at;
  return startedAt === undefined || Object.values(state.budget.plans).some((plan) => plan.updatedAt > startedAt);
}
