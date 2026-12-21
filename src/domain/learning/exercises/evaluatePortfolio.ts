/**
 * Evaluation for "Build a Diversified Portfolio". The plan is scored on what
 * it holds (diversification, fit to the risk profile, money put to work) and
 * on what it did when the market dropped, measured on the simulated year.
 * Thresholds are teaching guidelines, labelled so.
 */
import { formatDate } from '../../core/dates';
import { formatMoney, formatPercentFromBps, type Cents } from '../../core/money';
import { ASSET_CLASS_LABELS } from '../../scenarios/marketData';
import type { CriterionResult, MasteryLevel, ReasoningResult } from './mastery';
import { DROP_RESPONSE_LABELS, PORTFOLIO_CHALLENGE, type DropResponse, type PortfolioDefinition, type PortfolioSubmission } from './portfolioChallenge';
import { portfolioMix } from './portfolioMix';
import { compareDropResponses, type PortfolioOutcome } from './simulatePortfolio';

export interface PortfolioEvaluation {
  exerciseId: string;
  exerciseVersion: number;
  score: number;
  maxScore: number;
  level: MasteryLevel;
  passed: boolean;
  headline: string;
  criteria: CriterionResult[];
  reasoning: ReasoningResult[];
  /** The same opening portfolio's value at the end of the year under each drop response. */
  comparison: Record<DropResponse, Cents> | null;
  consequences: string[];
  nextSteps: string[];
}

/** A single company above this share is concentrated; above the next, heavily so. */
export const SINGLE_STOCK_GUIDELINE_BPS = 1_000;
export const SINGLE_STOCK_LIMIT_BPS = 2_000;
/** Above this share of one company, the attempt cannot reach Proficient. */
export const SINGLE_STOCK_GATE_BPS = 5_000;

const verdict = (score: number, max: number): CriterionResult['verdict'] => (score >= max * 0.85 ? 'strong' : score >= max * 0.4 ? 'partial' : 'needs_work');
const money = (c: Cents) => formatMoney(c);
const pct = (bps: number) => formatPercentFromBps(bps, 0);

export function evaluatePortfolio(
  submission: PortfolioSubmission,
  outcome: PortfolioOutcome,
  definition: PortfolioDefinition = PORTFOLIO_CHALLENGE,
  comparison: Record<DropResponse, Cents> | null = compareDropResponses(submission, definition),
): PortfolioEvaluation {
  const criteria: CriterionResult[] = [];
  const mix = portfolioMix(submission, definition);
  const { min, max } = definition.riskProfile.stockShareBps;

  // 1. Diversification
  {
    const feedback: string[] = [];
    const classes = mix.meaningfulClasses.length;
    const classPoints = classes >= 3 ? 10 : classes === 2 ? 5 : 0;
    const largest = mix.largestStock?.weightBps ?? 0;
    const stockPoints = largest <= SINGLE_STOCK_GUIDELINE_BPS ? 10 : largest <= SINGLE_STOCK_LIMIT_BPS ? 5 : 0;
    const score = classPoints + stockPoints;
    if (classes === 0) feedback.push('Nothing was invested, so there is nothing to diversify.');
    else feedback.push(`The portfolio spans ${classes} asset class${classes === 1 ? '' : 'es'} with at least ${pct(500)} each: ${mix.meaningfulClasses.map((c) => ASSET_CLASS_LABELS[c]).join(', ')}.`);
    if (classes > 0 && classes < 3) feedback.push('Adding international stocks or bonds spreads the risk: different asset classes tend to rise and fall at different times.');
    if (mix.largestStock && largest > SINGLE_STOCK_GUIDELINE_BPS) feedback.push(`${mix.largestStock.instrument.symbol} alone is ${pct(largest)} of the money. This exercise uses ${pct(SINGLE_STOCK_GUIDELINE_BPS)} as a guideline for any single company: one company’s bad news can hurt badly, and index funds already hold thousands of companies.`);
    else if (mix.largestStock) feedback.push(`The largest single company, ${mix.largestStock.instrument.symbol}, is ${pct(largest)} of the money: within the ${pct(SINGLE_STOCK_GUIDELINE_BPS)} guideline.`);
    criteria.push({ id: 'diversification', label: 'Diversification', skill: 'portfolio-construction', score, max: 20, verdict: verdict(score, 20), feedback });
  }

  // 2. Fit to the risk profile
  {
    const feedback: string[] = [];
    const share = mix.stockShareBps;
    const off = share < min ? min - share : share > max ? share - max : 0;
    const score = off === 0 ? 20 : off <= 1_000 ? 12 : off <= 2_000 ? 5 : 0;
    feedback.push(`${pct(share)} in stocks, ${pct(mix.bondShareBps)} in bonds and ${pct(mix.cashShareBps)} in cash or the money market fund. Jordan’s ${definition.riskProfile.label.toLowerCase()} profile fits about ${pct(min)} to ${pct(max)} in stocks.`);
    if (share > max) feedback.push(`More stocks meant a deeper fall: the portfolio dropped as much as ${formatPercentFromBps(outcome.maxDrawdownBps, 1)} from its high, more than Jordan said they were comfortable with.`);
    if (share < min) feedback.push('Fewer stocks means a smoother ride but less expected growth over Jordan’s 12 years. Too little risk is a risk too.');
    if (off === 0) feedback.push(`The worst fall from a high was ${formatPercentFromBps(outcome.maxDrawdownBps, 1)}, within what Jordan said they could sit through.`);
    criteria.push({ id: 'risk_fit', label: 'Fit to the risk profile', skill: 'portfolio-construction', score, max: 20, verdict: verdict(score, 20), feedback });
  }

  // 3. Money put to work
  {
    const feedback: string[] = [];
    const idleBps = Math.round((mix.uninvested * 10_000) / definition.capital);
    const score = idleBps <= 500 ? 10 : idleBps <= 2_000 ? 5 : 0;
    feedback.push(mix.uninvested > 0 ? `${money(mix.uninvested)} (${pct(idleBps)}) was left as uninvested cash, earning nothing.` : 'Every dollar was invested.');
    if (idleBps > 500) feedback.push('Jordan’s emergency fund is already in savings, so this money can be invested. If you want something steady, the money market fund at least pays interest.');
    if (mix.allocated > 0) feedback.push(`Yearly fund costs: about ${formatPercentFromBps(mix.weightedExpenseRatioBps, 2)} of the invested money, or ${money(Math.round((mix.allocated * mix.weightedExpenseRatioBps) / 10_000))} a year. Low-cost index funds keep this small.`);
    criteria.push({ id: 'invested', label: 'Money put to work', skill: 'investing-fundamentals', score, max: 10, verdict: verdict(score, 10), feedback });
  }

  // 4. Response to the drop
  const hadStocks = mix.stockShareBps > 0;
  {
    const feedback: string[] = [];
    const response = submission.dropResponse;
    const score = !hadStocks ? 25 : response === 'rebalance' ? 25 : response === 'hold' ? 20 : 0;
    const lowPoint = outcome.months[definition.dropMonth];
    if (lowPoint) feedback.push(`At the low point on ${formatDate(lowPoint.date)} the portfolio was worth ${money(lowPoint.value)}, with ${pct(lowPoint.stockShareBps)} in stocks.`);
    if (!hadStocks) feedback.push('With no stocks, the drop did not touch this portfolio, so there was nothing to decide.');
    else if (response === 'sell_to_cash') feedback.push('Selling at the low point turned a temporary fall into a permanent loss, and the money missed the recovery that followed.');
    else if (response === 'hold') feedback.push('Holding kept the plan intact and the portfolio recovered with the market. Rebalancing would also have bought stocks while they were cheap.');
    else feedback.push('Rebalancing sold what had held up and bought stocks while they were down, restoring the risk level Jordan chose.');
    if (comparison && hadStocks) {
      feedback.push(`By December 31 the same opening portfolio was worth ${money(comparison.rebalance)} if rebalanced, ${money(comparison.hold)} if held, and ${money(comparison.sell_to_cash)} if the stocks were sold at the low point.`);
    }
    feedback.push('This scenario recovers within the year. Real recoveries can take much longer, which is why the time horizon matters.');
    criteria.push({ id: 'drop_response', label: 'Response to the drop', skill: 'portfolio-construction', score, max: 25, verdict: verdict(score, 25), feedback });
  }

  // 5. Reasoning
  const reasoning: ReasoningResult[] = definition.reasoning.map((q) => {
    const selected = submission.answers[q.id];
    const option = q.options.find((o) => o.id === selected);
    return { questionId: q.id, ...(selected ? { selected } : {}), correct: Boolean(option?.correct), feedback: option ? option.feedback : 'Not answered.' };
  });
  {
    const feedback: string[] = [];
    const correct = reasoning.filter((r) => r.correct).length;
    let score = correct * 5;
    feedback.push(`${correct} of ${reasoning.length} questions answered correctly.`);
    if (submission.rationale.trim().length >= definition.rationaleMinLength) {
      score += 10;
      feedback.push('You explained your plan in your own words. Your explanation is saved with this attempt for review; it is not graded automatically.');
    } else {
      feedback.push(`Write at least ${definition.rationaleMinLength} characters explaining your plan.`);
    }
    criteria.push({ id: 'reasoning', label: 'Reasoning', skill: 'financial-reasoning', score, max: 25, verdict: verdict(score, 25), feedback });
  }

  const score = criteria.reduce((t, c) => t + c.score, 0);
  const maxScore = criteria.reduce((t, c) => t + c.max, 0);
  const panicSold = hadStocks && submission.dropResponse === 'sell_to_cash';
  const concentrated = (mix.largestStock?.weightBps ?? 0) > SINGLE_STOCK_GATE_BPS;
  let level: MasteryLevel = score >= 92 ? 'mastered' : score >= 80 ? 'proficient' : score >= 60 ? 'developing' : 'not_yet';
  if ((panicSold || concentrated) && (level === 'mastered' || level === 'proficient')) level = 'developing';
  const passed = level === 'proficient' || level === 'mastered';

  const consequences: string[] = [];
  consequences.push(`Invested ${money(mix.allocated)} of ${money(definition.capital)} on ${formatDate(definition.startDate)}.`);
  consequences.push(`Lowest month-end value: ${money(outcome.low.value)} on ${formatDate(outcome.low.date)}. Highest: ${money(outcome.peak.value)} on ${formatDate(outcome.peak.date)}.`);
  if (outcome.dropTrades.length) consequences.push(`${outcome.dropTrades.length} trade${outcome.dropTrades.length === 1 ? ' was' : 's were'} made at the low point: ${DROP_RESPONSE_LABELS[submission.dropResponse].toLowerCase()}.`);
  if (outcome.payouts > 0) consequences.push(`The money market fund paid ${money(outcome.payouts)} of interest in cash.`);
  const gain = outcome.ending.gain;
  consequences.push(`Ending value on ${formatDate(outcome.period.to)}: ${money(outcome.ending.value)}, ${gain >= 0 ? 'a gain' : 'a loss'} of ${money(Math.abs(gain))} for the year (simulated).`);

  const weakest = [...criteria].sort((x, y) => x.score / x.max - y.score / y.max)[0]!;
  const nextSteps: string[] = [];
  if (!passed) nextSteps.push(`Focus on “${weakest.label}” first, then retry. Your previous attempts stay saved for comparison.`);
  else nextSteps.push('Try a different mix, such as more bonds or more international stocks, and compare how deep the fall went.');
  nextSteps.push('Use the same ideas in the investing simulator: the Allocation panel shows your own account’s mix.');

  const headline = passed
    ? level === 'mastered' ? 'Excellent: a diversified mix that fits Jordan, and a calm plan for the drop.' : 'Solid portfolio. You have shown the core habits of a diversified investor.'
    : panicSold ? 'Not there yet: selling at the low point locked in the loss.' : concentrated ? 'Not there yet: too much rides on a single company.' : 'Good start. A few changes would make this portfolio fit Jordan better.';

  return { exerciseId: definition.id, exerciseVersion: definition.version, score, maxScore, level, passed, headline, criteria, reasoning, comparison, consequences, nextSteps };
}
