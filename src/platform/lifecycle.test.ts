import { describe, expect, it, vi } from 'vitest';
import { onResume, type LifecycleTarget } from './lifecycle';

function fakeTarget() {
  const doc = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState };
  doc.visibilityState = 'visible';
  const win = new EventTarget();
  return { target: { document: doc, window: win } as unknown as LifecycleTarget, doc, win };
}

describe('onResume', () => {
  it('fires when the app comes back to the foreground, not when it goes to the background', () => {
    const { target, doc } = fakeTarget();
    const listener = vi.fn();
    onResume(listener, target);
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(listener).not.toHaveBeenCalled();
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('fires when the network returns and when the page is restored from the back-forward cache', () => {
    const { target, win } = fakeTarget();
    const listener = vi.fn();
    onResume(listener, target);
    win.dispatchEvent(new Event('online'));
    win.dispatchEvent(new Event('pageshow'));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('stops listening when unsubscribed', () => {
    const { target, doc, win } = fakeTarget();
    const listener = vi.fn();
    onResume(listener, target)();
    doc.dispatchEvent(new Event('visibilitychange'));
    win.dispatchEvent(new Event('online'));
    expect(listener).not.toHaveBeenCalled();
  });

  it('does nothing where there is no window (the server)', () => {
    expect(() => onResume(() => {}, null)()).not.toThrow();
  });
});
