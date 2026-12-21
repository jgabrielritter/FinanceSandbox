import { formatDate } from '@/domain/core/dates';
import { formatMoney, formatPercentFromBps } from '@/domain/core/money';
import { formatShares } from '@/domain/holdings/positions';
import { MASTERY_LABELS } from '@/domain/learning/exercises/mastery';
import { DROP_RESPONSE_LABELS, PORTFOLIO_CHALLENGE, type DropResponse } from '@/domain/learning/exercises/portfolioChallenge';
import { portfolioMix } from '@/domain/learning/exercises/portfolioMix';
import type { PortfolioTrade } from '@/domain/learning/exercises/simulatePortfolio';
import type { PortfolioAttempt } from '@/domain/learning/progress';
import { findInstrument } from '@/domain/scenarios/marketData';
import { Badge, Section } from '@/ui/Layout';
import { ScrollRegion } from '@/ui/ScrollRegion';
import { BalanceLineChart } from '@/ui/charts/LineChart';
import { CompareTable, CriteriaSection, OutcomeLists, ReasoningSection, ResultSummary } from './ExerciseParts';

const def = PORTFOLIO_CHALLENGE;
const symbol = (id: string) => findInstrument(id)?.symbol ?? id;
const RESPONSES: DropResponse[] = ['rebalance', 'hold', 'sell_to_cash'];

export const mixSummary = (a: PortfolioAttempt) => {
  const mix = portfolioMix(a.submission, def);
  return `${formatPercentFromBps(mix.stockShareBps)} stocks, ${formatPercentFromBps(mix.bondShareBps)} bonds, ${formatPercentFromBps(mix.cashShareBps)} cash`;
};

function TradeTable({ caption, trades }: { caption: string; trades: PortfolioTrade[] }) {
  return (
    <ScrollRegion label={caption}>
      <table className="w-full min-w-[22rem] text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-rule text-left text-muted">
            <th scope="col" className="py-2 pr-3 font-medium">Investment</th>
            <th scope="col" className="py-2 pr-3 font-medium">Side</th>
            <th scope="col" className="py-2 pr-3 text-right font-medium">Shares</th>
            <th scope="col" className="py-2 pr-3 text-right font-medium">Price</th>
            <th scope="col" className="py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((t) => (
            <tr key={t.transactionId} className="border-b border-rule last:border-0">
              <th scope="row" className="py-2 pr-3 text-left font-medium text-ink">{symbol(t.instrumentId)}</th>
              <td className="py-2 pr-3">{t.side === 'buy' ? 'Buy' : 'Sell'}</td>
              <td className="num py-2 pr-3 text-right">{formatShares(t.quantityUnits)}</td>
              <td className="num py-2 pr-3 text-right">{formatMoney(t.priceCents)}</td>
              <td className="num py-2 text-right">{formatMoney(t.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

export function PortfolioResults({ attempt }: { attempt: PortfolioAttempt }) {
  const { evaluation, outcome, submission } = attempt;
  const low = outcome.months[def.dropMonth];
  return (
    <div className="flex flex-col gap-6">
      <ResultSummary number={attempt.number} evaluation={evaluation} rule="Proficiency starts at 80 points; selling stocks at the low point, or putting more than half the money in one company, caps the level at Developing." />
      <CriteriaSection criteria={evaluation.criteria} />

      <Section id="year" title="The year, month by month" description="Month-end values from this attempt’s challenge accounts, using the scenario’s scripted prices.">
        <BalanceLineChart
          title="Portfolio value at each month-end close"
          summary={`From ${formatMoney(def.capital)} on ${formatDate(outcome.period.from)} to ${formatMoney(outcome.ending.value)} on ${formatDate(outcome.period.to)}. Lowest: ${formatMoney(outcome.low.value)} on ${formatDate(outcome.low.date)}.`}
          points={outcome.months.map((m) => ({ label: formatDate(m.date), value: m.value }))}
          reference={{ name: 'Money invested', values: outcome.months.map(() => def.capital) }}
          format={(v) => formatMoney(Math.round(v))}
          shape="line"
          columns={['Date', 'Portfolio value']}
          note={low ? `The drop response was carried out at the ${formatDate(low.date)} close.` : undefined}
        />
      </Section>

      {evaluation.comparison && outcome.months[0]!.stockShareBps > 0 ? (
        <Section id="responses" title="What each response to the drop would have done" description="The same opening portfolio, run three ways on scratch ledgers that are thrown away.">
          <ScrollRegion label="Drop responses compared">
            <table className="w-full min-w-[20rem] text-sm">
              <caption className="sr-only">Ending value of your opening portfolio under each response to the drop</caption>
              <thead>
                <tr className="border-b border-rule text-left text-muted">
                  <th scope="col" className="py-2 pr-3 font-medium">At the low point</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Value on {formatDate(outcome.period.to, 'short')}</th>
                  <th scope="col" className="py-2 text-right font-medium">Gain or loss</th>
                </tr>
              </thead>
              <tbody>
                {RESPONSES.map((r) => {
                  const value = evaluation.comparison![r];
                  return (
                    <tr key={r} className="border-b border-rule last:border-0">
                      <th scope="row" className="py-2 pr-3 text-left font-normal text-ink">{DROP_RESPONSE_LABELS[r]}{r === submission.dropResponse ? <Badge tone="primary" className="ml-2">Your choice</Badge> : null}</th>
                      <td className="num py-2 pr-3 text-right">{formatMoney(value)}</td>
                      <td className={`num py-2 text-right ${value >= def.capital ? 'text-positive' : 'text-negative'}`}>{value >= def.capital ? '+' : '−'}{formatMoney(Math.abs(value - def.capital))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollRegion>
        </Section>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section id="purchases" title="Opening purchases" description={`Bought on ${formatDate(def.startDate)}. ${outcome.uninvested > 0 ? `${formatMoney(outcome.uninvested)} stayed as cash.` : 'Every dollar was invested.'}`}>
          {outcome.purchases.length ? <TradeTable caption="Opening purchases" trades={outcome.purchases} /> : <p className="text-sm text-muted">Nothing was bought.</p>}
        </Section>
        <Section id="drop-trades" title="Trades at the low point" description={DROP_RESPONSE_LABELS[submission.dropResponse]}>
          {outcome.dropTrades.length ? <TradeTable caption="Trades at the low point" trades={outcome.dropTrades} /> : <p className="text-sm text-muted">No trades: the portfolio was left as it was.</p>}
        </Section>
      </div>

      <OutcomeLists consequences={evaluation.consequences} nextSteps={evaluation.nextSteps} />
      <ReasoningSection reasoning={evaluation.reasoning} questions={def.reasoning} />
    </div>
  );
}

export function ComparePortfolioAttempts({ a, b }: { a: PortfolioAttempt; b: PortfolioAttempt }) {
  const rows: Array<[string, (x: PortfolioAttempt) => string]> = [
    ['Score', (x) => `${x.evaluation.score}/${x.evaluation.maxScore} (${MASTERY_LABELS[x.evaluation.level]})`],
    ['Mix', mixSummary],
    ['Investments', (x) => Object.entries(x.submission.allocations).map(([id, v]) => `${symbol(id)} ${formatMoney(v)}`).join(', ') || 'None'],
    ['At the low point', (x) => DROP_RESPONSE_LABELS[x.submission.dropResponse]],
    ['Deepest fall', (x) => formatPercentFromBps(x.outcome.maxDrawdownBps, 1)],
    ['Ending value', (x) => formatMoney(x.outcome.ending.value)],
  ];
  return <CompareTable a={a} b={b} rows={rows} />;
}
