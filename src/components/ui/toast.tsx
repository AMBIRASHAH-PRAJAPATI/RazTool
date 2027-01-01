import React, { useEffect, useState } from 'react';
import { Toaster as SonnerToaster, toast as sonnerToast } from 'sonner';

export type ToastVariant = 'success' | 'info' | 'warning' | 'error';

export interface ToastOptions {
  id?: string;
  description?: string;
  duration?: number;
  actionLabel?: string;
  onAction?: () => void;
}

function show(variant: ToastVariant, title: string, opts: ToastOptions = {}) {
  const defaultDuration =
    variant === 'error'
      ? Number.POSITIVE_INFINITY
      : variant === 'warning'
        ? 6000
        : opts.onAction
          ? 5200
          : variant === 'info'
            ? 4000
            : 3500;

  return sonnerToast[variant](title, {
    id: opts.id,
    description: opts.description,
    duration: opts.duration ?? defaultDuration,
    action:
      opts.actionLabel && opts.onAction
        ? { label: opts.actionLabel, onClick: opts.onAction }
        : undefined,
  });
}

/**
 * Imperative toast API backed by Sonner (`2.0.8`).
 * Errors persist until dismissed; actions (e.g., Undo) pause on hover/focus.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const toast = {
  success: (title: string, opts?: ToastOptions) => show('success', title, opts),
  info: (title: string, opts?: ToastOptions) => show('info', title, opts),
  warning: (title: string, opts?: ToastOptions) => show('warning', title, opts),
  error: (title: string, opts?: ToastOptions) => show('error', title, opts),
  dismiss: (id?: string | number) => sonnerToast.dismiss(id),
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const syncTheme = () => {
      setTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light');
    };
    const mq = window.matchMedia('(max-width: 639px)');
    const syncMobile = () => setIsMobile(mq.matches);

    syncTheme();
    syncMobile();

    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    mq.addEventListener('change', syncMobile);

    return () => {
      observer.disconnect();
      mq.removeEventListener('change', syncMobile);
    };
  }, []);

  return (
    <>
      {children}
      <SonnerToaster
        theme={theme}
        position={isMobile ? 'bottom-center' : 'bottom-right'}
        visibleToasts={3}
        closeButton
        richColors={false}
        gap={8}
        offset={isMobile ? 'max(14px, env(safe-area-inset-bottom))' : 20}
        style={{ zIndex: 'var(--z-toast)' } as React.CSSProperties}
        toastOptions={{
          classNames: {
            toast:
              '!rounded-[10px] !border !border-border-control/40 !bg-surface-elevated !text-popover-foreground !shadow-[var(--shadow-floating)] !font-sans !pr-9',
            title: '!text-sm !font-semibold !text-foreground',
            description: '!text-xs !text-muted-foreground',
            actionButton:
              '!bg-primary !text-primary-foreground !text-xs !font-semibold !rounded-md !min-h-[32px] !px-3',
            cancelButton:
              '!bg-secondary !text-foreground !text-xs !font-medium !rounded-md !min-h-[32px] !px-3',
            closeButton:
              '!left-auto !right-2 !top-2 !transform-none !border-transparent !bg-transparent !text-muted-foreground hover:!text-foreground hover:!bg-secondary',
            success: '[&_[data-icon]]:!text-success-ink',
            info: '[&_[data-icon]]:!text-info-ink',
            warning: '[&_[data-icon]]:!text-warning-ink',
            error: '[&_[data-icon]]:!text-destructive-ink',
          },
        }}
      />
    </>
  );
};
