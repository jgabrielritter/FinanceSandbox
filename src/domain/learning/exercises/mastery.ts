/**
 * Result types and mastery labels shared by every exercise's evaluation.
 * Kept apart from the scoring code so pages that only show a result do not
 * load an exercise's scoring and simulation.
 */
import type { SkillId } from '../types';

export type CriterionId =
  | 'completeness' | 'cash_flow' | 'savings' | 'prioritization' | 'emergency_plan' | 'reasoning'
  // Pay Down a Credit Card
  | 'on_time' | 'interest' | 'utilization' | 'cushion'
  // Build a Diversified Portfolio
  | 'diversification' | 'risk_fit' | 'invested' | 'drop_response';

export type MasteryLevel = 'not_yet' | 'developing' | 'proficient' | 'mastered';

export interface CriterionResult {
  id: CriterionId;
  label: string;
  skill: SkillId;
  score: number;
  max: number;
  verdict: 'strong' | 'partial' | 'needs_work';
  feedback: string[];
}

export interface ReasoningResult {
  questionId: string;
  selected?: string;
  correct: boolean;
  feedback: string;
}

export const MASTERY_LABELS: Record<MasteryLevel, string> = {
  not_yet: 'Not yet demonstrated',
  developing: 'Developing',
  proficient: 'Proficient',
  mastered: 'Mastered',
};
