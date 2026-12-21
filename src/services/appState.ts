import type { SimDate } from '@/domain/core/dates';
import type { BudgetState } from '@/domain/budget/budget';
import type { SavingsGoal } from '@/domain/identity/summary';
import type { LearningState } from '@/domain/learning/progress';
import type { LedgerState } from '@/domain/ledger/types';
import type { Cents } from '@/domain/core/money';

import type { FocusArea } from '@/domain/learning/focus';
import type { InvestingState } from '@/domain/markets/orders';

/**
 * Version of the saved `AppState` shape. Bump it together with a new step in
 * services/migrations whenever the shape or meaning of saved data changes.
 */
export const SCHEMA_VERSION = 3;

export type LearningMode = 'guided' | 'independent';
export type MotionPreference = 'system' | 'reduce' | 'full';
export type ThemePreference = 'system' | 'light' | 'dark';
export type TextSize = 'default' | 'large' | 'larger';
export type ExperienceLevel = 'beginner' | 'intermediate' | 'advanced';

export interface Settings {
  mode: LearningMode;
  motion: MotionPreference;
  theme: ThemePreference;
  textSize: TextSize;
  /** Ask for confirmation before posting consequential transactions. */
  confirmTransactions: boolean;
}

export interface OnboardingRecord {
  status: 'completed' | 'skipped';
  at: string;
}

export interface Profile {
  displayName: string;
  experienceLevel: ExperienceLevel;
  createdAt: string;
  /** What the learner wants to work on first; reorders recommendations. */
  focus?: FocusArea;
  /** Absent until the learner finishes or skips first-run setup. */
  onboarding?: OnboardingRecord;
}

/** A scenario rule that posts automatically as the simulation clock advances. */
export interface RecurringIncomeRule {
  id: string;
  description: string;
  payer: string;
  accountId: string;
  amount: Cents;
  anchorDate: SimDate;
  everyDays: number;
}

export interface AuditEvent {
  id: string;
  at: string;
  simDate: SimDate;
  type: string;
  summary: string;
}

export interface AppState {
  schemaVersion: number;
  seedVersion: number;
  clock: { today: SimDate };
  ledger: LedgerState;
  budget: BudgetState;
  goals: SavingsGoal[];
  recurring: RecurringIncomeRule[];
  learning: LearningState;
  /** Brokerage orders and the watchlist (schema version 3). */
  investing: InvestingState;
  profile: Profile;
  settings: Settings;
  audit: AuditEvent[];
}

export const DEFAULT_SETTINGS: Settings = {
  mode: 'guided',
  motion: 'system',
  theme: 'system',
  textSize: 'default',
  confirmTransactions: true,
};
