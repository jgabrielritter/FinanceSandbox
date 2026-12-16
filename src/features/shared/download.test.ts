import { describe, expect, it, vi } from 'vitest';
import { saveTextFile, type SaveEnvironment } from './download';

function env(overrides: Partial<SaveEnvironment> = {}): SaveEnvironment & { download: ReturnType<typeof vi.fn> } {
  return { touchApple: false, download: vi.fn(), ...overrides } as SaveEnvironment & { download: ReturnType<typeof vi.fn> };
}

describe('saveTextFile', () => {
  it('downloads on desktop and in browsers, even where sharing exists', async () => {
    const share = vi.fn();
    const e = env({ canShare: () => true, share });
    expect(await saveTextFile('{"a":1}', 'export.json', 'application/json', e)).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
    const [blob, name] = e.download.mock.calls[0]!;
    expect(name).toBe('export.json');
    expect(await (blob as Blob).text()).toBe('{"a":1}');
  });

  it('opens the share sheet with the file on iPhone and iPad when the web view can share files', async () => {
    const share = vi.fn(async (_data: ShareData) => {});
    const e = env({ touchApple: true, canShare: (d) => Boolean(d.files?.length), share });
    expect(await saveTextFile('text', 'backup.txt', 'text/plain', e)).toBe('shared');
    const data = share.mock.calls[0]![0];
    expect(data.files?.[0]?.name).toBe('backup.txt');
    expect(await data.files![0]!.text()).toBe('text');
    expect(e.download).not.toHaveBeenCalled();
  });

  it('treats closing the share sheet as a cancel, not a failure', async () => {
    const e = env({ touchApple: true, canShare: () => true, share: async () => { throw new DOMException('closed', 'AbortError'); } });
    expect(await saveTextFile('x', 'f.json', 'application/json', e)).toBe('cancelled');
    expect(e.download).not.toHaveBeenCalled();
  });

  it('falls back to the download when files cannot be shared or sharing fails', async () => {
    const cannot = env({ touchApple: true, canShare: () => false, share: vi.fn() });
    expect(await saveTextFile('x', 'f.json', 'application/json', cannot)).toBe('downloaded');
    const refused = env({ touchApple: true, canShare: () => true, share: async () => { throw new DOMException('no', 'NotAllowedError'); } });
    expect(await saveTextFile('x', 'f.json', 'application/json', refused)).toBe('downloaded');
    const noApi = env({ touchApple: true });
    expect(await saveTextFile('x', 'f.json', 'application/json', noApi)).toBe('downloaded');
    for (const e of [cannot, refused, noApi]) expect(e.download).toHaveBeenCalledOnce();
  });
});
