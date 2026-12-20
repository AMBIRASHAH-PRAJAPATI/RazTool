import React, { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';

interface ImageCompareStageProps {
  beforeUrl: string;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  beforeLabel?: string;
  afterLabel?: string;
  caption?: string;
  comparePct: number;
  onComparePctChange: (pct: number) => void;
}

export const ImageCompareStage: React.FC<ImageCompareStageProps> = ({
  beforeUrl,
  canvasRef,
  beforeLabel = 'Original',
  afterLabel = 'Enhanced',
  caption = 'Drag divider to compare',
  comparePct,
  onComparePctChange,
}) => {
  const [dragging, setDragging] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const updateFromPointer = (clientX: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0) return;
    const next = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    onComparePctChange(next);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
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
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromPointer(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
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
        <span>{caption}</span>
        <div className="flex items-center gap-2">
          <span>{Math.round(comparePct)}% {afterLabel.toLowerCase()}</span>
          <button
            type="button"
            aria-pressed={zoomed}
            onClick={() => setZoomed((z) => !z)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-mono transition-colors min-h-[30px] ${
              zoomed
                ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                : 'bg-background text-foreground border-border hover:border-foreground/40'
            }`}
          >
            {zoomed ? <ZoomOut className="w-3 h-3" /> : <ZoomIn className="w-3 h-3" />}
            <span>{zoomed ? 'Fit' : '2× Inspect'}</span>
          </button>
        </div>
      </div>
      <div
        className={`flex bg-secondary/40 rounded-md p-3 ${
          zoomed ? 'overflow-auto max-h-[420px] items-start justify-start' : 'justify-center'
        }`}
      >
        <div
          ref={stageRef}
          role="slider"
          tabIndex={0}
          aria-label={`Before and after ${afterLabel.toLowerCase()} comparison slider`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(comparePct)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
          style={zoomed ? { width: '180%', maxWidth: 'none' } : undefined}
          className="relative inline-block leading-none overflow-hidden rounded border border-border select-none touch-none cursor-ew-resize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
            className="absolute inset-0 w-full h-full block pointer-events-none"
          />
          <div
            aria-hidden="true"
            style={{ left: `${comparePct}%` }}
            className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)] pointer-events-none"
          >
            <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-primary border border-foreground text-primary-foreground text-[10px] font-mono font-bold flex items-center justify-center shadow">
              ↔
            </span>
          </div>
          <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px] font-mono pointer-events-none">
            {afterLabel}
          </span>
          <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px] font-mono pointer-events-none">
            {beforeLabel}
          </span>
        </div>
      </div>
    </div>
  );
};
