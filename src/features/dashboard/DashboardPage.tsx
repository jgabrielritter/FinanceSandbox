import { useState } from 'react';
import { Link } from 'react-router';
import { formatDate, formatMonth, monthKey, addMonths } from '@/domain/core/dates';
import { formatMoney, formatPercentFromBps } from '@/domain/core/money';
import type { LedgerTransaction } from '@/domain/ledger/types';
import { FIRST_PAYCHECK_MODULE_ID, lessonsForModule } from '@/domain/learning/curriculum';
import { isFirstPaycheckAttempt } from '@/domain/learning/progress';
import { MASTERY_LABELS } from '@/domain/learning/exercises/evaluateFirstPaycheck';
import { useAppState } from '@/app/SimulationProvider';
import {
  selectCashFlow,
  selectCashFlowHistory,
  selectGoals,
  selectRecentTransactions,
  selectRecommendations,
  selectSkills,
  selectSnapshot,
} from '@/services/selectors';
import { ButtonLink } from '@/ui/Button';
import { Guilloche } from '@/ui/Guilloche';
import { Icon } from '@/ui/Icon';
import { EmptyState, Section } from '@/ui/Layout';
import { Meter } from '@/ui/Meter';
import { Money } from '@/ui/Money';
import { SpecimenStamp } from '@/ui/Simulated';
import { Explain } from '@/ui/Explain';
import { GroupedBarChart } from '@/ui/charts/BarChart';
import { BalanceSheetBar } from '@/ui/charts/BalanceSheetBar';
import { AccountCard } from '@/ui/finance/AccountCard';
import { Metric, MetricRow } from '@/ui/finance/MetricCard';
import { TransactionList } from '@/ui/finance/TransactionList';
import { TransactionDetailDialog } from '@/features/shared/TransactionDetailDialog';
import { usePageTitle } from '@/features/shared/usePageTitle';

const wholeDollars = (v: number) => formatMoney(Math.round(v / 100) * 100, { wholeDollars: true });

export function DashboardPage() {
  usePageTitle('Dashboard');
  const name = useAppState((s) => s.profile.displayName);
  const today = useAppState((s) => s.clock.today);
  const ledger = useAppState((s) => s.ledger);
  const snapshot = useAppState(selectSnapshot);
  const thisMonth = useAppState((s) => selectCashFlow(s, monthKey(s.clock.today)));
  const lastMonth = useAppState((s) => selectCashFlow(s, addMonths(monthKey(s.clock.today), -1)));
  const history = useAppState((s) => selectCashFlowHistory(s, 3));
  const recent = useAppState((s) => selectRecentTransactions(s, 6));
  const goals = useAppState(selectGoals);
  const recommendations = useAppState(selectRecommendations);
  const skills = useAppState(selectSkills);
  const lessons = useAppState((s) => s.learning.lessons);
  const attempts = useAppState((s) => s.learning.attempts.filter(isFirstPaycheckAttempt));
  const [selected, setSelected] = useState<LedgerTransaction | null>(null);

  const pathLessons = lessonsForModule(FIRST_PAYCHECK_MODULE_ID);
  const completed = pathLessons.filter((l) => lessons[l.id]?.status === 'completed').length;
  const bestAttempt = attempts.reduce<(typeof attempts)[number] | undefined>((b, a) => (!b || a.evaluation.score > b.evaluation.score ? a : b), undefined);
  const card = snapshot.accounts.filter((v) => v.account.kind === 'credit_card').reduce((t, v) => t + v.balance.posted, 0);
  const loans = snapshot.accounts.filter((v) => v.account.kind === 'loan').reduce((t, v) => t + v.balance.posted, 0);
  const availableCash = snapshot.accounts.filter((v) => ['checking', 'savings', 'cash'].includes(v.account.kind)).reduce((t, v) => t + v.balance.available, 0);
  const evidenced = skills.filter((s) => s.hasEvidence);

  return (
    <div className="flex flex-col gap-8">
      {/* Statement hero: net worth on an engraved certificate panel. */}
      <section aria-labelledby="networth-heading" className="relative overflow-hidden rounded-[var(--radius-panel)] border border-rule bg-surface">
        <Guilloche className="pointer-events-none absolute -top-24 -right-20 size-[26rem] md:-right-8" />
        <div className="relative grid gap-8 p-6 md:grid-cols-[1.3fr_1fr] md:p-8">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">Hello, {name}. Your simulated financial identity on {formatDate(today)}.</p>
            <div>
              <h1 id="networth-heading" className="font-serif text-lg text-muted">Net worth</h1>
              <div className="mt-1 flex flex-wrap items-center gap-4">
                <p className="num font-serif text-5xl font-semibold tracking-tight text-ink md:text-6xl"><Money amount={snapshot.netWorth} /></p>
                <SpecimenStamp animate />
              </div>
            </div>
            <p className="max-w-md text-sm text-muted">
              What you own minus what you owe, computed from {ledger.transactions.length} ledger transactions. Investments use synthetic prices{snapshot.valuationAsOf ? ` as of ${formatDate(snapshot.valuationAsOf)}` : ''}.
            </p>
            <Explain conceptId="net-worth" compact />
          </div>
          <dl className="grid content-end gap-0 text-sm">
            {([
              ['Checking & savings', snapshot.checking + snapshot.savings, false],
              ['Cash on hand', snapshot.cash - snapshot.checking - snapshot.savings, false],
              ['Investments', snapshot.investments, false],
              ['Credit card', card, true],
              ['Student loan', loans, true],
            ] as const).map(([label, amount, owed]) => (
              <div key={label} className="flex justify-between border-b border-dashed border-rule-strong py-2">
                <dt className="text-muted">{label}</dt>
                <dd className="num text-ink">{owed ? <>−<Money amount={amount} /><span className="sr-only"> owed</span></> : <Money amount={amount} />}</dd>
              </div>
            ))}
            <div className="flex justify-between py-2 font-semibold">
              <dt className="text-ink">Net worth</dt>
              <dd className="num text-ink"><Money amount={snapshot.netWorth} /></dd>
            </div>
          </dl>
        </div>
      </section>

      <MetricRow>
        <Metric label="Available cash" value={<Money amount={availableCash} />} detail={snapshot.pendingOutflows > 0 ? `${formatMoney(snapshot.pendingOutflows)} scheduled to go out` : 'Checking, savings and wallet'} />
        <Metric label={`Income, ${formatMonth(thisMonth.month, 'short')} to date`} value={<Money amount={thisMonth.income} />} detail={`${formatMonth(lastMonth.month)}: ${formatMoney(lastMonth.income)}`} />
        <Metric label={`Expenses, ${formatMonth(thisMonth.month, 'short')} to date`} value={<Money amount={thisMonth.expenses} />} detail={`${formatMonth(lastMonth.month)}: ${formatMoney(lastMonth.expenses)}`} />
        <Metric label="Owed on cards and loans" value={<Money amount={snapshot.liabilities} />} detail="Outstanding simulated liabilities" />
      </MetricRow>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="flex min-w-0 flex-col gap-6">
          <Section id="accounts" title="Accounts" description="Balances come from posted ledger entries." actions={<ButtonLink to="/simulations/banking" variant="secondary" size="sm">Open banking</ButtonLink>}>
            <div className="-mx-3 flex flex-col divide-y divide-rule">
              {snapshot.accounts.map((view) => <AccountCard key={view.account.id} view={view} />)}
            </div>
          </Section>

          <Section id="cashflow" title="Cash flow" description="Income compared with expenses for the last three months.">
            <GroupedBarChart
              title="Monthly income and expenses (simulated)"
              summary={history.map((m) => `${formatMonth(m.month)}: income ${formatMoney(m.income)}, expenses ${formatMoney(m.expenses)}`).join('. ')}
              categories={history.map((m) => formatMonth(m.month, 'short'))}
              series={[
                { id: 'income', label: 'Income', color: 'var(--series-1)', values: history.map((m) => m.income) },
                { id: 'expenses', label: 'Expenses', color: 'var(--series-2)', values: history.map((m) => m.expenses) },
              ]}
              format={wholeDollars}
              note={`The current month is partial: it runs to ${formatDate(today)}. Savings transfers and loan principal are not expenses.`}
            />
          </Section>

          <Section id="recent" title="Recent activity" actions={<Link to="/simulations/banking" className="text-sm font-medium text-primary hover:underline">All transactions</Link>}>
            {recent.length ? (
              <TransactionList ledger={ledger} transactions={recent} onSelect={setSelected} caption="Recent simulated transactions" />
            ) : (
              <EmptyState title="No activity yet" body="Make a deposit or transfer in the banking simulator to see it here." action={<ButtonLink to="/simulations/banking" size="sm">Open banking</ButtonLink>} />
            )}
          </Section>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Section id="path" title="Current learning path" description="Personal Finance">
            <p className="font-serif text-lg font-semibold text-ink">Managing Your First Paycheck</p>
            <p className="mt-1 text-sm text-muted"><span className="num">{completed}</span> of {pathLessons.length} lessons complete{bestAttempt ? `; best challenge score ${bestAttempt.evaluation.score}/100` : ''}</p>
            <Meter className="mt-3" value={completed} max={pathLessons.length} label="Learning path progress" valueText={`${completed} of ${pathLessons.length} lessons`} />
            <ol className="mt-4 flex flex-col gap-2 text-sm">
              {pathLessons.map((lesson) => {
                const done = lessons[lesson.id]?.status === 'completed';
                return (
                  <li key={lesson.id} className="flex items-center gap-2">
                    <span className={done ? 'text-positive' : 'text-faint'}><Icon name={done ? 'check' : 'clock'} size={16} /></span>
                    <Link to={`/learn/lesson/${lesson.id}`} className="text-ink hover:text-primary hover:underline">{lesson.title}</Link>
                    <span className="sr-only">{done ? '(completed)' : '(not started)'}</span>
                  </li>
                );
              })}
            </ol>
          </Section>

          <Section id="next" title="Recommended next">
            <ul className="-mx-2 flex flex-col">
              {recommendations.map((rec) => (
                <li key={rec.id}>
                  <Link to={rec.to} className="group flex items-start gap-3 rounded-[var(--radius-control)] px-2 py-2.5 hover:bg-sunken">
                    <Icon name={rec.kind === 'lesson' ? 'learn' : rec.kind === 'simulation' ? 'simulations' : 'challenges'} className="mt-0.5 shrink-0 text-primary" />
                    <span>
                      <span className="block font-medium text-ink group-hover:underline">{rec.title}</span>
                      <span className="block text-sm text-muted">{rec.description}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>

          <Section id="goals" title="Savings goal">
            {goals.map((g) => (
              <div key={g.goal.id}>
                <div className="flex items-baseline justify-between">
                  <p className="font-medium text-ink">{g.goal.name}</p>
                  <p className="num text-sm text-muted">{formatPercentFromBps(g.progressBps)}</p>
                </div>
                <Meter className="mt-2" value={g.saved} max={g.goal.target} tone="positive" label={`${g.goal.name} progress`} valueText={`${formatMoney(g.saved)} of ${formatMoney(g.goal.target)}`} />
                <p className="num mt-2 text-sm text-muted"><Money amount={g.saved} /> of <Money amount={g.goal.target} />, {formatMoney(g.remaining)} to go</p>
              </div>
            ))}
          </Section>

          <Section id="skills" title="Skill progression" actions={<Link to="/progress" className="text-sm font-medium text-primary hover:underline">Details</Link>}>
            {evidenced.length ? (
              <ul className="flex flex-col gap-3">
                {evidenced.map((s) => (
                  <li key={s.skill}>
                    <div className="flex justify-between text-sm"><span className="text-ink">{s.label}</span><span className="text-muted">{MASTERY_LABELS[s.level]}</span></div>
                    <Meter className="mt-1.5" value={s.percent} max={100} label={s.label} valueText={`${s.percent}%, ${MASTERY_LABELS[s.level]}`} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Skills appear here as you answer lesson checks and complete challenges. Progress reflects your reasoning, not simulated returns.</p>
            )}
          </Section>
        </div>
      </div>

      <Section id="balance-sheet" title="What you own and owe">
        <BalanceSheetBar
          format={wholeDollars}
          assets={[
            { label: 'Cash', value: snapshot.cash, color: 'var(--series-1)' },
            { label: 'Investments', value: snapshot.investments, color: 'var(--series-3)' },
          ]}
          liabilities={[{ label: 'Debt', value: snapshot.liabilities, color: 'var(--series-2)' }]}
          note="Synthetic prices for fictional funds; not real market data."
        />
      </Section>

      <TransactionDetailDialog transaction={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
