import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { addDays, compareDates, formatDate } from '@/domain/core/dates';
import { formatMoney, formatRate } from '@/domain/core/money';
import { formatShares } from '@/domain/holdings/positions';
import { FREQUENCY_LABELS, estimatedAnnualIncome, nextPayoutDate } from '@/domain/markets/distributions';
import { describeOrder, type OrderSide } from '@/domain/markets/orders';
import { ASSET_CLASS_LABELS, findInstrument, HISTORY_START, INSTRUMENT_TYPE_LABELS, priceChange, priceHistory } from '@/domain/scenarios/marketData';
import { useAppState } from '@/app/SimulationProvider';
import { selectPortfolio } from '@/services/investingSelectors';
import { Button } from '@/ui/Button';
import { Explain } from '@/ui/Explain';
import { Icon } from '@/ui/Icon';
import { Badge, DetailList, PageHeader, Section } from '@/ui/Layout';
import { Money } from '@/ui/Money';
import { SimulatedTag } from '@/ui/Simulated';
import { BalanceLineChart } from '@/ui/charts/LineChart';
import { Metric, MetricRow } from '@/ui/finance/MetricCard';
import { NotFoundPage } from '@/features/shared/NotFoundPage';
import { usePageTitle } from '@/features/shared/usePageTitle';
import { OrderTicketDialog } from './OrderTicketDialog';
import { ChangeText, DataNotice, WatchButton } from './parts';

const RANGES = [
  { id: '1m', label: '1 month', days: 30 },
  { id: '3m', label: '3 months', days: 91 },
  { id: '1y', label: '1 year', days: 365 },
] as const;

type RangeId = (typeof RANGES)[number]['id'];

const RISK_LABELS = { lower: 'Lower risk', moderate: 'Moderate risk', higher: 'Higher risk' } as const;

export function SecurityPage() {
  const { instrumentId = '' } = useParams();
  const instrument = findInstrument(instrumentId.toUpperCase());
  usePageTitle(instrument ? `${instrument.symbol} · Investing` : 'Investment not found');
  if (!instrument) return <NotFoundPage />;
  return <SecurityDetail instrumentId={instrument.id} />;
}

function SecurityDetail({ instrumentId }: { instrumentId: string }) {
  const instrument = findInstrument(instrumentId)!;
  const today = useAppState((s) => s.clock.today);
  const nextPayout = nextPayoutDate(instrument, today);
  const watching = useAppState((s) => s.investing.watchlist.includes(instrumentId));
  const portfolio = useAppState(selectPortfolio);
  const [range, setRange] = useState<RangeId>('3m');
  const [ticket, setTicket] = useState<OrderSide | null>(null);

  const days = RANGES.find((r) => r.id === range)!.days;
  const fromCandidate = addDays(today, -days);
  const from = compareDates(fromCandidate, HISTORY_START) < 0 ? HISTORY_START : fromCandidate;
  const history = priceHistory(instrumentId, from, today);
  const latest = history.at(-1);
  const rangeChange = priceChange(instrumentId, from, today);
  const dayChange = latest ? priceChange(instrumentId, addDays(latest.asOf, -1), latest.asOf) : undefined;
  const yearChange = priceChange(instrumentId, addDays(today, -365), today);
  const holding = portfolio.holdings.find((h) => h.instrument.id === instrumentId);
  const openOrders = portfolio.openOrders.filter((o) => o.instrumentId === instrumentId);

  return (
    <div className="flex flex-col gap-6">
      <Link to="/simulations/investing" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <Icon name="chevron" size={16} className="rotate-180" />Investing
      </Link>
      <PageHeader
        title={`${instrument.symbol} · ${instrument.name}`}
        meta={(
          <>
            <SimulatedTag>Fictional</SimulatedTag>
            <Badge>{INSTRUMENT_TYPE_LABELS[instrument.type]}</Badge>
            <Badge>{ASSET_CLASS_LABELS[instrument.assetClass]}</Badge>
            <Badge tone={instrument.risk === 'higher' ? 'warning' : 'neutral'}>{RISK_LABELS[instrument.risk]}</Badge>
          </>
        )}
        description={instrument.description}
        actions={(
          <>
            <WatchButton instrumentId={instrumentId} symbol={instrument.symbol} watching={watching} />
            {portfolio.opened ? (
              <>
                <Button onClick={() => setTicket('buy')}>Buy</Button>
                {holding ? <Button variant="secondary" onClick={() => setTicket('sell')}>Sell</Button> : null}
              </>
            ) : null}
          </>
        )}
      />
      <DataNotice />

      <Section id="price" title="Price">
        <MetricRow>
          <Metric label="Latest close" value={latest ? formatMoney(latest.priceCents) : '—'} detail={latest ? formatDate(latest.asOf) : 'No price yet'} emphasis />
          <Metric label="Since the previous close" value={dayChange ? <ChangeText bps={dayChange.changeBps} /> : '—'} detail={dayChange ? <Money amount={dayChange.change} signed /> : undefined} />
          <Metric label={`Over ${RANGES.find((r) => r.id === range)!.label}`} value={rangeChange ? <ChangeText bps={rangeChange.changeBps} /> : '—'} />
          <Metric label="Over 1 year" value={yearChange ? <ChangeText bps={yearChange.changeBps} /> : '—'} />
        </MetricRow>
        <div role="group" aria-label="Chart range" className="mt-5 flex flex-wrap gap-2">
          {RANGES.map((r) => (
            <Button key={r.id} size="sm" variant={r.id === range ? 'primary' : 'secondary'} aria-pressed={r.id === range} onClick={() => setRange(r.id)}>{r.label}</Button>
          ))}
        </div>
        <div className="mt-4">
          <BalanceLineChart
            title={`${instrument.symbol} closing price, ${RANGES.find((r) => r.id === range)!.label}`}
            summary={rangeChange ? `From ${formatMoney(rangeChange.from.priceCents)} on ${formatDate(rangeChange.from.asOf)} to ${formatMoney(rangeChange.to.priceCents)} on ${formatDate(rangeChange.to.asOf)}.` : 'No prices in this range.'}
            points={history.map((p) => ({ label: formatDate(p.asOf), value: p.priceCents }))}
            format={(v) => formatMoney(Math.round(v))}
            shape="line"
            columns={['Date', 'Close']}
            note="Synthetic closing prices on weekdays. Past movement in a simulation says nothing about the future."
          />
        </div>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section id="facts" title="About this investment">
          <DetailList
            items={[
              ['Type', INSTRUMENT_TYPE_LABELS[instrument.type]],
              ['Asset class', ASSET_CLASS_LABELS[instrument.assetClass]],
              ['What it holds', instrument.holdingsSummary],
              ['Yearly cost (expense ratio)', instrument.expenseRatioBps !== undefined ? formatRate(instrument.expenseRatioBps) : 'None: a single stock has no fund cost'],
              ['Commission per trade', '$0.00'],
              ['Dividends', instrument.distribution
                ? `${formatRate(instrument.distribution.yieldBps)} a year, paid ${FREQUENCY_LABELS[instrument.distribution.frequency].toLowerCase()}${nextPayout ? `; next on ${formatDate(nextPayout)}` : ''}`
                : 'None: this company keeps its profits to grow'],
            ]}
          />
          {instrument.expenseRatioBps !== undefined ? <Explain conceptId="expense-ratio" className="mt-4" compact /> : <Explain conceptId="diversification" className="mt-4" compact />}
        </Section>
        <Section id="position" title="Your position">
          {!portfolio.opened ? (
            <p className="text-sm text-muted">Open a brokerage account on the <Link to="/simulations/investing" className="underline underline-offset-2">Investing</Link> page to buy {instrument.symbol}.</p>
          ) : holding ? (
            <DetailList
              items={[
                ['Shares', formatShares(holding.quantityUnits)],
                ['Market value', formatMoney(holding.marketValue)],
                ['Cost basis', formatMoney(holding.costBasis)],
                ['Average cost per share', formatMoney(Math.round((holding.costBasis * 10_000) / holding.quantityUnits))],
                ['Unrealized gain or loss', <Money key="g" amount={holding.unrealizedGain} signed />],
                ...(instrument.distribution ? [['Expected dividends', `About ${formatMoney(estimatedAnnualIncome(instrument, holding.marketValue))} a year`] as [string, string]] : []),
              ]}
            />
          ) : (
            <p className="text-sm text-muted">You don’t own {instrument.symbol}.</p>
          )}
          {openOrders.length ? (
            <div className="mt-4">
              <h3 className="mb-1 text-sm font-medium text-ink">Open orders</h3>
              <ul className="text-sm text-muted">{openOrders.map((o) => <li key={o.id}>{o.id}: {describeOrder(o)}</li>)}</ul>
            </div>
          ) : null}
        </Section>
      </div>

      {ticket ? <OrderTicketDialog instrumentId={instrumentId} side={ticket} onClose={() => setTicket(null)} /> : null}
    </div>
  );
}
