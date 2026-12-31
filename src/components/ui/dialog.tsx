import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';

export interface AppDialogProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  children: React.ReactNode;
  /** Center vertically (default) or anchor near top like a command palette. */
  placement?: 'center' | 'top';
  maxWidthClassName?: string;
  /** Disable clicking scrim to close (e.g., destructive confirmation). */
  disableScrimClose?: boolean;
  className?: string;
}

/**
 * Shared accessible modal portal with:
 * - smooth enter/exit transitions (respecting prefers-reduced-motion)
 * - Escape handling
 * - Tab focus trap + focus restoration on close
 * - body scroll lock while open
 */
export const AppDialog: React.FC<AppDialogProps> = ({
  open,
  onClose,
  ariaLabel,
  children,
  placement = 'center',
  maxWidthClassName = 'max-w-lg',
  disableScrimClose = false,
  className,
}) => {
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      return;
    }
    if (!rendered) return;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  useEffect(() => {
    if (!open) return;
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusables = panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      returnFocusRef.current?.focus?.();
    };
  }, [open, onClose]);

  if (!rendered || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={() => {
        if (!disableScrimClose && !closing) onClose();
      }}
      className={cn(
        'fixed inset-0 z-[var(--z-modal)] flex justify-center px-3 sm:px-4 backdrop-blur-[5px]',
        placement === 'top' ? 'items-start pt-10 sm:pt-[11vh]' : 'items-center py-4',
        closing ? 'animate-rb-fade-out' : 'animate-rb-fade-in'
      )}
      style={{ backgroundColor: 'var(--scrim)' }}
    >
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'w-full bg-surface-elevated text-popover-foreground border border-border rounded-lg shadow-[var(--shadow-modal)] overflow-hidden flex flex-col max-h-[86dvh]',
          maxWidthClassName,
          closing ? 'animate-rb-dialog-out' : 'animate-rb-dialog-in',
          className
        )}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

/**
 * Compact confirmation dialog that always focuses Cancel first for safety.
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
}) => {
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => cancelRef.current?.focus(), 20);
    return () => window.clearTimeout(t);
  }, [open]);

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      ariaLabel={title}
      maxWidthClassName="max-w-md"
      disableScrimClose={destructive}
    >
      <div className="px-5 pt-5 pb-4 flex items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <h2 className="font-display text-lg font-bold text-foreground leading-snug">{title}</h2>
          <p className="text-sm text-foreground-secondary leading-relaxed">{description}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="w-11 h-11 -mr-2 -mt-2 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary shrink-0 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="px-5 py-3.5 border-t border-border-subtle bg-surface-subtle/60 flex items-center justify-end gap-2">
        <Button ref={cancelRef} type="button" variant="outline" onClick={onClose}>
          {cancelLabel}
        </Button>
        <Button
          type="button"
          variant={destructive ? 'destructive' : 'default'}
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </AppDialog>
  );
};
