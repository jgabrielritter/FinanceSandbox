import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMeasuredWidth } from './useMeasuredWidth';

function Probe() {
  const [ref, width] = useMeasuredWidth<HTMLDivElement>();
  return <div ref={ref} data-testid="box">{width}</div>;
}

describe('useMeasuredWidth', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses the container width from the first paint, before any ResizeObserver report', () => {
    // A ResizeObserver that never reports, as when WebKit delivers it late.
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 353 } as DOMRect);
    render(<Probe />);
    expect(screen.getByTestId('box').textContent).toBe('353');
    spy.mockRestore();
  });

  it('keeps the minimum width for very narrow containers', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 120 } as DOMRect);
    render(<Probe />);
    expect(screen.getByTestId('box').textContent).toBe('260');
    spy.mockRestore();
  });
});
