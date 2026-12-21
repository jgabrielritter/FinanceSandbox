import { CARD_PAYDOWN_EXERCISE_ID, FIRST_PAYCHECK_EXERCISE_ID, PORTFOLIO_EXERCISE_ID } from '@/domain/learning/curriculum';

/** Where each module challenge lives, and how a module card describes it. */
export const EXERCISE_ROUTES: Record<string, { to: string; blurb: string }> = {
  [FIRST_PAYCHECK_EXERCISE_ID]: { to: '/challenges/first-paycheck', blurb: 'apply these lessons to a full simulated month.' },
  [CARD_PAYDOWN_EXERCISE_ID]: { to: '/challenges/card-paydown', blurb: 'plan three months of payments on a card balance.' },
  [PORTFOLIO_EXERCISE_ID]: { to: '/challenges/portfolio', blurb: 'invest $25,000 for a stated risk profile and ride out a market drop.' },
};
