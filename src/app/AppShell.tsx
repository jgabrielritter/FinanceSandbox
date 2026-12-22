import { useEffect, useRef } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { cn } from '@/ui/cn';
import { Icon, type IconName } from '@/ui/Icon';
import { SpecimenStamp } from '@/ui/Simulated';
import { ClockControl } from './ClockControl';
import { useAppState, useLoadStatus, useSyncState } from './SimulationProvider';
import { useAccount } from './AccountProvider';
import { SavedDataBlocked, SavedDataNotices } from './SavedDataNotices';
import { AccountStatus, SyncNotices, syncSummary } from './SyncStatus';

type NavItem = { to: string; label: string; /** Label in the iPhone and iPad tab bar. */ tab?: string; icon: IconName; end?: boolean };

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', tab: 'Home', icon: 'dashboard', end: true },
  { to: '/learn', label: 'Learn', tab: 'Learn', icon: 'learn' },
  { to: '/simulations', label: 'Simulations', tab: 'Simulations', icon: 'simulations' },
  { to: '/challenges', label: 'Challenges', tab: 'Challenges', icon: 'challenges' },
  { to: '/progress', label: 'My Progress', tab: 'Progress', icon: 'progress' },
  { to: '/settings', label: 'Settings & Account', icon: 'settings' },
];

/** The five destinations in the bottom tab bar on iPhone and on iPad in portrait; Settings is in the top bar. */
export const TAB_ITEMS = NAV_ITEMS.filter((item) => item.tab);

export function Wordmark({ compact }: { compact?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <img src="/favicon.svg" alt="" className={compact ? 'size-7' : 'size-8'} />
      <span className={cn('font-serif leading-tight font-semibold text-ink', compact ? 'truncate text-base' : 'text-lg')}>Finance Sandbox</span>
    </span>
  );
}

function NavList() {
  return (
    <ul className="flex flex-col gap-0.5">
      {NAV_ITEMS.map((item) => (
        <li key={item.to}>
          <NavLink
            to={item.to}
            end={item.end}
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

/**
 * Bottom tab bar for compact widths (iPhone, iPad in portrait or Split View).
 * Always-visible labels, 44-point targets, and padding for the home indicator.
 */
function TabBar() {
  return (
    <nav aria-label="Primary tabs" className="tab-bar safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-rail/95 backdrop-blur lg:hidden">
      <ul className="safe-x mx-auto grid max-w-2xl grid-cols-5">
        {TAB_ITEMS.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 pt-1.5 pb-1 text-2xs font-medium transition-colors duration-150',
                  isActive ? 'text-primary' : 'text-muted hover:text-ink',
                )
              }
            >
              <Icon name={item.icon} size={24} />
              <span className="max-w-full truncate">{item.tab}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Settings in the compact top bar. The rail's account line does not fit there, so when a signed-in
 * learner's changes need attention (offline, refused, session ended) the button carries a dot and
 * says why in its name; Settings > Account has the detail.
 */
function SettingsButton() {
  const { state } = useAccount();
  const sync = useSyncState();
  const summary = state.kind === 'signed-in' ? syncSummary(sync) : null;
  const attention = summary && summary.tone !== 'muted' ? summary : null;
  return (
    <NavLink
      to="/settings"
      aria-label={attention ? `Settings & Account. ${attention.text}` : 'Settings & Account'}
      className={({ isActive }) => cn('relative flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-control)] hover:bg-surface', isActive ? 'text-primary' : 'text-ink')}
    >
      <Icon name="settings" size={24} />
      {attention ? <span aria-hidden="true" className={cn('absolute top-2 right-2 size-2.5 rounded-full ring-2 ring-rail', attention.tone === 'negative' ? 'bg-negative' : 'bg-warning')} /> : null}
    </NavLink>
  );
}

export function AppShell() {
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  const displayName = useAppState((s) => s.profile.displayName);
  const needsSetup = useAppState((s) => !s.profile.onboarding);
  const status = useLoadStatus();

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  // Signing in stays reachable whatever the simulation's state: it may be how the learner gets to theirs.
  const signingIn = location.pathname === '/sign-in';

  // First visit: send the learner through setup, remembering where they were headed.
  if (status.kind === 'ready' && needsSetup && !signingIn) {
    return <Navigate to="/welcome" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }

  return (
    <div className="safe-x min-h-dvh bg-paper lg:grid lg:grid-cols-[16rem_1fr]">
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
          <AccountStatus displayName={displayName} />
        </div>
      </aside>

      {/* Compact top bar (iPhone, iPad portrait): the simulation date and Settings; destinations are in the tab bar. */}
      <header className="safe-top sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-rule bg-rail/95 px-4 pb-2 backdrop-blur lg:hidden">
        <Wordmark compact />
        <div className="flex items-center gap-1">
          <ClockControl variant="compact" />
          <SettingsButton />
        </div>
      </header>

      <div className="min-w-0">
        <section className="flex items-center gap-3 border-b border-rule bg-stamp-soft/60 px-4 py-2 text-sm text-ink md:px-8" aria-label="Simulation notice">
          <SpecimenStamp className="text-xs" />
          <p>Every balance and transaction here is simulated with fictional data. No real money, accounts or market data are used.</p>
        </section>
        <main id="main" ref={mainRef} tabIndex={-1} className="tab-bar-clearance mx-auto w-full max-w-6xl px-4 pt-6 outline-none md:px-8 md:pt-8 lg:pb-8">
          {!signingIn ? <SyncNotices /> : null}
          {status.kind === 'error' && status.blocking ? null : <SavedDataNotices status={status} />}
          <div key={location.pathname} className="animate-enter">
            {signingIn ? <Outlet /> : status.kind === 'loading' ? null : status.kind === 'error' && status.blocking ? <SavedDataBlocked status={status} /> : <Outlet />}
          </div>
        </main>
      </div>

      <TabBar />
    </div>
  );
}
