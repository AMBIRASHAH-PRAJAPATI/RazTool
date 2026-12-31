import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ToastVariant = 'success' | 'info' | 'warning' | 'error';

export interface ToastOptions {
  id?: string;
  description?: string;
  duration?: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  duration: number; // 0 = persistent (errors)
  actionLabel?: string;
  onAction?: () => void;
  leaving?: boolean;
  createdAt: number;
}

type ToastListener = (item: ToastItem) => void;

const listeners = new Set<ToastListener>();
let toastSeq = 0;

function emitToast(variant: ToastVariant, title: string, opts: ToastOptions = {}) {
  const defaultDuration =
    variant === 'error' ? 0 : variant === 'warning' ? 6000 : opts.onAction ? 5200 : variant === 'info' ? 4000 : 3500;
  const item: ToastItem = {
    id: opts.id ?? `toast-${++toastSeq}`,
    variant,
    title,
    description: opts.description,
    duration: opts.duration ?? defaultDuration,
    actionLabel: opts.actionLabel,
    onAction: opts.onAction,
    createdAt: Date.now(),
  };
  listeners.forEach((fn) => fn(item));
  return item.id;
}

/**
 * Imperative toast API usable from any component or helper.
 * Errors persist until dismissed; actions (e.g., Undo) pause on hover/focus.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const toast = {
  success: (title: string, opts?: ToastOptions) => emitToast('success', title, opts),
  info: (title: string, opts?: ToastOptions) => emitToast('info', title, opts),
  warning: (title: string, opts?: ToastOptions) => emitToast('warning', title, opts),
  error: (title: string, opts?: ToastOptions) => emitToast('error', title, opts),
};

const VARIANT_META: Record<
  ToastVariant,
  { icon: React.ComponentType<{ className?: string }>; iconCls: string; barCls: string }
> = {
  success: { icon: CheckCircle2, iconCls: 'text-success-ink', barCls: 'bg-success' },
  info: { icon: Info, iconCls: 'text-info-ink', barCls: 'bg-info' },
  warning: { icon: AlertTriangle, iconCls: 'text-warning-ink', barCls: 'bg-warning' },
  error: { icon: AlertCircle, iconCls: 'text-destructive-ink', barCls: 'bg-destructive' },
};

const MAX_VISIBLE = 3;

const ToastCard: React.FC<{
  item: ToastItem;
  indexFromFront: number;
  expanded: boolean;
  onDismiss: (id: string) => void;
}> = ({ item, indexFromFront, expanded, onDismiss }) => {
  const [paused, setPaused] = useState(false);
  const [dragX, setDragX] = useState(0);
  const pointerStartXRef = useRef<number | null>(null);
  const remainingRef = useRef(item.duration);
  const startedAtRef = useRef<number>(Date.now());
  const timerRef = useRef<number | null>(null);

  const meta = VARIANT_META[item.variant];
  const Icon = meta.icon;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (item.duration <= 0 || item.leaving) return;
    if (paused) {
      clearTimer();
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
      return;
    }
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => onDismiss(item.id), remainingRef.current);
    return clearTimer;
  }, [paused, item.duration, item.id, item.leaving, onDismiss, clearTimer]);

  const offsetStyle: React.CSSProperties =
    !expanded && indexFromFront > 0
      ? {
          transform: `translate3d(${dragX}px, ${-indexFromFront * 6}px, 0) scale(${1 - indexFromFront * 0.035})`,
          opacity: Math.max(0.75, 1 - indexFromFront * 0.14),
        }
      : dragX !== 0
        ? { transform: `translate3d(${dragX}px, 0, 0)` }
        : {};

  return (
    <div
      role={item.variant === 'error' ? 'alert' : 'status'}
      aria-live={item.variant === 'error' ? 'assertive' : 'polite'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onPointerDown={(e) => {
        if (e.pointerType !== 'touch') return;
        pointerStartXRef.current = e.clientX;
      }}
      onPointerMove={(e) => {
        if (pointerStartXRef.current === null) return;
        const dx = e.clientX - pointerStartXRef.current;
        if (dx > 0) setDragX(dx);
      }}
      onPointerUp={() => {
        if (pointerStartXRef.current === null) return;
        pointerStartXRef.current = null;
        if (dragX > 90) {
          onDismiss(item.id);
        } else {
          setDragX(0);
        }
      }}
      style={{ ...offsetStyle, touchAction: 'pan-y' }}
      className={cn(
        'pointer-events-auto relative w-full rounded-[10px] border border-border bg-surface-elevated text-popover-foreground shadow-[var(--shadow-floating)] overflow-hidden transition-[transform,opacity] duration-200 ease-[var(--ease-out)]',
        item.leaving ? 'animate-rb-toast-out' : 'animate-rb-toast-in'
      )}
    >
      <div className="flex items-start gap-2.5 pl-3.5 pr-1.5 py-2.5">
        <span className={cn('mt-2 shrink-0', meta.iconCls)}>
          <Icon className="w-4 h-4" />
        </span>

        <div className="min-w-0 flex-1 py-1">
          <p className="text-sm font-semibold leading-snug text-foreground">{item.title}</p>
          {item.description && (
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{item.description}</p>
          )}
          {item.actionLabel && item.onAction && (
            <button
              type="button"
              onClick={() => {
                item.onAction?.();
                onDismiss(item.id);
              }}
              className="mt-1.5 inline-flex items-center min-h-[32px] text-xs font-semibold text-primary-ink hover:underline underline-offset-2"
            >
              {item.actionLabel}
            </button>
          )}
        </div>

        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={() => onDismiss(item.id)}
          className="w-10 h-10 shrink-0 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {item.duration > 0 && !item.leaving && (
        <div className="h-[2px] w-full bg-border-subtle overflow-hidden" aria-hidden="true">
          <div
            className={cn('h-full w-full origin-left', meta.barCls)}
            style={{
              animationName: 'rb-toast-meter',
              animationDuration: `${item.duration}ms`,
              animationTimingFunction: 'linear',
              animationFillMode: 'forwards',
              animationPlayState: paused ? 'paused' : 'running',
            }}
          />
        </div>
      )}
    </div>
  );
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);
  const [expanded, setExpanded] = useState(false);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    window.setTimeout(() => {
      setItems((prev) => prev.filter((t) => t.id !== id));
    }, 180);
  }, []);

  useEffect(() => {
    const onToast: ToastListener = (incoming) => {
      setItems((prev) => {
        const deduped = prev.filter((t) => t.id !== incoming.id);
        return [incoming, ...deduped].slice(0, MAX_VISIBLE + 1);
      });
    };
    listeners.add(onToast);
    return () => {
      listeners.delete(onToast);
    };
  }, []);

  const visible = items.slice(0, MAX_VISIBLE);

  return (
    <>
      {children}
      <div
        aria-label="Notifications"
        onMouseEnter={() => setExpanded(true)}
        onMouseLeave={() => setExpanded(false)}
        className="pointer-events-none fixed z-[var(--z-toast)] inset-x-3 bottom-[max(0.875rem,env(safe-area-inset-bottom))] sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[360px] flex flex-col-reverse gap-2"
      >
        {visible.map((item, idx) => (
          <ToastCard
            key={`${item.id}-${item.createdAt}`}
            item={item}
            indexFromFront={idx}
            expanded={expanded}
            onDismiss={dismiss}
          />
        ))}
      </div>
    </>
  );
};
