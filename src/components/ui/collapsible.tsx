import * as React from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface CollapsiblePanelProps {
  open: boolean;
  id?: string;
  children: React.ReactNode;
  className?: string;
}

/**
 * Smooth height disclosure using CSS `grid-template-rows: 0fr -> 1fr` (zero JS measurement).
 */
function CollapsiblePanel({ open, id, children, className }: CollapsiblePanelProps) {
  return (
    <div
      id={id}
      data-open={open ? 'true' : 'false'}
      inert={!open || undefined}
      className={cn('rb-collapsible', className)}
    >
      <div>{children}</div>
    </div>
  );
}

export interface CustomizeToggleProps {
  open: boolean;
  onToggle: () => void;
  controlsId?: string;
  label?: string;
  modifiedCount?: number;
  className?: string;
}

/**
 * Consistent `Customize` button for smart-default toolbars. Shows a subtle emerald dot
 * and count badge when the user changed defaults.
 */
function CustomizeToggle({
  open,
  onToggle,
  controlsId,
  label = 'Customize',
  modifiedCount = 0,
  className,
}: CustomizeToggleProps) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controlsId}
      onClick={onToggle}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[40px] md:h-10 px-3 rounded-md border text-xs sm:text-sm font-medium transition-[background-color,border-color,color] duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 whitespace-nowrap',
        open
          ? 'border-primary bg-primary-soft text-primary-ink'
          : 'border-border-control bg-card text-foreground hover:border-border-strong hover:bg-surface-subtle',
        className
      )}
    >
      <SlidersHorizontal className="size-3.5 shrink-0" />
      <span>{label}</span>
      {modifiedCount > 0 && (
        <span
          aria-label={`${modifiedCount} modified`}
          className="inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground tabular-nums"
        >
          {modifiedCount}
        </span>
      )}
    </button>
  );
}

export { CollapsiblePanel, CustomizeToggle };
