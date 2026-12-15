import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import axe from 'axe-core';
import { routes } from '@/app/App';
import { SimulationProvider } from '@/app/SimulationProvider';
import { InMemoryRepository, type StateRepository } from '@/data/repository';
import { SimulationApi } from '@/services/simulationApi';
import type { SimulationClient } from '@/services/simulationClient';
import { ToastProvider } from '@/ui/Toast';

let tick = 0;
const now = () => `2026-12-14T12:${String(Math.floor(tick / 60) % 60).padStart(2, '0')}:${String(tick++ % 60).padStart(2, '0')}.000Z`;

/**
 * Renders the full app (real routes, real SimulationApi, in-memory persistence)
 * at a path. By default first-run setup is marked skipped so tests land on the
 * page they ask for; pass `{ firstRun: true }` to start un-onboarded, and
 * `repository` to start from particular saved data, or `api` to use another
 * client (such as a SyncedSimulation).
 */
export async function renderApp(path = '/', options: { firstRun?: boolean; repository?: StateRepository; api?: SimulationClient } = {}) {
  const api: SimulationClient = options.api ?? new SimulationApi({ repository: options.repository ?? new InMemoryRepository(), now });
  await api.ready;
  if (!options.firstRun && api.getStatus().kind === 'ready' && !api.getState().profile.onboarding) await api.skipOnboarding();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <SimulationProvider api={api}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </SimulationProvider>,
  );
  return { api, router, ...view };
}

/**
 * Runs axe-core against the rendered document. Colour contrast needs real
 * layout and is checked in the Playwright suite instead.
 */
export async function axeViolations(container: Element = document.body) {
  const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')})`);
}
