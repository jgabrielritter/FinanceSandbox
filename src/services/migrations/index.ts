/**
 * Versioned upgrades for saved simulation data.
 *
 * Every saved document carries `schemaVersion`. When the app changes the shape
 * of `AppState` it bumps SCHEMA_VERSION and adds one step here that turns a
 * document of the previous version into the new one. On load the runner
 * applies the steps in order, so data saved by any earlier release reaches the
 * current version one step at a time.
 *
 * Rules for writing a step:
 * - It is pure: the same document and context give the same result.
 * - It never changes financial history. It may add postings only through the
 *   transaction processor (with idempotency keys), never edit or remove them.
 * - It returns a failure instead of guessing when the document is not what
 *   the step expects; the loader then keeps the saved data untouched.
 * - Old steps are never edited after release; fix forward with a new step.
 */
import { fail, ok, type Result } from '@/domain/core/result';
import { SCHEMA_VERSION } from '../appState';
import { v1ToV2 } from './v1ToV2';
import { v2ToV3 } from './v2ToV3';

/** A saved document as read from storage, before it is known to be valid. */
export type PersistedDocument = Record<string, unknown> & { schemaVersion: number };

export interface MigrationContext {
  /** Wall-clock time of the upgrade, recorded on anything the step posts. */
  now: string;
}

export interface MigrationStep {
  from: number;
  to: number;
  /** Plain-language summary shown in the audit log and docs. */
  description: string;
  /**
   * Upgrades one version. Returns notes describing what changed (empty when
   * nothing beyond the version number did). Fails with code UNREADABLE when
   * the document is not a Finance Sandbox save of version `from` at all.
   */
  migrate(doc: PersistedDocument, context: MigrationContext): Result<{ doc: PersistedDocument; notes: string[] }>;
}

/** Every upgrade step, oldest first. The chain must cover 1 → SCHEMA_VERSION without gaps. */
export const MIGRATIONS: readonly MigrationStep[] = [v1ToV2, v2ToV3];

export type MigrationOutcome =
  /** Already at the current version; nothing was changed. */
  | { kind: 'current'; doc: PersistedDocument }
  /** Upgraded from `from` to the current version by the listed steps. */
  | { kind: 'migrated'; doc: PersistedDocument; from: number; steps: Array<{ from: number; to: number; description: string; notes: string[] }> }
  /** Saved by a newer release of the app. It must not be overwritten. */
  | { kind: 'newer'; version: number }
  /** Not a Finance Sandbox document (or not one any step recognises). */
  | { kind: 'unrecognized' }
  /** A step failed on a document that looked valid. It must not be overwritten. */
  | { kind: 'failed'; from: number; at: number; message: string };

export function isPersistedDocument(value: unknown): value is PersistedDocument {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const version = (value as { schemaVersion?: unknown }).schemaVersion;
  return typeof version === 'number' && Number.isSafeInteger(version) && version >= 1;
}

/** Brings a saved document up to `target`. Never throws. */
export function migrate(
  raw: unknown,
  context: MigrationContext,
  steps: readonly MigrationStep[] = MIGRATIONS,
  target: number = SCHEMA_VERSION,
): MigrationOutcome {
  if (!isPersistedDocument(raw)) return { kind: 'unrecognized' };
  const from = raw.schemaVersion;
  if (from > target) return { kind: 'newer', version: from };
  if (from === target) return { kind: 'current', doc: raw };

  let doc = raw;
  const applied: Array<{ from: number; to: number; description: string; notes: string[] }> = [];
  while (doc.schemaVersion < target) {
    const at = doc.schemaVersion;
    const step = steps.find((s) => s.from === at);
    if (!step) return { kind: 'failed', from, at, message: `No upgrade is available for version ${at} data` };
    let result: ReturnType<MigrationStep['migrate']>;
    try {
      result = step.migrate(doc, context);
    } catch (error) {
      return { kind: 'failed', from, at, message: error instanceof Error ? error.message : 'The upgrade stopped unexpectedly' };
    }
    if (!result.ok) {
      if (result.error.code === 'UNREADABLE') return { kind: 'unrecognized' };
      return { kind: 'failed', from, at, message: result.error.message };
    }
    if (result.value.doc.schemaVersion !== step.to || step.to <= at) {
      return { kind: 'failed', from, at, message: `The version ${at} upgrade did not produce version ${step.to} data` };
    }
    applied.push({ from: at, to: step.to, description: step.description, notes: result.value.notes });
    doc = result.value.doc;
  }
  return { kind: 'migrated', doc, from, steps: applied };
}

/** Checks that `steps` upgrade every version from 1 to `target` exactly once, in order. */
export function checkMigrationChain(steps: readonly MigrationStep[] = MIGRATIONS, target: number = SCHEMA_VERSION): Result<true> {
  for (let version = 1; version < target; version += 1) {
    const matching = steps.filter((s) => s.from === version);
    if (matching.length !== 1) return fail('INVALID_STATE', `Expected one upgrade from version ${version}, found ${matching.length}`);
    if (matching[0]!.to !== version + 1) return fail('INVALID_STATE', `The upgrade from version ${version} must produce version ${version + 1}`);
  }
  if (steps.some((s) => s.from >= target)) return fail('INVALID_STATE', `An upgrade starts at or beyond version ${target}`);
  return ok(true);
}
