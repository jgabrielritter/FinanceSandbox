import { beforeEach, describe, expect, it } from 'vitest';
import { BACKUP_KEY, STORAGE_KEY } from './repository';
import { LocalStorageRepository } from './localStorageRepository';

describe('LocalStorageRepository', () => {
  beforeEach(() => window.localStorage.clear());

  it('hands back saved text exactly, even when it is not JSON', async () => {
    const repository = new LocalStorageRepository();
    expect(await repository.load()).toBeNull();
    window.localStorage.setItem(STORAGE_KEY, '{"half": ');
    expect(await repository.load()).toBe('{"half": ');
  });

  it('keeps one backup, separate from the saved document', async () => {
    const repository = new LocalStorageRepository();
    window.localStorage.setItem(STORAGE_KEY, 'current');
    await repository.saveBackup({ savedAt: '2026-12-14T10:00:00.000Z', reason: 'upgraded', fromVersion: 1, content: 'old' });
    await repository.saveBackup({ savedAt: '2026-12-15T10:00:00.000Z', reason: 'unreadable', fromVersion: null, content: 'older' });
    expect(await repository.loadBackup()).toEqual({ savedAt: '2026-12-15T10:00:00.000Z', reason: 'unreadable', fromVersion: null, content: 'older' });
    await repository.clear();
    expect(await repository.loadBackup()).not.toBeNull();
    await repository.clearBackup();
    expect(await repository.loadBackup()).toBeNull();
  });

  it('ignores a backup slot it cannot read', async () => {
    window.localStorage.setItem(BACKUP_KEY, 'garbage');
    expect(await new LocalStorageRepository().loadBackup()).toBeNull();
    window.localStorage.setItem(BACKUP_KEY, JSON.stringify({ savedAt: 1 }));
    expect(await new LocalStorageRepository().loadBackup()).toBeNull();
  });
});
