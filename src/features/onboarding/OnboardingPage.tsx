import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { formatMonth } from '@/domain/core/dates';
import { formatMoney, parseMoney, toDecimalString } from '@/domain/core/money';
import { FOCUS_OPTIONS, getFocusOption, type FocusArea } from '@/domain/learning/focus';
import { useApi, useAppState, useLoadStatus } from '@/app/SimulationProvider';
import { useAccount } from '@/app/AccountProvider';
import { Wordmark } from '@/app/AppShell';
import type { ExperienceLevel, LearningMode } from '@/services/appState';
import { EMERGENCY_GOAL_ID, EMERGENCY_TARGET_MAX, EMERGENCY_TARGET_MIN } from '@/services/operations';
import { selectPlannedEssentials, selectSnapshot } from '@/services/selectors';
import { Button, ButtonLink } from '@/ui/Button';
import { MoneyField, RadioGroup, TextField } from '@/ui/Field';
import { Guilloche } from '@/ui/Guilloche';
import { Icon } from '@/ui/Icon';
import { Callout, DetailList } from '@/ui/Layout';
import { Money } from '@/ui/Money';
import { SpecimenStamp } from '@/ui/Simulated';
import { Steps } from '@/ui/Steps';
import { usePageTitle } from '@/features/shared/usePageTitle';

const STEPS = ['Welcome', 'About you', 'Your focus', 'Starting point', 'How you’ll learn'];
const EXPERIENCE: Array<{ value: ExperienceLevel; label: string; description: string }> = [
  { value: 'beginner', label: 'New to this', description: 'Budgets, paychecks and interest are mostly unfamiliar.' },
  { value: 'intermediate', label: 'Some experience', description: 'You manage your own accounts and want to get more deliberate.' },
  { value: 'advanced', label: 'Confident', description: 'You know the basics and want to practise decisions.' },
];

type Errors = Partial<Record<'displayName' | 'focus' | 'target' | 'form', string>>;

/** The statement-style list of the learner's fictional starting accounts. */
function StartingStatement() {
  const snapshot = useAppState(selectSnapshot);
  const lines: Array<[string, number, boolean]> = snapshot.accounts.map((v) => [v.account.name, v.totalValue, v.account.class === 'liability']);
  return (
    <div className="rounded-[var(--radius-panel)] border border-rule bg-surface p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="font-serif text-lg font-semibold text-ink">Fictional accounts</p>
        <SpecimenStamp className="text-xs" />
      </div>
      <table className="w-full text-sm">
        <caption className="sr-only">Simulated starting accounts and net worth</caption>
        <tbody>
          {lines.map(([name, amount, owed]) => (
            <tr key={name} className="border-b border-dashed border-rule">
              <th scope="row" className="py-2 text-left font-normal text-muted">{name}</th>
              <td className="num py-2 text-right text-ink">{owed ? `−${formatMoney(amount)}` : formatMoney(amount)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" className="pt-2.5 text-left font-semibold text-ink">Net worth</th>
            <td className="num pt-2.5 text-right font-semibold text-ink"><Money amount={snapshot.netWorth} signed={snapshot.netWorth < 0} /></td>
          </tr>
        </tbody>
      </table>
      <p className="mt-3 text-sm text-muted">A recent graduate with a first salary, a little savings, a credit card and a student loan. Net worth starts below zero because the loan is larger than what you own — common early in a career.</p>
    </div>
  );
}

export function OnboardingPage() {
  const api = useApi();
  const navigate = useNavigate();
  const location = useLocation();
  const status = useLoadStatus();
  const profile = useAppState((s) => s.profile);
  const settings = useAppState((s) => s.settings);
  const currentTarget = useAppState((s) => s.goals.find((g) => g.id === EMERGENCY_GOAL_ID)?.target ?? 10_000_00);
  const essentials = useAppState(selectPlannedEssentials);
  // Decided once: finishing setup must not flip the page into re-run wording.
  const [rerun] = useState(() => Boolean(profile.onboarding));
  const { available: accountsAvailable, state: accountState } = useAccount();
  const from = (location.state as { from?: string } | null)?.from;

  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [name, setName] = useState(profile.displayName === 'Learner' ? '' : profile.displayName);
  const [experience, setExperience] = useState<ExperienceLevel>(profile.experienceLevel);
  const [focus, setFocus] = useState<FocusArea | undefined>(profile.focus);
  const [targetText, setTargetText] = useState(toDecimalString(currentTarget));
  const [mode, setMode] = useState<LearningMode | undefined>(rerun ? settings.mode : undefined);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  usePageTitle(done ? 'You’re set up' : `Set up: ${STEPS[step]}`);
  useEffect(() => { headingRef.current?.focus(); }, [step, done]);

  if (status.kind === 'loading') return null;
  // Saved data the app could not open is dealt with on the main screen first.
  if (status.kind === 'error' && status.blocking) return <Navigate to="/" replace />;

  // Beginners get explanations by default; confident learners start with them hidden.
  const effectiveMode: LearningMode = mode ?? (experience === 'advanced' ? 'independent' : 'guided');
  const go = (target: number) => {
    setStep(target);
    setMaxStep((m) => Math.max(m, target));
  };

  const validateStep = (index: number): boolean => {
    const next: Errors = {};
    if (index === 1 && name.trim().length > 40) next.displayName = 'Keep your name to 40 characters or fewer';
    if (index === 2 && !focus) next.focus = 'Choose one to continue. You can change it later.';
    if (index === 3) {
      const cents = parseMoney(targetText);
      if (cents === null || cents < EMERGENCY_TARGET_MIN || cents > EMERGENCY_TARGET_MAX) next.target = 'Enter a target between $500 and $100,000';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const next = (event: FormEvent) => {
    event.preventDefault();
    if (!validateStep(step)) return;
    if (step < STEPS.length - 1) return go(step + 1);
    void finish();
  };

  const finish = async () => {
    setBusy(true);
    const result = await api.completeOnboarding({
      displayName: name,
      experienceLevel: experience,
      focus: focus!,
      mode: effectiveMode,
      emergencyFundTarget: parseMoney(targetText)!,
    });
    setBusy(false);
    if (result.ok) return setDone(true);
    const field = result.error.field;
    if (field === 'displayName') { setErrors({ displayName: result.error.message }); return go(1); }
    if (field === 'focus') { setErrors({ focus: result.error.message }); return go(2); }
    if (field === 'emergencyFundTarget') { setErrors({ target: result.error.message }); return go(3); }
    setErrors({ form: result.error.message });
  };

  const skip = async () => {
    if (!rerun) await api.skipOnboarding();
    void navigate(from ?? (rerun ? '/settings' : '/'), { replace: true });
  };

  const months = (n: number) => (essentials ? Math.round((essentials.amount * n) / 100) * 100 : null);
  const focusOption = getFocusOption(focus);

  let body: ReactNode;
  if (done) {
    body = (
      <div className="flex flex-col gap-6">
        <h1 ref={headingRef} tabIndex={-1} className="font-serif text-3xl font-semibold text-ink md:text-4xl">
          {rerun ? 'Your setup is updated' : `You’re set up${name.trim() ? `, ${name.trim()}` : ''}`}
        </h1>
        <DetailList
          items={[
            ['Focus', focusOption?.label ?? '—'],
            ['Experience', EXPERIENCE.find((e) => e.value === experience)!.label],
            ['Emergency-fund target', <span className="num">{formatMoney(parseMoney(targetText) ?? 0)}</span>],
            ['Learning mode', effectiveMode === 'guided' ? 'Guided (explanations shown)' : 'Independent (explanations hidden)'],
          ]}
        />
        <p className="text-muted">You can change any of this in Settings & account.</p>
        {focusOption ? (
          <div className="rounded-[var(--radius-panel)] border border-primary bg-primary-soft p-5">
            <p className="text-sm text-muted">Recommended first step</p>
            <p className="mt-1 font-serif text-xl font-semibold text-ink">{focusOption.start.title}</p>
            <p className="mt-1 text-ink">{focusOption.start.description}</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <ButtonLink to={focusOption.start.to} icon="play">Start this lesson</ButtonLink>
              <ButtonLink to={from ?? '/'} variant="secondary">{from && from !== '/' ? 'Continue where I was' : 'Go to the dashboard'}</ButtonLink>
            </div>
          </div>
        ) : null}
      </div>
    );
  } else {
    body = (
      <form onSubmit={next} noValidate className="flex flex-col gap-6">
        {step === 0 ? (
          <div className="relative flex flex-col gap-5">
            <Guilloche className="pointer-events-none absolute -top-16 -right-24 size-[22rem] opacity-80 max-sm:hidden" />
            <SpecimenStamp className="relative self-start" animate />
            <h1 ref={headingRef} tabIndex={-1} className="relative max-w-xl font-serif text-4xl leading-tight font-semibold text-ink md:text-5xl">
              Practise real money decisions with money that isn’t real.
            </h1>
            <p className="relative max-w-prose text-lg text-ink">
              Finance Sandbox gives you a simulated bank account, budget, credit card and student loan. Every balance is fictional, so a mistake costs nothing and shows you exactly what would have happened.
            </p>
            <dl className="relative grid max-w-prose gap-0 border-t border-rule">
              {[
                ['Lessons, then practice', 'Short lessons link straight to the simulators, where you try the idea yourself.'],
                ['One consistent ledger', 'Every action posts balanced entries, so your balances always add up and you can see why.'],
                ['Scored on reasoning', 'Challenges reward sound decisions and clear trade-offs, not lucky outcomes.'],
              ].map(([term, detail]) => (
                <div key={term} className="grid gap-1 border-b border-rule py-3 sm:grid-cols-[12rem_1fr] sm:gap-4">
                  <dt className="font-medium text-ink">{term}</dt>
                  <dd className="text-muted">{detail}</dd>
                </div>
              ))}
            </dl>
            <p className="relative text-sm text-muted">Setup takes about a minute. No real accounts, payment details or personal financial information are ever requested.</p>
            {accountsAvailable && !rerun && accountState.kind === 'guest' ? (
              <p className="relative text-sm text-ink">
                Already using Finance Sandbox on another device? <Link to="/sign-in" className="font-medium text-primary underline underline-offset-2">Sign in</Link> to open your simulation.
              </p>
            ) : null}
          </div>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-5">
            <h1 ref={headingRef} tabIndex={-1} className="font-serif text-3xl font-semibold text-ink">About you</h1>
            <TextField
              label="What should we call you?"
              hint="Optional. Shown on your dashboard. Stays in this browser."
              value={name}
              onChange={(e) => { setName(e.target.value); setErrors({}); }}
              error={errors.displayName}
              autoComplete="nickname"
              maxLength={60}
              className="max-w-sm"
            />
            <RadioGroup legend="How familiar are you with managing money?" name="experience" value={experience} onChange={setExperience} options={EXPERIENCE} />
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-5">
            <h1 ref={headingRef} tabIndex={-1} className="font-serif text-3xl font-semibold text-ink">What do you want to work on first?</h1>
            <RadioGroup
              legend="Choose one focus"
              hint="This decides where your recommendations start. Everything else stays available."
              name="focus"
              value={focus}
              onChange={(v) => { setFocus(v); setErrors({}); }}
              options={FOCUS_OPTIONS.map((o) => ({ value: o.id, label: o.label, description: o.description }))}
              error={errors.focus}
            />
          </div>
        ) : null}

        {step === 3 ? (
          <div className="flex flex-col gap-5">
            <h1 ref={headingRef} tabIndex={-1} className="font-serif text-3xl font-semibold text-ink">Your starting point</h1>
            <p className="max-w-prose text-ink">You don’t enter your own finances here. You take over a fictional financial identity and make its decisions.</p>
            <StartingStatement />
            <div className="flex flex-col gap-3">
              <MoneyField
                label="Emergency-fund savings goal"
                hint="The amount you’ll work toward in the high-yield savings account. Many guidelines suggest 3–6 months of essential expenses."
                value={targetText}
                onChange={(e) => { setTargetText(e.target.value); setErrors({}); }}
                error={errors.target}
                className="max-w-xs"
              />
              {essentials ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm text-muted">This profile’s {formatMonth(essentials.month)} plan has {formatMoney(essentials.amount)} a month of essentials (needs and debt payments).</p>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Suggested targets">
                    {[3, 6].map((n) => (
                      <Button key={n} variant="secondary" size="sm" onClick={() => { setTargetText(toDecimalString(months(n)!)); setErrors({}); }}>
                        Use {n} months: {formatMoney(months(n)!, { wholeDollars: true })}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {step === 4 ? (
          <div className="flex flex-col gap-5">
            <h1 ref={headingRef} tabIndex={-1} className="font-serif text-3xl font-semibold text-ink">How you’ll learn</h1>
            <RadioGroup
              legend="Learning mode"
              hint={mode ? undefined : `Suggested for your experience: ${effectiveMode}.`}
              name="mode"
              value={effectiveMode}
              onChange={setMode}
              options={[
                { value: 'guided', label: 'Guided', description: 'Explanations appear next to balances, budgets and transactions as you go.' },
                { value: 'independent', label: 'Independent', description: 'A cleaner interface. Explanations stay available inside lessons.' },
              ]}
            />
            <Callout tone="info">Theme, motion and text size are in Settings & account whenever you need them.</Callout>
            {errors.form ? <Callout tone="danger" title="Setup could not be saved">{errors.form}</Callout> : null}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-5">
          {step > 0 ? <Button variant="secondary" onClick={() => { setErrors({}); go(step - 1); }}>Back</Button> : <span />}
          <Button type="submit" loading={busy} icon={step === STEPS.length - 1 ? 'check' : undefined}>
            {step === 0 ? 'Get started' : step === STEPS.length - 1 ? (rerun ? 'Save changes' : 'Finish setup') : 'Continue'}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="min-h-dvh bg-paper">
      <header className="flex items-center justify-between gap-3 border-b border-rule bg-rail px-4 py-3 md:px-8">
        <Wordmark />
        {done ? null : (
          <Button variant="ghost" size="sm" onClick={() => void skip()}>{rerun ? 'Cancel' : 'Skip setup'}</Button>
        )}
      </header>
      <section aria-label="Simulation notice" className="flex items-center gap-3 border-b border-rule bg-stamp-soft/60 px-4 py-2 text-sm text-ink md:px-8">
        <Icon name="info" size={18} className="shrink-0 text-stamp" />
        <p>Everything in Finance Sandbox is simulated with fictional data. No real money is involved.</p>
      </section>
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 overflow-hidden px-4 py-8 md:px-8 md:py-12">
        {done ? null : <Steps steps={STEPS} current={step} maxReachable={maxStep} onSelect={(i) => { setErrors({}); go(i); }} label="Setup steps" />}
        {body}
      </main>
    </div>
  );
}
