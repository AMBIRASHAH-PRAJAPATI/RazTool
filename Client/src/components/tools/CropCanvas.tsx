import React, { useRef } from 'react';

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type DragHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

interface CropCanvasOverlayProps {
  mediaWidth: number;
  mediaHeight: number;
  crop: CropRect;
  minSize?: number;
  evenPixels?: boolean;
  disabled?: boolean;
  onChange: (next: CropRect) => void;
}

function snap(val: number, evenPixels: boolean): number {
  const r = Math.round(val);
  return evenPixels ? (r % 2 === 0 ? r : r - 1) : r;
}

const HANDLES: { id: Exclude<DragHandle, 'move'>; style: React.CSSProperties; cursor: string; label: string }[] = [
  { id: 'nw', style: { top: 0, left: 0, transform: 'translate(-50%, -50%)' }, cursor: 'nwse-resize', label: 'Resize top-left corner' },
  { id: 'n', style: { top: 0, left: '50%', transform: 'translate(-50%, -50%)' }, cursor: 'ns-resize', label: 'Resize top edge' },
  { id: 'ne', style: { top: 0, left: '100%', transform: 'translate(-50%, -50%)' }, cursor: 'nesw-resize', label: 'Resize top-right corner' },
  { id: 'e', style: { top: '50%', left: '100%', transform: 'translate(-50%, -50%)' }, cursor: 'ew-resize', label: 'Resize right edge' },
  { id: 'se', style: { top: '100%', left: '100%', transform: 'translate(-50%, -50%)' }, cursor: 'nwse-resize', label: 'Resize bottom-right corner' },
  { id: 's', style: { top: '100%', left: '50%', transform: 'translate(-50%, -50%)' }, cursor: 'ns-resize', label: 'Resize bottom edge' },
  { id: 'sw', style: { top: '100%', left: 0, transform: 'translate(-50%, -50%)' }, cursor: 'nesw-resize', label: 'Resize bottom-left corner' },
  { id: 'w', style: { top: '50%', left: 0, transform: 'translate(-50%, -50%)' }, cursor: 'ew-resize', label: 'Resize left edge' },
];

/**
 * Interactive crop rectangle overlay placed inside a `relative inline-block` image/video wrapper.
 * Supports move-drag, 8 resize handles, rule-of-thirds guides, live W×H readout, and arrow-key nudging.
 */
const CropCanvasOverlay: React.FC<CropCanvasOverlayProps> = ({
  mediaWidth,
  mediaHeight,
  crop,
  minSize = 32,
  evenPixels = false,
  disabled = false,
  onChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    handle: DragHandle;
    startClientX: number;
    startClientY: number;
    startCrop: CropRect;
    scaleX: number;
    scaleY: number;
  } | null>(null);

  if (mediaWidth <= 0 || mediaHeight <= 0) return null;

  const beginDrag = (handle: DragHandle, e: React.PointerEvent<HTMLElement>) => {
    if (disabled) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragStateRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCrop: { ...crop },
      scaleX: mediaWidth / rect.width,
      scaleY: mediaHeight / rect.height,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragStateRef.current;
    if (!drag || disabled) return;
    const dx = (e.clientX - drag.startClientX) * drag.scaleX;
    const dy = (e.clientY - drag.startClientY) * drag.scaleY;
    const s = drag.startCrop;
    const min = Math.min(minSize, mediaWidth, mediaHeight);

    let x = s.x;
    let y = s.y;
    let w = s.w;
    let h = s.h;

    if (drag.handle === 'move') {
      x = Math.max(0, Math.min(mediaWidth - s.w, s.x + dx));
      y = Math.max(0, Math.min(mediaHeight - s.h, s.y + dy));
    } else {
      if (drag.handle.includes('w')) {
        const nextX = Math.max(0, Math.min(s.x + s.w - min, s.x + dx));
        w = s.w + (s.x - nextX);
        x = nextX;
      }
      if (drag.handle.includes('e')) {
        w = Math.max(min, Math.min(mediaWidth - s.x, s.w + dx));
      }
      if (drag.handle.includes('n')) {
        const nextY = Math.max(0, Math.min(s.y + s.h - min, s.y + dy));
        h = s.h + (s.y - nextY);
        y = nextY;
      }
      if (drag.handle.includes('s')) {
        h = Math.max(min, Math.min(mediaHeight - s.y, s.h + dy));
      }
    }

    const snappedX = Math.max(0, snap(x, evenPixels));
    const snappedY = Math.max(0, snap(y, evenPixels));
    const snappedW = Math.max(min, Math.min(mediaWidth - snappedX, snap(w, evenPixels)));
    const snappedH = Math.max(min, Math.min(mediaHeight - snappedY, snap(h, evenPixels)));

    onChange({ x: snappedX, y: snappedY, w: snappedW, h: snappedH });
  };

  const endDrag = () => {
    dragStateRef.current = null;
  };

  const handleBoxKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step = e.shiftKey ? 10 : evenPixels ? 2 : 1;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;

    e.preventDefault();
    const nx = Math.max(0, Math.min(mediaWidth - crop.w, crop.x + dx));
    const ny = Math.max(0, Math.min(mediaHeight - crop.h, crop.y + dy));
    onChange({ ...crop, x: snap(nx, evenPixels), y: snap(ny, evenPixels) });
  };

  const leftPct = (crop.x / mediaWidth) * 100;
  const topPct = (crop.y / mediaHeight) * 100;
  const widthPct = (crop.w / mediaWidth) * 100;
  const heightPct = (crop.h / mediaHeight) * 100;

  return (
    <div ref={containerRef} className="absolute inset-0 select-none overflow-hidden">
      <div
        role="region"
        tabIndex={disabled ? -1 : 0}
        aria-label={`Crop area ${crop.w} by ${crop.h} pixels at X ${crop.x}, Y ${crop.y}. Drag to move or use arrow keys to nudge.`}
        onPointerDown={(e) => beginDrag('move', e)}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={handleBoxKeyDown}
        style={{
          left: `${leftPct}%`,
          top: `${topPct}%`,
          width: `${widthPct}%`,
          height: `${heightPct}%`,
          touchAction: 'none',
        }}
        className="absolute border-2 border-primary shadow-[0_0_0_9999px_rgba(0,0,0,0.52)] cursor-move focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* Rule-of-thirds guides */}
        <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
          <div className="absolute top-1/3 left-0 right-0 h-px bg-white/45" />
          <div className="absolute top-2/3 left-0 right-0 h-px bg-white/45" />
          <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/45" />
          <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/45" />
        </div>

        {/* Live dimensions pill */}
        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-primary text-primary-foreground rounded-xs pointer-events-none">
          {crop.w}×{crop.h}
        </span>

        {/* 8 touch-friendly resize handles */}
        {!disabled &&
          HANDLES.map((h) => (
            <button
              key={h.id}
              type="button"
              aria-label={h.label}
              onPointerDown={(e) => beginDrag(h.id, e)}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              style={{ ...h.style, cursor: h.cursor, touchAction: 'none' }}
              className="absolute w-9 h-9 flex items-center justify-center bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
            >
              <span className="w-3 h-3 rounded-full bg-primary border-2 border-foreground shadow" />
            </button>
          ))}
      </div>
    </div>
  );
};

export default CropCanvasOverlay;
