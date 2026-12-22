import { useMemo, useState, type FormEvent } from 'react';
import { formatDate, isSimDate, compareDates } from '@/domain/core/dates';
import { formatMoney, parseMoney, toDecimalString } from '@/domain/core/money';
import { PAYEES } from '@/domain/scenarios/profileSeed';
import type { Account } from '@/domain/ledger/types';
import { useApi, useAppState, useIdempotencyKey } from '@/app/SimulationProvider';
import { selectAccruedInterest, selectBankingAccounts, selectCardSummary, selectSpendingCategories } from '@/services/selectors';
import type { ApiResult, TransactionResult } from '@/services/simulationApi';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { MoneyField, SelectField, TextField } from '@/ui/Field';
import { Callout, DetailList } from '@/ui/Layout';
import { Explain } from '@/ui/Explain';
import { useToast } from '@/ui/Toast';
import { haptics } from '@/platform/haptics';

export type TransactionMode = 'deposit' | 'transfer' | 'bill' | 'expense' | 'card_payment' | 'loan_payment' | 'withdraw';

export const MODE_TITLES: Record<TransactionMode, string> = {
  deposit: 'Deposit virtual funds',
  transfer: 'Transfer money',
  bill: 'Pay a bill',
  expense: 'Record a purchase',
  card_payment: 'Pay credit card',
  loan_payment: 'Make a loan payment',
  withdraw: 'Withdraw cash',
};

const SUCCESS: Record<TransactionMode, string> = {
  deposit: 'Deposit posted',
  transfer: 'Transfer posted',
  bill: 'Bill paid',
  expense: 'Purchase recorded',
  card_payment: 'Card payment posted',
  loan_payment: 'Loan payment posted',
  withdraw: 'Withdrawal posted',
};

interface Props {
  mode: TransactionMode | null;
  defaultAccountId?: string;
  onClose: () => void;
  onPosted: (transactionId: string) => void;
}

type Errors = Partial<Record<'amount' | 'from' | 'to' | 'payee' | 'category' | 'date' | 'form', string>>;

/** One form for every banking action. It collects intent; the SimulationApi validates and posts. */
export function TransactionFormDialog({ mode, defaultAccountId, onClose, onPosted }: Props) {
  const api = useApi();
  const toast = useToast();
  const accounts = useAppState(selectBankingAccounts);
  const categories = useAppState(selectSpendingCategories);
  const today = useAppState((s) => s.clock.today);
  const confirm = useAppState((s) => s.settings.confirmTransactions);
  const [key, renewKey] = useIdempotencyKey();

  const cashAccounts = accounts.filter((a) => a.kind === 'checking' || a.kind === 'savings');
  const transferable = accounts.filter((a) => ['checking', 'savings', 'cash'].includes(a.kind));
  const cards = accounts.filter((a) => a.kind === 'credit_card');
  const loans = accounts.filter((a) => a.kind === 'loan');
  const wallet = accounts.find((a) => a.kind === 'cash');

  const [amount, setAmount] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [payeeId, setPayeeId] = useState(PAYEES[0]!.id);
  const [payee, setPayee] = useState('');
  const [category, setCategory] = useState('');
  const [date, setDate] = useState(today);
  const [errors, setErrors] = useState<Errors>({});
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const accrued = useAppState((s) => (to && mode === 'loan_payment' ? selectAccruedInterest(s, to) : 0));
  const card = useAppState((s) => (to && mode === 'card_payment' ? selectCardSummary(s, to) : null));
  const cardAmounts: Array<[string, number]> = card
    ? ([['Minimum due', card.minimumRemaining], ['Statement balance', card.statementRemaining], ['Current balance', card.balance]] as Array<[string, number]>).filter(([, v]) => v > 0)
    : [];

  // Reset the form whenever the dialog opens for a (new) mode — adjusted during render, not in an effect.
  const [initializedFor, setInitializedFor] = useState<Props['mode']>(null);
  if (mode !== initializedFor) {
    setInitializedFor(mode);
    if (mode) {
    const pick = (list: Account[], preferred?: string) => (list.find((a) => a.id === preferred) ?? list[0])?.id ?? '';
    setAmount('');
    setErrors({});
    setReviewing(false);
    setDate(today);
    setPayee('');
    setCategory(categories[0]?.id ?? '');
    if (mode === 'deposit') { setTo(pick(transferable, defaultAccountId)); setFrom(''); }
    if (mode === 'transfer') {
      const f = pick(transferable, defaultAccountId);
      setFrom(f);
      setTo(transferable.find((a) => a.id !== f && a.kind !== 'cash')?.id ?? '');
    }
    if (mode === 'bill' || mode === 'withdraw') setFrom(pick(cashAccounts, defaultAccountId));
    if (mode === 'withdraw') setTo(wallet?.id ?? '');
    if (mode === 'expense') setFrom(pick([...transferable, ...cards], defaultAccountId));
    if (mode === 'card_payment') { setFrom(cashAccounts[0]?.id ?? ''); setTo(pick(cards, defaultAccountId)); }
    if (mode === 'loan_payment') { setFrom(cashAccounts[0]?.id ?? ''); setTo(pick(loans, defaultAccountId)); }
    }
  }

  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? '';
  const selectedPayee = PAYEES.find((p) => p.id === payeeId)!;
  const cents = parseMoney(amount);

  const summary = useMemo((): Array<[string, string]> => {
    if (!mode) return [];
    const amt = cents !== null ? formatMoney(cents) : '';
    switch (mode) {
      case 'deposit': return [['Deposit', amt], ['Into', name(to)], ['From', 'Virtual funds (simulated)']];
      case 'transfer': return [['Transfer', amt], ['From', name(from)], ['To', name(to)]];
      case 'withdraw': return [['Withdraw', amt], ['From', name(from)], ['To', name(to)]];
      case 'bill': return [['Pay', amt], ['Payee', selectedPayee.name], ['From', name(from)], ['Date', compareDates(date, today) > 0 ? `Scheduled for ${formatDate(date)}` : `Today, ${formatDate(date)}`]];
      case 'expense': return [['Spend', amt], ['At', payee], ['Category', categories.find((c) => c.id === category)?.name ?? ''], ['Paid with', name(from)]];
      case 'card_payment': return [['Pay', amt], ['Toward', name(to)], ['From', name(from)]];
      case 'loan_payment': return [['Pay', amt], ['Toward', name(to)], ['From', name(from)], ['Accrued interest today', formatMoney(accrued)]];
    }
  }, [mode, cents, from, to, date, payee, category, selectedPayee, accrued]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!mode) return <Dialog open={false} onClose={onClose} title="">{null}</Dialog>;

  const validate = (): Errors => {
    const e: Errors = {};
    if (cents === null || cents <= 0) e.amount = 'Enter an amount greater than $0.00, with at most two decimal places.';
    if (['transfer', 'bill', 'expense', 'card_payment', 'loan_payment', 'withdraw'].includes(mode) && !from) e.from = 'Choose an account to pay from.';
    if (['deposit', 'transfer', 'card_payment', 'loan_payment', 'withdraw'].includes(mode) && !to) e.to = 'Choose an account.';
    if (mode === 'transfer' && from && from === to) e.to = 'Choose a different account than the one you are transferring from.';
    if (mode === 'expense' && !payee.trim()) e.payee = 'Enter where you spent the money.';
    if (mode === 'expense' && !category) e.category = 'Choose a category.';
    if (mode === 'bill' && (!isSimDate(date) || compareDates(date, today) < 0)) e.date = `Choose ${formatDate(today)} or a later date.`;
    return e;
  };

  const execute = async () => {
    if (cents === null) return;
    setBusy(true);
    let result: ApiResult<TransactionResult>;
    switch (mode) {
      case 'deposit': result = await api.deposit({ accountId: to, amount: cents }, key); break;
      case 'transfer': result = await api.transfer({ fromAccountId: from, toAccountId: to, amount: cents }, key); break;
      case 'withdraw': result = await api.withdraw({ accountId: from, toAccountId: to, amount: cents }, key); break;
      case 'bill': result = await api.payBill({ fromAccountId: from, amount: cents, categoryAccountId: selectedPayee.categoryAccountId, payee: selectedPayee.name, ...(compareDates(date, today) > 0 ? { scheduledDate: date } : {}) }, key); break;
      case 'expense': result = await api.recordExpense({ fromAccountId: from, amount: cents, categoryAccountId: category, payee: payee.trim() }, key); break;
      case 'card_payment': result = await api.payCreditCard({ fromAccountId: from, cardAccountId: to, amount: cents }, key); break;
      case 'loan_payment': result = await api.payLoan({ fromAccountId: from, loanAccountId: to, amount: cents }, key); break;
    }
    setBusy(false);
    if (!result.ok) {
      setReviewing(false);
      const field = result.error.field;
      const target: keyof Errors = field === 'amount' ? 'amount' : field === 'fromAccountId' ? 'from' : field === 'toAccountId' || field === 'cardAccountId' || field === 'loanAccountId' || field === 'accountId' ? (mode === 'deposit' ? 'to' : 'to') : field === 'scheduledDate' ? 'date' : 'form';
      setErrors({ [target]: result.error.message });
      return;
    }
    renewKey();
    const t = result.value.transaction;
    const detail = t.status === 'pending'
      ? `Scheduled for ${formatDate(t.effectiveDate)}. It reduces your available balance now and posts on that date.`
      : t.details?.interest !== undefined
        ? `${formatMoney(t.details.interest)} interest, ${formatMoney(t.details.principal ?? 0)} principal.`
        : `${t.id} posted with balanced ledger entries.`;
    haptics().success();
    toast({ tone: 'success', title: t.status === 'pending' ? 'Bill payment scheduled' : SUCCESS[mode], body: detail });
    onPosted(t.id);
    onClose();
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      const firstInvalid = (event.currentTarget as HTMLFormElement).querySelector<HTMLElement>('[aria-invalid="true"]');
      firstInvalid?.focus();
      return;
    }
    if (confirm && !reviewing) setReviewing(true);
    else void execute();
  };

  const accountOptions = (list: Account[]) => list.map((a) => <option key={a.id} value={a.id}>{a.name}{a.mask ? ` ••${a.mask}` : ''}</option>);
  const formId = `txn-form-${mode}`;

  return (
    <Dialog
      open
      onClose={onClose}
      title={MODE_TITLES[mode]}
      description="Simulated money only. Nothing here moves real funds."
      footer={
        reviewing ? (
          <>
            {/* Keys keep React from reusing the confirm button as the submit button when a refusal returns to the form; the reused node was submitting the form a second time. */}
            <Button key="edit" variant="ghost" onClick={() => setReviewing(false)}>Edit details</Button>
            <Button key="confirm" onClick={() => void execute()} loading={busy}>Confirm and post</Button>
          </>
        ) : (
          <>
            <Button key="cancel" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button key="submit" type="submit" form={formId} loading={busy}>{confirm ? 'Review' : MODE_TITLES[mode]}</Button>
          </>
        )
      }
    >
      {reviewing ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">Review before posting. Posted transactions can’t be edited — only reversed with a new entry.</p>
          <DetailList items={summary} />
        </div>
      ) : (
        <form id={formId} noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
          {errors.form ? <Callout tone="danger">{errors.form}</Callout> : null}
          {mode === 'bill' ? (
            <SelectField label="Payee" value={payeeId} onChange={(e) => setPayeeId(e.target.value)} hint="Fictional billers for this simulation.">
              {PAYEES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </SelectField>
          ) : null}
          {mode === 'expense' ? (
            <>
              <TextField label="Where did you spend it?" value={payee} onChange={(e) => setPayee(e.target.value)} error={errors.payee} placeholder="For example: Greenleaf Market" />
              <SelectField label="Category" value={category} onChange={(e) => setCategory(e.target.value)} error={errors.category}>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </SelectField>
            </>
          ) : null}
          <MoneyField label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} error={errors.amount} placeholder="0.00" />
          {['transfer', 'bill', 'expense', 'card_payment', 'loan_payment', 'withdraw'].includes(mode) ? (
            <SelectField label={mode === 'expense' ? 'Pay with' : 'From'} value={from} onChange={(e) => setFrom(e.target.value)} error={errors.from}>
              {accountOptions(mode === 'transfer' ? transferable : mode === 'expense' ? [...transferable, ...cards] : cashAccounts)}
            </SelectField>
          ) : null}
          {['deposit', 'transfer', 'card_payment', 'loan_payment'].includes(mode) ? (
            <SelectField label={mode === 'deposit' ? 'Deposit into' : mode === 'transfer' ? 'To' : mode === 'card_payment' ? 'Credit card' : 'Loan'} value={to} onChange={(e) => setTo(e.target.value)} error={errors.to}>
              {accountOptions(mode === 'card_payment' ? cards : mode === 'loan_payment' ? loans : transferable)}
            </SelectField>
          ) : null}
          {mode === 'card_payment' && cardAmounts.length ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted">Fill in an amount from your latest statement, due {formatDate(card!.latest.due)}:</p>
              <div className="flex flex-wrap gap-2">
                {cardAmounts.map(([label, value]) => (
                  <Button key={label} size="sm" variant="secondary" onClick={() => { setAmount(toDecimalString(value)); setErrors({}); }}>{label}: {formatMoney(value)}</Button>
                ))}
              </div>
            </div>
          ) : null}
          {mode === 'bill' ? (
            <TextField type="date" label="Payment date" value={date} min={today} onChange={(e) => setDate(e.target.value)} error={errors.date} hint="Choose a future date to schedule it. Scheduled payments reduce your available balance until they post." />
          ) : null}
          {mode === 'loan_payment' && to ? (
            <>
              <Callout tone="info">About <span className="num font-medium">{formatMoney(accrued)}</span> of interest has accrued since your last payment. Your payment covers that first; the rest reduces principal.</Callout>
              <Explain conceptId="principal-vs-interest" />
            </>
          ) : null}
          {mode === 'deposit' ? <p className="text-sm text-muted">Deposits add virtual funds from the simulation. Use them to practise; they are not earned income.</p> : null}
        </form>
      )}
    </Dialog>
  );
}
