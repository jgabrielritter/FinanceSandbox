import { useEffect, useState } from 'react';
import { formatDate } from '@/domain/core/dates';
import { formatMoney } from '@/domain/core/money';
import type { LedgerTransaction } from '@/domain/ledger/types';
import { useApi, useAppState, useIdempotencyKey } from '@/app/SimulationProvider';
import { selectReversibility } from '@/services/selectors';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Explain } from '@/ui/Explain';
import { TextField } from '@/ui/Field';
import { Callout, DetailList } from '@/ui/Layout';
import { SimulatedTag } from '@/ui/Simulated';
import { useToast } from '@/ui/Toast';
import { StatusBadge, transactionTypeLabel } from '@/ui/finance/TransactionList';

/** Shows the balanced ledger entries behind a transaction and offers a compensating reversal. */
export function TransactionDetailDialog({ transaction, onClose }: { transaction: LedgerTransaction | null; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const ledger = useAppState((s) => s.ledger);
  const current = transaction ? ledger.transactions.find((t) => t.id === transaction.id) ?? transaction : null;
  const reversibility = useAppState((s) => (current ? selectReversibility(s, current.id) : null));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [showReverse, setShowReverse] = useState(false);
  const [key, renewKey] = useIdempotencyKey();

  const [openedFor, setOpenedFor] = useState(transaction);
  if (openedFor !== transaction) {
    setOpenedFor(transaction);
    setShowReverse(false);
    setReason('');
    setError(undefined);
  }

  useEffect(() => {
    if (transaction) void api.recordMilestone('viewed-ledger-entries');
  }, [transaction, api]);

  if (!current) return <Dialog open={false} onClose={onClose} title="Transaction">{null}</Dialog>;
  const debits = current.entries.filter((e) => e.direction === 'debit').reduce((t, e) => t + e.amount, 0);
  const credits = current.entries.filter((e) => e.direction === 'credit').reduce((t, e) => t + e.amount, 0);

  const submitReversal = async () => {
    setBusy(true);
    const result = await api.reverseTransaction({ transactionId: current.id, reason }, key);
    setBusy(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    renewKey();
    toast({ tone: 'success', title: 'Transaction reversed', body: `${result.value.transaction.id} offsets ${current.id}. The original stays in history.` });
    onClose();
  };

  const cancelScheduled = async () => {
    setBusy(true);
    const result = await api.cancelScheduled(current.id);
    setBusy(false);
    if (!result.ok) {
      toast({ tone: 'error', title: 'Could not cancel the payment', body: result.error.message });
      return;
    }
    toast({ tone: 'success', title: 'Scheduled payment cancelled' });
    onClose();
  };

  return (
    <Dialog open={Boolean(transaction)} onClose={onClose} title={current.description} description={`${transactionTypeLabel(current.type)}, ${formatDate(current.effectiveDate)}`} wide
      footer={
        <>
          {current.status === 'pending' ? <Button variant="danger" onClick={cancelScheduled} loading={busy}>Cancel scheduled payment</Button> : null}
          {reversibility?.allowed && !showReverse ? <Button variant="secondary" icon="undo" onClick={() => setShowReverse(true)}>Reverse transaction</Button> : null}
          <Button variant="primary" onClick={onClose}>Close</Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2"><SimulatedTag /><StatusBadge transaction={current} /></div>
        <DetailList items={[
          ['Transaction ID', <span className="num">{current.id}</span>],
          ['Status', current.status === 'posted' ? `Posted ${current.postedOn ? formatDate(current.postedOn) : ''}` : current.status === 'pending' ? `Scheduled for ${formatDate(current.effectiveDate)}` : `Not posted — ${current.voidedReason ?? 'cancelled'}`],
          ...(current.details?.payee ? [['Payee', current.details.payee] as [string, string]] : []),
          ...(current.details?.interest !== undefined ? [['Interest portion', formatMoney(current.details.interest)] as [string, string], ['Principal portion', formatMoney(current.details.principal ?? 0)] as [string, string]] : []),
          ...(current.details?.reason ? [['Reason', current.details.reason] as [string, string]] : []),
          ...(current.reversalOf ? [['Reverses', current.reversalOf] as [string, string]] : []),
          ...(reversibility?.reversedBy ? [['Reversed by', reversibility.reversedBy] as [string, string]] : []),
          ['Recorded', new Date(current.recordedAt).toLocaleString()],
        ]} />

        <div>
          <h3 className="mb-2 font-medium text-ink">Ledger entries</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Double-entry postings for {current.id}</caption>
              <thead>
                <tr className="border-b border-rule text-left text-xs text-muted">
                  <th scope="col" className="py-2 pr-3 font-medium">Account</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Debit</th>
                  <th scope="col" className="py-2 text-right font-medium">Credit</th>
                </tr>
              </thead>
              <tbody>
                {current.entries.map((entry, i) => (
                  <tr key={i} className="border-b border-rule">
                    <th scope="row" className="py-2 pr-3 text-left font-normal text-ink">
                      {ledger.accounts[entry.accountId]?.name ?? entry.accountId}
                      <span className="block text-xs text-muted">{ledger.accounts[entry.accountId]?.class}{entry.memo ? `, ${entry.memo}` : ''}</span>
                    </th>
                    <td className="num py-2 pr-3 text-right">{entry.direction === 'debit' ? formatMoney(entry.amount) : ''}</td>
                    <td className="num py-2 text-right">{entry.direction === 'credit' ? formatMoney(entry.amount) : ''}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-medium">
                  <th scope="row" className="py-2 pr-3 text-left">Totals {debits === credits ? '(balanced)' : '(unbalanced)'}</th>
                  <td className="num py-2 pr-3 text-right">{formatMoney(debits)}</td>
                  <td className="num py-2 text-right">{formatMoney(credits)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <Explain conceptId="double-entry" className="mt-2" />
        </div>

        {!reversibility?.allowed && current.status === 'posted' && reversibility?.reason ? (
          <p className="text-sm text-muted">{reversibility.reason}.</p>
        ) : null}

        {showReverse ? (
          <div className="flex flex-col gap-3 rounded-[var(--radius-control)] border border-rule p-4">
            <Callout tone="info">A reversal posts a new, opposite transaction. The original stays in your history so the record remains auditable.</Callout>
            <TextField label="Reason for reversal" value={reason} onChange={(e) => { setReason(e.target.value); setError(undefined); }} error={error} placeholder="For example: charged twice" />
            <div className="flex gap-2">
              <Button onClick={submitReversal} loading={busy} icon="undo">Post reversal</Button>
              <Button variant="ghost" onClick={() => setShowReverse(false)}>Keep transaction</Button>
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
