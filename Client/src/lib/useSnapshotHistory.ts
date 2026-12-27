import { useCallback, useRef, useState } from 'react';

function sameSnapshot<T>(a: T, b: T): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Shared Undo stack + pointer/key gesture capture helper for image editor tools.
 * Captures one clean pre-gesture snapshot on slider or color-picker drags instead of flooding history.
 */
export function useSnapshotHistory<T>(
  getSnapshot: () => T,
  applySnapshot: (snap: T) => void,
  maxSteps = 30
) {
  const [stack, setStack] = useState<T[]>([]);
  const gestureOriginRef = useRef<T | null>(null);
  const gestureCommittedRef = useRef(false);
  const getSnapshotRef = useRef(getSnapshot);
  const applySnapshotRef = useRef(applySnapshot);
  getSnapshotRef.current = getSnapshot;
  applySnapshotRef.current = applySnapshot;

  const pushSnapshot = useCallback(
    (snap?: T) => {
      const target = snap ?? getSnapshotRef.current();
      setStack((prev) => {
        if (prev.length > 0 && sameSnapshot(prev[prev.length - 1], target)) return prev;
        return [...prev.slice(-(maxSteps - 1)), target];
      });
    },
    [maxSteps]
  );

  const undo = useCallback(() => {
    setStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      applySnapshotRef.current(last);
      return prev.slice(0, -1);
    });
  }, []);

  const clearHistory = useCallback(() => {
    setStack([]);
    gestureOriginRef.current = null;
    gestureCommittedRef.current = false;
  }, []);

  const beginGesture = useCallback(() => {
    gestureOriginRef.current = getSnapshotRef.current();
    gestureCommittedRef.current = false;
  }, []);

  const commitGestureOnce = useCallback(() => {
    if (gestureOriginRef.current !== null && !gestureCommittedRef.current) {
      pushSnapshot(gestureOriginRef.current);
      gestureCommittedRef.current = true;
    }
  }, [pushSnapshot]);

  const endGesture = useCallback(() => {
    gestureOriginRef.current = null;
    gestureCommittedRef.current = false;
  }, []);

  return {
    canUndo: stack.length > 0,
    undo,
    pushSnapshot,
    clearHistory,
    beginGesture,
    commitGestureOnce,
    endGesture,
  };
}
