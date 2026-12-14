import { useState, type FormEvent } from 'react';
import { useApi, useAppState } from '@/app/SimulationProvider';
import type { ExperienceLevel, Settings } from '@/services/appState';
import { selectReconciliation } from '@/services/selectors';
import { Button, ButtonLink } from '@/ui/Button';
import { getFocusOption } from '@/domain/learning/focus';
import { Dialog } from '@/ui/Dialog';
import { RadioGroup, SelectField, TextField } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Callout, PageHeader, Section } from '@/ui/Layout';
import { useToast } from '@/ui/Toast';
import { usePageTitle } from '@/features/shared/usePageTitle';

type Pending = 'reset' | 'delete' | null;

export function SettingsPage() {
  usePageTitle('Settings & account');
  const api = useApi();
  const toast = useToast();
  const settings = useAppState((s) => s.settings);
  const profile = useAppState((s) => s.profile);
  const reconciliation = useAppState(selectReconciliation);
  const transactionCount = useAppState((s) => s.ledger.transactions.length);
  const [name, setName] = useState(profile.displayName);
  const [nameError, setNameError] = useState<string>();
  const [pending, setPending] = useState<Pending>(null);
  const [confirmText, setConfirmText] = useState('');

  const update = async (patch: Partial<Settings>) => {
    await api.updateSettings(patch);
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    const r = await api.updateProfile({ displayName: name });
    if (!r.ok) return setNameError(r.error.message);
    setNameError(undefined);
    toast({ tone: 'success', title: 'Profile saved' });
  };

  const download = () => {
    const blob = new Blob([api.exportData()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'finance-sandbox-export.json';
    a.click();
    URL.revokeObjectURL(url);
    toast({ tone: 'success', title: 'Export downloaded', body: 'The file contains only simulated data.' });
  };

  const confirmWord = pending === 'delete' ? 'DELETE' : 'RESET';
  const runDestructive = async () => {
    if (confirmText.trim().toUpperCase() !== confirmWord) return;
    await api.resetSimulation({ everything: pending === 'delete' });
    toast({ tone: 'success', title: pending === 'delete' ? 'All local data deleted' : 'Simulation reset', body: 'Fictional seed data has been restored.' });
    setPending(null);
    setConfirmText('');
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Settings & account" description="Preferences are stored in this browser along with your simulated data." />

      <Section id="profile" title="Profile">
        <form onSubmit={saveProfile} noValidate className="grid max-w-xl gap-4">
          <TextField label="Display name" value={name} onChange={(e) => { setName(e.target.value); setNameError(undefined); }} error={nameError} maxLength={40} autoComplete="nickname" />
          <SelectField label="Experience with personal finance" value={profile.experienceLevel} onChange={(e) => void api.updateProfile({ experienceLevel: e.target.value as ExperienceLevel })}>
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </SelectField>
          <Button type="submit" className="self-start">Save profile</Button>
        </form>
        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-rule pt-5">
          <p className="text-sm text-ink">
            Focus: <span className="font-medium">{getFocusOption(profile.focus)?.label ?? 'not chosen'}</span>
          </p>
          <ButtonLink to="/welcome" variant="secondary" size="sm">Run setup again</ButtonLink>
        </div>
        <p className="mt-4 flex items-start gap-2 text-sm text-muted"><Icon name="lock" size={18} className="mt-0.5 shrink-0" />There is no online account yet. Everything stays in this browser’s local storage; nothing is sent to a server.</p>
      </Section>

      <Section id="learning" title="Learning">
        <RadioGroup
          legend="Learning mode"
          name="mode"
          value={settings.mode}
          onChange={(mode) => void update({ mode })}
          options={[
            { value: 'guided', label: 'Guided', description: 'Show inline explanations next to balances, budgets and transactions.' },
            { value: 'independent', label: 'Independent', description: 'Hide inline explanations. They remain available in lessons.' },
          ]}
          className="max-w-xl"
        />
        <div className="mt-5 flex max-w-xl items-start gap-3 text-sm">
          <input id="confirm-transactions" type="checkbox" aria-describedby="confirm-transactions-hint" checked={settings.confirmTransactions} onChange={(e) => void update({ confirmTransactions: e.target.checked })} className="mt-0.5 size-5 accent-[var(--primary)]" />
          <div>
            <label htmlFor="confirm-transactions" className="font-medium text-ink">Review transactions before posting</label>
            <p id="confirm-transactions-hint" className="text-muted">Shows a summary step before money moves in the banking simulator.</p>
          </div>
        </div>
      </Section>

      <Section id="accessibility" title="Display & accessibility">
        <div className="grid gap-6 md:grid-cols-3">
          <RadioGroup legend="Theme" name="theme" value={settings.theme} onChange={(theme) => void update({ theme })} options={[{ value: 'system', label: 'Match system' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
          <RadioGroup legend="Motion" name="motion" value={settings.motion} onChange={(motion) => void update({ motion })} options={[{ value: 'system', label: 'Match system' }, { value: 'reduce', label: 'Reduce motion' }, { value: 'full', label: 'Full motion' }]} />
          <RadioGroup legend="Text size" name="textSize" value={settings.textSize} onChange={(textSize) => void update({ textSize })} options={[{ value: 'default', label: 'Default' }, { value: 'large', label: 'Large' }, { value: 'larger', label: 'Larger' }]} />
        </div>
      </Section>

      <Section id="data" title="Your data" description="All accounts, balances and transactions are simulated and fictional.">
        <div className="flex flex-col gap-5">
          <Callout tone={reconciliation.ok ? 'success' : 'danger'} title={reconciliation.ok ? 'Ledger verified' : 'Ledger check failed'}>
            {reconciliation.ok
              ? `${transactionCount} transactions checked: every posting balances and every account balance matches its entries.`
              : `${reconciliation.issues.length} problem(s) found. Export your data, then reset the simulation.`}
          </Callout>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" icon="receipt" onClick={download}>Export data (JSON)</Button>
            <Button variant="danger" icon="undo" onClick={() => setPending('reset')}>Reset simulation</Button>
            <Button variant="danger" icon="close" onClick={() => setPending('delete')}>Delete all local data</Button>
          </div>
        </div>
      </Section>

      <Dialog
        open={pending !== null}
        onClose={() => { setPending(null); setConfirmText(''); }}
        title={pending === 'delete' ? 'Delete all local data?' : 'Reset the simulation?'}
        description={pending === 'delete'
          ? 'This removes your simulated accounts, transactions, lesson progress, exercise attempts, profile and settings from this browser, then starts over with fictional seed data.'
          : 'This replaces your simulated accounts, transactions, budgets, lesson progress and exercise attempts with fresh fictional seed data. Your name and display settings are kept.'}
        footer={
          <>
            <Button variant="secondary" onClick={() => { setPending(null); setConfirmText(''); }}>Cancel</Button>
            <Button variant="danger" disabled={confirmText.trim().toUpperCase() !== confirmWord} onClick={() => void runDestructive()}>
              {pending === 'delete' ? 'Delete all local data' : 'Reset simulation'}
            </Button>
          </>
        }
      >
        <TextField label={`Type ${confirmWord} to confirm`} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" />
      </Dialog>
    </div>
  );
}
