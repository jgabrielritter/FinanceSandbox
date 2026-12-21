/**
 * Exercise: Build a Diversified Portfolio (data-driven definition).
 * Scenario mode: controlled hypothetical. The fictional instruments are the
 * investing simulator's, but the year's prices are scripted scenario data,
 * including a market drop, so every learner faces the same market.
 */
import type { SimDate } from '../../core/dates';
import type { BasisPoints, Cents } from '../../core/money';
import { PORTFOLIO_EXERCISE_ID, PORTFOLIO_MODULE_ID } from '../curriculum';
import type { KnowledgeCheckOption, SkillId } from '../types';
import { PORTFOLIO_CAPITAL, PORTFOLIO_TITLE, PORTFOLIO_VERSION, type DropResponse } from './portfolioRules';

export {
  PORTFOLIO_LIMITS,
  emptyPortfolioSubmission,
  totalAllocated,
  validatePortfolioSubmission,
  type DropResponse,
  type PortfolioSubmission,
} from './portfolioRules';

export interface ScenarioInstrument {
  instrumentId: string;
  /** Price per share on the first day of the scenario. */
  startPriceCents: Cents;
  /**
   * Change in value per share for each month of the scenario, in basis points.
   * Dividends and interest are folded in (a total-return price), so every
   * holding's result is one number.
   */
  monthlyReturnsBps: number[];
  /** Cash paid out at each month-end close, in basis points of the holding's value (the money market fund's interest). */
  monthlyPayoutBps?: number;
}

export interface PortfolioDefinition {
  id: string;
  version: number;
  moduleId: string;
  title: string;
  difficulty: 'intermediate';
  objectives: string[];
  persona: { name: string; description: string };
  riskProfile: {
    label: string;
    description: string;
    /** Share of the portfolio in stocks (stock funds and single stocks) that fits the profile. */
    stockShareBps: { min: BasisPoints; max: BasisPoints };
  };
  assumptions: string[];
  startDate: SimDate;
  capital: Cents;
  instruments: ScenarioInstrument[];
  /** Month (1-based) whose closing prices are the low point, when the drop response is carried out. */
  dropMonth: number;
  reasoning: Array<{ id: string; prompt: string; skill: SkillId; options: KnowledgeCheckOption[] }>;
  rationaleMinLength: number;
  hints: string[];
}

export const PORTFOLIO_CHALLENGE: PortfolioDefinition = {
  id: PORTFOLIO_EXERCISE_ID,
  version: PORTFOLIO_VERSION,
  moduleId: PORTFOLIO_MODULE_ID,
  title: PORTFOLIO_TITLE,
  difficulty: 'intermediate',
  objectives: [
    'Spread the money across asset classes, with no single company dominating',
    'Match the mix of stocks and bonds to Jordan’s risk profile',
    'Put the money to work instead of leaving it as idle cash',
    'Decide in advance what to do when the market drops, and stick to it',
  ],
  persona: {
    name: 'Jordan',
    description: 'Jordan (fictional) has $25,000 to invest from an inheritance. They already keep four months of expenses in savings and have no high-interest debt. The money is for a goal about 12 years away. Jordan says a 20% drop would be unpleasant, but they would not need to sell.',
  },
  riskProfile: {
    label: 'Moderate',
    description: 'A 10-plus-year horizon and a willingness to ride out a drop: roughly 50% to 70% in stocks, the rest in bonds and cash.',
    stockShareBps: { min: 5_000, max: 7_000 },
  },
  assumptions: [
    'Controlled hypothetical scenario: January to December 2027, with scripted prices for the simulator’s fictional funds and companies.',
    'Everything is bought at the opening prices on January 4. There are no commissions, spreads or taxes.',
    'Fund and company prices are total-return values: their dividends are folded into each month’s change. The money market fund stays at $1.00 and pays its interest (about 3.9% a year) in cash at each month-end.',
    'Stocks fall about 24% between February and May. Bonds rise a little during the drop. What happens after May is not shown until you run the year.',
    'Whatever you choose for the drop is carried out once, at the May 31 closing prices.',
    'Uninvested money stays as brokerage cash and earns nothing.',
  ],
  startDate: '2027-01-04',
  capital: PORTFOLIO_CAPITAL,
  instruments: [
    { instrumentId: 'SBXT', startPriceCents: 118_00, monthlyReturnsBps: [150, 80, -600, -1100, -900, 700, 550, 450, 500, 350, 400, 450] },
    { instrumentId: 'SBXL', startPriceCents: 250_00, monthlyReturnsBps: [160, 90, -620, -1120, -880, 720, 550, 440, 500, 340, 400, 460] },
    { instrumentId: 'SBXI', startPriceCents: 62_00, monthlyReturnsBps: [100, 60, -700, -1000, -800, 650, 600, 400, 450, 350, 400, 400] },
    { instrumentId: 'SBXB', startPriceCents: 48_00, monthlyReturnsBps: [40, 30, 120, 150, 100, -20, 20, 30, 30, 20, 30, 30] },
    { instrumentId: 'SBXM', startPriceCents: 1_00, monthlyReturnsBps: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], monthlyPayoutBps: 32 },
    { instrumentId: 'LRKS', startPriceCents: 40_00, monthlyReturnsBps: [800, 500, -1500, -2000, -1200, 900, 600, -300, 400, 500, -200, 600] },
    { instrumentId: 'MDWB', startPriceCents: 74_00, monthlyReturnsBps: [100, 50, -300, -400, -200, 200, 150, 100, 150, 100, 100, 150] },
  ],
  dropMonth: 5,
  reasoning: [
    {
      id: 'diversify',
      prompt: 'Why does a total market index fund protect Jordan from one company’s bad news better than owning a few stocks?',
      skill: 'portfolio-construction',
      options: [
        { id: 'a', label: 'Index funds never lose value', correct: false, feedback: 'They do: an index fund falls when the whole market falls. It protects against one company, not the market.' },
        { id: 'b', label: 'Each company is a tiny slice of the fund, so one company’s fall barely moves it', correct: true, feedback: 'Right. With thousands of holdings, any single company is a small fraction of the whole.' },
        { id: 'c', label: 'Index funds only hold the safest companies', correct: false, feedback: 'A total market fund holds nearly every company, risky ones included.' },
      ],
    },
    {
      id: 'panic',
      prompt: 'Stocks are down 24% from their peak and Jordan’s goal is still 11 years away. What does selling all the stock funds now do?',
      skill: 'portfolio-construction',
      options: [
        { id: 'a', label: 'Locks in the loss and risks missing a recovery, which can come without warning', correct: true, feedback: 'Right. A paper loss becomes a real one, and getting back in at the right time is very hard.' },
        { id: 'b', label: 'Protects the money, because prices will keep falling', correct: false, feedback: 'Nobody knows that in advance. Drops have often been followed by sharp recoveries.' },
        { id: 'c', label: 'Nothing, as long as Jordan buys back later', correct: false, feedback: 'Buying back usually happens after prices have already risen, at a higher cost.' },
      ],
    },
    {
      id: 'rebalance',
      prompt: 'Jordan’s target is 60% stocks. After the drop the portfolio is 52% stocks. What does rebalancing do?',
      skill: 'portfolio-construction',
      options: [
        { id: 'a', label: 'Sells stocks to avoid more losses', correct: false, feedback: 'That moves further from the target. Rebalancing restores it.' },
        { id: 'b', label: 'Sells some bonds and buys stocks to get back to 60%', correct: true, feedback: 'Right: it buys what has fallen, at lower prices, to restore the chosen risk level.' },
        { id: 'c', label: 'Moves everything into the money market fund', correct: false, feedback: 'That abandons the plan entirely.' },
      ],
    },
  ],
  rationaleMinLength: 60,
  hints: [
    'Jordan’s risk profile points to about 60% in stocks. Stock funds (SBXT, SBXL, SBXI) and single companies (LRKS, MDWB) all count as stocks.',
    'Bonds (SBXB) usually move less than stocks and often rise when stocks fall. The money market fund (SBXM) barely moves at all.',
    'A single company above about 10% of the portfolio adds a lot of risk for little benefit. Broad index funds already hold thousands of companies.',
  ],
};

export const DROP_RESPONSE_LABELS: Record<DropResponse, string> = {
  hold: 'Hold everything and wait',
  rebalance: 'Rebalance back to the starting mix',
  sell_to_cash: 'Sell the stocks and move to the money market fund',
};
