/**
 * Lesson text and knowledge checks for the Everyday Banking module. Loaded
 * when one of the module's lessons opens (see ../lessonContent.ts), so lesson
 * text stays out of the main bundle. Titles, objectives and order live in
 * ../curriculum.ts.
 */
import type { LessonContent } from '../types';

export const CONTENT: Record<string, LessonContent> = {
  'pf-accounts-ledger': {
    blocks: [
      { type: 'definition', term: 'Checking account', body: 'An account for everyday spending: paychecks arrive here and bills are paid from here.' },
      { type: 'definition', term: 'Savings account', body: 'An account for money you are setting aside. It typically earns interest, expressed as an annual percentage yield (APY).' },
      { type: 'explain', conceptId: 'posted-vs-available' },
      { type: 'explain', conceptId: 'double-entry' },
      {
        type: 'example',
        title: 'Worked example: paying a $120 electric bill from checking',
        rows: [
          ['Debit — Utilities (expense)', '$120.00'],
          ['Credit — Checking (asset)', '$120.00'],
          ['Total debits = total credits', '✓ balanced'],
        ],
      },
      { type: 'takeaways', items: ['Watch the available balance, not just the posted balance.', 'Every simulated transaction has two balanced sides you can inspect.', 'Mistakes are corrected with reversals, never by erasing history.'] },
    ],
    check: {
      question: 'Checking shows $1,200 posted and a $300 rent payment scheduled for next week. What is your available balance?',
      options: [
        { id: 'a', label: '$1,500', correct: false, feedback: 'Scheduled payments reduce what is available; they never add to it.' },
        { id: 'b', label: '$1,200', correct: false, feedback: 'That is the posted balance. It does not yet reflect the scheduled payment.' },
        { id: 'c', label: '$900', correct: true, feedback: 'Correct: $1,200 posted − $300 pending = $900 available.' },
      ],
    },
  },
};
