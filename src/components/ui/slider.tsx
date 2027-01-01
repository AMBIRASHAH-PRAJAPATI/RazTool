import * as React from 'react';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { cn } from '@/lib/utils';

export type SliderProps = React.ComponentProps<typeof SliderPrimitive.Root>;

/**
 * Accessible Radix range slider replacing native olive-lime `<input type="range">`.
 * Visual thumb is 20px with an invisible 44px touch hit pad.
 */
function Slider({ className, ...props }: SliderProps) {
  const thumbCount = Array.isArray(props.value)
    ? props.value.length
    : Array.isArray(props.defaultValue)
      ? props.defaultValue.length
      : 1;

  return (
    <SliderPrimitive.Root
      data-slot="slider"
      className={cn(
        'relative flex w-full touch-none select-none items-center py-3 data-[disabled]:opacity-50',
        className
      )}
      {...props}
    >
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-surface-sunken border border-border-control/45">
        <SliderPrimitive.Range className="absolute h-full bg-primary" />
      </SliderPrimitive.Track>
      {Array.from({ length: thumbCount }).map((_, idx) => (
        <SliderPrimitive.Thumb
          key={idx}
          className="relative block size-5 rounded-full border-2 border-primary bg-card shadow-[var(--shadow-bench)] transition-[transform,box-shadow] duration-[var(--duration-instant)] ease-[var(--ease-out)] hover:scale-110 active:scale-105 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:pointer-events-none after:content-[''] after:absolute after:-inset-3"
        />
      ))}
    </SliderPrimitive.Root>
  );
}

export interface SliderFieldProps {
  id?: string;
  label: React.ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  formatValue?: (val: number) => string;
  onValueChange: (val: number) => void;
  disabled?: boolean;
  hint?: string;
  className?: string;
}

/**
 * Labeled Slider row with live `tabular-nums` readout on the right.
 */
function SliderField({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  formatValue,
  onValueChange,
  disabled = false,
  hint,
  className,
}: SliderFieldProps) {
  const autoId = React.useId();
  const fieldId = id ?? autoId;
  const display = formatValue ? formatValue(value) : `${value}${unit}`;

  return (
    <div className={cn('space-y-1', className)}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={fieldId} className="text-xs font-semibold text-foreground">
          {label}
        </label>
        <span className="text-xs font-mono font-medium text-foreground-secondary tabular-nums">
          {display}
        </span>
      </div>
      <Slider
        id={fieldId}
        min={min}
        max={max}
        step={step}
        value={[value]}
        disabled={disabled}
        onValueChange={(vals) => {
          if (typeof vals[0] === 'number') onValueChange(vals[0]);
        }}
      />
      {hint && <p className="text-[11px] text-muted-foreground leading-snug">{hint}</p>}
    </div>
  );
}

export { Slider, SliderField };
