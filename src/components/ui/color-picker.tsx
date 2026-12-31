import * as React from 'react';
import { Check, Pipette } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input } from './input';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

const DEFAULT_SWATCHES = [
  '#000000',
  '#12151A',
  '#475569',
  '#FFFFFF',
  '#0D7A5F',
  '#164691',
  '#C42B2B',
  '#B45309',
  '#FDECEC',
  '#E6F4EF',
];

export interface ColorPickerProps {
  value: string;
  onValueChange: (hex: string) => void;
  ariaLabel: string;
  swatches?: string[];
  disabled?: boolean;
  className?: string;
}

/**
 * Cohesive color picker built on Radix Popover: curated swatches + hex input
 * + styled native picker fallback inside the popover only.
 */
function ColorPicker({
  value,
  onValueChange,
  ariaLabel,
  swatches = DEFAULT_SWATCHES,
  disabled = false,
  className,
}: ColorPickerProps) {
  const [draft, setDraft] = React.useState(value);
  const normalized = /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : '#000000';

  React.useEffect(() => {
    setDraft(value.toUpperCase());
  }, [value]);

  const applyHex = (raw: string) => {
    setDraft(raw);
    if (/^#[0-9a-f]{6}$/i.test(raw.trim())) {
      onValueChange(raw.trim().toLowerCase());
    }
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={`${ariaLabel} (${normalized})`}
          className={cn(
            'inline-flex items-center gap-2 min-h-[44px] md:min-h-[40px] md:h-10 px-2.5 rounded-md border border-border-control bg-card text-foreground hover:border-border-strong transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:opacity-50',
            className
          )}
        >
          <span
            aria-hidden="true"
            className="size-5 rounded-[4px] border border-border-control/60 shrink-0"
            style={{ backgroundColor: normalized }}
          />
          <span className="font-mono text-xs font-medium tabular-nums">{normalized}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[244px] p-3 space-y-3">
        <div className="grid grid-cols-5 gap-2">
          {swatches.map((swatch) => {
            const isActive = swatch.toUpperCase() === normalized;
            const isLight = swatch.toUpperCase() === '#FFFFFF' || swatch.toUpperCase() === '#FDECEC' || swatch.toUpperCase() === '#E6F4EF';
            return (
              <button
                key={swatch}
                type="button"
                aria-label={`Select color ${swatch}`}
                aria-pressed={isActive}
                onClick={() => onValueChange(swatch.toLowerCase())}
                className={cn(
                  'size-8 rounded-md border border-border-control/60 inline-flex items-center justify-center transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2',
                  isActive && 'ring-2 ring-primary ring-offset-1 ring-offset-surface-elevated'
                )}
                style={{ backgroundColor: swatch }}
              >
                {isActive && (
                  <Check className={cn('size-3.5', isLight ? 'text-foreground' : 'text-white')} />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 pt-2 border-t border-border-subtle">
          <Input
            aria-label={`${ariaLabel} hex code`}
            value={draft}
            onChange={(e) => applyHex(e.target.value)}
            maxLength={7}
            className="font-mono text-xs uppercase h-9 min-h-[36px]"
          />
          <label
            aria-label="Open system color picker"
            className="relative size-9 shrink-0 inline-flex items-center justify-center rounded-md border border-border-control bg-card text-muted-foreground hover:text-foreground hover:border-border-strong cursor-pointer focus-within:outline-2 focus-within:outline-ring"
          >
            <Pipette className="size-4" />
            {/* Recorded exception in docs/design.md: styled native color input inside popover only */}
            <input
              type="color"
              value={normalized}
              onChange={(e) => onValueChange(e.target.value)}
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
          </label>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export { ColorPicker };
