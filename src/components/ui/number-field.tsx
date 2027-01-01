import { Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface NumberFieldProps {
  value: number;
  onValueChange: (val: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
  id?: string;
}

/**
 * Stepper number field (`- / value / +`) with tabular numerals and `--border-control`.
 */
function NumberField({
  value,
  onValueChange,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
  step = 1,
  unit,
  ariaLabel,
  disabled = false,
  className,
  id,
}: NumberFieldProps) {
  const clamp = (n: number) => Math.min(max, Math.max(min, n));

  const adjust = (dir: -1 | 1) => {
    const decimals = (step.toString().split('.')[1] ?? '').length;
    const raw = value + dir * step;
    const rounded = decimals > 0 ? Number(raw.toFixed(decimals)) : raw;
    onValueChange(clamp(rounded));
  };

  return (
    <div
      className={cn(
        'inline-flex items-center rounded-md border border-border-control bg-card overflow-hidden min-h-[44px] md:min-h-[40px] md:h-10',
        disabled && 'opacity-50 pointer-events-none',
        className
      )}
    >
      <button
        type="button"
        aria-label={`Decrease ${ariaLabel}`}
        disabled={disabled || value <= min}
        onClick={() => adjust(-1)}
        className="w-8 sm:w-10 shrink-0 self-stretch inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-surface-subtle transition-colors disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-[-2px]"
      >
        <Minus className="size-3.5" />
      </button>
      <div className="flex-1 min-w-0 flex items-center justify-center gap-1 px-1.5 sm:px-2 border-x border-border-subtle self-stretch">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          aria-label={ariaLabel}
          min={Number.isFinite(min) ? min : undefined}
          max={Number.isFinite(max) ? max : undefined}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => {
            const parsed = Number(e.target.value);
            if (Number.isFinite(parsed)) onValueChange(clamp(parsed));
          }}
          className="w-11 sm:w-14 min-w-0 bg-transparent text-center font-mono text-sm font-medium text-foreground tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        {unit && <span className="text-[11px] font-mono text-muted-foreground select-none">{unit}</span>}
      </div>
      <button
        type="button"
        aria-label={`Increase ${ariaLabel}`}
        disabled={disabled || value >= max}
        onClick={() => adjust(1)}
        className="w-8 sm:w-10 shrink-0 self-stretch inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-surface-subtle transition-colors disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-[-2px]"
      >
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

export { NumberField };
