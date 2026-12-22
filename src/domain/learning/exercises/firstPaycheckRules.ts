/**
 * The rules a first-paycheck plan must follow, kept apart from the scenario
 * text (./firstPaycheck) so saving a draft or checking a submission does not
 * load the whole exercise up front. A test checks the two agree.
 */
import type { AllocationCategoryId } from './firstPaycheck';

export const FIRST_PAYCHECK_VERSION = 1;
export const FIRST_PAYCHECK_TITLE = 'Managing Your First Paycheck';

/** Budget categories in the plan, with the labels used in validation messages. */
export const FIRST_PAYCHECK_CATEGORIES: ReadonlyArray<{ id: AllocationCategoryId; label: string }> = [
  { id: 'housing', label: 'Housing' },
  { id: 'utilities', label: 'Utilities & phone' },
  { id: 'groceries', label: 'Groceries' },
  { id: 'transportation', label: 'Transportation' },
  { id: 'debt', label: 'Student loan payment' },
  { id: 'emergency', label: 'Emergency savings' },
  { id: 'discretionary', label: 'Discretionary spending' },
];

/** Reasoning question ids and their option ids. */
export const FIRST_PAYCHECK_QUESTIONS: Readonly<Record<string, readonly string[]>> = {
  'housing-tradeoff': ['a', 'b', 'c'],
  'surprise-expense': ['a', 'b', 'c'],
  'gross-net': ['a', 'b', 'c'],
};

export const FIRST_PAYCHECK_HINT_COUNT = 3;
