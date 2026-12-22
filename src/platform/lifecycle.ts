/**
 * The app coming back: brought to the foreground, or the network returning.
 *
 * iOS suspends a backgrounded app's timers, so a sync retry scheduled before
 * the learner switched away can be minutes late when they return. Listening
 * here lets the app send queued changes (and fetch the latest document) as
 * soon as it is visible and online again. Changes carry their idempotency key,
 * so sending them again after an interruption never posts them twice.
 */

export interface LifecycleTarget {
  document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
  window: Pick<Window, 'addEventListener' | 'removeEventListener'>;
}

function browserTarget(): LifecycleTarget | null {
  return typeof window === 'undefined' || typeof document === 'undefined' ? null : { document, window };
}

/** Calls `listener` when the app becomes visible again or the network comes back. Returns an unsubscribe. */
export function onResume(listener: () => void, target: LifecycleTarget | null = browserTarget()): () => void {
  if (!target) return () => {};
  const onVisibility = () => {
    if (target.document.visibilityState === 'visible') listener();
  };
  // pageshow covers a web view restored from the back-forward cache.
  target.document.addEventListener('visibilitychange', onVisibility);
  target.window.addEventListener('online', listener);
  target.window.addEventListener('pageshow', listener);
  return () => {
    target.document.removeEventListener('visibilitychange', onVisibility);
    target.window.removeEventListener('online', listener);
    target.window.removeEventListener('pageshow', listener);
  };
}
