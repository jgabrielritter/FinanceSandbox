/** The shell's commands (src-tauri/src/lib.rs), called through Tauri's IPC. Only loaded inside the installed app. */
import { invoke } from '@tauri-apps/api/core';
import type { ShellBridge } from './shellStores';

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

/** The shell rejects with a plain message; the app's stores expect an Error. */
async function call<T>(send: Invoke, command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await send<T>(command, args);
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

export function tauriBridge(send: Invoke = invoke): ShellBridge {
  return {
    read: (name) => call<string | null>(send, 'store_read', { name }),
    write: (name, text) => call<void>(send, 'store_write', { name, text }),
    remove: (name) => call<void>(send, 'store_remove', { name }),
    readSession: () => call<string | null>(send, 'session_read'),
    writeSession: (text) => call<void>(send, 'session_write', { text }),
    clearSession: () => call<void>(send, 'session_clear'),
    platform: () => call<string>(send, 'device_platform'),
  };
}
