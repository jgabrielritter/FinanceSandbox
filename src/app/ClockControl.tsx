import { useState } from 'react';
import { addDays, endOfMonth, formatDate, monthKey, addMonths } from '@/domain/core/dates';
import { useApi, useAppState } from './SimulationProvider';
import { formatMoney } from '@/domain/core/money';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { RadioGroup } from '@/ui/Field';
import { Callout } from '@/ui/Layout';
import { useToast } from '@/ui/Toast';
import { Icon } from '@/ui/Icon';

/** Simulation controls: the simulated calendar only moves when the learner chooses. */
export function ClockControl({ variant = 'rail' }: { variant?: 'rail' | 'inline' | 'compact' }) {
  const api = useApi();
  const toast = useToast();
  const today = useAppState((s) => s.clock.today);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<'day' | 'week' | 'month-end' | 'next-month-end'>('week');
  const [busy, setBusy] = useState(false);
  const monthEnd = endOfMonth(monthKey(today));
  const targets = {
    day: addDays(today, 1),
    week: addDays(today, 7),
    'month-end': monthEnd === today ? endOfMonth(addMonths(monthKey(today), 1)) : monthEnd,
    'next-month-end': endOfMonth(addMonths(monthKey(today), 1)),
  };

  const advance = async () => {
    setBusy(true);
    const result = await api.advanceClock(targets[choice]);
    setBusy(false);
    if (!result.ok) {
      toast({ tone: 'error', title: 'The simulation date did not change', body: result.error.message });
      return;
    }
    const s = result.value;
    const parts = [
      s.posted.filter((t) => t.type === 'income').length ? `${s.posted.filter((t) => t.type === 'income').length} paycheck(s) deposited` : '',
      s.settled.length ? `${s.settled.length} scheduled payment(s) posted` : '',
      s.returned.length ? `${s.returned.length} payment(s) returned for insufficient funds` : '',
      s.posted.some((t) => t.type === 'interest_earned') ? 'savings interest credited' : '',
      s.orders.filter((e) => e.order.status === 'filled').length ? `${s.orders.filter((e) => e.order.status === 'filled').length} order(s) filled` : '',
      ...(['brokerage', 'retirement'] as const).map((account) => {
        const paid = s.payouts.filter((p) => p.account === account).reduce((t, p) => t + p.amount, 0);
        return paid ? `${formatMoney(paid)} in dividends paid to your ${account === 'brokerage' ? 'brokerage account' : 'retirement plan'}` : '';
      }),
    ].filter(Boolean);
    toast({ tone: 'success', title: `Simulation moved to ${formatDate(s.to)}`, body: parts.length ? parts.join('; ') + '.' : 'No scheduled activity in that period.' });
    setOpen(false);
  };

  return (
    <>
      {variant === 'compact' ? (
        // The top bar on iPhone and iPad portrait: the date is the button, as in a calendar app's toolbar.
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Simulation date ${formatDate(today)}. Advance time`}
          className="flex min-h-11 items-center gap-1.5 rounded-[var(--radius-control)] px-2 text-sm font-medium text-ink hover:bg-surface"
        >
          <Icon name="calendar" size={18} className="text-muted" />
          <span className="num">{formatDate(today, 'short')}</span>
        </button>
      ) : (
      <div className={variant === 'rail' ? 'rounded-[var(--radius-control)] border border-rule bg-surface p-3' : 'flex items-center gap-3'}>
        <p className="flex items-center gap-1.5 text-xs text-muted"><Icon name="calendar" size={14} />Simulation date</p>
        <p className="num font-medium text-ink">{formatDate(today)}</p>
        <Button size="sm" variant="secondary" className={variant === 'rail' ? 'mt-2 w-full' : ''} onClick={() => setOpen(true)}>Advance time</Button>
      </div>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="Advance the simulation" description="Time only moves when you choose. Advancing posts anything scheduled in between."
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={advance} loading={busy}>Advance to {formatDate(targets[choice], 'short')}</Button></>}
      >
        <div className="flex flex-col gap-4">
          <RadioGroup
            legend="Move the simulation date to"
            name="advance"
            value={choice}
            onChange={setChoice}
            options={[
              { value: 'day', label: `Tomorrow, ${formatDate(targets.day)}` },
              { value: 'week', label: `One week later, ${formatDate(targets.week)}` },
              { value: 'month-end', label: `End of month, ${formatDate(targets['month-end'])}` },
              { value: 'next-month-end', label: `End of next month, ${formatDate(targets['next-month-end'])}` },
            ]}
          />
          <Callout tone="info" title="What happens when time passes">
            Biweekly paychecks (fictional employer) are deposited, scheduled bills post if funds are available, and savings earn interest at month end. You can’t move backwards; use reset in Settings to start over.
          </Callout>
        </div>
      </Dialog>
    </>
  );
}
