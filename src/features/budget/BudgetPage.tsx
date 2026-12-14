import { useId, useState, type FormEvent } from 'react';
import { addMonths, formatMonth, monthKey, type MonthKey } from '@/domain/core/dates';
import { formatMoney, formatPercentFromBps, parseMoney, toDecimalString, type Cents } from '@/domain/core/money';
import { GROUP_LABELS, type BudgetLineView, type LineStatus } from '@/domain/budget/budget';
import { useApi, useAppState } from '@/app/SimulationProvider';
import { selectBudgetView } from '@/services/selectors';
import { Button } from '@/ui/Button';
import { Explain } from '@/ui/Explain';
import { MoneyField, SelectField, TextField } from '@/ui/Field';
import { Badge, Callout, PageHeader, Section } from '@/ui/Layout';
import { Meter } from '@/ui/Meter';
import { Money } from '@/ui/Money';
import { SimulatedTag } from '@/ui/Simulated';
import { Icon } from '@/ui/Icon';
import { useToast } from '@/ui/Toast';
import { GroupedBarChart } from '@/ui/charts/BarChart';
import { Metric, MetricRow } from '@/ui/finance/MetricCard';
import { usePageTitle } from '@/features/shared/usePageTitle';

const STATUS: Record<LineStatus, { label: string; tone: 'positive' | 'warning' | 'negative' | 'neutral'; icon: 'check' | 'alert' | 'clock' | 'info' }> = {
  on_track: { label: 'On track', tone: 'positive', icon: 'check' },
  near_limit: { label: 'Near limit', tone: 'warning', icon: 'alert' },
  over: { label: 'Over plan', tone: 'negative', icon: 'alert' },
  unplanned: { label: 'Unplanned', tone: 'warning', icon: 'info' },
  not_started: { label: 'No activity', tone: 'neutral', icon: 'clock' },
};

/** Inline-editable planned amount; commits on blur or Enter. */
function PlannedInput({ label, value, onCommit }: { label: string; value: Cents; onCommit: (value: Cents) => Promise<string | undefined> }) {
  const [text, setText] = useState(toDecimalString(value));
  const [error, setError] = useState<string>();
  const id = useId();
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(toDecimalString(value));
  }
  const commit = async () => {
    const parsed = parseMoney(text === '' ? '0' : text);
    if (parsed === null || parsed < 0) {
      setError('Enter an amount of $0.00 or more');
      return;
    }
    setError(undefined);
    if (parsed !== value) {
      const failure = await onCommit(parsed);
      if (failure) setError(failure);
    } else setText(toDecimalString(value));
  };
  return (
    <div className="flex flex-col items-end">
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className="relative w-28">
        <span className="pointer-events-none absolute inset-y-0 left-2 flex items-center text-sm text-muted" aria-hidden="true">$</span>
        <input
          id={id}
          inputMode="decimal"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void commit(); } }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
          className={`num min-h-10 w-full rounded-[var(--radius-control)] border bg-surface py-1 pr-2 pl-5 text-right text-sm text-ink hover:border-primary ${error ? 'border-negative' : 'border-rule'}`}
        />
      </div>
      {error ? <p id={`${id}-err`} className="mt-1 text-xs text-negative">{error}</p> : null}
    </div>
  );
}

function LineRow({ line, month }: { line: BudgetLineView; month: MonthKey }) {
  const api = useApi();
  const status = STATUS[line.status];
  return (
    <tr className="border-b border-rule last:border-0">
      <th scope="row" className="py-3 pr-3 text-left align-top font-normal">
        <span className="text-ink">{line.category.name}</span>
        {!line.category.builtIn ? <span className="ml-2 text-xs text-muted">custom</span> : null}
        {line.planned > 0 ? (
          <Meter className="mt-2 max-w-56" value={line.actual} max={line.planned} tone={line.status === 'over' ? 'negative' : line.status === 'near_limit' ? 'warning' : 'primary'} label={`${line.category.name} used`} valueText={`${formatPercentFromBps(line.utilizationBps)} of plan used`} />
        ) : null}
      </th>
      <td className="py-3 pr-3 align-top"><PlannedInput label={`Planned amount for ${line.category.name}`} value={line.planned} onCommit={async (v) => { const r = await api.setBudgetLine(month, line.category.id, v); return r.ok ? undefined : r.error.message; }} /></td>
      <td className="num py-3 pr-3 text-right align-top text-ink">{formatMoney(line.actual)}</td>
      <td className={`num hidden py-3 pr-3 text-right align-top sm:table-cell ${line.remaining < 0 ? 'text-negative' : 'text-ink'}`}>{line.remaining < 0 ? `−${formatMoney(-line.remaining)}` : formatMoney(line.remaining)}</td>
      <td className="hidden py-3 text-right align-top md:table-cell"><Badge tone={status.tone}><Icon name={status.icon} size={12} />{status.label}</Badge></td>
    </tr>
  );
}

export function BudgetPage() {
  usePageTitle('Budgeting simulator');
  const api = useApi();
  const toast = useToast();
  const today = useAppState((s) => s.clock.today);
  const guided = useAppState((s) => s.settings.mode === 'guided');
  const [month, setMonth] = useState<MonthKey>(monthKey(today));
  const view = useAppState((s) => selectBudgetView(s, month));
  const [newName, setNewName] = useState('');
  const [newGroup, setNewGroup] = useState<'needs' | 'wants'>('wants');
  const [newError, setNewError] = useState<string>();
  const [incomeText, setIncomeText] = useState(toDecimalString(view.plannedIncome));
  const [incomeError, setIncomeError] = useState<string>();
  const [shownIncome, setShownIncome] = useState({ month, value: view.plannedIncome });
  if (shownIncome.month !== month || shownIncome.value !== view.plannedIncome) {
    setShownIncome({ month, value: view.plannedIncome });
    setIncomeText(toDecimalString(view.plannedIncome));
  }

  const isCurrent = month === monthKey(today);
  const hasPlan = useAppState((s) => Boolean(s.budget.plans[month]));
  const hasEarlierPlan = useAppState((s) => Object.keys(s.budget.plans).some((m) => m < month));
  const commitIncome = async () => {
    const parsed = parseMoney(incomeText || '0');
    if (parsed === null || parsed < 0) return setIncomeError('Enter an amount of $0.00 or more');
    setIncomeError(undefined);
    if (parsed !== view.plannedIncome) await api.setPlannedIncome(month, parsed);
  };

  const addCategory = async (event: FormEvent) => {
    event.preventDefault();
    const result = await api.createBudgetCategory({ name: newName, group: newGroup });
    if (!result.ok) return setNewError(result.error.message);
    setNewError(undefined);
    setNewName('');
    toast({ tone: 'success', title: `Category “${result.value.name}” created`, body: 'Record purchases in it from the banking simulator.' });
  };

  const chartGroups = view.groups.filter((g) => g.planned > 0 || g.actual > 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Budget"
        meta={<SimulatedTag />}
        description="Plan each month, then compare your plan with actual spending recorded in the ledger."
        actions={
          <div className="flex items-center gap-1" role="group" aria-label="Choose month">
            <Button variant="secondary" size="sm" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month"><Icon name="chevron" className="rotate-180" size={18} /></Button>
            <p className="min-w-36 text-center font-medium text-ink" aria-live="polite">{formatMonth(month)}</p>
            <Button variant="secondary" size="sm" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month"><Icon name="chevron" size={18} /></Button>
          </div>
        }
      />

      {!hasPlan ? (
        <Callout tone="info" title={`No plan for ${formatMonth(month)} yet`}>
          <p>Enter amounts below, or start from your most recent plan and adjust it.</p>
          {hasEarlierPlan ? <Button variant="secondary" size="sm" className="mt-2" onClick={() => void api.startBudgetPlan(month)}>Copy my last plan into {formatMonth(month)}</Button> : null}
        </Callout>
      ) : null}

      {isCurrent ? null : <Callout tone="info">{month < monthKey(today) ? 'You are viewing a past month. Actuals are final.' : 'You are planning a future month. Actuals will appear as the simulation reaches it.'}</Callout>}

      <Section id="summary" title={`${formatMonth(month)} at a glance`}>
        <div className="grid gap-6 md:grid-cols-[16rem_1fr]">
          <form onSubmit={(e) => { e.preventDefault(); void commitIncome(); }}>
            <MoneyField label="Planned take-home income" hint="Use net pay, not gross salary." value={incomeText} onChange={(e) => setIncomeText(e.target.value)} onBlur={() => void commitIncome()} error={incomeError} />
          </form>
          <MetricRow className="md:grid-cols-3">
            <Metric label="Planned outflows" value={<Money amount={view.totalPlanned} />} detail={`Savings rate ${formatPercentFromBps(view.plannedSavingsRateBps, 1)}`} />
            <Metric label={view.unallocated >= 0 ? 'Left to assign' : 'Over-allocated by'} value={<span className={view.unallocated < 0 ? 'text-negative' : ''}><Money amount={Math.abs(view.unallocated)} /></span>} detail={view.unallocated === 0 ? 'Every dollar has a job' : view.unallocated > 0 ? 'Give it a job: savings, debt or a goal' : 'Plan exceeds income'} />
            <Metric label="Actual cash flow" value={<Money amount={view.actualCashFlow} signed />} detail={`${formatMoney(view.actualIncome)} in, ${formatMoney(view.totalActual)} out`} />
          </MetricRow>
        </div>
        {guided ? <div className="mt-4 flex flex-wrap gap-x-6"><Explain conceptId="cash-flow" /><Explain conceptId="budget-utilization" /></div> : null}
      </Section>

      {chartGroups.length ? (
        <Section id="plan-vs-actual" title="Planned versus actual">
          <GroupedBarChart
            title={`Planned and actual amounts by group, ${formatMonth(month)} (simulated)`}
            summary={chartGroups.map((g) => `${GROUP_LABELS[g.group]}: planned ${formatMoney(g.planned)}, actual ${formatMoney(g.actual)}`).join('. ')}
            categories={chartGroups.map((g) => GROUP_LABELS[g.group])}
            series={[
              { id: 'planned', label: 'Planned', color: 'var(--series-1)', values: chartGroups.map((g) => g.planned) },
              { id: 'actual', label: 'Actual', color: 'var(--series-2)', values: chartGroups.map((g) => g.actual) },
            ]}
            format={(v) => formatMoney(Math.round(v / 100) * 100, { wholeDollars: true })}
            note={isCurrent ? 'Actuals are month to date.' : undefined}
          />
        </Section>
      ) : null}

      {view.groups.map((group) => (
        <Section key={group.group} id={`group-${group.group}`} title={GROUP_LABELS[group.group]} description={`Planned ${formatMoney(group.planned)}, actual ${formatMoney(group.actual)}`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[20rem] table-fixed text-sm">
              <caption className="sr-only">{GROUP_LABELS[group.group]} budget lines</caption>
              <thead>
                <tr className="border-b border-rule text-left text-xs text-muted">
                  <th scope="col" className="py-2 pr-3 font-medium">Category</th>
                  <th scope="col" className="w-32 py-2 pr-3 text-right font-medium">Planned</th>
                  <th scope="col" className="w-24 py-2 pr-3 text-right font-medium sm:w-28">Actual</th>
                  <th scope="col" className="hidden w-28 py-2 pr-3 text-right font-medium sm:table-cell">Remaining</th>
                  <th scope="col" className="hidden w-32 py-2 text-right font-medium md:table-cell">Status</th>
                </tr>
              </thead>
              <tbody>
                {group.lines.map((line) => <LineRow key={line.category.id} line={line} month={month} />)}
              </tbody>
            </table>
          </div>
        </Section>
      ))}

      {view.unplannedSpending.length ? (
        <Section id="unplanned" title="Other costs this month" description="Interest and fees aren’t budget categories, but they are real costs.">
          <ul className="divide-y divide-rule text-sm">
            {view.unplannedSpending.map((e) => <li key={e.accountId} className="flex justify-between py-2"><span>{e.name}</span><span className="num">{formatMoney(e.amount)}</span></li>)}
          </ul>
        </Section>
      ) : null}

      <Section id="new-category" title="Add a spending category" description="Custom categories get their own ledger expense account, so their actuals are tracked automatically.">
        <form onSubmit={addCategory} noValidate className="grid items-start gap-3 sm:grid-cols-[1fr_12rem_auto]">
          <TextField label="Category name" value={newName} onChange={(e) => { setNewName(e.target.value); setNewError(undefined); }} error={newError} placeholder="For example: Pet care" />
          <SelectField label="Group" value={newGroup} onChange={(e) => setNewGroup(e.target.value as 'needs' | 'wants')}>
            <option value="needs">Needs</option>
            <option value="wants">Wants</option>
          </SelectField>
          <Button type="submit" icon="plus" className="sm:mt-7">Add category</Button>
        </form>
      </Section>
    </div>
  );
}
