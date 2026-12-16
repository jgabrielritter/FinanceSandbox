/**
 * Shared settings for property-based tests (fast-check).
 *
 * Each run uses a new random seed so coverage grows over time. When a property
 * fails, fast-check shrinks the input to a minimal counterexample and prints
 * the seed and path; replay it exactly with
 *   FC_SEED=<seed> FC_PATH=<path> npx vitest run <file>
 * FC_RUNS raises the number of generated cases (e.g. FC_RUNS=2000 for a soak).
 */
import type { Parameters } from 'fast-check';

// Read without Node typings: the app's tsconfig has none, and tests run under Node.
const env: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const seed = env.FC_SEED ? Number(env.FC_SEED) : undefined;
const path = env.FC_PATH || undefined;
const runsOverride = env.FC_RUNS ? Number(env.FC_RUNS) : undefined;

/** Per-test timeout for property tests: generous by default, unlimited in practice for FC_RUNS soaks. */
export const PROPERTY_TIMEOUT = runsOverride ? 3_600_000 : 60_000;

/** Parameters for `fc.assert`: `runs` cases unless FC_RUNS overrides it, replaying FC_SEED/FC_PATH when given. */
export function propertyParams<T>(runs: number): Parameters<T> {
  return {
    numRuns: runsOverride ?? runs,
    ...(seed !== undefined && Number.isFinite(seed) ? { seed } : {}),
    ...(path ? { path, endOnFailure: true } : {}),
  };
}

/** Freezes a value and everything reachable from it, so any later mutation throws in strict mode. */
export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  return value;
}
