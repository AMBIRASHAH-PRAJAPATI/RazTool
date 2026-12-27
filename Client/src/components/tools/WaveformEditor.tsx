import React, { useEffect, useRef, useState } from 'react';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { PrecisionControlsMenu } from './ToolWorkspaceShell';

interface WaveformEditorProps {
  peaks: number[];
  duration: number;
  startSec: number;
  endSec: number;
  minGapSec?: number;
  disabled?: boolean;
  tone?: 'primary' | 'danger';
  selectionLabel?: string;
  trailingToolbar?: React.ReactNode;
  onChange: (nextStart: number, nextEnd: number) => void;
  onScrubStart?: () => void;
}

/**
 * Shared interactive waveform editor with:
 * - filled peak bars + subtle time ruler
 * - draggable 44px touch-friendly start/end handles (pointer events, touch-action: none on handles)
 * - keyboard arrow nudging (0.1s, Shift = 1.0s)
 * - synchronized numeric start/end twin inputs
 */
const WaveformEditor: React.FC<WaveformEditorProps> = ({
  peaks,
  duration,
  startSec,
  endSec,
  minGapSec = 0.2,
  disabled = false,
  tone = 'primary',
  selectionLabel = 'Selected range',
  trailingToolbar,
  onChange,
  onScrubStart,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragModeRef = useRef<'start' | 'end' | null>(null);
  const [startDraft, setStartDraft] = useState(startSec.toFixed(1));
  const [endDraft, setEndDraft] = useState(endSec.toFixed(1));
  const [boundsNote, setBoundsNote] = useState('');

  useEffect(() => {
    setStartDraft(startSec.toFixed(1));
  }, [startSec]);

  useEffect(() => {
    setEndDraft(endSec.toFixed(1));
  }, [endSec]);

  const safeDur = Math.max(0.2, duration);
  const startPct = Math.max(0, Math.min(100, (startSec / safeDur) * 100));
  const endPct = Math.max(startPct, Math.min(100, (endSec / safeDur) * 100));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || peaks.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const startRatio = startSec / safeDur;
    const endRatio = endSec / safeDur;
    const barWidth = width / peaks.length;
    const activeColor = tone === 'danger' ? '#dc2626' : '#84cc16';

    peaks.forEach((peak, idx) => {
      const ratio = idx / peaks.length;
      const inRange = ratio >= startRatio && ratio <= endRatio;
      const barHeight = Math.max(4, peak * (height - 16));
      const x = idx * barWidth;
      const y = (height - barHeight) / 2;
      ctx.fillStyle = inRange ? activeColor : '#94a3b8';
      ctx.fillRect(x + 1, y, Math.max(1.5, barWidth - 2), barHeight);
    });
  }, [peaks, startSec, endSec, safeDur, tone]);

  const pointerToTime = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Number((ratio * safeDur).toFixed(1));
  };

  const applyHandleTime = (handle: 'start' | 'end', rawSec: number) => {
    if (handle === 'start') {
      const clamped = Math.max(0, Math.min(Number((endSec - minGapSec).toFixed(1)), rawSec));
      onChange(clamped, endSec);
    } else {
      const clamped = Math.min(safeDur, Math.max(Number((startSec + minGapSec).toFixed(1)), rawSec));
      onChange(startSec, Number(clamped.toFixed(1)));
    }
  };

  const startDrag = (handle: 'start' | 'end', e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    onScrubStart?.();
    dragModeRef.current = handle;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onDragMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragModeRef.current || disabled) return;
    applyHandleTime(dragModeRef.current, pointerToTime(e.clientX));
  };

  const endDrag = () => {
    dragModeRef.current = null;
  };

  const onHandleKeyDown = (handle: 'start' | 'end', e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const step = e.shiftKey ? 1.0 : 0.1;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onScrubStart?.();
      applyHandleTime(handle, (handle === 'start' ? startSec : endSec) - step);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onScrubStart?.();
      applyHandleTime(handle, (handle === 'start' ? startSec : endSec) + step);
    }
  };

  const commitNumeric = (handle: 'start' | 'end', raw: string) => {
    const parsed = parseFloat(raw.trim());
    if (!Number.isFinite(parsed)) {
      setStartDraft(startSec.toFixed(1));
      setEndDraft(endSec.toFixed(1));
      setBoundsNote(`Enter a time in seconds between 0 and ${safeDur.toFixed(1)}.`);
      return;
    }
    const target = handle === 'start'
      ? Math.max(0, Math.min(endSec - minGapSec, parsed))
      : Math.min(safeDur, Math.max(startSec + minGapSec, parsed));
    const rounded = Number(target.toFixed(1));
    setBoundsNote(
      Math.abs(rounded - parsed) > 0.05
        ? `Adjusted ${handle} time from ${parsed}s to ${rounded}s to stay within track bounds.`
        : ''
    );
    onScrubStart?.();
    if (handle === 'start') onChange(rounded, endSec);
    else onChange(startSec, rounded);
  };

  const overlayClass =
    tone === 'danger'
      ? 'bg-red-500/15 border-x-2 border-red-600'
      : 'bg-primary/15 border-x-2 border-foreground';
  const handleBarClass = tone === 'danger' ? 'bg-red-600' : 'bg-foreground';

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
        <span>
          {selectionLabel}:{' '}
          <strong className="text-foreground">
            {formatTimeSeconds(startSec)} → {formatTimeSeconds(endSec)} ({formatTimeSeconds(endSec - startSec)})
          </strong>
        </span>
        <div className="flex items-center gap-2 ml-auto">
          {trailingToolbar}
          <PrecisionControlsMenu
            label="Controls"
            title="Selection Timestamps"
            disabled={disabled}
          >
          <div className="grid grid-cols-2 gap-2.5">
            <label className="text-xs font-mono space-y-1">
              <span className="text-muted-foreground block">Start (sec)</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                max={Number(Math.max(0, endSec - minGapSec).toFixed(1))}
                step={0.1}
                value={startDraft}
                disabled={disabled}
                onChange={(e) => setStartDraft(e.target.value)}
                onBlur={(e) => commitNumeric('start', e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitNumeric('start', e.currentTarget.value);
                  }
                }}
                className="w-full h-10 px-2.5 rounded-md border border-border bg-background text-xs font-mono"
              />
            </label>

            <label className="text-xs font-mono space-y-1">
              <span className="text-muted-foreground block">End (sec)</span>
              <input
                type="number"
                inputMode="decimal"
                min={Number(Math.min(safeDur, startSec + minGapSec).toFixed(1))}
                max={Number(safeDur.toFixed(1))}
                step={0.1}
                value={endDraft}
                disabled={disabled}
                onChange={(e) => setEndDraft(e.target.value)}
                onBlur={(e) => commitNumeric('end', e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitNumeric('end', e.currentTarget.value);
                  }
                }}
                className="w-full h-10 px-2.5 rounded-md border border-border bg-background text-xs font-mono"
              />
            </label>
          </div>
          {boundsNote && (
            <p className="text-[11px] font-mono text-amber-800 dark:text-amber-300">{boundsNote}</p>
          )}
        </PrecisionControlsMenu>
        </div>
      </div>

      <div className="bg-background border border-border rounded-md p-3 space-y-1.5">
        <div
          ref={trackRef}
          className="relative h-28 select-none overflow-visible"
        >
          <canvas ref={canvasRef} width={760} height={112} className="w-full h-full block rounded-xs" />

          {/* Shaded selection window */}
          <div
            aria-hidden="true"
            className={`absolute top-0 bottom-0 pointer-events-none ${overlayClass}`}
            style={{
              left: `${startPct}%`,
              width: `${Math.max(0.5, endPct - startPct)}%`,
            }}
          />

          {/* Draggable Start handle (44px touch target) */}
          <button
            type="button"
            role="slider"
            aria-label="Selection start time"
            aria-valuemin={0}
            aria-valuemax={Number(Math.max(0, endSec - minGapSec).toFixed(1))}
            aria-valuenow={startSec}
            aria-valuetext={formatTimeSeconds(startSec)}
            disabled={disabled}
            onPointerDown={(e) => startDrag('start', e)}
            onPointerMove={onDragMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={(e) => onHandleKeyDown('start', e)}
            style={{ left: `${startPct}%`, touchAction: 'none' }}
            className="absolute top-0 bottom-0 -translate-x-1/2 w-11 flex items-center justify-center cursor-ew-resize z-10 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            <span className={`w-1.5 h-full rounded-full ${handleBarClass} shadow`} />
          </button>

          {/* Draggable End handle (44px touch target) */}
          <button
            type="button"
            role="slider"
            aria-label="Selection end time"
            aria-valuemin={Number(Math.min(safeDur, startSec + minGapSec).toFixed(1))}
            aria-valuemax={safeDur}
            aria-valuenow={endSec}
            aria-valuetext={formatTimeSeconds(endSec)}
            disabled={disabled}
            onPointerDown={(e) => startDrag('end', e)}
            onPointerMove={onDragMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={(e) => onHandleKeyDown('end', e)}
            style={{ left: `${endPct}%`, touchAction: 'none' }}
            className="absolute top-0 bottom-0 -translate-x-1/2 w-11 flex items-center justify-center cursor-ew-resize z-10 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            <span className={`w-1.5 h-full rounded-full ${handleBarClass} shadow`} />
          </button>
        </div>

        {/* Time ruler */}
        <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground pt-1 border-t border-border/60">
          <span>0:00.0</span>
          <span className="text-foreground font-semibold">
            {selectionLabel}: {formatTimeSeconds(endSec - startSec)}
          </span>
          <span>{formatTimeSeconds(safeDur)}</span>
        </div>
      </div>

      {boundsNote && (
        <p className="text-xs font-mono text-amber-800 dark:text-amber-300">{boundsNote}</p>
      )}
    </div>
  );
};

export default WaveformEditor;
