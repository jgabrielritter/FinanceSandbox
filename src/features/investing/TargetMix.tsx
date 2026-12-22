import { useState, type FormEvent } from 'react';
import { formatMoney, formatPercentFromBps } from '@/domain/core/money';
import { extendedValue } from '@/domain/holdings/positions';
import { describeOrder, offeredIn, type InvestAccount, type TargetLine } from '@/domain/markets/orders';
import { FULL_WEIGHT, planRebalance } from '@/domain/markets/rebalance';
import { findInstrument, INSTRUMENTS, isTradingDay, latestPrice, nextTradingDay } from '@/domain/scenarios/marketData';
import { formatDate } from '@/domain/core/dates';
import { useApi, useAppState, useIdempotencyKey } from '@/app/SimulationProvider';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Callout, DetailList, Section } from '@/ui/Layout';
import { Meter } from '@/ui/Meter';
import { ScrollRegion } from '@/ui/ScrollRegion';
import { useToast } from '@/ui/Toast';

/** Drift past this many basis points is called out as worth a look. */
const DRIFT_NOTICE_BPS = 500;

const percentText = (bps: number) => formatPercentFromBps(bps, bps % 100 === 0 ? 0 : 1);

/**
 * The account's target mix next to its current mix, with buttons to change
 * the target and to rebalance back to it.
 */
export function TargetMixSection({ account }: { account: InvestAccount }) {
  const target = useAppState((s) => s.investing.targets?.[account]);
  const ledger = useAppState((s) => s.ledger);
  const orders = useAppState((s) => s.investing.orders);
  const today = useAppState((s) => s.clock.today);
  const [editing, setEditing] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const plan = target?.length ? planRebalance(ledger, orders, account, target, today) : null;

  return (
    <Section
      id={`target-${account}`}
      title="Target mix"
      description="Choose how much of the account each investment should be. Prices move, so the mix drifts; rebalancing sells what has grown past its share and buys what has fallen behind."
      actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>{plan ? 'Change target' : 'Set a target'}</Button>
          {plan ? <Button size="sm" onClick={() => setReviewing(true)} disabled={plan.orders.length === 0}>Rebalance</Button> : null}
        </div>
      }
    >
      {!plan ? (
        <p className="text-sm text-muted">No target yet. A common starting point is a mix of a broad stock fund and a bond fund, such as 60% and 40%.</p>
      ) : (
        <>
          {plan.maxDriftBps >= DRIFT_NOTICE_BPS ? (
            <Callout tone="caution" title={`Off target by up to ${percentText(plan.maxDriftBps)}`}>Rebalancing would bring each investment back to its share. It is a choice, not a rule: some people rebalance on a schedule, others when the drift passes a set amount.</Callout>
          ) : plan.orders.length === 0 ? (
            <p className="text-sm text-muted">On target. Nothing to trade.</p>
          ) : (
            <p className="text-sm text-muted">Within {percentText(plan.maxDriftBps)} of target.</p>
          )}
          <ScrollRegion label="Target mix">
            <table className="mt-3 w-full min-w-[22rem] text-sm">
              <caption className="sr-only">Current share of the account against the target share, for each investment</caption>
              <thead>
                <tr className="border-b border-rule text-left text-muted">
                  <th scope="col" className="py-2 pr-3 font-medium">Investment</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Now</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Target</th>
                  <th scope="col" className="hidden py-2 text-right font-medium sm:table-cell">To reach target</th>
                </tr>
              </thead>
              <tbody>
                {plan.lines.map((line) => {
                  const symbol = findInstrument(line.instrumentId)?.symbol ?? line.instrumentId;
                  return (
                    <tr key={line.instrumentId} className="border-b border-rule last:border-0">
                      <th scope="row" className="py-2 pr-3 text-left font-medium text-ink">
                        {symbol}
                        <Meter value={line.currentBps} max={FULL_WEIGHT} label={`${symbol} share of the account`} valueText={percentText(line.currentBps)} className="mt-1" />
                      </th>
                      <td className="num py-2 pr-3 text-right">{percentText(line.currentBps)}</td>
                      <td className="num py-2 pr-3 text-right text-ink">{percentText(line.targetBps)}</td>
                      <td className="num hidden py-2 text-right text-muted sm:table-cell">{Math.abs(line.gap) < 100 ? '—' : `${line.gap > 0 ? 'Buy' : 'Sell'} about ${formatMoney(Math.abs(line.gap))}`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollRegion>
          <p className="mt-2 text-xs text-muted">Shares are of {formatMoney(plan.total)}: the investments plus the cash available to invest.</p>
        </>
      )}
      {editing ? <TargetDialog account={account} current={target ?? []} onClose={() => setEditing(false)} /> : null}
      {reviewing && plan ? <RebalanceDialog account={account} onClose={() => setReviewing(false)} /> : null}
    </Section>
  );
}

function TargetDialog({ account, current, onClose }: { account: InvestAccount; current: readonly TargetLine[]; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const offered = INSTRUMENTS.filter((i) => offeredIn(account, i));
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(offered.map((i) => {
      const bps = current.find((l) => l.instrumentId === i.id)?.weightBps ?? 0;
      return [i.id, bps ? String(bps / 100) : ''];
    })));
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const parsed = offered.map((i) => {
    const text = values[i.id]?.trim() ?? '';
    const n = text === '' ? 0 : Number(text);
    return { instrumentId: i.id, weightBps: Number.isFinite(n) ? Math.round(n * 100) : NaN };
  });
  const total = parsed.reduce((t, l) => t + (Number.isNaN(l.weightBps) ? 0 : l.weightBps), 0);

  const save = async (lines: TargetLine[]) => {
    setBusy(true);
    const result = await api.setTargets(account, lines);
    setBusy(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    toast({ tone: 'success', title: lines.length ? 'Target mix saved' : 'Target mix cleared' });
    onClose();
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (parsed.some((l) => Number.isNaN(l.weightBps) || l.weightBps < 0 || l.weightBps > FULL_WEIGHT)) return setError('Enter each share as a percentage from 0 to 100, such as 60 or 12.5');
    if (total !== FULL_WEIGHT) return setError(`The shares add up to ${percentText(total)}; make them add up to 100%`);
    setError(undefined);
    void save(parsed.filter((l) => l.weightBps > 0));
  };

  const formId = `target-form-${account}`;
  return (
    <Dialog
      open
      onClose={onClose}
      title="Set a target mix"
      description="Give each investment a share of the account. Leave the rest blank. This is your plan, not a recommendation."
      footer={
        <>
          {current.length ? <Button variant="ghost" onClick={() => void save([])} disabled={busy}>Clear target</Button> : null}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} loading={busy}>Save target</Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={onSubmit} className="flex flex-col gap-3">
        {error ? <Callout tone="danger">{error}</Callout> : null}
        {offered.map((i) => (
          <TextField
            key={i.id}
            label={`${i.symbol} · ${i.name} (%)`}
            inputMode="decimal"
            autoComplete="off"
            value={values[i.id] ?? ''}
            onChange={(e) => setValues((v) => ({ ...v, [i.id]: e.target.value }))}
            placeholder="0"
          />
        ))}
        <p className={total === FULL_WEIGHT ? 'text-sm text-positive' : 'text-sm text-muted'} aria-live="polite">Total: {percentText(total)} of 100%</p>
      </form>
    </Dialog>
  );
}

function RebalanceDialog({ account, onClose }: { account: InvestAccount; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const [key, renewKey] = useIdempotencyKey();
  const ledger = useAppState((s) => s.ledger);
  const orders = useAppState((s) => s.investing.orders);
  const target = useAppState((s) => s.investing.targets?.[account]) ?? [];
  const today = useAppState((s) => s.clock.today);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const plan = planRebalance(ledger, orders, account, target, today);
  const marketOpen = isTradingDay(today);

  const execute = async () => {
    setBusy(true);
    const result = await api.rebalance(account, key);
    setBusy(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    renewKey();
    toast({ tone: 'success', title: 'Rebalanced to your target', body: `${result.value.length} ${result.value.length === 1 ? 'order' : 'orders'} filled at the latest close.` });
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Rebalance to your target"
      description="Market orders at the latest close: sells first, then buys with the proceeds and your available cash."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void execute()} loading={busy} disabled={!marketOpen || plan.orders.length === 0}>Place {plan.orders.length} {plan.orders.length === 1 ? 'order' : 'orders'}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error ? <Callout tone="danger">{error}</Callout> : null}
        {!marketOpen ? <Callout tone="info">Markets are closed today. Rebalance on {formatDate(nextTradingDay(today))} or another weekday, so the sells fill before the buys.</Callout> : null}
        {plan.orders.length === 0 ? <p className="text-sm text-muted">The account is already on target.</p> : (
          <DetailList items={plan.orders.map((o) => {
            const price = latestPrice(o.instrumentId, today)?.priceCents ?? 0;
            return [describeOrder(o), `about ${formatMoney(extendedValue(o.quantityUnits, price))}`];
          })} />
        )}
        <p className="text-xs text-muted">Every order fills or none does. Shares are rounded down to 1/10,000, so a few cents may stay in cash. Selling in a real taxable account can mean tax on gains; taxes are not simulated here.</p>
      </div>
    </Dialog>
  );
}
