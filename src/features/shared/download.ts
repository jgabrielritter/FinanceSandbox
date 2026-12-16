/**
 * Saving a file the learner asked for (an export or a backup). Nothing leaves
 * the device unless the learner picks a destination in the share sheet.
 *
 * - Desktop (macOS, Windows) and browsers: the web view's download, as before.
 *   The object URL is kept for a while after the click, because WebKit can
 *   cancel a download whose URL is revoked straight away.
 * - iPhone and iPad: a download from the app's web view lands inside the app's
 *   own container, where the learner cannot reach it (KNOWN-ISSUES #32). When
 *   the web view can share files (Web Share API with files), the system share
 *   sheet opens instead, so the learner can save to Files or send it on. If it
 *   cannot, the download runs as before.
 *
 * Not yet verified on an iPhone or iPad: whether WKWebView exposes file sharing
 * depends on the iOS version. A native share-sheet command in the shell is the
 * fallback if it does not (docs/release/application-identity-and-signing.md, iOS).
 */

export type SaveOutcome = 'downloaded' | 'shared' | 'cancelled';

export interface SaveEnvironment {
  /** True on iPhone and iPad (including iPadOS, which reports itself as a Mac with touch). */
  touchApple: boolean;
  canShare?: (data: ShareData) => boolean;
  share?: (data: ShareData) => Promise<void>;
  download: (blob: Blob, fileName: string) => void;
}

/** Keeps the object URL long enough for slow web views to start reading it. */
const REVOKE_AFTER_MS = 30_000;

export function browserEnvironment(): SaveEnvironment {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  const ua = nav?.userAgent ?? '';
  const touchApple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav?.maxTouchPoints ?? 0) > 1);
  return {
    touchApple,
    ...(nav && typeof nav.canShare === 'function' ? { canShare: (data: ShareData) => nav.canShare(data) } : {}),
    ...(nav && typeof nav.share === 'function' ? { share: (data: ShareData) => nav.share(data) } : {}),
    download: (blob, fileName) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
    },
  };
}

export async function saveTextFile(text: string, fileName: string, type = 'application/json', env: SaveEnvironment = browserEnvironment()): Promise<SaveOutcome> {
  const blob = new Blob([text], { type });
  if (env.touchApple && env.share && env.canShare && typeof File === 'function') {
    const file = new File([blob], fileName, { type });
    const data: ShareData = { files: [file], title: fileName };
    let shareable = false;
    try {
      shareable = env.canShare(data);
    } catch {
      shareable = false;
    }
    if (shareable) {
      try {
        await env.share(data);
        return 'shared';
      } catch (error) {
        // The learner closed the sheet: their choice, not a failure.
        if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
        // Anything else (e.g. NotAllowedError): fall through to the download.
      }
    }
  }
  env.download(blob, fileName);
  return 'downloaded';
}
