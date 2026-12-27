import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ActionTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';

interface FilmstripTimelineProps {
  src: string;
  duration: number;
  mode: 'range' | 'playhead';
  startSec?: number;
  endSec?: number;
  minSpanSec?: number;
  maxSpanSec?: number;
  currentTime?: number;
  disabled?: boolean;
  frameCount?: number;
  onRangeChange?: (startSec: number, endSec: number) => void;
  onSeek?: (timeSec: number) => void;
}

const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

const roundTenth = (val: number) => Number(val.toFixed(1));

export function FilmstripTimeline({
  src,
  duration,
  mode,
  startSec = 0,
  endSec = duration,
  minSpanSec = 0.2,
  maxSpanSec,
  currentTime,
  disabled = false,
  frameCount = 8,
  onRangeChange,
  onSeek,
}: FilmstripTimelineProps) {
  const [frames, setFrames] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [dragTarget, setDragTarget] = useState<'start' | 'end' | 'playhead' | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const safeDur = Math.max(0.2, duration || 0.2);

  useEffect(() => {
    if (!src || !Number.isFinite(duration) || duration <= 0) {
      setFrames([]);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setFrames([]);

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = src;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    const waitForSeek = (time: number) =>
      new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          video.onseeked = null;
          video.onerror = null;
          window.clearTimeout(timer);
          resolve();
        };
        const timer = window.setTimeout(finish, 2000);
        video.onseeked = finish;
        video.onerror = finish;
        try {
          video.currentTime = time;
        } catch {
          finish();
        }
      });

    const extract = async () => {
      await new Promise<void>((resolve) => {
        if (video.readyState >= 1) {
          resolve();
          return;
        }
        const timer = window.setTimeout(resolve, 4000);
        video.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve();
        };
        video.onerror = () => {
          window.clearTimeout(timer);
          resolve();
        };
      });

      if (cancelled || !ctx || !video.videoWidth || !video.videoHeight) {
        if (!cancelled) setLoading(false);
        return;
      }

      const targetH = 64;
      const targetW = Math.max(24, Math.min(120, Math.round((video.videoWidth / video.videoHeight) * targetH)));
      canvas.width = targetW;
      canvas.height = targetH;

      const count = Math.max(4, Math.min(12, frameCount));
      const captured: string[] = [];

      for (let i = 0; i < count; i++) {
        if (cancelled) break;
        const t = count === 1 ? 0 : ((i + 0.5) / count) * duration;
        await waitForSeek(clamp(t, 0, Math.max(0, duration - 0.05)));
        if (cancelled) break;
        try {
          ctx.drawImage(video, 0, 0, targetW, targetH);
          captured.push(canvas.toDataURL('image/jpeg', 0.6));
          setFrames([...captured]);
        } catch {
          // Ignore individual frame draw errors.
        }
      }

      if (!cancelled) setLoading(false);
    };

    void extract();

    return () => {
      cancelled = true;
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
    };
  }, [src, duration, frameCount]);

  const timeFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return clamp(((clientX - rect.left) / rect.width) * safeDur, 0, safeDur);
  };

  const applyStart = (nextStart: number) => {
    if (!onRangeChange) return;
    const s = roundTenth(clamp(nextStart, 0, Math.max(0, endSec - minSpanSec)));
    let e = endSec;
    if (maxSpanSec && e - s > maxSpanSec) {
      e = roundTenth(clamp(s + maxSpanSec, s + minSpanSec, safeDur));
    }
    onRangeChange(s, e);
    onSeek?.(s);
  };

  const applyEnd = (nextEnd: number) => {
    if (!onRangeChange) return;
    const e = roundTenth(clamp(nextEnd, Math.min(safeDur, startSec + minSpanSec), safeDur));
    let s = startSec;
    if (maxSpanSec && e - s > maxSpanSec) {
      s = roundTenth(clamp(e - maxSpanSec, 0, e - minSpanSec));
    }
    onRangeChange(s, e);
    onSeek?.(e);
  };

  const handleTrackPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const t = roundTenth(timeFromClientX(e.clientX));
    if (mode === 'playhead') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragTarget('playhead');
      onSeek?.(t);
    } else {
      onSeek?.(t);
    }
  };

  const handleTrackPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || !dragTarget) return;
    const t = timeFromClientX(e.clientX);
    if (dragTarget === 'playhead') onSeek?.(roundTenth(t));
    else if (dragTarget === 'start') applyStart(t);
    else if (dragTarget === 'end') applyEnd(t);
  };

  const handleTrackPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragTarget(null);
  };

  const startHandleDown = (target: 'start' | 'end') => (e: PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragTarget(target);
  };

  const handleMoveFromButton = (target: 'start' | 'end') => (e: PointerEvent<HTMLButtonElement>) => {
    if (disabled || dragTarget !== target) return;
    e.stopPropagation();
    const t = timeFromClientX(e.clientX);
    if (target === 'start') applyStart(t);
    else applyEnd(t);
  };

  const handleUpFromButton = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragTarget(null);
  };

  const handleHandleKey = (target: 'start' | 'end') => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const step = e.shiftKey ? 1 : 0.1;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (target === 'start') applyStart(startSec - step);
      else applyEnd(endSec - step);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (target === 'start') applyStart(startSec + step);
      else applyEnd(endSec + step);
    }
  };

  const startPct = clamp((startSec / safeDur) * 100, 0, 100);
  const endPct = clamp((endSec / safeDur) * 100, startPct, 100);
  const playheadPct = currentTime !== undefined ? clamp((currentTime / safeDur) * 100, 0, 100) : null;

  return (
    <div className="space-y-1.5 select-none">
      <div
        ref={trackRef}
        onPointerDown={handleTrackPointerDown}
        onPointerMove={handleTrackPointerMove}
        onPointerUp={handleTrackPointerUp}
        onPointerCancel={handleTrackPointerUp}
        style={{ height: 64 }}
        aria-label={mode === 'range' ? 'Video filmstrip trim timeline' : 'Video filmstrip scrubber'}
        className={`relative w-full h-16 rounded-md border border-border bg-secondary overflow-visible touch-none ${
          disabled ? 'opacity-60 cursor-not-allowed' : mode === 'playhead' ? 'cursor-ew-resize' : 'cursor-pointer'
        }`}
      >
        {/* Thumbnail Strip */}
        <div className="absolute inset-0 rounded-[5px] overflow-hidden flex bg-black/80">
          {frames.length > 0 ? (
            frames.map((frame, i) => (
              <img
                key={i}
                src={frame}
                alt=""
                draggable={false}
                className="flex-1 h-full object-cover min-w-0 pointer-events-none"
              />
            ))
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[11px] font-mono text-muted-foreground">
              {loading ? 'Sampling frames...' : 'Video timeline'}
            </div>
          )}
        </div>

        {/* Range mode overlays & handles */}
        {mode === 'range' && (
          <>
            <div
              className="absolute inset-y-0 left-0 bg-black/55 rounded-l-[5px] pointer-events-none"
              style={{ width: `${startPct}%` }}
            />
            <div
              className="absolute inset-y-0 right-0 bg-black/55 rounded-r-[5px] pointer-events-none"
              style={{ width: `${100 - endPct}%` }}
            />
            <div
              className="absolute inset-y-0 border-y-2 border-primary pointer-events-none"
              style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
            />

            <button
              type="button"
              disabled={disabled}
              role="slider"
              aria-label="Trim start time"
              aria-valuemin={0}
              aria-valuemax={Number(endSec.toFixed(1))}
              aria-valuenow={Number(startSec.toFixed(1))}
              onPointerDown={startHandleDown('start')}
              onPointerMove={handleMoveFromButton('start')}
              onPointerUp={handleUpFromButton}
              onPointerCancel={handleUpFromButton}
              onKeyDown={handleHandleKey('start')}
              style={{ left: `${startPct}%`, top: -6, bottom: -6 }}
              className="absolute -translate-x-1/2 w-4 min-w-[16px] rounded-sm bg-primary border border-foreground shadow-sm cursor-ew-resize touch-none flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring z-20 before:content-[''] before:absolute before:-inset-x-3.5 before:inset-y-0"
            >
              <span className="w-0.5 h-5 rounded-full bg-primary-foreground/80 pointer-events-none" />
            </button>

            <button
              type="button"
              disabled={disabled}
              role="slider"
              aria-label="Trim end time"
              aria-valuemin={Number(startSec.toFixed(1))}
              aria-valuemax={Number(safeDur.toFixed(1))}
              aria-valuenow={Number(endSec.toFixed(1))}
              onPointerDown={startHandleDown('end')}
              onPointerMove={handleMoveFromButton('end')}
              onPointerUp={handleUpFromButton}
              onPointerCancel={handleUpFromButton}
              onKeyDown={handleHandleKey('end')}
              style={{ left: `${endPct}%`, top: -6, bottom: -6 }}
              className="absolute -translate-x-1/2 w-4 min-w-[16px] rounded-sm bg-primary border border-foreground shadow-sm cursor-ew-resize touch-none flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring z-20 before:content-[''] before:absolute before:-inset-x-3.5 before:inset-y-0"
            >
              <span className="w-0.5 h-5 rounded-full bg-primary-foreground/80 pointer-events-none" />
            </button>
          </>
        )}

        {/* Playhead marker */}
        {playheadPct !== null && (
          <div
            style={{ left: `${playheadPct}%`, top: -4, bottom: -4 }}
            className="absolute w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)] pointer-events-none z-10"
          >
            {mode === 'playhead' && (
              <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-primary border border-foreground shadow" />
            )}
          </div>
        )}
      </div>

      {/* Time Ruler & 0.1s Frame Nudges */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-muted-foreground px-0.5 pt-1">
        {mode === 'range' && onRangeChange ? (
          <div className="inline-flex items-center gap-1">
            <span className="text-[11px] mr-0.5">Start</span>
            <ActionTooltip label="Nudge start -0.1s">
              <button
                type="button"
                aria-label="Nudge start backward 0.1 seconds"
                disabled={disabled || startSec <= 0}
                onClick={() => applyStart(startSec - 0.1)}
                className="min-h-[44px] min-w-[44px] px-2 rounded border border-border bg-background text-[11px] text-foreground hover:border-foreground/45 disabled:opacity-40"
              >
                -0.1s
              </button>
            </ActionTooltip>
            <ActionTooltip label="Nudge start +0.1s">
              <button
                type="button"
                aria-label="Nudge start forward 0.1 seconds"
                disabled={disabled || endSec - startSec <= minSpanSec}
                onClick={() => applyStart(startSec + 0.1)}
                className="min-h-[44px] min-w-[44px] px-2 rounded border border-border bg-background text-[11px] text-foreground hover:border-foreground/45 disabled:opacity-40"
              >
                +0.1s
              </button>
            </ActionTooltip>
          </div>
        ) : mode === 'playhead' && onSeek ? (
          <div className="inline-flex items-center gap-1">
            <ActionTooltip label="Step back 0.1s">
              <button
                type="button"
                aria-label="Step back 0.1 seconds"
                disabled={disabled || (currentTime ?? 0) <= 0}
                onClick={() => onSeek(roundTenth(clamp((currentTime ?? 0) - 0.1, 0, safeDur)))}
                className="min-h-[44px] min-w-[44px] px-2.5 rounded border border-border bg-background text-[11px] text-foreground hover:border-foreground/45 disabled:opacity-40"
              >
                -0.1s
              </button>
            </ActionTooltip>
            <ActionTooltip label="Step forward 0.1s">
              <button
                type="button"
                aria-label="Step forward 0.1 seconds"
                disabled={disabled || (currentTime ?? 0) >= safeDur}
                onClick={() => onSeek(roundTenth(clamp((currentTime ?? 0) + 0.1, 0, safeDur)))}
                className="min-h-[44px] min-w-[44px] px-2.5 rounded border border-border bg-background text-[11px] text-foreground hover:border-foreground/45 disabled:opacity-40"
              >
                +0.1s
              </button>
            </ActionTooltip>
          </div>
        ) : (
          <span>0:00.0</span>
        )}

        <span className="hidden sm:inline">
          0:00.0 · {formatTimeSeconds(safeDur / 2)} · {formatTimeSeconds(safeDur)}
        </span>

        {mode === 'range' && onRangeChange ? (
          <div className="inline-flex items-center gap-1 ml-auto">
            <span className="text-[11px] mr-0.5">End</span>
            <ActionTooltip label="Nudge end -0.1s">
              <button
                type="button"
                aria-label="Nudge end backward 0.1 seconds"
                disabled={disabled || endSec - startSec <= minSpanSec}
                onClick={() => applyEnd(endSec - 0.1)}
                className="min-h-[44px] min-w-[44px] px-2 rounded border border-border bg-background text-[11px] text-foreground hover:border-foreground/45 disabled:opacity-40"
              >
                -0.1s
              </button>
            </ActionTooltip>
            <ActionTooltip label="Nudge end +0.1s">
              <button
                type="button"
                aria-label="Nudge end forward 0.1 seconds"
                disabled={disabled || endSec >= safeDur}
                onClick={() => applyEnd(endSec + 0.1)}
                className="min-h-[44px] min-w-[44px] px-2 rounded border border-border bg-background text-[11px] text-foreground hover:border-foreground/45 disabled:opacity-40"
              >
                +0.1s
              </button>
            </ActionTooltip>
          </div>
        ) : (
          <span>{formatTimeSeconds(safeDur)}</span>
        )}
      </div>
    </div>
  );
}

export default FilmstripTimeline;
