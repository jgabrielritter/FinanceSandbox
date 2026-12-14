import { screen } from '@testing-library/react';
import { InMemoryRepository } from '@/data/repository';
import { emptySubmission } from '@/domain/learning/exercises/firstPaycheck';
import { SimulationApi } from '@/services/simulationApi';
import { axeViolations, renderApp } from '@/test/renderApp';

// Simulate chunks that cannot be downloaded (offline, or replaced by a newer release).
vi.mock('@/domain/learning/lessons/firstPaycheck', () => { throw new TypeError('Failed to fetch dynamically imported module'); });
vi.mock('@/domain/learning/exercises/simulateMonth', () => { throw new TypeError('Failed to fetch dynamically imported module'); });

describe('code and content that cannot be downloaded', () => {
  it('shows a page that could not load inside the shell, with a way to recover', async () => {
    await renderApp('/learn/lesson/pf-gross-vs-net');
    expect(await screen.findByRole('heading', { level: 1, name: 'This page couldn’t load' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the dashboard' })).toBeInTheDocument();
    // The shell (navigation) is still there.
    expect(screen.getAllByRole('navigation', { name: 'Primary' })[0]).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('still opens lessons from modules whose content did download', async () => {
    await renderApp('/learn/lesson/pf-card-interest');
    expect(await screen.findByRole('heading', { level: 1, name: /interest/i })).toBeInTheDocument();
  });

  it('returns UNAVAILABLE from the API and changes nothing', async () => {
    const api = new SimulationApi({ repository: new InMemoryRepository(), now: () => '2026-12-14T12:00:00.000Z' });
    await api.ready;
    const before = api.getState();
    const answer = await api.answerLessonCheck('pf-gross-vs-net', 'b');
    expect(answer.ok || answer.error.code).toBe('UNAVAILABLE');
    const submit = await api.submitFirstPaycheck(emptySubmission(), '2026-12-14T11:00:00.000Z');
    expect(submit.ok || submit.error.code).toBe('UNAVAILABLE');
    expect(submit.ok || submit.error.message).toMatch(/check your connection/i);
    expect(api.getState()).toBe(before);
  });
});
