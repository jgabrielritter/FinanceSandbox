import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatDate } from '@/domain/core/dates';
import { formatMoney, formatRate, ratioBps, formatPercentFromBps } from '@/domain/core/money';
import type { AccountView } from '@/domain/identity/summary';
import type { LedgerState, LedgerTransaction } from '@/domain/ledger/types';
import { useAppState } from '@/app/SimulationProvider';
import { selectAccountTransactions, selectAccruedInterest, selectChallengeAccountViews, selectGoals, selectRunningBalance, selectSnapshot } from '@/services/selectors';
import { Button } from '@/ui/Button';
import { Explain } from '@/ui/Explain';
import { SelectField, TextField } from '@/ui/Field';
import { EmptyState, PageHeader, Section } from '@/ui/Layout';
import { Meter } from '@/ui/Meter';
import { Money } from '@/ui/Money';
import { ChallengeTag, SimulatedTag } from '@/ui/Simulated';
import { BalanceLineChart } from '@/ui/charts/LineChart';
import { AccountCard } from '@/ui/finance/AccountCard';
import { accountKindLabel, accountTermsLabel } from '@/ui/finance/accountMeta';
import { Metric, MetricRow } from '@/ui/finance/MetricCard';
import { TransactionList, transactionTypeLabel } from '@/ui/finance/TransactionList';
import { TransactionDetailDialog } from '@/features/shared/TransactionDetailDialog';
import { usePageTitle } from '@/features/shared/usePageTitle';
import { TransactionFormDialog, type TransactionMode } from './TransactionFormDialog';
import { CardStatementSection } from './CardStatement';

const BANKING_KINDS = ['checking', 'savings', 'cash', 'credit_card', 'loan'];

export function BankingPage() {
  usePageTitle('Banking simulator');
  const snapshot = useAppState(selectSnapshot);
  const challengeGroups = useAppState(selectChallengeAccountViews);
  const ledger = useAppState((s) => s.ledger);
  const guided = useAppState((s) => s.settings.mode === 'guided');
  const [params, setParams] = useSearchParams();
  const profileViews = snapshot.accounts.filter((v) => BANKING_KINDS.includes(v.account.kind));
  const challengeViews = challengeGroups.flatMap((g) => g.snapshot.accounts);
  const allViews = [...profileViews, ...challengeViews];
  const selectedId = params.get('account') ?? profileViews[0]?.account.id ?? '';
  const view = allViews.find((v) => v.account.id === selectedId) ?? profileViews[0];
  const [mode, setMode] = useState<TransactionMode | null>(null);
  const [detail, setDetail] = useState<LedgerTransaction | null>(null);
  const [highlight, setHighlight] = useState<string>();
  const [showChallenges, setShowChallenges] = useState(false);

  const select = (id: string) => setParams({ account: id }, { replace: true });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Banking"
        meta={<SimulatedTag>Simulated bank: Sandbox Bank</SimulatedTag>}
        description="Manage your simulated checking, savings, card and loan. Every action posts balanced entries to your ledger."
        actions={
          <>
            <Button icon="transfer" onClick={() => setMode('transfer')}>Transfer</Button>
            <Button variant="secondary" icon="receipt" onClick={() => setMode('bill')}>Pay a bill</Button>
            <Button variant="secondary" icon="in" onClick={() => setMode('deposit')}>Deposit</Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
        <nav aria-label="Accounts" className="flex flex-col gap-4">
          <div className="rounded-[var(--radius-panel)] border border-rule bg-surface p-2">
            <p className="px-3 pt-2 pb-1 text-sm font-medium text-muted">Your profile accounts</p>
            {profileViews.map((v) => <AccountCard key={v.account.id} view={v} selected={v.account.id === view?.account.id} onSelect={() => select(v.account.id)} compact />)}
          </div>
          {challengeViews.length ? (
            <div className="rounded-[var(--radius-panel)] border border-dashed border-stamp p-2">
              <button type="button" className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium text-stamp" aria-expanded={showChallenges} onClick={() => setShowChallenges((v) => !v)}>
                Challenge accounts ({challengeViews.length})
                <span aria-hidden="true">{showChallenges ? '−' : '+'}</span>
              </button>
              {showChallenges ? (
                <>
                  <p className="px-3 pb-2 text-xs text-muted">Isolated accounts created for exercise attempts. They never affect your profile and are read-only here.</p>
                  {challengeGroups.map((g) => (
                    <div key={g.challengeId}>
                      <p className="px-3 pt-2 text-xs text-muted">Attempt {g.challengeId.split('-')[1]}</p>
                      {g.snapshot.accounts.map((v) => <AccountCard key={v.account.id} view={v} selected={v.account.id === view?.account.id} onSelect={() => select(v.account.id)} compact />)}
                    </div>
                  ))}
                </>
              ) : null}
            </div>
          ) : null}
        </nav>

        {view ? <AccountDetail key={view.account.id} view={view} onAction={setMode} onSelectTransaction={setDetail} highlightId={highlight} guided={guided} ledger={ledger} /> : null}
      </div>

      <TransactionFormDialog
        mode={mode}
        defaultAccountId={view?.account.scope === 'profile' ? view.account.id : undefined}
        onClose={() => setMode(null)}
        onPosted={(id) => setHighlight(id)}
      />
      <TransactionDetailDialog transaction={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

function AccountDetail({ view, onAction, onSelectTransaction, highlightId, guided, ledger }: {
  view: AccountView;
  onAction: (mode: TransactionMode) => void;
  onSelectTransaction: (t: LedgerTransaction) => void;
  highlightId?: string;
  guided: boolean;
  ledger: LedgerState;
}) {
  const { account, balance } = view;
  const transactions = useAppState((s) => selectAccountTransactions(s, account.id));
  const running = useAppState((s) => selectRunningBalance(s, account.id));
  const accrued = useAppState((s) => (account.kind === 'loan' ? selectAccruedInterest(s, account.id) : 0));
  const goals = useAppState(selectGoals).filter((g) => g.goal.accountId === account.id);
  const [query, setQuery] = useState('');
  const [type, setType] = useState('all');
  const isChallenge = account.scope === 'challenge';
  const isDebt = account.class === 'liability';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter((t) => (type === 'all' || t.type === type) && (!q || t.description.toLowerCase().includes(q) || t.details?.payee?.toLowerCase().includes(q)));
  }, [transactions, query, type]);
  const types = [...new Set(transactions.map((t) => t.type))];

  const actions: Array<[TransactionMode, string]> = isChallenge ? [] :
    account.kind === 'checking' ? [['transfer', 'Transfer'], ['bill', 'Pay a bill'], ['expense', 'Record a purchase'], ['deposit', 'Deposit'], ['withdraw', 'Withdraw cash']] :
    account.kind === 'savings' ? [['transfer', 'Transfer'], ['deposit', 'Deposit'], ['withdraw', 'Withdraw cash']] :
    account.kind === 'cash' ? [['expense', 'Record a purchase'], ['transfer', 'Deposit cash to bank']] :
    account.kind === 'credit_card' ? [['card_payment', 'Pay card'], ['expense', 'Record a purchase']] :
    account.kind === 'loan' ? [['loan_payment', 'Make a payment']] : [];

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Section
        id="account-detail"
        title={account.name}
        description={`${accountKindLabel(account)}${account.mask ? ` ••${account.mask}` : ''}${account.institution ? `, ${account.institution}` : ''}${accountTermsLabel(account) ? `, ${accountTermsLabel(account)}` : ''}`}
        actions={isChallenge ? <ChallengeTag /> : actions.map(([mode, label], i) => <Button key={mode} size="sm" variant={i === 0 ? 'primary' : 'secondary'} onClick={() => onAction(mode)}>{label}</Button>)}
      >
        <MetricRow className="md:grid-cols-3">
          {isDebt ? (
            <>
              <Metric emphasis label="Amount owed" value={<Money amount={balance.posted} owed />} />
              {account.terms?.type === 'credit_card' ? (
                <>
                  <Metric label="Credit limit" value={<Money amount={account.terms.creditLimit} />} detail={`${formatMoney(Math.max(0, account.terms.creditLimit - balance.posted))} available`} />
                  <Metric label="Utilization" value={formatPercentFromBps(Math.max(0, ratioBps(balance.posted, account.terms.creditLimit)))} detail="Current balance ÷ credit limit" />
                </>
              ) : null}
              {account.terms?.type === 'loan' ? (
                <>
                  <Metric label="Accrued interest" value={<Money amount={accrued} />} detail={`Since ${formatDate(account.terms.interestPaidThrough)}`} />
                  <Metric label="Scheduled payment" value={<Money amount={account.terms.scheduledPayment} />} detail={`${account.terms.termMonths}-month term at ${formatRate(account.terms.aprBps)}`} />
                </>
              ) : null}
            </>
          ) : (
            <>
              <Metric emphasis label="Available balance" value={<Money amount={balance.available} />} detail="What you can spend now" />
              <Metric label="Posted balance" value={<Money amount={balance.posted} />} detail="Completed transactions only" />
              <Metric label="Pending" value={<Money amount={balance.pending} signed />} detail={balance.pending ? 'Scheduled, not yet posted' : 'Nothing scheduled'} />
            </>
          )}
        </MetricRow>
        {guided && !isDebt ? <Explain conceptId="posted-vs-available" className="mt-4" /> : null}
        {guided && account.kind === 'loan' ? <Explain conceptId="principal-vs-interest" className="mt-4" /> : null}
        {goals.map((g) => (
          <div key={g.goal.id} className="mt-5 border-t border-rule pt-4">
            <div className="flex justify-between text-sm"><span className="font-medium text-ink">Goal: {g.goal.name}</span><span className="num text-muted">{formatMoney(g.saved)} of {formatMoney(g.goal.target)}</span></div>
            <Meter className="mt-2" tone="positive" value={g.saved} max={g.goal.target} label={`${g.goal.name} progress`} valueText={`${formatPercentFromBps(g.progressBps)} saved`} />
          </div>
        ))}
      </Section>

      {account.kind === 'credit_card' && !isChallenge ? <CardStatementSection cardId={account.id} guided={guided} /> : null}

      <Section id="balance-history" title="Balance history">
        <BalanceLineChart
          title={`${account.name} posted balance after each transaction`}
          summary={running.length ? `Balance moved from ${formatMoney(running[0]!.balance)} to ${formatMoney(running.at(-1)!.balance)} over ${running.length} transactions.` : 'No posted transactions yet.'}
          points={running.map((r) => ({ label: `${formatDate(r.transaction.effectiveDate, 'short')}: ${r.transaction.description}`, value: r.balance }))}
          format={(v) => formatMoney(Math.round(v / 100) * 100, { wholeDollars: true })}
          color={isDebt ? 'var(--series-2)' : 'var(--series-1)'}
          note={isDebt ? 'For debts, a higher line means more is owed.' : undefined}
        />
      </Section>

      <Section id="activity" title="Activity" description={`${transactions.length} transactions, including scheduled and cancelled items. Select one to see its ledger entries.`}>
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <TextField label="Search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Description or payee" />
          <SelectField label="Type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">All types</option>
            {types.map((t) => <option key={t} value={t}>{transactionTypeLabel(t)}</option>)}
          </SelectField>
        </div>
        {filtered.length ? (
          <TransactionList ledger={ledger} transactions={filtered} accountId={account.id} onSelect={onSelectTransaction} caption={`${account.name} transactions`} highlightId={highlightId} />
        ) : (
          <EmptyState title={transactions.length ? 'No transactions match' : 'No transactions yet'} body={transactions.length ? 'Try a different search or type.' : 'Activity on this account will appear here.'} action={transactions.length ? <Button size="sm" variant="secondary" onClick={() => { setQuery(''); setType('all'); }}>Clear filters</Button> : undefined} />
        )}
      </Section>
    </div>
  );
}
