/**
 * Lesson text and knowledge checks for the "Build a Diversified Portfolio"
 * module. Loaded when one of its lessons opens (see ../lessonContent.ts).
 * Titles, objectives and order live in ../curriculum.ts.
 *
 * Every fund and company named here is fictional, and every figure is a
 * worked example, not a forecast.
 */
import type { LessonContent } from '../types';

export const CONTENT: Record<string, LessonContent> = {
  'inv-diversification': {
    blocks: [
      { type: 'text', body: 'Every company carries its own risks: a failed product, a lawsuit, a new competitor. Owning many companies, in different industries and countries, means no single surprise can sink you.' },
      { type: 'explain', conceptId: 'diversification' },
      {
        type: 'example',
        title: 'Worked example: one company stumbles (fictional)',
        rows: [
          ['$10,000 all in one robotics company that falls 40%', '−$4,000'],
          ['$10,000 in an index fund where that company is 0.5%', '−$20 from that company'],
        ],
        note: 'The fund still rises and falls with the whole market, but one company’s bad news barely moves it.',
      },
      { type: 'definition', term: 'Concentration risk', body: 'Having a large share of your money in one company, one industry or one country. A common guideline is to keep any single stock under about 10–20% of a portfolio.' },
      { type: 'callout', tone: 'info', title: 'Diversify across asset classes too', body: 'U.S. stocks, international stocks and bonds have tended to rise and fall at different times. A fall in one is often softened by the others.' },
      { type: 'takeaways', items: ['Diversification removes most of the risk of any single company.', 'It cannot remove the risk of the whole market falling.', 'Broad index funds are the simplest way to diversify.'] },
    ],
    check: {
      question: 'Sam has $20,000: $12,000 in one company’s stock and $8,000 in a total market index fund. What is the main risk?',
      options: [
        { id: 'a', label: 'Fund fees', correct: false, feedback: 'Fees matter, but the bigger issue is that 60% rides on one company.' },
        { id: 'b', label: 'Concentration: 60% depends on a single company', correct: true, feedback: 'Right. Bad news for that one company could cost Sam thousands, whatever the rest of the market does.' },
        { id: 'c', label: 'Too much in bonds', correct: false, feedback: 'Sam holds no bonds at all.' },
      ],
    },
  },
  'inv-allocation': {
    blocks: [
      { type: 'text', body: 'Asset allocation, the split between stocks, bonds and cash, does more than any single pick to decide how a portfolio behaves. The right split depends on when you need the money and how much of a drop you could live through without selling.' },
      { type: 'explain', conceptId: 'asset-allocation' },
      {
        type: 'example',
        title: 'Worked example: common risk profiles (illustrative)',
        rows: [
          ['Conservative: 3–5 years, small drops only', 'About 30% stocks, 70% bonds and cash'],
          ['Moderate: 10+ years, can ride out a drop', 'About 60% stocks, 40% bonds'],
          ['Aggressive: 25+ years, steady income, calm in a crash', 'About 90% stocks, 10% bonds'],
        ],
        note: 'These are teaching examples, not advice. Real plans also weigh income, debts, other savings and an emergency fund kept in cash.',
      },
      { type: 'definition', term: 'Risk tolerance', body: 'How much of a drop you can sit through, both financially and emotionally. A plan you abandon in a crash is worse than a calmer plan you keep.' },
      { type: 'callout', tone: 'caution', title: 'Emergency money comes first', body: 'Investing is for money you will not need for years. Keep an emergency fund in savings before investing, so a surprise never forces you to sell in a downturn.' },
      { type: 'takeaways', items: ['Your stock/bond split sets how bumpy the ride will be.', 'Longer time horizons can usually carry more stocks.', 'Choose a split you could hold through a 25% drop.'] },
    ],
    check: {
      question: 'Jordan is investing for a goal 12 years away and says a 20% drop would be unpleasant but would not make them sell. Which allocation best fits?',
      options: [
        { id: 'a', label: '100% in a money market fund', correct: false, feedback: 'Very safe, but over 12 years it would likely grow far less than Jordan’s goal needs.' },
        { id: 'b', label: 'About 60% diversified stocks and 40% bonds', correct: true, feedback: 'Right. A moderate mix suits a long horizon and a willingness to ride out a drop.' },
        { id: 'c', label: '100% in two individual company stocks', correct: false, feedback: 'Too concentrated, and far bumpier than Jordan said they could handle.' },
      ],
    },
  },
  'inv-rebalancing': {
    blocks: [
      { type: 'text', body: 'Markets move your allocation without asking. After a strong year for stocks, a 60/40 portfolio might drift to 70/30, carrying more risk than you chose. After a crash it might fall to 50/50.' },
      {
        type: 'example',
        title: 'Worked example: rebalancing after a drop (fictional)',
        rows: [
          ['Start: $15,000 stocks, $10,000 bonds', '60% / 40%'],
          ['Stocks fall 25%, bonds rise 2%', '$11,250 / $10,200: 52% / 48%'],
          ['Rebalance: sell $1,620 of bonds, buy stocks', '$12,870 / $8,580: back to 60% / 40%'],
        ],
        note: 'Rebalancing after a drop means buying what just fell. It feels uncomfortable, and it is exactly what keeps the plan on track.',
      },
      { type: 'callout', tone: 'caution', title: 'Selling in a panic locks in the loss', body: 'A drop is only a loss on paper until you sell. Investors who sell near the bottom often miss the recovery that follows, which can come quickly and without warning.' },
      { type: 'definition', term: 'Rebalancing rule', body: 'A simple habit, such as checking once or twice a year, or whenever an asset class drifts more than 5 percentage points from its target.' },
      { type: 'takeaways', items: ['Rebalancing returns a portfolio to the risk level you chose.', 'It means trimming what rose and adding to what fell.', 'Having a rule decided in advance makes it easier to stay calm.'] },
    ],
    check: {
      question: 'Your target is 60% stocks and 40% bonds. After a crash you hold 50% stocks and 50% bonds. What does rebalancing do?',
      options: [
        { id: 'a', label: 'Sells stocks and buys bonds, to avoid further losses', correct: false, feedback: 'That moves further from your target, to 40/60, and locks in losses.' },
        { id: 'b', label: 'Sells some bonds and buys stocks, back to 60/40', correct: true, feedback: 'Right. Rebalancing buys what has fallen to restore the split you chose.' },
        { id: 'c', label: 'Nothing: wait until stocks recover', correct: false, feedback: 'Holding is far better than panic selling, but it leaves you with less in stocks than your plan says.' },
      ],
    },
  },
};
