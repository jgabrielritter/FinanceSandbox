import { useState, type FormEvent } from 'react';
import { formatMoney, parseMoney } from '@/domain/core/money';
import { BROKERAGE_ACCOUNTS, buyingPower } from '@/domain/markets/orders';
import { useApi, useAppState, useIdempotencyKey } from '@/app/SimulationProvider';
import { selectSnapshot } from '@/services/selectors';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { MoneyField, SelectField } from '@/ui/Field';
import { Callout } from '@/ui/Layout';
import { useToast } from '@/ui/Toast';

/** Moves simulated money between checking or savings and the brokerage account (an ordinary ledger transfer). */
export function AddMoneyDialog({ direction, onClose }: { direction: 'in' | 'out'; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const [key, renewKey] = useIdempotencyKey();
  const snapshot = useAppState(selectSnapshot);
  const banks = snapshot.accounts.filter((v) => v.account.kind === 'checking' || v.account.kind === 'savings');
  const power = useAppState((s) => buyingPower(s.ledger, s.investing.orders, s.clock.today));
  const [bankId, setBankId] = useState(banks[0]?.account.id ?? '');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const cents = parseMoney(amount);
    if (cents === null || cents <= 0) {
      setError('Enter an amount greater than $0, such as 500');
      (event.currentTarget as HTMLFormElement).querySelector<HTMLElement>('input')?.focus();
      return;
    }
    if (direction === 'out' && cents > power.available) {
      setError(power.reserved > 0
        ? `You can move up to ${formatMoney(power.available)}. The rest is held for your open buy orders; cancel one to free its cash.`
        : `You can move up to ${formatMoney(power.available)}`);
      return;
    }
    setError(undefined);
    setBusy(true);
    const [fromAccountId, toAccountId] = direction === 'in' ? [bankId, BROKERAGE_ACCOUNTS.cash] : [BROKERAGE_ACCOUNTS.cash, bankId];
    const result = await api.transfer({ fromAccountId, toAccountId, amount: cents, description: direction === 'in' ? 'Transfer to brokerage' : 'Transfer from brokerage' }, key);
    setBusy(false);
    if (!result.ok) {
      if (result.error.field === 'amount') setError(result.error.message);
      else setFormError(result.error.message);
      return;
    }
    renewKey();
    toast({ tone: 'success', title: direction === 'in' ? 'Money added to your brokerage account' : 'Money moved to your bank', body: `${formatMoney(cents)} transferred (${result.value.transaction.id}).` });
    onClose();
  };

  const formId = 'brokerage-transfer';
  return (
    <Dialog
      open
      onClose={onClose}
      title={direction === 'in' ? 'Add money to invest' : 'Move money to your bank'}
      description="A transfer between your simulated accounts. No real money moves."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} loading={busy}>{direction === 'in' ? 'Add money' : 'Move money'}</Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
        {formError ? <Callout tone="danger">{formError}</Callout> : null}
        <MoneyField label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} error={error} placeholder="0.00"
          hint={direction === 'out' ? `${formatMoney(power.available)} can be moved${power.reserved > 0 ? `; ${formatMoney(power.reserved)} is held for open buy orders` : ''}.` : undefined} />
        <SelectField label={direction === 'in' ? 'From' : 'To'} value={bankId} onChange={(e) => setBankId(e.target.value)}>
          {banks.map((v) => <option key={v.account.id} value={v.account.id}>{v.account.name}{v.account.mask ? ` ••${v.account.mask}` : ''} ({formatMoney(v.balance.available)} available)</option>)}
        </SelectField>
      </form>
    </Dialog>
  );
}
