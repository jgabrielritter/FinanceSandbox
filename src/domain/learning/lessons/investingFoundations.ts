/**
 * Lesson text and knowledge checks for the "What You Own When You Invest"
 * module. Loaded when one of its lessons opens (see ../lessonContent.ts).
 * Titles, objectives and order live in ../curriculum.ts.
 *
 * Every fund and company named here is fictional, and every figure is a
 * worked example, not a forecast.
 */
import type { LessonContent } from '../types';

export const CONTENT: Record<string, LessonContent> = {
  'inv-stocks-bonds': {
    blocks: [
      { type: 'text', body: 'Investing means buying something you expect to be worth more later, or to pay you while you own it. Most beginners own three kinds of things, each with its own trade-off between how much it can grow and how far it can fall.' },
      { type: 'definition', term: 'Stock (a share)', body: 'A small slice of ownership in a company. If the company grows its profits, the share can become worth more, and some companies pay part of their profits to owners as dividends. If the company struggles, the share can lose much or all of its value.' },
      { type: 'definition', term: 'Bond', body: 'A loan you make to a government or company. It pays interest and returns the amount borrowed on a set date. Bond prices move too, especially when interest rates change, but usually far less than stocks.' },
      { type: 'definition', term: 'Cash equivalents', body: 'Very short-term, very safe holdings such as a money market fund. The price aims to stay at $1.00 a share; you earn interest, paid as small dividends, and little else.' },
      {
        type: 'example',
        title: 'Worked example: how far each fell in one rough year (fictional, illustrative)',
        rows: [
          ['$10,000 in a broad stock index fund', '−$2,500 at the low point'],
          ['$10,000 in a diversified bond fund', '−$600 at the low point'],
          ['$10,000 in a money market fund', '+$390 of interest, no drop'],
        ],
        note: 'Over long periods stocks have historically grown more than bonds, and bonds more than cash. That extra growth is the reward for sitting through drops like this one. Past results never guarantee future ones.',
      },
      { type: 'callout', tone: 'info', title: 'Risk is not only “losing money”', body: 'For money you need next month, the risk is a drop at the wrong time, so cash fits. For money you need in 30 years, a bigger risk is growing too slowly. Time horizon decides which risk matters most.' },
      { type: 'takeaways', items: ['A stock is part ownership; a bond is a loan; a money market fund is a cash-like holding that pays interest.', 'Higher expected growth comes with bigger swings.', 'How soon you need the money shapes what you should own.'] },
    ],
    check: {
      question: 'Priya needs $8,000 for a car in six months and wants to invest $30,000 for retirement in 30 years. Which split makes the most sense?',
      options: [
        { id: 'a', label: 'Both in a single company’s stock, for the best growth', correct: false, feedback: 'One company can fall sharply, and six months is far too short to wait for a recovery.' },
        { id: 'b', label: 'The car money in a money market fund; the retirement money mostly in diversified stock and bond funds', correct: true, feedback: 'Right. Short-term money needs stability; long-term money can ride out swings for more expected growth.' },
        { id: 'c', label: 'Both in a money market fund, since stocks can fall', correct: false, feedback: 'Safe for the car, but over 30 years cash is likely to grow far less than a diversified portfolio.' },
      ],
    },
  },
  'inv-funds-fees': {
    blocks: [
      { type: 'text', body: 'Picking individual companies is hard, and one bad pick can hurt. A fund pools money from many investors and buys hundreds or thousands of stocks or bonds at once, so one share of the fund gives you a little of all of them.' },
      { type: 'definition', term: 'Mutual fund', body: 'A fund you buy from the fund company at one price per day, set after the market closes. Often has a minimum first purchase.' },
      { type: 'definition', term: 'Exchange-traded fund (ETF)', body: 'A fund whose shares trade on an exchange like a stock, at prices that change through the day. In Finance Sandbox every order fills at a daily close, so the difference does not show here.' },
      { type: 'definition', term: 'Index fund', body: 'A fund that simply holds everything in a market index, such as the 500 largest companies, instead of paying managers to pick. That keeps costs low. Both mutual funds and ETFs can be index funds.' },
      { type: 'explain', conceptId: 'expense-ratio' },
      {
        type: 'example',
        title: 'Worked example: $10,000 growing 6% a year for 30 years, before fees (fictional)',
        rows: [
          ['Index fund at 0.05% a year', 'about $56,600'],
          ['Managed fund at 1.00% a year', 'about $43,200'],
          ['Difference from fees alone', 'about $13,400'],
        ],
        note: 'Fees come out every year whether the fund goes up or down, and what they take can no longer grow.',
      },
      { type: 'callout', tone: 'info', title: 'In the simulator', body: 'SBXT (0.05%) and SBXL (0.03%) are broad index funds; SBXI holds companies outside the U.S.; SBXB holds bonds; SBXM is a money market fund. LRKS and MDWB are single companies with no fund cost but far bigger swings.' },
      { type: 'takeaways', items: ['A fund spreads your money across many holdings in one purchase.', 'Index funds follow a market instead of picking, which keeps costs low.', 'An expense ratio looks small but compounds over decades.'] },
    ],
    check: {
      question: 'You hold $20,000 in a fund with a 0.40% expense ratio. Roughly what does it cost you each year?',
      options: [
        { id: 'a', label: '$8', correct: false, feedback: 'That would be 0.04%. 0.40% of $20,000 is $20,000 × 0.004.' },
        { id: 'b', label: '$80', correct: true, feedback: 'Right: $20,000 × 0.004 = $80 a year, taken out of the fund’s value rather than billed.' },
        { id: 'c', label: '$800', correct: false, feedback: 'That would be a 4% expense ratio, ten times higher.' },
      ],
    },
  },
  'inv-returns': {
    blocks: [
      { type: 'text', body: 'An investment earns you money in two ways: its price can rise, and it can pay you dividends or interest while you own it. Together they make its total return.' },
      { type: 'explain', conceptId: 'dividend' },
      {
        type: 'example',
        title: 'Worked example: one year in a fictional stock fund',
        rows: [
          ['Bought 100 shares at $50.00', '$5,000.00'],
          ['Price a year later: $53.00', '+$300.00 price change'],
          ['Four quarterly dividends at a 1.6% yield', '+$80.00'],
          ['Total return', '+$380.00, or 7.6%'],
        ],
      },
      { type: 'explain', conceptId: 'unrealized-gain' },
      { type: 'definition', term: 'Compounding', body: 'Earning returns on earlier returns. Reinvested dividends buy more shares, which pay more dividends. At 6% a year, money roughly doubles in 12 years and quadruples in 24.' },
      { type: 'callout', tone: 'caution', title: 'Prices go down as well as up', body: 'Even a broad stock fund can lose a quarter of its value in a bad year and take years to recover. In Finance Sandbox the prices are synthetic and say nothing about any real investment.' },
      { type: 'takeaways', items: ['Total return = price change + dividends or interest.', 'A gain is only realized when you sell; until then it can shrink.', 'Time and reinvested returns do much of the work.'] },
    ],
    check: {
      question: 'You bought $2,000 of a fund. A year later it is worth $1,940 and paid you $70 in dividends. What was your total return?',
      options: [
        { id: 'a', label: '−$60: you lost money', correct: false, feedback: 'That counts only the price. The $70 of dividends is part of the return too.' },
        { id: 'b', label: '+$10', correct: true, feedback: 'Right: −$60 price change + $70 dividends = +$10.' },
        { id: 'c', label: '+$70', correct: false, feedback: 'That counts only the dividends. The price fell $60.' },
      ],
    },
  },
  'inv-orders': {
    blocks: [
      { type: 'text', body: 'To invest you open a brokerage account, move cash into it, and place orders. The broker holds both your cash and your investments.' },
      { type: 'explain', conceptId: 'market-vs-limit' },
      {
        type: 'example',
        title: 'Worked example: a limit order',
        rows: [
          ['Latest close', '$114.85'],
          ['Your limit buy price', '$112.00'],
          ['Next close $113.40', 'Not filled: above your limit'],
          ['Following close $111.75', 'Filled at $111.75'],
        ],
        note: 'A limit order never pays more than your limit, but it may never fill. Open orders hold back the cash they need until they fill, expire or you cancel them.',
      },
      { type: 'definition', term: 'Fractional shares', body: 'Many brokers let you buy part of a share, such as 0.25 shares of a $240 fund for $60. Finance Sandbox supports shares to four decimal places.' },
      { type: 'callout', tone: 'info', title: 'How Finance Sandbox simplifies trading', body: 'Orders fill at a weekday close, with no commission and no bid/ask spread, and money moves into the brokerage account at once. Real markets add spreads, settlement days and, for some funds, minimums.' },
      { type: 'takeaways', items: ['A market order fills at the next available price; a limit order sets the worst price you accept.', 'Cash for open buy orders is reserved until they close.', 'Practice in the investing simulator: nothing you do there uses real money.'] },
    ],
    check: {
      question: 'You place a limit order to buy at $40.00. The next three closes are $41.20, $40.60 and $39.80. What happens?',
      options: [
        { id: 'a', label: 'It fills at $41.20, the first close', correct: false, feedback: 'That is how a market order would behave. $41.20 is above your $40.00 limit.' },
        { id: 'b', label: 'It fills at $39.80, the first close at or below your limit', correct: true, feedback: 'Right. A buy limit fills at your limit or better.' },
        { id: 'c', label: 'It never fills, because no close was exactly $40.00', correct: false, feedback: 'A limit is the worst price you accept: any close at or below $40.00 fills it.' },
      ],
    },
  },
};
