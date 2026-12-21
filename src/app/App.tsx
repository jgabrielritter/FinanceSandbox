import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router';
import { ToastProvider } from '@/ui/Toast';
import type { Account } from '@/services/account/account';
import { AccountProvider } from './AccountProvider';
import { AppShell } from './AppShell';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { NotFoundPage } from '@/features/shared/NotFoundPage';
import { PageLoadError, PageLoading } from '@/features/shared/RouteStates';
import { lessonLoader } from '@/features/learn/lessonLoader';

export const routes: RouteObject[] = [
  // First-run setup sits outside the shell: no navigation until the learner is oriented.
  { path: '/welcome', lazy: async () => ({ Component: (await import('@/features/onboarding/OnboardingPage')).OnboardingPage }) },
  {
    path: '/',
    element: <AppShell />,
    children: [
      {
        // Pathless layout route: a page whose code or content fails to download shows an
        // error inside the shell, and a page opened by URL shows a status while it loads.
        errorElement: <PageLoadError />,
        HydrateFallback: PageLoading,
        children: [
          { index: true, element: <DashboardPage /> },
          // Feature pages are code-split; the dashboard ships in the main bundle.
          { path: 'learn', lazy: async () => ({ Component: (await import('@/features/learn/LearnPage')).LearnPage }) },
          { path: 'learn/division/:divisionId', lazy: async () => ({ Component: (await import('@/features/learn/DivisionPage')).DivisionPage }) },
          // The loader is static so the module's lesson text downloads in parallel with the page code.
          { path: 'learn/lesson/:lessonId', loader: lessonLoader, lazy: async () => ({ Component: (await import('@/features/learn/LessonPage')).LessonPage }) },
          { path: 'simulations', lazy: async () => ({ Component: (await import('@/features/simulations/SimulationsPage')).SimulationsPage }) },
          { path: 'simulations/banking', lazy: async () => ({ Component: (await import('@/features/banking/BankingPage')).BankingPage }) },
          { path: 'simulations/investing', lazy: async () => ({ Component: (await import('@/features/investing/InvestingPage')).InvestingPage }) },
          { path: 'simulations/investing/:instrumentId', lazy: async () => ({ Component: (await import('@/features/investing/SecurityPage')).SecurityPage }) },
          { path: 'simulations/budget', lazy: async () => ({ Component: (await import('@/features/budget/BudgetPage')).BudgetPage }) },
          { path: 'challenges', lazy: async () => ({ Component: (await import('@/features/challenges/ChallengesPage')).ChallengesPage }) },
          { path: 'challenges/first-paycheck', lazy: async () => ({ Component: (await import('@/features/challenges/FirstPaycheckPage')).FirstPaycheckPage }) },
          { path: 'challenges/card-paydown', lazy: async () => ({ Component: (await import('@/features/challenges/CardPaydownPage')).CardPaydownPage }) },
          { path: 'challenges/portfolio', lazy: async () => ({ Component: (await import('@/features/challenges/PortfolioPage')).PortfolioPage }) },
          { path: 'progress', lazy: async () => ({ Component: (await import('@/features/progress/ProgressPage')).ProgressPage }) },
          { path: 'settings', lazy: async () => ({ Component: (await import('@/features/settings/SettingsPage')).SettingsPage }) },
          { path: 'sign-in', lazy: async () => ({ Component: (await import('@/features/account/SignInPage')).SignInPage }) },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

const router = createBrowserRouter(routes);

export function App({ account }: { account: Account }) {
  return (
    <ToastProvider>
      <AccountProvider account={account}>
        <RouterProvider router={router} />
      </AccountProvider>
    </ToastProvider>
  );
}
