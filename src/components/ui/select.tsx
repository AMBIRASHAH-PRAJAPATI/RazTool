import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SelectOption {
  value: string;
  label: string;
  group?: string;
  hint?: string;
  disabled?: boolean;
}

export interface AppSelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  menuClassName?: string;
  align?: 'left' | 'right';
  size?: 'sm' | 'default';
  mono?: boolean;
  id?: string;
}

interface MenuCoords {
  top: number;
  left: number;
  minWidth: number;
  maxHeight: number;
  openUp: boolean;
}

/**
 * Custom accessible Select listbox replacing ugly native OS <select> menus.
 * Portals to `document.body` so menus are never clipped inside `CollapsiblePanel`,
 * `AppDrawer`, or overflow-hidden cards.
 */
export const AppSelect: React.FC<AppSelectProps> = ({
  value,
  onValueChange,
  options,
  ariaLabel,
  placeholder = 'Select...',
  disabled = false,
  className,
  triggerClassName,
  menuClassName,
  align = 'left',
  size = 'default',
  mono = false,
  id,
}) => {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxId = useId();

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  // Preserve visual grouping while keeping flat option indices for keyboard nav.
  const grouped = useMemo(() => {
    const hasGroups = options.some((o) => Boolean(o.group));
    if (!hasGroups) return [{ group: null as string | null, items: options.map((opt, idx) => ({ opt, idx })) }];
    const map = new Map<string | null, { opt: SelectOption; idx: number }[]>();
    options.forEach((opt, idx) => {
      const key = opt.group ?? null;
      const list = map.get(key) ?? [];
      list.push({ opt, idx });
      map.set(key, list);
    });
    return Array.from(map.entries()).map(([group, items]) => ({ group, items }));
  }, [options]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const pad = 8;
    const spaceBelow = window.innerHeight - rect.bottom - gap - pad;
    const spaceAbove = rect.top - gap - pad;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const available = openUp ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(120, Math.min(280, available));
    const minWidth = Math.max(rect.width, 140);
    const estWidth = Math.min(320, Math.max(minWidth, listRef.current?.offsetWidth ?? minWidth));
    let left = align === 'right' ? rect.right - estWidth : rect.left;
    left = Math.max(pad, Math.min(left, window.innerWidth - estWidth - pad));
    const top = openUp ? Math.max(pad, rect.top - gap) : rect.bottom + gap;
    setCoords({ top, left, minWidth, maxHeight, openUp });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    return () => cancelAnimationFrame(raf);
  }, [open, updatePosition, options.length]);

  useEffect(() => {
    if (!open) return;
    const selectedIdx = options.findIndex((o) => o.value === value && !o.disabled);
    setActiveIdx(selectedIdx >= 0 ? selectedIdx : options.findIndex((o) => !o.disabled));
  }, [open, options, value]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: globalThis.PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onResizeOrScroll = (e: Event) => {
      if (e.type === 'scroll' && e.target instanceof Node && listRef.current?.contains(e.target)) {
        return;
      }
      updatePosition();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open || activeIdx < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-select-index="${activeIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx, open]);

  const selectIndex = (idx: number) => {
    const opt = options[idx];
    if (!opt || opt.disabled) return;
    onValueChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const moveActive = (delta: 1 | -1) => {
    if (options.length === 0) return;
    let next = activeIdx;
    for (let step = 0; step < options.length; step++) {
      next = (next + delta + options.length) % options.length;
      if (!options[next].disabled) {
        setActiveIdx(next);
        return;
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      const first = options.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIdx(first);
    } else if (e.key === 'End') {
      e.preventDefault();
      for (let i = options.length - 1; i >= 0; i--) {
        if (!options[i].disabled) {
          setActiveIdx(i);
          break;
        }
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (activeIdx >= 0) selectIndex(activeIdx);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  const menuNode =
    open && !disabled && coords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.openUp ? undefined : coords.top,
              bottom: coords.openUp ? window.innerHeight - coords.top : undefined,
              left: coords.left,
              minWidth: coords.minWidth,
              maxHeight: coords.maxHeight,
              pointerEvents: 'auto',
            }}
            className={cn(
              'z-[65] w-max max-w-[320px] overflow-y-auto rounded-lg border border-border-control/40 bg-surface-elevated p-1 shadow-[var(--shadow-floating)] animate-rb-popover-in',
              coords.openUp ? 'origin-bottom' : 'origin-top',
              menuClassName
            )}
          >
            {grouped.map((sec, sIdx) => (
              <div key={sec.group ?? `sec-${sIdx}`} className={sIdx > 0 ? 'mt-1 pt-1 border-t border-border-subtle' : ''}>
                {sec.group && (
                  <div className="px-2.5 py-1 text-[10px] font-mono font-semibold text-muted-foreground">
                    {sec.group}
                  </div>
                )}
                {sec.items.map(({ opt, idx }) => {
                  const isSelected = opt.value === value;
                  const isActive = idx === activeIdx;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      data-select-index={idx}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={(e) => {
                        e.stopPropagation();
                        selectIndex(idx);
                      }}
                      className={cn(
                        'w-full flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors duration-[var(--duration-instant)] cursor-pointer disabled:opacity-40 disabled:pointer-events-none',
                        mono && 'font-mono',
                        isActive
                          ? 'bg-primary-soft text-primary-ink'
                          : isSelected
                            ? 'text-foreground font-semibold'
                            : 'text-foreground-secondary hover:text-foreground'
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        <span className={cn(isSelected && 'font-semibold')}>{opt.label}</span>
                        {opt.hint && (
                          <span className="ml-1.5 text-[11px] text-muted-foreground">{opt.hint}</span>
                        )}
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-primary-ink" />}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={rootRef} className={cn('relative inline-flex min-w-0', className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
        className={cn(
          'w-full inline-flex items-center justify-between gap-2 rounded-md border border-border-control bg-card text-foreground whitespace-nowrap transition-[border-color,background-color,box-shadow] duration-[var(--duration-fast)] hover:border-border-strong focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 cursor-pointer disabled:opacity-50 disabled:pointer-events-none',
          size === 'sm' ? 'min-h-[38px] h-9 px-2.5 text-xs' : 'min-h-[44px] md:min-h-[40px] md:h-10 px-3 text-xs sm:text-sm',
          mono && 'font-mono',
          open && 'border-primary ring-2 ring-ring/20',
          triggerClassName
        )}
      >
        <span className={cn('text-left truncate', !selectedOption && 'text-muted-foreground')}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={cn(
            'w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform duration-150',
            open && 'rotate-180 text-foreground'
          )}
        />
      </button>

      {menuNode}
    </div>
  );
};
