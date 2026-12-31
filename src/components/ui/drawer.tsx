import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface AppDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

/**
 * Accessible bottom sheet / drawer built on `@radix-ui/react-dialog`.
 * Respects `100dvh` and `env(safe-area-inset-bottom)` on mobile devices.
 */
function AppDrawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
}: AppDrawerProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 z-[var(--z-modal)] backdrop-blur-[4px] data-[state=open]:animate-rb-fade-in data-[state=closed]:animate-rb-fade-out"
          style={{ backgroundColor: 'var(--scrim)' }}
        />
        <DialogPrimitive.Content
          aria-describedby={description ? undefined : undefined}
          className={cn(
            'fixed inset-x-0 bottom-0 z-[var(--z-modal)] flex max-h-[86dvh] flex-col rounded-t-2xl border-t border-border-control/40 bg-surface-elevated text-popover-foreground shadow-[var(--shadow-modal)] outline-none data-[state=open]:animate-rb-dialog-in data-[state=closed]:animate-rb-dialog-out sm:inset-x-auto sm:left-1/2 sm:bottom-6 sm:w-full sm:max-w-lg sm:-translate-x-1/2 sm:rounded-xl sm:border',
            className
          )}
        >
          <div className="flex items-start justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
            <div className="min-w-0">
              <DialogPrimitive.Title className="font-display text-base font-bold text-foreground leading-snug">
                {title}
              </DialogPrimitive.Title>
              {description && (
                <DialogPrimitive.Description className="mt-0.5 text-xs text-muted-foreground">
                  {description}
                </DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close
              aria-label="Close panel"
              className="-mr-2 -mt-1 inline-flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X className="size-4" />
            </DialogPrimitive.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && (
            <div className="border-t border-border-subtle bg-surface-subtle/50 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              {footer}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export { AppDrawer };
