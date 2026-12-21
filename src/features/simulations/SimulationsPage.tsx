import { Link } from 'react-router';
import { monthKey } from '@/domain/core/dates';
import { formatMoney } from '@/domain/core/money';
import { useAppState } from '@/app/SimulationProvider';
import { selectBudgetView, selectSnapshot } from '@/services/selectors';
import { selectPortfolio } from '@/services/investingSelectors';
import { Icon, type IconName } from '@/ui/Icon';
import { Badge, PageHeader, Section } from '@/ui/Layout';
import { SimulatedTag } from '@/ui/Simulated';
import { usePageTitle } from '@/features/shared/usePageTitle';

interface PlannedSimulator {
  title: string;
  description: string;
  phase: number;
}

const PLANNED: PlannedSimulator[] = [
  { title: 'Trading workstation', description: 'Order types, bid/ask spreads, position sizing and risk limits.', phase: 4 },
  { title: 'Real estate analysis', description: 'Mortgage comparison, rental cash flow, cap rate and rate sensitivity.', phase: 4 },
  { title: 'Financial modeling', description: 'Statements, forecasting and discounted cash-flow valuation.', phase: 4 },
  { title: 'Credit & retirement planning', description: 'Credit scores, loans, retirement contributions and projections.', phase: 4 },
];

function SimulatorLink({ to, icon, title, description, detail }: { to: string; icon: IconName; title: string; description: string; detail: string }) {
  return (
    <Link to={to} className="group flex flex-col gap-3 rounded-[var(--radius-panel)] border border-rule bg-surface p-5 hover:border-primary">
      <span className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary"><Icon name={icon} /></span>
        <span className="font-serif text-xl font-semibold text-ink group-hover:text-primary">{title}</span>
      </span>
      <span className="text-sm text-muted">{description}</span>
      <span className="num text-sm text-ink">{detail}</span>
    </Link>
  );
}

export function SimulationsPage() {
  usePageTitle('Simulations');
  const snapshot = useAppState(selectSnapshot);
  const budget = useAppState((s) => selectBudgetView(s, monthKey(s.clock.today)));
  const portfolio = useAppState(selectPortfolio);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Simulations" meta={<SimulatedTag />} description="Practice with your persistent simulated profile. Every action posts to the same double-entry ledger, so balances stay consistent everywhere." />
      <div className="grid gap-4 md:grid-cols-2">
        <SimulatorLink to="/simulations/banking" icon="bank" title="Banking" description="Deposits, transfers, bill payments, card and loan payments, scheduled payments and reversals." detail={`Cash on hand: ${formatMoney(snapshot.cash)}`} />
        <SimulatorLink to="/simulations/budget" icon="chart" title="Budgeting" description="Plan each month, add categories and compare planned with actual spending from the ledger." detail={`Planned this month: ${formatMoney(budget.totalPlanned)} of ${formatMoney(budget.plannedIncome)}`} />
        <SimulatorLink to="/simulations/investing" icon="chart" title="Investing" description="A brokerage account, fictional funds and companies with synthetic prices, market and limit orders, holdings and allocation." detail={portfolio.opened ? `Brokerage account value: ${formatMoney(portfolio.totalValue)}` : 'Open a simulated brokerage account'} />
      </div>
      <Section id="planned-simulators" title="Coming in later phases" description="These environments will reuse the same ledger, accounts and scenario engine.">
        <ul className="grid gap-x-6 sm:grid-cols-2">
          {PLANNED.map((p) => (
            <li key={p.title} className="flex flex-col gap-1 border-t border-rule py-3">
              <span className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium text-ink">{p.title}</span><Badge>Phase {p.phase}</Badge></span>
              <span className="text-sm text-muted">{p.description}</span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
