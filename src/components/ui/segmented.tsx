import * as React from 'react';
import { cn } from '@/lib/utils';

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (val: T) => void;
  options: SegmentedOption<T>[];
  ariaLabel: string;
  size?: 'sm' | 'default';
  className?: string;
}

/**
 * Sliding-pill segmented toggle (`Files | Pages`, `Original | Processed`, etc.).
 * Keyboard navigable via ArrowLeft/ArrowRight, Home, End.
 */
function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  ariaLabel,
  size = 'default',
  className,
}: SegmentedControlProps<T>) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const btnRefs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const [indicator, setIndicator] = React.useState<{ left: number; width: number } | null>(null);

  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );

  React.useLayoutEffect(() => {
    const update = () => {
      const btn = btnRefs.current[activeIdx];
      if (!btn) return;
      setIndicator({ left: btn.offsetLeft, width: btn.offsetWidth });
    };
    update();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    if (ro && containerRef.current) ro.observe(containerRef.current);
    return () => ro?.disconnect();
  }, [activeIdx, options.length]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let next = activeIdx;
    if (e.key === 'ArrowRight') next = (activeIdx + 1) % options.length;
    else if (e.key === 'ArrowLeft') next = (activeIdx - 1 + options.length) % options.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    else return;
    e.preventDefault();
    const opt = options[next];
    if (!opt || opt.disabled) return;
    onValueChange(opt.value);
    btnRefs.current[next]?.focus();
  };

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={cn(
        'relative inline-flex items-center rounded-md border border-border-control/45 bg-surface-subtle p-1 shadow-[var(--shadow-recessed)]',
        size === 'sm' ? 'min-h-[36px]' : 'min-h-[44px] md:min-h-[40px]',
        className
      )}
    >
      {indicator && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-1 bottom-1 rounded-[5px] bg-card shadow-[var(--shadow-bench)] border border-border-control/30 transition-[transform,width] duration-[var(--duration-base)] ease-[var(--ease-out)]"
          style={{
            width: `${indicator.width}px`,
            transform: `translateX(${indicator.left}px)`,
          }}
        />
      )}
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-label={opt.ariaLabel}
            tabIndex={selected ? 0 : -1}
            disabled={opt.disabled}
            onClick={() => onValueChange(opt.value)}
            className={cn(
              'relative z-10 inline-flex items-center justify-center gap-1.5 rounded-[5px] whitespace-nowrap font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1 disabled:opacity-45 disabled:pointer-events-none',
              size === 'sm' ? 'px-2.5 py-1 text-xs min-h-[28px]' : 'px-3 py-1.5 text-xs sm:text-sm min-h-[34px] md:min-h-[30px]',
              selected ? 'text-foreground font-semibold' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export { SegmentedControl };
