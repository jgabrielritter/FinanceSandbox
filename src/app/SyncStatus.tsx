/**
 * How a signed-in learner's changes stand against their account: a status line
 * for the navigation, and notices for what needs the learner (an ended session,
 * changes the server refused). Guests see who they are and a way to sign in.
 */
import { Link } from 'react-router';
import type { CommandName } from '@/services/sync/commands';
import type { SyncState } from '@/services/sync/syncState';
import { Button, ButtonLink } from '@/ui/Button';
import { Icon, type IconName } from '@/ui/Icon';
import { Callout } from '@/ui/Layout';
import { cn } from '@/ui/cn';
import { useAccount } from './AccountProvider';
import { useApi, useSyncState } from './SimulationProvider';

export const changes = (n: number) => `${n} change${n === 1 ? '' : 's'}`;

/** One line about where the learner's changes are. */
export function syncSummary(sync: SyncState): { icon: IconName; text: string; tone: 'muted' | 'warning' | 'negative' } {
  switch (sync.connection) {
    case 'local':
      return { icon: 'lock', text: 'Saved on this device only', tone: 'muted' };
    case 'synced':
      return { icon: 'check', text: 'Saved to your account', tone: 'muted' };
    case 'syncing':
      return { icon: 'clock', text: sync.queued ? `Saving ${changes(sync.queued)} to your account` : 'Checking your account for changes', tone: 'muted' };
    case 'offline':
      return sync.queued
        ? { icon: 'clock', text: `Offline: ${changes(sync.queued)} will save when you reconnect`, tone: 'warning' }
        : { icon: 'clock', text: 'Offline: showing your last saved simulation', tone: 'warning' };
    case 'signed-out':
      return { icon: 'alert', text: sync.queued ? `Session ended: sign in to save ${changes(sync.queued)}` : 'Session ended: sign in again', tone: 'negative' };
    case 'error':
      return { icon: 'alert', text: sync.queued ? `Not saving: ${changes(sync.queued)} waiting` : 'Not saving to your account', tone: 'negative' };
  }
}

const TONES = { muted: 'text-muted', warning: 'text-warning', negative: 'text-negative' };

/** Who is using the app, and where their changes are. For the navigation rail and drawer. */
export function AccountStatus({ displayName }: { displayName: string }) {
  const { state, available } = useAccount();
  const sync = useSyncState();
  const summary = syncSummary(sync);
  if (state.kind !== 'signed-in') {
    return (
      <div className="text-xs text-muted">
        <p><span className="text-ink">{displayName}</span>, using this device without an account</p>
        {available ? <Link to="/sign-in" className="mt-1 inline-block font-medium text-primary underline underline-offset-2">Sign in to save to an account</Link> : null}
      </div>
    );
  }
  return (
    <div className="text-xs text-muted">
      <p className="truncate" title={state.email}><span className="text-ink">{displayName}</span>, {state.email}</p>
      <p className={cn('mt-1 flex items-start gap-1.5', TONES[summary.tone])}>
        <Icon name={summary.icon} size={14} className="mt-px shrink-0" />
        {sync.connection === 'signed-out' ? <Link to="/sign-in" className="underline underline-offset-2">{summary.text}</Link> : summary.text}
      </p>
    </div>
  );
}

const CHANGE_NAMES: Record<CommandName, string> = {
  deposit: 'A deposit', withdraw: 'A cash withdrawal', transfer: 'A transfer', recordIncome: 'Recorded income', recordExpense: 'A purchase',
  payBill: 'A bill payment', payCreditCard: 'A credit card payment', payLoan: 'A loan payment', reverseTransaction: 'A reversal',
  cancelScheduled: 'Cancelling a scheduled payment', advanceClock: 'Moving the simulation date',
  openBrokerageAccount: 'Opening the brokerage account', placeOrder: 'An investment order', cancelOrder: 'Cancelling an order', setWatching: 'A watchlist change', setTargets: 'A target mix', rebalance: 'Rebalancing', setBudgetLine: 'A budget amount',
  setPlannedIncome: 'Planned income', startBudgetPlan: 'Starting a budget', createBudgetCategory: 'A new budget category',
  startLesson: 'Starting a lesson', answerLessonCheck: 'A lesson check answer', completeLesson: 'Completing a lesson',
  recordMilestone: 'A milestone', submitFirstPaycheck: 'A first-paycheck plan', submitCardPaydown: 'A card paydown plan', submitPortfolio: 'A portfolio plan',
  saveExerciseDraft: 'A saved plan draft', discardExerciseDraft: 'Discarding a plan draft', updateSettings: 'A settings change',
  completeOnboarding: 'Setup', skipOnboarding: 'Skipping setup', updateProfile: 'A profile change', deleteBackup: 'Deleting the backup',
  resetSimulation: 'A reset',
};

export function changeName(name: string): string {
  return Object.hasOwn(CHANGE_NAMES, name) ? CHANGE_NAMES[name as CommandName] : 'A change';
}

/**
 * Notices that need the signed-in learner, above every page: the session ended,
 * or the server refused changes the device had already shown. A polite live
 * region, so a refusal that arrives in the background is announced.
 */
export function SyncNotices() {
  const api = useApi();
  const sync = useSyncState();
  const { state } = useAccount();
  const signedOut = state.kind === 'signed-in' && sync.connection === 'signed-out';
  return (
    <div role="status" className="empty:hidden mb-6 flex flex-col gap-3">
      {signedOut ? (
        <Callout tone="caution" title="Your session ended">
          <p>{sync.queued ? `Sign in again to save ${changes(sync.queued)} to your account. Until then they stay on this device.` : 'Sign in again to keep saving to your account.'}</p>
          <ButtonLink to="/sign-in" size="sm" className="mt-3">Sign in again</ButtonLink>
        </Callout>
      ) : null}
      {sync.rejected.length ? (
        <Callout tone="danger" title={sync.rejected.length === 1 ? 'A change could not be saved' : `${sync.rejected.length} changes could not be saved`}>
          <p>Your account did not accept {sync.rejected.length === 1 ? 'this change' : 'these changes'}, usually because of something done on another device. They have been removed here too.</p>
          <ul className="mt-2 flex flex-col gap-1">
            {sync.rejected.map((r) => (
              <li key={r.id}><span className="font-medium">{changeName(r.name)}:</span> {r.message}</li>
            ))}
          </ul>
          <Button size="sm" variant="secondary" className="mt-3" onClick={() => api.dismissRejected()}>Dismiss</Button>
        </Callout>
      ) : null}
    </div>
  );
}
