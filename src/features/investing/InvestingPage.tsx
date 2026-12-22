import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatDate } from '@/domain/core/dates';
import { formatMoney, formatPercentFromBps, ratioBps } from '@/domain/core/money';
import { formatShares } from '@/domain/holdings/positions';
import { describeOrder, hasAccount, offeredIn, type InvestAccount, type Order, type OrderSide } from '@/domain/markets/orders';
import type { Quote } from '@/domain/markets/portfolio';
import type { ValuePoint } from '@/domain/markets/valueHistory';
import { INSTRUMENT_TYPE_LABELS } from '@/domain/scenarios/marketData';
import { useApi, useAppState } from '@/app/SimulationProvider';
import { selectAccountPortfolio, selectQuotes, selectValueHistory } from '@/services/investingSelectors';
import { Button } from '@/ui/Button';
import { Explain } from '@/ui/Explain';
import { Icon } from '@/ui/Icon';
import { Badge, Callout, EmptyState, PageHeader, Section } from '@/ui/Layout';
import { Meter } from '@/ui/Meter';
import { Money } from '@/ui/Money';
import { ScrollRegion } from '@/ui/ScrollRegion';
import { SimulatedTag } from '@/ui/Simulated';
import { BalanceLineChart } from '@/ui/charts/LineChart';
import { Metric, MetricRow } from '@/ui/finance/MetricCard';
import { useToast } from '@/ui/Toast';
import { usePageTitle } from '@/features/shared/usePageTitle';
import { AddMoneyDialog } from './AddMoneyDialog';
import { OrderTicketDialog } from './OrderTicketDialog';
import { ChangeText, DataNotice, WatchButton } from './parts';
import { TargetMixSection } from './TargetMix';
import { cn } from '@/ui/cn';

type Ticket = { instrumentId?: string; side: OrderSide } | null;

export function InvestingPage() {
  usePageTitle('Investing simulator');
  const api = useApi();
  const toast = useToast();
  const [params] = useSearchParams();
  const hasPlan = useAppState((s) => hasAccount(s.ledger, 'retirement'));
  const account: InvestAccount = hasPlan && params.get('account') === 'retirement' ? 'retirement' : 'brokerage';
  const plan = account === 'retirement';
  const portfolio = useAppState((s) => selectAccountPortfolio(s, account));
  const quotes = useAppState(selectQuotes);
  const valueHistory = useAppState((s) => selectValueHistory(s, account));
  const watchlist = useAppState((s) => s.investing.watchlist);
  const [ticket, setTicket] = useState<Ticket>(null);
  const [transfer, setTransfer] = useState<'in' | 'out' | null>(null);
  const [opening, setOpening] = useState(false);

  const open = async () => {
    setOpening(true);
    const result = await api.openBrokerageAccount();
    setOpening(false);
    if (!result.ok) toast({ tone: 'error', title: 'The account could not be opened', body: result.error.message });
    else toast({ tone: 'success', title: 'Brokerage account opened', body: 'Add money from checking or savings to start investing.' });
  };

  const cancel = async (order: Order) => {
    const result = await api.cancelOrder(order.id);
    if (!result.ok) toast({ tone: 'error', title: 'The order could not be cancelled', body: result.error.message });
    else toast({ tone: 'success', title: `Order ${order.id} cancelled` });
  };

  const watched = quotes.filter((q) => watchlist.includes(q.instrument.id));
  const others = quotes.filter((q) => !watchlist.includes(q.instrument.id));
  const gainBps = ratioBps(portfolio.unrealizedGain, portfolio.costBasis);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Investing"
        meta={<SimulatedTag>Simulated broker: Sandbox Brokerage</SimulatedTag>}
        description="Build a portfolio from fictional funds and companies. Prices are synthetic and move one close per weekday as you advance the simulation."
        actions={portfolio.opened ? (
          <>
            <Button icon="chart" onClick={() => setTicket({ side: 'buy' })}>Trade</Button>
            <Button variant="secondary" icon="in" onClick={() => setTransfer('in')}>{plan ? 'Contribute' : 'Add money'}</Button>
          </>
        ) : undefined}
      />
      <DataNotice />
      {hasPlan ? <AccountSwitch account={account} /> : null}

      {!portfolio.opened ? (
        <EmptyState
          icon={<span className="flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary"><Icon name="chart" /></span>}
          title="Open a simulated brokerage account"
          body="A brokerage account holds cash and investments. Opening one is free and moves no money; you then transfer cash in from checking or savings and place orders. Your workplace retirement plan stays separate."
          action={<Button onClick={() => void open()} loading={opening}>Open a brokerage account</Button>}
        />
      ) : (
        <>
          <Section id="portfolio" title={plan ? 'Your workplace retirement plan' : 'Your brokerage account'} description={`Valued at the latest synthetic close on or before ${formatDate(portfolio.asOf)}.${plan ? ' The plan offers funds only. Contributions go in from your bank; money stays in until retirement.' : ''}`}>
            <MetricRow className="lg:grid-cols-5">
              <Metric label="Account value" value={<Money amount={portfolio.totalValue} />} detail="Cash plus investments" emphasis />
              <Metric label="Available to invest" value={<Money amount={portfolio.buyingPower.available} />} detail={portfolio.buyingPower.reserved > 0 ? `${formatMoney(portfolio.buyingPower.reserved)} held for open orders` : plan ? 'Cash in the plan' : 'Brokerage cash'} />
              <Metric label="Unrealized gain or loss" value={<Money amount={portfolio.unrealizedGain} signed />} detail={portfolio.costBasis > 0 ? `${gainBps >= 0 ? '+' : '−'}${formatPercentFromBps(Math.abs(gainBps), 1)} on ${formatMoney(portfolio.costBasis)} invested` : 'Nothing invested yet'} />
              <Metric label="Realized gain or loss" value={<Money amount={portfolio.realizedGain} signed />} detail="Locked in by sales" />
              <Metric label="Dividends received" value={<Money amount={portfolio.dividendsReceived} />} detail={portfolio.estimatedAnnualIncome > 0 ? `About ${formatMoney(portfolio.estimatedAnnualIncome)} a year at current yields` : 'Paid in cash by funds and some companies'} />
            </MetricRow>
            <div className="mt-4 flex flex-wrap gap-2">
              {plan ? null : <Button size="sm" variant="secondary" onClick={() => setTransfer('out')} disabled={portfolio.buyingPower.available <= 0}>Move money to bank</Button>}
              <Explain conceptId="unrealized-gain" compact />
              <Explain conceptId="dividend" compact />
            </div>
          </Section>

          {valueHistory.length >= 2 ? (
            <Section id="value-history" title="Account value over time">
              <ReturnSummary first={valueHistory[0]!} last={valueHistory.at(-1)!} />
              <BalanceLineChart
                title={plan ? 'Retirement plan value' : 'Brokerage account value'}
                summary={`${formatMoney(valueHistory.at(-1)!.value)} on ${formatDate(valueHistory.at(-1)!.date)}, against ${formatMoney(valueHistory.at(-1)!.contributed)} of money you added.`}
                points={valueHistory.map((p) => ({ label: formatDate(p.date), value: p.value }))}
                reference={{ name: 'Money added', values: valueHistory.map((p) => p.contributed) }}
                format={(v) => formatMoney(Math.round(v))}
                shape="line"
                columns={['Date', 'Account value']}
                note="Cash plus investments at each weekday’s synthetic close. The gap between the lines is what market moves and dividends have done."
              />
            </Section>
          ) : null}

          <Section id="holdings" title="Holdings">
            {portfolio.holdings.length === 0 ? (
              <EmptyState
                title="No investments yet"
                body={portfolio.buyingPower.cash > 0 ? 'Choose a fund or company from the market list below and place an order.' : 'Add money from checking or savings, then choose an investment below.'}
                action={portfolio.buyingPower.cash > 0 ? <Button size="sm" onClick={() => setTicket({ side: 'buy' })}>Place an order</Button> : <Button size="sm" onClick={() => setTransfer('in')}>Add money</Button>}
              />
            ) : (
              <ScrollRegion label="Holdings">
                <table className="w-full min-w-[24rem] text-sm">
                  <caption className="sr-only">Investments you hold, valued at the latest close</caption>
                  <thead>
                    <tr className="border-b border-rule text-left text-muted">
                      <th scope="col" className="py-2 pr-3 font-medium">Investment</th>
                      <th scope="col" className="hidden py-2 pr-3 text-right font-medium sm:table-cell">Shares</th>
                      <th scope="col" className="hidden py-2 pr-3 text-right font-medium md:table-cell">Price</th>
                      <th scope="col" className="py-2 pr-3 text-right font-medium">Value</th>
                      <th scope="col" className="hidden py-2 pr-3 text-right font-medium md:table-cell">Cost</th>
                      <th scope="col" className="py-2 pr-3 text-right font-medium">Gain or loss</th>
                      <th scope="col" className="hidden py-2 text-right font-medium sm:table-cell">Weight</th>
                    </tr>
                  </thead>
                  <tbody>
                    {portfolio.holdings.map((h) => (
                      <tr key={h.instrument.id} className="border-b border-rule last:border-0">
                        <th scope="row" className="py-3 pr-3 text-left font-normal">
                          <Link to={`/simulations/investing/${h.instrument.id}`} className="font-medium text-ink underline-offset-2 hover:underline">{h.instrument.symbol}</Link>
                          <span className="block text-xs text-muted">{h.instrument.name}</span>
                        </th>
                        <td className="num hidden py-3 pr-3 text-right sm:table-cell">{formatShares(h.quantityUnits)}</td>
                        <td className="num hidden py-3 pr-3 text-right md:table-cell">{h.price ? formatMoney(h.price.priceCents) : '—'}</td>
                        <td className="num py-3 pr-3 text-right text-ink">{formatMoney(h.marketValue)}</td>
                        <td className="num hidden py-3 pr-3 text-right text-muted md:table-cell">{formatMoney(h.costBasis)}</td>
                        <td className="py-3 pr-3 text-right"><Money amount={h.unrealizedGain} signed /></td>
                        <td className="num hidden py-3 text-right sm:table-cell">{formatPercentFromBps(h.weightBps)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            )}
          </Section>

          {portfolio.totalValue > 0 ? <TargetMixSection account={account} /> : null}

          {portfolio.holdings.length > 0 ? (
            <div className="grid gap-6 lg:grid-cols-2">
              <Section id="allocation" title="Allocation" description="Share of the account in each kind of asset.">
                <ul className="flex flex-col gap-3">
                  {portfolio.allocation.map((slice) => (
                    <li key={slice.key} className="flex flex-col gap-1">
                      <span className="flex justify-between gap-3 text-sm"><span className="text-ink">{slice.label}</span><span className="num text-muted">{formatMoney(slice.value)} · {formatPercentFromBps(slice.weightBps)}</span></span>
                      <Meter value={slice.weightBps} max={10_000} label={`${slice.label} share of the account`} valueText={formatPercentFromBps(slice.weightBps)} />
                    </li>
                  ))}
                </ul>
                <Explain conceptId="diversification" className="mt-4" compact />
              </Section>
              <Section id="observations" title="What stands out" description="Observations about this portfolio, not advice.">
                {portfolio.insights.length ? (
                  <div className="flex flex-col gap-3">
                    {portfolio.insights.map((insight) => <Callout key={insight.id} tone={insight.tone} title={insight.title}>{insight.body}</Callout>)}
                  </div>
                ) : <p className="text-sm text-muted">Nothing stands out yet.</p>}
                <Explain conceptId="expense-ratio" className="mt-4" compact />
              </Section>
            </div>
          ) : null}

          <Section id="orders" title="Orders" description="Open orders hold back the cash or shares they need until they fill, expire or you cancel them.">
            {portfolio.openOrders.length === 0 && portfolio.closedOrders.length === 0 ? (
              <p className="text-sm text-muted">No orders yet.</p>
            ) : (
              <div className="flex flex-col gap-5">
                {portfolio.openOrders.length ? (
                  <div>
                    <h3 className="mb-2 text-sm font-medium text-ink">Open</h3>
                    <ul className="divide-y divide-rule">
                      {portfolio.openOrders.map((o) => (
                        <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                          <span><span className="text-ink">{describeOrder(o)}</span><span className="block text-xs text-muted">{o.id} · placed {formatDate(o.placedOn)}{o.expiresOn ? ` · expires ${formatDate(o.expiresOn)}` : ''}</span></span>
                          <Button size="sm" variant="secondary" onClick={() => void cancel(o)} aria-label={`Cancel order ${o.id}: ${describeOrder(o)}`}>Cancel</Button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {portfolio.closedOrders.length ? (
                  <div>
                    <h3 className="mb-2 text-sm font-medium text-ink">History</h3>
                    <ul className="divide-y divide-rule">
                      {portfolio.closedOrders.slice(0, 12).map((o) => (
                        <li key={o.id} className="flex flex-wrap items-start justify-between gap-3 py-2 text-sm">
                          <span>
                            <span className="text-ink">{describeOrder(o)}</span>
                            <span className="block text-xs text-muted">{o.id} · {o.closedOn ? formatDate(o.closedOn) : ''}{o.fillPriceCents ? ` · filled at ${formatMoney(o.fillPriceCents)}` : ''}{o.reason ? ` · ${o.reason}` : ''}</span>
                          </span>
                          <OrderStatusBadge order={o} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </Section>
        </>
      )}

      <Section id="markets" title="Markets" description="Every investment here is fictional. Starred investments are on your watchlist.">
        <ScrollRegion label="Markets">
          <table className="w-full min-w-[20rem] text-sm">
            <caption className="sr-only">Fictional investments with their latest synthetic close</caption>
            <thead>
              <tr className="border-b border-rule text-left text-muted">
                <th scope="col" className="w-10 py-2 pr-2 font-medium"><span className="sr-only">Watchlist</span></th>
                <th scope="col" className="py-2 pr-3 font-medium">Investment</th>
                <th scope="col" className="hidden py-2 pr-3 font-medium md:table-cell">Type</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Latest close</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">1 month</th>
                <th scope="col" className="hidden py-2 pr-3 text-right font-medium lg:table-cell">Yield</th>
                <th scope="col" className="py-2 text-right font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {[...watched, ...others].map((q) => (
                <QuoteRow key={q.instrument.id} quote={q} watching={watchlist.includes(q.instrument.id)} canTrade={portfolio.opened && offeredIn(account, q.instrument)} onTrade={() => setTicket({ instrumentId: q.instrument.id, side: 'buy' })} />
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </Section>

      {ticket ? <OrderTicketDialog key={account} account={account} {...(ticket.instrumentId ? { instrumentId: ticket.instrumentId } : {})} side={ticket.side} onClose={() => setTicket(null)} /> : null}
      {transfer ? <AddMoneyDialog account={account} direction={transfer} onClose={() => setTransfer(null)} /> : null}
    </div>
  );
}

/** Switches the page between the brokerage account and the retirement plan. */
function AccountSwitch({ account }: { account: InvestAccount }) {
  const tabs: Array<[InvestAccount, string, string]> = [['brokerage', 'Brokerage account', '?'], ['retirement', 'Retirement plan', '?account=retirement']];
  return (
    <nav aria-label="Investment accounts" className="flex gap-1 self-start rounded-full border border-rule bg-surface p-1">
      {tabs.map(([id, label, search]) => (
        <Link
          key={id}
          to={{ search }}
          replace
          aria-current={account === id ? 'page' : undefined}
          className={cn('rounded-full px-4 py-2 text-sm font-medium', account === id ? 'bg-primary text-on-primary' : 'text-muted hover:bg-sunken hover:text-ink')}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** Time-weighted return since opening, next to the plain gain over money added. */
function ReturnSummary({ first, last }: { first: ValuePoint; last: ValuePoint }) {
  const gain = last.value - last.contributed;
  return (
    <div className="mb-4 flex flex-col gap-1">
      <p className="text-sm text-ink">
        Time-weighted return since {formatDate(first.date)}: <ChangeText bps={last.returnBps} className="font-medium" />
        <span className="text-muted"> · gain over money added: </span><Money amount={gain} signed />
      </p>
      <p className="max-w-prose text-xs text-muted">The time-weighted return measures how the investments themselves did, leaving out when and how much money you moved in or out. It is the figure funds publish, so you can compare with them. It is not annualized.</p>
    </div>
  );
}

function QuoteRow({ quote, watching, canTrade, onTrade }: { quote: Quote; watching: boolean; canTrade: boolean; onTrade: () => void }) {
  const { instrument } = quote;
  return (
    <tr className="border-b border-rule last:border-0">
      <td className="py-3 pr-2"><WatchButton instrumentId={instrument.id} symbol={instrument.symbol} watching={watching} /></td>
      <th scope="row" className="py-3 pr-3 text-left font-normal">
        <Link to={`/simulations/investing/${instrument.id}`} className="font-medium text-ink underline-offset-2 hover:underline">{instrument.symbol}</Link>
        <span className="block text-xs text-muted">{instrument.name}</span>
      </th>
      <td className="hidden py-3 pr-3 text-muted md:table-cell">{INSTRUMENT_TYPE_LABELS[instrument.type]}</td>
      <td className="num py-3 pr-3 text-right text-ink">{quote.price ? formatMoney(quote.price.priceCents) : '—'}</td>
      <td className="py-3 pr-3 text-right">{quote.monthChange ? <ChangeText bps={quote.monthChange.changeBps} /> : '—'}</td>
      <td className="num hidden py-3 pr-3 text-right text-muted lg:table-cell">{instrument.distribution ? formatPercentFromBps(instrument.distribution.yieldBps, 2) : '—'}</td>
      <td className="py-3 text-right">{canTrade ? <Button size="sm" variant="secondary" onClick={onTrade} aria-label={`Trade ${instrument.symbol}`}>Trade</Button> : null}</td>
    </tr>
  );
}

function OrderStatusBadge({ order }: { order: Order }) {
  switch (order.status) {
    case 'filled': return <Badge tone="positive">Filled</Badge>;
    case 'cancelled': return <Badge>Cancelled</Badge>;
    case 'expired': return <Badge tone="warning">Expired</Badge>;
    case 'rejected': return <Badge tone="negative">Rejected</Badge>;
    case 'open': return <Badge tone="primary">Open</Badge>;
  }
}
