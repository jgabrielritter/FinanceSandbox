/**
 * An in-memory stand-in for the installed app's shell (src-tauri): its files,
 * the keychain slot and the platform. It applies the same file-name rule as
 * src-tauri/src/store.rs, and can delay replies so calls finish out of order,
 * as real IPC calls can.
 */
import type { ShellBridge } from '@/data/shellStores';

export const VALID_FILE_NAME = /^[a-z0-9][a-z0-9-]{0,99}$/;

export class FakeShell implements ShellBridge {
  readonly files = new Map<string, string>();
  keychain: string | null = null;
  os = 'macos';
  /** Set to make the keychain refuse, as when a person denies the macOS keychain prompt. */
  keychainRefuses = false;
  /** Every write and removal, in the order it reached the "disk". */
  readonly log: string[] = [];
  /** Milliseconds each call waits before taking effect; a function lets calls finish out of order. */
  delay: (command: string, name?: string) => number = () => 0;

  async read(name: string): Promise<string | null> {
    await this.wait('read', name);
    return this.files.get(name) ?? null;
  }

  async write(name: string, text: string): Promise<void> {
    await this.wait('write', name);
    this.files.set(name, text);
    this.log.push(`write ${name} ${text}`);
  }

  async remove(name: string): Promise<void> {
    await this.wait('remove', name);
    this.files.delete(name);
    this.log.push(`remove ${name}`);
  }

  async readSession(): Promise<string | null> {
    return this.keychain;
  }

  async writeSession(text: string): Promise<void> {
    if (this.keychainRefuses) throw new Error('User canceled the operation.');
    this.keychain = text;
  }

  async clearSession(): Promise<void> {
    if (this.keychainRefuses) throw new Error('User canceled the operation.');
    this.keychain = null;
  }

  async platform(): Promise<string> {
    return this.os;
  }

  private async wait(command: string, name: string): Promise<void> {
    if (!VALID_FILE_NAME.test(name)) throw new Error('That is not a document name the app uses.');
    const ms = this.delay(command, name);
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
  }
}
