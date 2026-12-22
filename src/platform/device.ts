/**
 * What kind of device the front end is running on, for layout and platform
 * conventions only. The financial engine never sees this: the same rules run
 * on every device (docs/architecture/ios-platform-architecture.md).
 */

export type DeviceFamily = 'iphone' | 'ipad' | 'mac' | 'windows' | 'other';

export interface DeviceSignals {
  userAgent: string;
  maxTouchPoints: number;
}

export function currentSignals(): DeviceSignals {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  return { userAgent: nav?.userAgent ?? '', maxTouchPoints: nav?.maxTouchPoints ?? 0 };
}

/** iPadOS reports itself as a Mac; a Mac with touch points is an iPad. */
export function deviceFamily({ userAgent, maxTouchPoints }: DeviceSignals = currentSignals()): DeviceFamily {
  if (/iPhone|iPod/.test(userAgent)) return 'iphone';
  if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ipad';
  if (/Macintosh/.test(userAgent)) return 'mac';
  if (/Windows/.test(userAgent)) return 'windows';
  return 'other';
}

/** iPhone and iPad: touch-first Apple devices, where iOS conventions (Dynamic Type, share sheet) apply. */
export function isTouchApple(family: DeviceFamily = deviceFamily()): boolean {
  return family === 'iphone' || family === 'ipad';
}

/**
 * Marks the document root so CSS can follow the platform: `data-platform="ios"`
 * turns on Dynamic Type (index.css). Called once at start-up.
 */
export function markPlatform(root: HTMLElement = document.documentElement, family: DeviceFamily = deviceFamily()): void {
  root.dataset.platform = isTouchApple(family) ? 'ios' : family;
  root.dataset.device = family;
}
