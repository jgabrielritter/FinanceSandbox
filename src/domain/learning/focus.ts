/**
 * Learning focus chosen during onboarding. It reorders recommendations; it
 * never hides content or changes how anything is scored.
 */
export type FocusArea = 'paycheck' | 'budget' | 'emergency-fund' | 'debt' | 'investing';

export interface FocusOption {
  id: FocusArea;
  label: string;
  description: string;
  /** First recommended step for this focus. */
  start: { title: string; description: string; to: string; lessonId?: string };
}

export const FOCUS_OPTIONS: FocusOption[] = [
  {
    id: 'paycheck',
    label: 'Understand my paycheck',
    description: 'Why take-home pay is smaller than salary, and what gets withheld.',
    start: { title: 'Gross pay vs. take-home pay', description: 'Start with where your money comes from.', to: '/learn/lesson/pf-gross-vs-net', lessonId: 'pf-gross-vs-net' },
  },
  {
    id: 'budget',
    label: 'Build a budget I can stick to',
    description: 'Plan a month and compare the plan with what actually happens.',
    start: { title: 'Building a monthly budget', description: 'Learn the structure, then plan a month in the budgeting simulator.', to: '/learn/lesson/pf-monthly-budget', lessonId: 'pf-monthly-budget' },
  },
  {
    id: 'emergency-fund',
    label: 'Start an emergency fund',
    description: 'Size a cash buffer and see what happens when a surprise bill arrives.',
    start: { title: 'Emergency funds', description: 'How much to keep, where to keep it, and how long it takes to build.', to: '/learn/lesson/pf-emergency-fund', lessonId: 'pf-emergency-fund' },
  },
  {
    id: 'debt',
    label: 'Handle debt with a plan',
    description: 'Minimum payments, interest and choosing what to pay first.',
    start: { title: 'Interest and the minimum-payment trap', description: 'See what a balance really costs, then practise paying one down.', to: '/learn/lesson/pf-card-interest', lessonId: 'pf-card-interest' },
  },
  {
    id: 'investing',
    label: 'Get ready to invest',
    description: 'The Investing division arrives in a later phase. Investing starts with steady cash flow, so you will begin there.',
    start: { title: 'Gross pay vs. take-home pay', description: 'Investing depends on knowing what you can set aside each month.', to: '/learn/lesson/pf-gross-vs-net', lessonId: 'pf-gross-vs-net' },
  },
];

export function getFocusOption(id: FocusArea | undefined): FocusOption | undefined {
  return FOCUS_OPTIONS.find((o) => o.id === id);
}

export function isFocusArea(value: unknown): value is FocusArea {
  return FOCUS_OPTIONS.some((o) => o.id === value);
}
