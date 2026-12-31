import { useEffect, useState } from 'react';
import { useNavigation } from 'react-router';

/**
 * Hairline 2px top progress bar shown ONLY when route navigation takes > 150ms.
 * Prevents flicker on instant/cached transitions while giving crisp feedback on lazy chunks.
 */
export function RouteProgressBar() {
  const navigation = useNavigation();
  const isLoading = navigation.state === 'loading' || navigation.state === 'submitting';
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (!isLoading) {
      if (!visible) return;
      setProgress(100);
      const hideTimer = window.setTimeout(() => {
        setVisible(false);
        setProgress(0);
      }, 220);
      return () => window.clearTimeout(hideTimer);
    }

    const delayTimer = window.setTimeout(() => {
      setVisible(true);
      setProgress(24);
    }, 150);

    const trickleTimer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 88) return prev;
        return Math.min(88, prev + (90 - prev) * 0.14);
      });
    }, 240);

    return () => {
      window.clearTimeout(delayTimer);
      window.clearInterval(trickleTimer);
    };
  }, [isLoading, visible]);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 inset-x-0 h-[2px] z-[var(--z-route-bar)] pointer-events-none"
    >
      <div
        className="h-full bg-primary origin-left transition-transform duration-200 ease-[var(--ease-out)]"
        style={{ transform: `scaleX(${progress / 100})` }}
      />
    </div>
  );
}
