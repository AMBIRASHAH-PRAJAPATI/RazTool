import * as React from 'react';
import { cn } from '@/lib/utils';

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('rb-skeleton rounded-md', className)}
      {...props}
    />
  );
}

/** Matches ToolWorkspaceShell silhouette: header bar, flat option rail, sunken stage, footer CTA. */
function ToolWorkspaceSkeleton({ className }: { className?: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading tool workspace"
      className={cn(
        'rounded-lg border border-border bg-card shadow-[var(--shadow-bench)] overflow-hidden',
        className
      )}
    >
      <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <Skeleton className="w-9 h-9 rounded-md shrink-0" />
          <div className="space-y-1.5 flex-1 max-w-xs">
            <Skeleton className="h-3.5 w-3/4 rounded-sm" />
            <Skeleton className="h-2.5 w-1/2 rounded-sm" />
          </div>
        </div>
        <Skeleton className="h-9 w-24 rounded-md shrink-0 hidden sm:block" />
      </div>

      <div className="px-5 py-3 border-b border-border-subtle flex flex-wrap items-center gap-2">
        <Skeleton className="h-9 w-24 rounded-md" />
        <Skeleton className="h-9 w-28 rounded-md" />
        <Skeleton className="h-9 w-20 rounded-md" />
        <Skeleton className="h-9 w-9 rounded-md ml-auto" />
      </div>

      <div className="p-5 sm:p-6">
        <div className="rounded-md bg-surface-sunken p-8 sm:p-12 flex flex-col items-center justify-center gap-3 min-h-[210px]">
          <Skeleton className="w-12 h-12 rounded-lg" />
          <Skeleton className="h-4 w-52 max-w-full rounded-sm" />
          <Skeleton className="h-3 w-72 max-w-full rounded-sm" />
          <Skeleton className="h-2.5 w-40 rounded-sm mt-1" />
        </div>
      </div>

      <div className="px-5 py-3.5 border-t border-border-subtle flex items-center justify-between gap-3">
        <Skeleton className="h-3 w-44 rounded-sm" />
        <Skeleton className="h-10 w-36 rounded-md" />
      </div>
      <span className="sr-only">Loading tool workspace...</span>
    </div>
  );
}

/** Matches directory grid card proportions. */
function ToolCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-lg border border-border bg-card p-5 flex flex-col justify-between gap-4',
        className
      )}
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <Skeleton className="h-3 w-16 rounded-sm" />
          <Skeleton className="h-5 w-5 rounded-sm" />
        </div>
        <div className="space-y-2">
          <Skeleton className="h-4 w-2/3 rounded-sm" />
          <Skeleton className="h-3 w-full rounded-sm" />
          <Skeleton className="h-3 w-4/5 rounded-sm" />
        </div>
      </div>
      <div className="pt-3 border-t border-border-subtle flex items-center justify-between">
        <Skeleton className="h-3 w-28 rounded-sm" />
        <Skeleton className="h-3 w-12 rounded-sm" />
      </div>
    </div>
  );
}

/** Matches PDF page, image batch, or video thumbnail aspect ratio. */
function MediaThumbSkeleton({
  aspect = 'portrait',
  className,
}: {
  aspect?: 'portrait' | 'square' | 'video';
  className?: string;
}) {
  const aspectCls =
    aspect === 'video' ? 'aspect-video' : aspect === 'square' ? 'aspect-square' : 'aspect-[3/4]';
  return <Skeleton className={cn('w-full rounded-md', aspectCls, className)} />;
}

const WAVE_HEIGHTS = [24, 48, 36, 70, 52, 30, 62, 85, 58, 42, 76, 92, 66, 44, 72, 54, 38, 60, 48, 28];

/** Neutral bar skeleton for audio waveform loading states. */
function WaveformSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'h-28 w-full rounded-md bg-surface-sunken px-4 py-3 flex items-center justify-between gap-1',
        className
      )}
    >
      {WAVE_HEIGHTS.map((h, i) => (
        <Skeleton key={i} className="flex-1 rounded-[2px]" style={{ height: `${h}%` }} />
      ))}
    </div>
  );
}

/** Hairline-divided tabular skeleton for CSV/JSON/Excel previews. */
function DataTableSkeleton({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div aria-hidden="true" className="w-full overflow-hidden rounded-md border border-border-subtle">
      <div className="px-4 py-2.5 bg-surface-subtle border-b border-border-subtle grid gap-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: cols }).map((_, c) => (
          <Skeleton key={c} className="h-3 w-2/3 rounded-sm" />
        ))}
      </div>
      <div className="divide-y divide-border-subtle bg-card">
        {Array.from({ length: rows }).map((_, r) => (
          <div
            key={r}
            className="px-4 py-3 grid gap-4"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((_, c) => (
              <Skeleton
                key={c}
                className="h-3 rounded-sm"
                style={{ width: `${65 + ((r * 13 + c * 17) % 30)}%` }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export {
  Skeleton,
  ToolWorkspaceSkeleton,
  ToolCardSkeleton,
  MediaThumbSkeleton,
  WaveformSkeleton,
  DataTableSkeleton,
};
