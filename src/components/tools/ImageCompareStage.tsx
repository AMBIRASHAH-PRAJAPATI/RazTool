import React, { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ArrowLeftRight, ZoomIn, ZoomOut } from 'lucide-react';
import { ActionTooltip } from '@/components/ui/tooltip';

interface ImageCompareStageProps {
  beforeUrl: string;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  beforeLabel?: string;
  afterLabel?: string;
  caption?: string;
  comparePct: number;
  onComparePctChange: (pct: number) => void;
  /** Optional controls placed at the left of the compare header bar. */
  toolbarLeft?: React.ReactNode;
  /** When true, clicking the stage samples normalized coordinates instead of dragging the split. */
  pickMode?: boolean;
  onPickPoint?: (xRatio: number, yRatio: number) => void;
}

export const ImageCompareStage: React.FC<ImageCompareStageProps> = ({
  beforeUrl,
  canvasRef,
  beforeLabel = 'Original',
  afterLabel = 'Enhanced',
  caption = 'Drag divider to compare',
  comparePct,
  onComparePctChange,
  toolbarLeft,
  pickMode = false,
  onPickPoint,
}) => {
  const [dragging, setDragging] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const ratioFromPointer = (clientX: number, clientY: number) => {
    const stage = stageRef.current;
    if (!stage) return null;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const updateFromPointer = (clientX: number) => {
    const pos = ratioFromPointer(clientX, 0);
    if (!pos) return;
    onComparePctChange(pos.x * 100);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (pickMode) return;
    const step = e.shiftKey ? 10 : 2;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onComparePctChange(Math.max(0, comparePct - step));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onComparePctChange(Math.min(100, comparePct + step));
    }
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (pickMode && onPickPoint) {
      const pos = ratioFromPointer(e.clientX, e.clientY);
      if (pos) onPickPoint(pos.x, pos.y);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromPointer(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (pickMode || !dragging) return;
    updateFromPointer(e.clientX);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {toolbarLeft}
          <span>{caption}</span>
        </div>
        <div className="flex items-center gap-2 ml-auto shrink-0">
          {!pickMode && (
            <span>{Math.round(comparePct)}% {afterLabel.toLowerCase()}</span>
          )}
        </div>
      </div>
      <div className="relative rounded-lg bg-surface-sunken overflow-hidden">
        <ActionTooltip label={zoomed ? 'Fit preview to panel' : 'Zoom in 2× to inspect edges'}>
          <button
            type="button"
            aria-pressed={zoomed}
            aria-label={zoomed ? 'Fit preview' : 'Zoom 2×'}
            onClick={() => setZoomed((z) => !z)}
            className={`absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-full text-[11px] font-mono font-semibold backdrop-blur-md transition-colors cursor-pointer shadow-sm ${
              zoomed
                ? 'bg-primary/90 text-primary-foreground hover:bg-primary'
                : 'bg-black/45 text-white hover:bg-black/65'
            }`}
          >
            {zoomed ? <ZoomOut className="size-3.5" /> : <ZoomIn className="size-3.5" />}
            <span>{zoomed ? '1×' : '2×'}</span>
          </button>
        </ActionTooltip>
        <div
          className={`flex p-3 ${
            zoomed ? 'overflow-auto max-h-[420px] items-start justify-start' : 'justify-center'
          }`}
        >
        <div
          ref={stageRef}
          role={pickMode ? 'button' : 'slider'}
          tabIndex={0}
          aria-label={
            pickMode
              ? 'Click a background pixel on the photo to sample its color'
              : `Before and after ${afterLabel.toLowerCase()} comparison slider`
          }
          aria-valuemin={pickMode ? undefined : 0}
          aria-valuemax={pickMode ? undefined : 100}
          aria-valuenow={pickMode ? undefined : Math.round(comparePct)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
          style={zoomed ? { width: '180%', maxWidth: 'none' } : undefined}
          className={`relative inline-block leading-none overflow-hidden rounded border select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            pickMode ? 'border-primary cursor-crosshair' : 'border-border-subtle cursor-ew-resize'
          }`}
        >
          <img
            src={beforeUrl}
            alt={beforeLabel}
            draggable={false}
            className={`${
              zoomed ? 'w-full h-auto max-w-none' : 'max-h-[360px] max-w-full w-auto h-auto'
            } block pointer-events-none`}
          />
          <canvas
            ref={canvasRef}
            aria-label={`${afterLabel} preview`}
            style={{ clipPath: `inset(0 ${100 - comparePct}% 0 0)` }}
            className={`absolute inset-0 w-full h-full block pointer-events-none ${
              pickMode ? 'opacity-0' : ''
            }`}
          />
          {!pickMode && (
            <>
              <div
                aria-hidden="true"
                style={{ left: `${comparePct}%` }}
                className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)] pointer-events-none"
              >
                <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-primary border-2 border-card text-primary-foreground flex items-center justify-center shadow">
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </span>
              </div>
              <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px] font-mono pointer-events-none">
                {afterLabel}
              </span>
              <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px] font-mono pointer-events-none">
                {beforeLabel}
              </span>
            </>
          )}
          {pickMode && (
            <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-primary text-primary-foreground text-[10px] font-mono font-semibold pointer-events-none">
              Click backdrop pixel
            </span>
          )}
        </div>
        </div>
      </div>
    </div>
  );
};
