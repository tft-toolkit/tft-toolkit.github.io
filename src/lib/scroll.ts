import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const positions = new Map<string, number>();
export const hasScrollPosition = (key: string) => positions.has(key);

function restoreAfterResize(y: number) {
  const observer = new ResizeObserver(() => {
    if (window.scrollY !== y) window.scrollTo(0, y);
  });
  const controller = new AbortController();
  const stop = () => {
    observer.disconnect();
    controller.abort();
  };
  observer.observe(document.body);
  for (const type of ['wheel', 'pointerdown', 'keydown', 'resize']) {
    window.addEventListener(type, stop, { passive: true, signal: controller.signal });
  }
  return stop;
}

export function usePageScroll() {
  const { key, pathname } = useLocation();
  const action = useNavigationType();
  const previous = useRef<{ key: string; pathname: string; y: number } | null>(null);

  useLayoutEffect(() => {
    const mode = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => { window.history.scrollRestoration = mode; };
  }, []);

  useLayoutEffect(() => {
    const last = previous.current;
    if (last && last.key !== key && action !== 'REPLACE') {
      positions.set(last.key, last.y);
      if (positions.size > 100) positions.delete(positions.keys().next().value!);
    }

    const target = action === 'POP' ? positions.get(key) : undefined;
    if (target !== undefined || (last && (last.pathname !== pathname || action === 'PUSH'))) {
      window.scrollTo(0, target ?? 0);
    }

    const stop = target ? restoreAfterResize(target) : undefined;
    const entry = { key, pathname, y: window.scrollY };
    previous.current = entry;
    const track = () => { entry.y = window.scrollY; };
    window.addEventListener('scroll', track, { passive: true });
    window.addEventListener('click', track, true);
    window.addEventListener('keydown', track, true);
    return () => {
      stop?.();
      window.removeEventListener('scroll', track);
      window.removeEventListener('click', track, true);
      window.removeEventListener('keydown', track, true);
    };
  }, [key, pathname, action]);
}
