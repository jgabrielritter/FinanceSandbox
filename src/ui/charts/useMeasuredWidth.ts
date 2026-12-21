import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Tracks a container's width so charts draw at 1:1 pixel scale: text and
 * mark sizes stay constant instead of scaling with a fixed viewBox.
 *
 * The width is read once before the first paint, so the chart never shows at
 * the fallback width (WebKit can deliver the first ResizeObserver report after
 * the page has been laid out and shown). Give the container
 * `CHART_CONTAINER_CLASS`, so the drawn chart cannot widen the container it is
 * measured from.
 */
export const CHART_CONTAINER_CLASS = '[contain:inline-size]';

export function useMeasuredWidth<T extends HTMLElement>(fallback = 560, min = 260) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const initial = el.getBoundingClientRect().width;
    if (initial) setWidth(Math.max(min, Math.round(initial)));
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width;
      if (next) setWidth(Math.max(min, Math.round(next)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [min]);
  return [ref, width] as const;
}
