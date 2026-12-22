import { describe, expect, it } from 'vitest';
import { deviceFamily, isTouchApple, markPlatform } from './device';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IPAD_OLD = 'Mozilla/5.0 (iPad; CPU OS 16_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0';

describe('deviceFamily', () => {
  it('tells iPhone, iPad, Mac and Windows apart', () => {
    expect(deviceFamily({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe('iphone');
    expect(deviceFamily({ userAgent: IPAD_OLD, maxTouchPoints: 5 })).toBe('ipad');
    expect(deviceFamily({ userAgent: MAC, maxTouchPoints: 0 })).toBe('mac');
    expect(deviceFamily({ userAgent: WINDOWS, maxTouchPoints: 0 })).toBe('windows');
    expect(deviceFamily({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', maxTouchPoints: 0 })).toBe('other');
  });

  it('treats a "Macintosh" with touch points as an iPad, as iPadOS reports itself', () => {
    expect(deviceFamily({ userAgent: MAC, maxTouchPoints: 5 })).toBe('ipad');
    expect(isTouchApple('ipad')).toBe(true);
    expect(isTouchApple('mac')).toBe(false);
  });
});

describe('markPlatform', () => {
  it('marks iPhone and iPad as ios, so Dynamic Type applies, and records the device', () => {
    const root = document.createElement('html');
    markPlatform(root, 'iphone');
    expect(root.dataset).toMatchObject({ platform: 'ios', device: 'iphone' });
    markPlatform(root, 'windows');
    expect(root.dataset).toMatchObject({ platform: 'windows', device: 'windows' });
  });
});
