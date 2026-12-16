/**
 * Applying commands from a device, including ones it queued while offline.
 *
 * The device keeps an outbox of commands, each with its own UUID, and sends
 * them in the order they happened. The server runs them in that order, under
 * the learner's row lock, and answers with each result and the document as
 * it now stands. Every result is kept in the `commands` table: a retry (the
 * reply was lost) gets the first answer again without running anything, and
 * reusing an id for a different command is refused. The server's document is
 * the authority; the device replaces its copy with the one it gets back.
 */
import type { Result } from '@/domain/core/result';
import { SCHEMA_VERSION } from '@/services/appState';
import { isCommandName, runCommand, type CommandName } from '@/services/sync/commands';
import { MAX_COMMANDS_PER_SYNC, type CommandError, type CommandOutcome, type SyncResponse } from '@/services/sync/contract';
import type { Db } from './db';
import { ARGUMENT_CHECKS } from './commands';
import { track, withLearner, type Engine } from './learner';
import { anything, array, integer, InvalidInput, object, sameJson, text, timestamp, uuid } from './validate';

export const SYNC_REQUEST = object(
  {
    commands: array(
      object({ id: uuid, name: text({ min: 1, max: 60 }), args: anything }, { clientRecordedAt: timestamp }),
      { max: MAX_COMMANDS_PER_SYNC },
    ),
  },
  { knownVersion: integer({ min: 1 }) },
);

type StoredResult = { ok: true; value: unknown } | { ok: false; error: CommandError };

export async function sync(
  sql: Db,
  principal: { userId: string; sessionId: string },
  request: ReturnType<typeof SYNC_REQUEST>,
  now: () => string,
): Promise<SyncResponse> {
  return withLearner(sql, principal.userId, now, async (engine, tx) => {
    const results: CommandOutcome[] = [];
    for (const cmd of request.commands) {
      const args = cmd.args ?? {};
      const [logged] = await tx<{ name: string; args: unknown; result: StoredResult; version_after: number }[]>`
        select name, args, result, version_after from commands
        where user_id = ${principal.userId} and command_id = ${cmd.id}`;
      if (logged) {
        results.push(logged.name === cmd.name && sameJson(logged.args, args)
          ? { id: cmd.id, ...logged.result, replayed: true, version: logged.version_after }
          : { id: cmd.id, ok: false, error: { code: 'IDEMPOTENCY_CONFLICT', message: 'This command id was already used for a different command.' }, replayed: false, version: engine.version });
        continue;
      }

      if (!isCommandName(cmd.name)) {
        // Not logged: a newer app may send commands this server does not know yet, and can retry after an upgrade.
        results.push({ id: cmd.id, ok: false, error: { code: 'UNKNOWN_COMMAND', message: `This server does not know the command "${cmd.name}".` }, replayed: false, version: engine.version });
        continue;
      }

      const result = await execute(engine, cmd.name, cmd.id, args);
      await tx`
        insert into commands (user_id, command_id, session_id, name, args, client_recorded_at, ok, result, version_after)
        values (${principal.userId}, ${cmd.id}, ${principal.sessionId}, ${cmd.name}, ${JSON.stringify(args)}::text::jsonb,
                ${cmd.clientRecordedAt ?? null}, ${result.ok}, ${JSON.stringify(result)}::text::jsonb, ${engine.version})`;
      results.push({ id: cmd.id, ...result, replayed: false, version: engine.version });
    }
    const status = engine.api.getStatus();
    const response: SyncResponse = { results, version: engine.version, schemaVersion: SCHEMA_VERSION, status, backup: engine.api.getBackupInfo() };
    if (status.kind === 'ready' && request.knownVersion !== engine.version) response.state = engine.api.getState();
    return response;
  });
}

async function execute(engine: Engine, name: CommandName, commandId: string, rawArgs: unknown): Promise<StoredResult> {
  let args: unknown;
  try {
    args = (ARGUMENT_CHECKS[name] as (value: unknown, path: string) => unknown)(rawArgs, 'args');
  } catch (error) {
    if (error instanceof InvalidInput) return { ok: false, error: { code: 'VALIDATION', message: error.message, field: error.path } };
    throw error;
  }
  const { value } = await track(engine, () => runCommand(engine.api, name, args, commandId).catch((error: unknown): Result<never> => {
    // The engine changes nothing when a command throws; report it like any refused command.
    console.error('[sync] command threw', error);
    return { ok: false, error: { code: 'VALIDATION', message: 'The command could not be applied.' } };
  }));
  return value.ok ? { ok: true, value: value.value ?? null } : { ok: false, error: value.error };
}
