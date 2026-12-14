import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Tracks a container's width so charts draw at 1:1 pixel scale: text and
 * mark sizes stay constant instead of scaling with a fixed viewBox.
 */
export function useMeasuredWidth<T extends HTMLElement>(fallback = 560, min = 260) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width;
      if (next) setWidth(Math.max(min, Math.round(next)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [min]);
  return [ref, width] as const;
}
