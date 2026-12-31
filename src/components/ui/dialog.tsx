import React, { useEffect, useRef } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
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
  /** Instant 0ms open (e.g., keyboard-invoked command palette). */
  instant?: boolean;
  className?: string;
}

/**
 * Shared accessible modal built on `@radix-ui/react-dialog`:
 * - native focus trap, inert background, scroll lock, top-only Escape, focus restore
 * - smooth enter/exit transitions (or instant 0ms when `instant` is set)
 */
export const AppDialog: React.FC<AppDialogProps> = ({
  open,
  onClose,
  ariaLabel,
  children,
  placement = 'center',
  maxWidthClassName = 'max-w-lg',
  disableScrimClose = false,
  instant = false,
  className,
}) => {
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn(
            'fixed inset-0 z-[var(--z-modal)] backdrop-blur-[5px]',
            !instant && 'data-[state=open]:animate-rb-fade-in data-[state=closed]:animate-rb-fade-out'
          )}
          style={{ backgroundColor: 'var(--scrim)' }}
        />
        <div
          className={cn(
            'pointer-events-none fixed inset-0 z-[var(--z-modal)] flex justify-center px-3 sm:px-4',
            placement === 'top' ? 'items-start pt-10 sm:pt-[11vh]' : 'items-center py-4'
          )}
        >
          <DialogPrimitive.Content
            aria-label={ariaLabel}
            aria-describedby={undefined}
            onPointerDownOutside={(e) => {
              if (disableScrimClose) e.preventDefault();
            }}
            onInteractOutside={(e) => {
              if (disableScrimClose) e.preventDefault();
            }}
            className={cn(
              'pointer-events-auto w-full bg-surface-elevated text-popover-foreground border border-border-control/40 rounded-lg shadow-[var(--shadow-modal)] overflow-hidden flex flex-col max-h-[86dvh] outline-none',
              maxWidthClassName,
              !instant && 'data-[state=open]:animate-rb-dialog-in data-[state=closed]:animate-rb-dialog-out',
              className
            )}
          >
            <DialogPrimitive.Title className="sr-only">{ariaLabel}</DialogPrimitive.Title>
            {children}
          </DialogPrimitive.Content>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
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
