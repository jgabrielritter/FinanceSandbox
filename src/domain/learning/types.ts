export type DivisionId = 'personal-finance' | 'investing' | 'trading' | 'real-estate' | 'corporate-finance' | 'banking-credit-retirement';

export type Level = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export type AvailabilityStatus = 'available' | 'planned';

export type SkillId = 'income-literacy' | 'budget-construction' | 'cash-flow' | 'saving' | 'debt-prioritization' | 'financial-reasoning' | 'banking-operations' | 'credit-management' | 'investing-fundamentals' | 'portfolio-construction';

export interface KnowledgeCheckOption {
  id: string;
  label: string;
  correct: boolean;
  feedback: string;
}

export interface KnowledgeCheck {
  question: string;
  options: KnowledgeCheckOption[];
}

export type LessonBlock =
  | { type: 'text'; body: string }
  | { type: 'definition'; term: string; body: string }
  | { type: 'example'; title: string; rows: Array<[string, string]>; note?: string }
  | { type: 'callout'; tone: 'info' | 'caution'; title: string; body: string }
  | { type: 'take-home-demo'; grossAnnualCents: number }
  /** Interactive payoff comparison: minimum payments vs. a fixed payment, computed by domain/credit. */
  | { type: 'payoff-demo'; balanceCents: number; aprBps: number; minimumFloorCents: number; fixedPaymentCents: number }
  | { type: 'explain'; conceptId: string }
  | { type: 'takeaways'; items: string[] };

export interface PracticeLink {
  label: string;
  to: string;
  description: string;
}

export interface Lesson {
  id: string;
  moduleId: string;
  title: string;
  summary: string;
  objectives: string[];
  prerequisites: string[];
  estimatedMinutes: number;
  /** Skill the lesson's knowledge check gives evidence for; set exactly when the lesson's content has a check. */
  checkSkill?: SkillId;
  practice?: PracticeLink;
}

/**
 * A lesson's text and knowledge check. Kept apart from the catalogue entry and
 * loaded per module when a lesson opens (lessonContent.ts).
 */
export interface LessonContent {
  blocks: LessonBlock[];
  check?: KnowledgeCheck;
}

export interface LearningModule {
  id: string;
  divisionId: DivisionId;
  title: string;
  summary: string;
  level: Level;
  status: AvailabilityStatus;
  lessonIds: string[];
  exerciseId?: string;
  /** Roadmap phase in which a planned module is expected. */
  plannedPhase?: number;
  topics?: string[];
}

export interface Division {
  id: DivisionId;
  title: string;
  description: string;
  environment: string;
  status: AvailabilityStatus;
  plannedPhase: number;
  modules: LearningModule[];
}

export interface Explanation {
  id: string;
  term: string;
  what: string;
  why: string;
  how: string;
  risks: string;
  tryIt?: { label: string; to: string };
}
