import { useState, type FormEvent } from 'react';
import { formatDate } from '@/domain/core/dates';
import { formatMoney, parseMoney, toDecimalString } from '@/domain/core/money';
import { extendedValue, formatShares, parseShares } from '@/domain/holdings/positions';
import { buyingPower, LIMIT_ORDER_DAYS, offeredIn, sharesAvailable, type InvestAccount, type OrderSide, type OrderType } from '@/domain/markets/orders';
import { findInstrument, INSTRUMENTS, isTradingDay, latestPrice, nextTradingDay } from '@/domain/scenarios/marketData';
import { useApi, useAppState, useIdempotencyKey } from '@/app/SimulationProvider';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Explain } from '@/ui/Explain';
import { MoneyField, RadioGroup, SelectField, TextField } from '@/ui/Field';
import { Callout, DetailList } from '@/ui/Layout';
import { useToast } from '@/ui/Toast';
import { haptics } from '@/platform/haptics';

type Errors = Partial<Record<'quantity' | 'limitPrice' | 'instrumentId' | 'form', string>>;

/**
 * Buy or sell a fictional investment. Collects the order; the SimulationApi
 * checks buying power and holdings and decides whether it fills now.
 */
export function OrderTicketDialog({ account = 'brokerage', instrumentId: initialInstrument, side: initialSide = 'buy', onClose }: { account?: InvestAccount; instrumentId?: string; side?: OrderSide; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const [key, renewKey] = useIdempotencyKey();
  const today = useAppState((s) => s.clock.today);
  const ledger = useAppState((s) => s.ledger);
  const orders = useAppState((s) => s.investing.orders);
  const confirm = useAppState((s) => s.settings.confirmTransactions);

  const offered = INSTRUMENTS.filter((i) => offeredIn(account, i));
  const [instrumentId, setInstrumentId] = useState(initialInstrument ?? offered[0]!.id);
  const [side, setSide] = useState<OrderSide>(initialSide);
  const [type, setType] = useState<OrderType>('market');
  const [quantity, setQuantity] = useState('');
  const [limit, setLimit] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);

  const instrument = findInstrument(instrumentId)!;
  const quote = latestPrice(instrumentId, today);
  const units = parseShares(quantity);
  const limitCents = parseMoney(limit);
  const power = buyingPower(ledger, orders, today, account);
  const shares = sharesAvailable(ledger, orders, instrumentId, account);
  const priceForEstimate = type === 'limit' ? limitCents : quote?.priceCents;
  const estimate = units && priceForEstimate && priceForEstimate > 0 ? extendedValue(units, priceForEstimate) : null;
  const marketOpen = isTradingDay(today);

  const validate = (): Errors => {
    const e: Errors = {};
    if (units === null || units <= 0) e.quantity = 'Enter a number of shares, such as 2 or 1.5 (up to 4 decimal places)';
    else if (side === 'sell' && units > shares.available) e.quantity = shares.held === 0 ? `You do not own any ${instrument.symbol}` : `You can sell up to ${formatShares(shares.available)} shares`;
    if (type === 'limit' && (limitCents === null || limitCents <= 0)) e.limitPrice = 'Enter a limit price greater than $0';
    return e;
  };

  const execute = async () => {
    if (units === null) return;
    setBusy(true);
    const result = await api.placeOrder({ ...(account === 'retirement' ? { account } : {}), instrumentId, side, type, quantityUnits: units, ...(type === 'limit' && limitCents ? { limitPriceCents: limitCents } : {}) }, key);
    setBusy(false);
    if (!result.ok) {
      setReviewing(false);
      const field = result.error.field;
      setErrors({ [field === 'quantity' || field === 'limitPrice' || field === 'instrumentId' ? field : 'form']: result.error.message });
      return;
    }
    renewKey();
    const order = result.value;
    const verb = order.side === 'buy' ? 'Bought' : 'Sold';
    if (order.status === 'filled') {
      haptics().success();
      toast({ tone: 'success', title: `${verb} ${formatShares(order.quantityUnits)} ${instrument.symbol}`, body: `Filled at ${formatMoney(order.fillPriceCents ?? 0)} a share (${order.id}).` });
    } else {
      toast({ tone: 'info', title: `Order ${order.id} is open`, body: order.type === 'limit' ? `It fills at the first close at or ${order.side === 'buy' ? 'below' : 'above'} ${formatMoney(order.limitPriceCents ?? 0)}, or expires on ${formatDate(order.expiresOn!)}.` : `Markets are closed today. It fills at the close on ${formatDate(nextTradingDay(today))}.` });
    }
    onClose();
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      (event.currentTarget as HTMLFormElement).querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    if (confirm && !reviewing) setReviewing(true);
    else void execute();
  };

  const formId = 'order-ticket';
  const action = side === 'buy' ? 'Place buy order' : 'Place sell order';
  const summary: Array<[string, string]> = [
    ...(account === 'retirement' ? [['Account', 'Workplace retirement plan'] as [string, string]] : []),
    ['Investment', `${instrument.symbol} · ${instrument.name}`],
    ['Action', side === 'buy' ? 'Buy' : 'Sell'],
    ['Order type', type === 'limit' ? `Limit at ${formatMoney(limitCents ?? 0)}` : 'Market'],
    ['Shares', units ? formatShares(units) : '—'],
    [side === 'buy' ? 'Estimated cost' : 'Estimated proceeds', estimate !== null ? formatMoney(estimate) : '—'],
    ['When it fills', type === 'limit'
      ? `At the first close at or ${side === 'buy' ? 'below' : 'above'} your limit, within ${LIMIT_ORDER_DAYS} days`
      : marketOpen ? `Now, at the latest close (${quote ? formatMoney(quote.priceCents) : '—'})` : `At the close on ${formatDate(nextTradingDay(today))}`],
  ];

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${side === 'buy' ? 'Buy' : 'Sell'} ${account === 'retirement' ? 'in your retirement plan' : 'an investment'}`}
      description={account === 'retirement' ? 'The plan offers fictional funds only. Nothing here buys or sells anything real.' : 'Fictional investments with synthetic prices. Nothing here buys or sells anything real.'}
      footer={
        reviewing ? (
          <>
            <Button key="edit" variant="ghost" onClick={() => setReviewing(false)}>Edit order</Button>
            <Button key="confirm" onClick={() => void execute()} loading={busy}>Confirm order</Button>
          </>
        ) : (
          <>
            <Button key="cancel" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button key="submit" type="submit" form={formId} loading={busy}>{confirm ? 'Review order' : action}</Button>
          </>
        )
      }
    >
      {reviewing ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">Check the order. A filled order can’t be undone, only offset by a new order in the other direction.</p>
          <DetailList items={summary} />
        </div>
      ) : (
        <form id={formId} noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
          {errors.form ? <Callout tone="danger">{errors.form}</Callout> : null}
          <SelectField label="Investment" value={instrumentId} onChange={(e) => { setInstrumentId(e.target.value); setErrors({}); }} error={errors.instrumentId}>
            {offered.map((i) => <option key={i.id} value={i.id}>{i.symbol} · {i.name}</option>)}
          </SelectField>
          <RadioGroup<OrderSide>
            legend="Action"
            name="order-side"
            value={side}
            onChange={(v) => { setSide(v); setErrors({}); }}
            options={[
              { value: 'buy', label: 'Buy', description: `${formatMoney(power.available)} available to invest` },
              { value: 'sell', label: 'Sell', description: shares.held > 0 ? `You can sell ${formatShares(shares.available)} shares` : `You don’t own ${instrument.symbol}` },
            ]}
          />
          <SelectField label="Order type" value={type} onChange={(e) => { setType(e.target.value as OrderType); setErrors({}); }}>
            <option value="market">Market: fill at the latest close</option>
            <option value="limit">Limit: fill only at my price or better</option>
          </SelectField>
          <TextField
            label="Shares"
            inputMode="decimal"
            autoComplete="off"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            error={errors.quantity}
            placeholder="0"
            hint="Fractional shares are allowed, up to 4 decimal places."
          />
          {side === 'sell' && shares.available > 0 ? (
            <div><Button size="sm" variant="secondary" onClick={() => { setQuantity(formatShares(shares.available).replace(/,/g, '')); setErrors({}); }}>Sell all {formatShares(shares.available)} shares</Button></div>
          ) : null}
          {type === 'limit' ? (
            <MoneyField
              label="Limit price per share"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              error={errors.limitPrice}
              placeholder={quote ? toDecimalString(quote.priceCents) : '0.00'}
              hint={`${side === 'buy' ? 'Buys at this price or lower' : 'Sells at this price or higher'}. Expires after ${LIMIT_ORDER_DAYS} days if it doesn’t fill.`}
            />
          ) : null}
          <DetailList
            items={[
              ['Latest close', quote ? `${formatMoney(quote.priceCents)} on ${formatDate(quote.asOf)}` : 'No price yet'],
              [side === 'buy' ? 'Estimated cost' : 'Estimated proceeds', estimate !== null ? formatMoney(estimate) : '—'],
              ['Commission', '$0.00'],
            ]}
          />
          {!marketOpen && type === 'market' ? <Callout tone="info">Markets are closed at the weekend. A market order placed now fills at the close on {formatDate(nextTradingDay(today))}.</Callout> : null}
          <Explain conceptId="market-vs-limit" compact />
        </form>
      )}
    </Dialog>
  );
}
