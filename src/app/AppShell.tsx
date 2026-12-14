import { useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { cn } from '@/ui/cn';
import { Icon, type IconName } from '@/ui/Icon';
import { SpecimenStamp } from '@/ui/Simulated';
import { ClockControl } from './ClockControl';
import { useApi, useAppState, useLoadStatus } from './SimulationProvider';
import { Callout } from '@/ui/Layout';
import { Button } from '@/ui/Button';

export const NAV_ITEMS: Array<{ to: string; label: string; icon: IconName; end?: boolean }> = [
  { to: '/', label: 'Dashboard', icon: 'dashboard', end: true },
  { to: '/learn', label: 'Learn', icon: 'learn' },
  { to: '/simulations', label: 'Simulations', icon: 'simulations' },
  { to: '/challenges', label: 'Challenges', icon: 'challenges' },
  { to: '/progress', label: 'My Progress', icon: 'progress' },
  { to: '/settings', label: 'Settings & Account', icon: 'settings' },
];

export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <img src="/favicon.svg" alt="" className="size-8" />
      <span className="font-serif text-lg leading-tight font-semibold text-ink">Finance Sandbox</span>
    </span>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <ul className="flex flex-col gap-0.5">
      {NAV_ITEMS.map((item) => (
        <li key={item.to}>
          <NavLink
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'relative flex min-h-11 items-center gap-3 rounded-[var(--radius-control)] px-3 text-sm font-medium transition-colors duration-150',
                isActive ? 'bg-surface text-primary shadow-[inset_3px_0_0_var(--primary)]' : 'text-muted hover:bg-surface hover:text-ink',
              )
            }
          >
            <Icon name={item.icon} />
            {item.label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

export function AppShell() {
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const displayName = useAppState((s) => s.profile.displayName);
  const needsSetup = useAppState((s) => !s.profile.onboarding);
  const status = useLoadStatus();
  const api = useApi();

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  useEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer) return;
    if (drawerOpen && !drawer.open) drawer.showModal();
    if (!drawerOpen && drawer.open) drawer.close();
  }, [drawerOpen]);

  // First visit: send the learner through setup, remembering where they were headed.
  if (status.kind === 'ready' && needsSetup) {
    return <Navigate to="/welcome" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }

  return (
    <div className="min-h-dvh bg-paper lg:grid lg:grid-cols-[16rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-[var(--radius-control)] focus:bg-primary focus:px-4 focus:py-2 focus:text-on-primary">
        Skip to main content
      </a>

      {/* Desktop rail */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r border-rule bg-rail px-4 py-5 lg:flex">
        <Wordmark />
        <nav aria-label="Primary">
          <NavList />
        </nav>
        <div className="mt-auto flex flex-col gap-3">
          <ClockControl />
          <p className="text-xs text-muted">Signed in locally as <span className="text-ink">{displayName}</span></p>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-rule bg-rail/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <Wordmark />
        <button type="button" onClick={() => setDrawerOpen(true)} className="flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-control)] text-ink hover:bg-surface" aria-label="Open navigation menu" aria-haspopup="dialog">
          <Icon name="menu" size={24} />
        </button>
      </header>
      {/* Backdrop click is a pointer convenience; keyboard users close with Escape or the close button. */}
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <dialog
        ref={drawerRef}
        aria-label="Navigation menu"
        onCancel={(e) => { e.preventDefault(); setDrawerOpen(false); }}
        onClick={(e) => { if (e.target === drawerRef.current) setDrawerOpen(false); }}
        className="m-0 h-dvh max-h-none w-[min(20rem,85vw)] max-w-none border-r border-rule bg-rail p-0 text-ink"
      >
        {drawerOpen ? (
          <div className="flex h-full flex-col gap-6 px-4 py-4">
            <div className="flex items-center justify-between">
              <Wordmark />
              <button type="button" onClick={() => setDrawerOpen(false)} className="flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-control)] hover:bg-surface" aria-label="Close navigation menu">
                <Icon name="close" />
              </button>
            </div>
            <nav aria-label="Primary">
              <NavList onNavigate={() => setDrawerOpen(false)} />
            </nav>
            <div className="mt-auto"><ClockControl /></div>
          </div>
        ) : null}
      </dialog>

      <div className="min-w-0">
        <section className="flex items-center gap-3 border-b border-rule bg-stamp-soft/60 px-4 py-2 text-sm text-ink md:px-8" aria-label="Simulation notice">
          <SpecimenStamp className="text-xs" />
          <p>Every balance and transaction here is simulated with fictional data. No real money, accounts or market data are used.</p>
        </section>
        <main id="main" ref={mainRef} tabIndex={-1} className="mx-auto w-full max-w-6xl px-4 py-6 outline-none md:px-8 md:py-8">
          {status.kind === 'error' ? (
            <div className="mb-6">
              <Callout tone="danger" title="Saved data needs attention">
                <p>{status.message}</p>
                <Button className="mt-3" variant="danger" onClick={() => void api.resetSimulation()}>Reset the simulation</Button>
              </Callout>
            </div>
          ) : null}
          {status.kind === 'ready' && status.repaired ? (
            <div className="mb-6"><Callout tone="caution" title="Balances were recalculated">Your saved balance summary did not match the ledger, so it was rebuilt from the transaction history. No transactions were changed.</Callout></div>
          ) : null}
          {status.kind === 'ready' && status.discardedUnreadable ? (
            <div className="mb-6"><Callout tone="caution" title="Started a fresh simulation">Saved data in this browser could not be read (it may be from an older version), so a new simulation with fictional data was started.</Callout></div>
          ) : null}
          <div key={location.pathname} className="animate-enter">
            {status.kind === 'loading' ? null : <Outlet />}
          </div>
        </main>
      </div>
    </div>
  );
}
