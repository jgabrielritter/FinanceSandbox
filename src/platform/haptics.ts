/**
 * Haptic feedback for a few meaningful moments: a transaction posted, a
 * challenge completed, a refusal. Used sparingly (docs/product/ios-mobile-ux-specification.md).
 *
 * The web view has no haptics on iPhone (WebKit does not implement
 * navigator.vibrate), so the default does nothing. The installed iOS app will
 * provide a native implementation through the shell (Tauri's haptics plugin)
 * once it has been tried on a device; screens already call these hooks.
 */

export interface Haptics {
  /** A financial action was confirmed (a transaction posted, an order placed). */
  success(): void;
  /** Something was refused or needs attention. */
  warning(): void;
}

const none: Haptics = { success: () => {}, warning: () => {} };
let current: Haptics = none;

export function haptics(): Haptics {
  return current;
}

/** Installs a platform's haptics (the shell at start-up, or a test). Pass nothing to go back to none. */
export function setHaptics(next: Haptics = none): void {
  current = next;
}
