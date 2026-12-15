/**
 * Sign in with an emailed code, then (if this device has a guest simulation
 * with progress) choose what happens to it. All decisions are the Account's;
 * this page asks and reports.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAccount, useAccountActions } from '@/app/AccountProvider';
import { useSyncState } from '@/app/SimulationProvider';
import { changes } from '@/app/SyncStatus';
import type { AccountResult } from '@/services/account/account';
import { Button, ButtonLink } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { RadioGroup, TextField } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Callout, PageHeader } from '@/ui/Layout';
import { useToast } from '@/ui/Toast';
import { usePageTitle } from '@/features/shared/usePageTitle';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignInPage() {
  const { available, state } = useAccount();
  const sync = useSyncState();
  if (!available) return <Unavailable />;
  if (state.kind === 'choosing') return <GuestProgressChoice email={state.email} accountHasProgress={state.accountHasProgress} />;
  if (state.kind === 'signed-in' && sync.connection !== 'signed-out') return <AlreadySignedIn email={state.email} />;
  return <SignInForm ended={state.kind === 'signed-in' ? { email: state.email, queued: sync.queued } : null} />;
}

function Column({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  usePageTitle(title);
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
      <PageHeader title={title} description={description} />
      {children}
    </div>
  );
}

function Unavailable() {
  return (
    <Column title="Sign in">
      <Callout title="Accounts are not available in this version">
        <p>Your simulation is saved on this device only. You can export it from Settings at any time.</p>
      </Callout>
      <ButtonLink to="/settings" variant="secondary" className="self-start">Go to Settings</ButtonLink>
    </Column>
  );
}

function AlreadySignedIn({ email }: { email: string }) {
  return (
    <Column title="You’re signed in" description={`Your simulation saves to the account for ${email}.`}>
      <div className="flex flex-wrap gap-3">
        <ButtonLink to="/">Go to the dashboard</ButtonLink>
        <ButtonLink to="/settings" variant="secondary">Account settings</ButtonLink>
      </div>
    </Column>
  );
}

/** Where to go once signed in: the page that sent the learner here, or the dashboard. */
function useDone() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const from = (location.state as { from?: string } | null)?.from;
  return (email: string) => {
    toast({ tone: 'success', title: 'Signed in', body: `Your simulation now saves to ${email}.` });
    void navigate(from && from !== '/sign-in' ? from : '/', { replace: true });
  };
}

function SignInForm({ ended }: { ended: { email: string; queued: number } | null }) {
  const account = useAccountActions();
  const toast = useToast();
  const done = useDone();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(ended?.email ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState<{ field: 'email' | 'code' | 'form'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const firstStep = useRef(true);

  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    (step === 'code' ? codeRef : emailRef).current?.focus();
  }, [step]);

  const report = (result: Extract<AccountResult<unknown>, { ok: false }>, field: 'email' | 'code') => {
    // A connection problem or a rate limit is about the attempt, not what was typed.
    setError({ field: result.retry ? 'form' : field, message: result.message });
  };

  const sendCode = async (event?: FormEvent) => {
    event?.preventDefault();
    const address = email.trim();
    if (!EMAIL_PATTERN.test(address)) return setError({ field: 'email', message: 'Enter an email address like name@example.com.' });
    setBusy(true);
    const result = await account.startSignIn(address);
    setBusy(false);
    if (!result.ok) return report(result, 'email');
    setError(null);
    setCode('');
    if (step === 'code') toast({ tone: 'success', title: 'New code sent', body: `Use the newest email sent to ${address}.` });
    setStep('code');
  };

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    const digits = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(digits)) return setError({ field: 'code', message: 'Enter the 6-digit code from the email.' });
    setBusy(true);
    const result = await account.verifySignIn(email, digits);
    setBusy(false);
    if (!result.ok) return report(result, 'code');
    if (result.value.next === 'done') done(email.trim().toLowerCase());
    // 'choose': the page re-renders with the choice.
  };

  const switching = ended && email.trim().toLowerCase() !== ended.email && ended.queued > 0;
  const formError = error?.field === 'form' ? <Callout tone="danger" title="That didn’t go through"><p>{error.message}</p></Callout> : null;

  if (step === 'code') {
    return (
      <Column title="Check your email" description={`We sent a 6-digit code to ${email.trim()}. It works for 10 minutes.`}>
        {formError}
        <form onSubmit={(e) => void verify(e)} noValidate className="flex flex-col gap-4">
          <TextField
            ref={codeRef}
            label="6-digit code"
            value={code}
            onChange={(e) => { setCode(e.target.value); if (error?.field === 'code') setError(null); }}
            error={error?.field === 'code' ? error.message : undefined}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            className="max-w-48"
          />
          <Button type="submit" loading={busy} className="self-start">Sign in</Button>
        </form>
        <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-rule pt-4 text-sm">
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void sendCode()}>Send a new code</Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setError(null); setStep('email'); }}>Use a different email</Button>
        </div>
      </Column>
    );
  }

  return (
    <Column
      title={ended ? 'Sign in again' : 'Sign in'}
      description={ended
        ? `Your session ended. Sign in as ${ended.email} to keep saving to your account${ended.queued ? `, and to save the ${changes(ended.queued)} waiting on this device` : ''}.`
        : 'Save your simulation to an account and use it on your other devices. If you don’t have an account yet, this creates one.'}
    >
      {formError}
      <form onSubmit={(e) => void sendCode(e)} noValidate className="flex flex-col gap-4">
        <TextField
          ref={emailRef}
          label="Email address"
          type="email"
          value={email}
          onChange={(e) => { setEmail(e.target.value); if (error?.field === 'email') setError(null); }}
          error={error?.field === 'email' ? error.message : undefined}
          hint={switching ? `Signing in with a different address removes the ${changes(ended.queued)} waiting on this device.` : 'No password: we’ll email you a 6-digit code.'}
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={254}
        />
        <Button type="submit" loading={busy} className="self-start">Email me a code</Button>
      </form>
      <ul className="flex flex-col gap-2 border-t border-rule pt-4 text-sm text-muted">
        <li className="flex gap-2"><Icon name="lock" size={18} className="mt-0.5 shrink-0" />Your account holds your email address and your simulated progress, nothing else. No real money or bank details are ever involved.</li>
        <li className="flex gap-2"><Icon name="info" size={18} className="mt-0.5 shrink-0" />Accounts are for people aged 13 and over.</li>
      </ul>
    </Column>
  );
}

function GuestProgressChoice({ email, accountHasProgress }: { email: string; accountHasProgress: boolean }) {
  const account = useAccountActions();
  const done = useDone();
  const [choice, setChoice] = useState<'upload' | 'keep-on-device'>(accountHasProgress ? 'keep-on-device' : 'upload');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = async () => {
    setConfirming(false);
    setBusy(true);
    const result = await account.chooseGuestProgress(choice);
    setBusy(false);
    if (!result.ok) return setError(result.message);
    done(email);
  };
  const replacing = accountHasProgress && choice === 'upload';

  const options = accountHasProgress
    ? [
        { value: 'keep-on-device' as const, label: 'Open my account’s simulation', description: 'This device’s simulation stays here, for when you sign out.' },
        { value: 'upload' as const, label: 'Replace it with this device’s simulation', description: 'Your account’s simulation is replaced on every device. This can’t be undone.' },
      ]
    : [
        { value: 'upload' as const, label: 'Save it to my account', description: 'Keep its accounts, transactions and progress, and use them on your other devices.' },
        { value: 'keep-on-device' as const, label: 'Start fresh in my account', description: 'Your account gets a new simulation. This device’s simulation stays here, for when you sign out.' },
      ];

  return (
    <Column
      title={accountHasProgress ? 'Your account already has a simulation' : 'Bring your simulation to your account?'}
      description={`You’re signed in as ${email}. This device also has a simulation you used without an account.`}
    >
      {error ? <Callout tone="danger" title="That didn’t go through"><p>{error}</p></Callout> : null}
      <RadioGroup legend="What should happen to this device’s simulation?" name="guest-progress" value={choice} onChange={(value) => { setChoice(value); setError(undefined); }} options={options} />
      <div className="flex flex-wrap gap-3">
        <Button variant={replacing ? 'danger' : 'primary'} loading={busy} onClick={() => (replacing ? setConfirming(true) : void run())}>
          {replacing ? 'Replace my account’s simulation' : 'Continue'}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => void account.cancelSignIn()}>Cancel sign-in</Button>
      </div>
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Replace your account’s simulation?"
        description="Its accounts, transactions, lessons and exercise attempts are replaced by this device’s, on every device signed in to your account. This can’t be undone."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>Keep my account’s simulation</Button>
            <Button variant="danger" onClick={() => void run()}>Replace it</Button>
          </>
        }
      >
        <p className="text-sm text-muted">To keep a copy first, cancel, sign in and download your account data from Settings.</p>
      </Dialog>
    </Column>
  );
}
