import { useEffect, useState } from 'react';

/**
 * Tracks whether the viewport is below Tailwind's `md` breakpoint (`768px`).
 * Defaults to `false` during SSR/prerender so hydration stays clean.
 */
export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  return isMobile;
}
