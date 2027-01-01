import * as React from 'react';
import { Check, Cpu, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { Spinner } from './spinner';

export type ProcessingStage = 'engine' | 'process' | 'verify';

export interface ProcessingStageOverlayProps {
  open: boolean;
  title: string;
  /** `0–100` for real measured progress, or `null` for honest indeterminate sweep. */
  progress: number | null;
  stage?: ProcessingStage;
  detail?: string;
  onCancel?: () => void;
  /** Use full viewport overlay on small phones for clear feedback. */
  fullscreenOnMobile?: boolean;
  /** Ref to the element that triggered processing (restored on cancel/error). */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  /** Ref to move focus to after a successful run (e.g. Download button). */
  successFocusRef?: React.RefObject<HTMLElement | null>;
  /** Outcome hint for focus management when `open` transitions from `true` to `false`. */
  lastOutcome?: 'success' | 'cancelled' | 'error' | null;
  className?: string;
}

const STEPS: { id: ProcessingStage; label: string }[] = [
  { id: 'engine', label: 'Load' },
  { id: 'process', label: 'Process' },
  { id: 'verify', label: 'Verify' },
];

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Immersive frosted stage overlay (`docs/design.md` Sec 9 & Sec 15).
 * Enforces focus trap: moves focus to Cancel (or status heading), traps Tab/Shift+Tab,
 * handles Escape cancel, and restores focus to trigger or moves to Download on success.
 * Callers must also set `inert` and `aria-hidden="true"` on the workspace container behind it.
 */
function ProcessingStageOverlay({
  open,
  title,
  progress,
  stage = 'process',
  detail,
  onCancel,
  fullscreenOnMobile = true,
  returnFocusRef,
  successFocusRef,
  lastOutcome = null,
  className,
}: ProcessingStageOverlayProps) {
  const [elapsedSec, setElapsedSec] = React.useState(0);
  const [announcedStage, setAnnouncedStage] = React.useState('');
  const overlayRef = React.useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = React.useRef<HTMLButtonElement | null>(null);
  const headingRef = React.useRef<HTMLHeadingElement | null>(null);
  const savedTriggerRef = React.useRef<HTMLElement | null>(null);
  const wasOpenRef = React.useRef(false);

  // Elapsed timer
  React.useEffect(() => {
    if (!open) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [open]);

  // Announce start and major stage transitions only (never every 1%)
  React.useEffect(() => {
    if (!open) {
      setAnnouncedStage('');
      return;
    }
    setAnnouncedStage(`${title}`);
  }, [open, stage, title]);

  // Focus entry, trap, Escape, and exit focus routing
  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      savedTriggerRef.current =
        returnFocusRef?.current ??
        (document.activeElement instanceof HTMLElement ? document.activeElement : null);

      const raf = window.requestAnimationFrame(() => {
        if (onCancel && cancelBtnRef.current) {
          cancelBtnRef.current.focus();
        } else {
          headingRef.current?.focus();
        }
      });
      return () => window.cancelAnimationFrame(raf);
    }

    if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      const timer = window.setTimeout(() => {
        if (lastOutcome === 'success' && successFocusRef?.current) {
          successFocusRef.current.focus();
        } else {
          (returnFocusRef?.current ?? savedTriggerRef.current)?.focus?.();
        }
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [open, onCancel, lastOutcome, returnFocusRef, successFocusRef]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (onCancel) {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
        return;
      }
      if (e.key === 'Tab' && overlayRef.current) {
        const focusables = overlayRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) {
          e.preventDefault();
          headingRef.current?.focus();
          return;
        }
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
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const isDeterminate = typeof progress === 'number' && Number.isFinite(progress);
  const clamped = isDeterminate ? Math.max(0, Math.min(100, Math.round(progress))) : 0;
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;
  const activeStepIdx = STEPS.findIndex((s) => s.id === stage);

  return (
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rb-processing-title"
      className={cn(
        'z-[var(--z-modal)] flex items-center justify-center p-4 bg-background/76 backdrop-blur-md animate-rb-fade-in',
        fullscreenOnMobile ? 'fixed inset-0 sm:absolute sm:inset-0 sm:rounded-lg' : 'absolute inset-0 rounded-lg',
        className
      )}
    >
      {/* Polite live region mounted for stage announcements */}
      <span className="sr-only" role="status" aria-live="polite">
        {announcedStage}
      </span>

      <div className="w-full max-w-[340px] rounded-xl border border-border-control/45 bg-surface-elevated p-6 shadow-[var(--shadow-modal)] text-center space-y-5 animate-rb-dialog-in">
        {/* Progress ring or honest orbital sweep */}
        <div className="relative mx-auto flex size-16 items-center justify-center">
          {isDeterminate ? (
            <>
              <svg className="size-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
                <circle
                  cx="32"
                  cy="32"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="4"
                  className="text-border-subtle"
                />
                <circle
                  cx="32"
                  cy="32"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="text-primary transition-[stroke-dashoffset] duration-150 ease-linear"
                />
              </svg>
              <span className="absolute font-mono text-xs font-semibold text-foreground tabular-nums">
                {clamped}%
              </span>
            </>
          ) : (
            <div className="flex size-16 items-center justify-center rounded-full border-2 border-border-subtle bg-primary-soft/50 text-primary-ink">
              {stage === 'engine' ? (
                <Cpu className="size-6 animate-pulse" />
              ) : (
                <Spinner size="lg" />
              )}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <h3
            id="rb-processing-title"
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-base font-bold text-foreground outline-none"
          >
            {title}
          </h3>
          {detail && (
            <p className="text-xs text-muted-foreground leading-relaxed [overflow-wrap:anywhere]">
              {detail}
            </p>
          )}
          <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
            Elapsed {formatElapsed(elapsedSec)}
          </p>
        </div>

        {/* 3-step stage stepper */}
        <ol className="flex items-center justify-center gap-2 text-[11px] font-medium" aria-label="Processing stages">
          {STEPS.map((step, idx) => {
            const done = idx < activeStepIdx;
            const current = idx === activeStepIdx;
            return (
              <li
                key={step.id}
                aria-current={current ? 'step' : undefined}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5',
                  done && 'text-success-ink bg-success-soft',
                  current && 'text-primary-ink bg-primary-soft font-semibold',
                  !done && !current && 'text-muted-foreground'
                )}
              >
                {done && <Check className="size-3" />}
                <span>{step.label}</span>
              </li>
            );
          })}
        </ol>

        {onCancel && (
          <Button
            ref={cancelBtnRef}
            type="button"
            variant="outline"
            onClick={onCancel}
            className="w-full"
          >
            <X className="size-4" />
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}

export { ProcessingStageOverlay };
