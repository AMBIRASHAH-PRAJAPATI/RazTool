import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  GripVertical,
  MoreHorizontal,
  Plus,
  RotateCw,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { AppDialog } from '@/components/ui/dialog';
import { ActionTooltip } from '@/components/ui/tooltip';
import { MediaThumbSkeleton } from '@/components/ui/skeleton';
import { attachSortableItem, useSortableBoard } from '@/lib/useSortableBoard';
import { renderSinglePdfPagePreview } from '@/lib/pdfJsLoader';

export interface BoardPageItem {
  id: string;
  sourceId: string;
  sourceFile: File;
  sourceName: string;
  sourcePageNum: number;
  rotation: 0 | 90 | 180 | 270;
  thumbUrl?: string;
  thumbLoading?: boolean;
}

export interface VisualPageBoardProps {
  pages: BoardPageItem[];
  selectedIds: Set<string>;
  busy: boolean;
  onToggleSelect: (id: string, checked: boolean) => void;
  onClearSelection: () => void;
  onSelectAll: () => void;
  onReorder?: (fromId: string, toId: string) => void;
  onMoveRelative?: (id: string, delta: -1 | 1) => void;
  onRotate: (ids: string[]) => void;
  onDuplicate?: (id: string) => void;
  onDelete?: (ids: string[]) => void;
  onAddClick?: () => void;
  showAddTile?: boolean;
  selectionMode?: 'bulk' | 'include';
  allowReorder?: boolean;
  emptyHint?: string;
  boardKey?: string;
  announcement?: string;
}

const DEFAULT_BOARD_KEY = 'razwebtools-visual-page-board';

const PageCard: React.FC<{
  page: BoardPageItem;
  index: number;
  total: number;
  checked: boolean;
  selected: boolean;
  dimmed: boolean;
  allowReorder: boolean;
  boardKey: string;
  busy: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  isRemoving: boolean;
  onToggleSelect: (checked: boolean) => void;
  onMoveRelative?: (delta: -1 | 1) => void;
  onRotate: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
  onZoom: () => void;
  cardRef: (el: HTMLDivElement | null) => void;
}> = ({
  page,
  index,
  total,
  checked,
  selected,
  dimmed,
  allowReorder,
  boardKey,
  busy,
  isDragging,
  isDropTarget,
  isRemoving,
  onToggleSelect,
  onMoveRelative,
  onRotate,
  onDuplicate,
  onDelete,
  onZoom,
  cardRef,
}) => {
  const elRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!allowReorder) return;
    return attachSortableItem(elRef.current, handleRef.current, boardKey, page.id, busy);
  }, [allowReorder, boardKey, page.id, busy]);

  return (
    <div
      ref={(node) => {
        elRef.current = node;
        cardRef(node);
      }}
      data-page-id={page.id}
      inert={isRemoving || undefined}
      className={cn(
        'group relative flex flex-col rounded-lg border bg-card transition-[transform,opacity,border-color,box-shadow] duration-[var(--duration-base)] ease-[var(--ease-out)]',
        selected
          ? 'border-primary ring-2 ring-primary/25 bg-primary-soft/15'
          : isDropTarget
            ? 'border-primary ring-2 ring-primary/45 scale-[1.01]'
            : 'border-border-control/45 hover:border-border-strong',
        dimmed && 'opacity-50',
        isDragging && 'scale-[1.03] opacity-55 shadow-[var(--shadow-floating)]',
        isRemoving && 'scale-95 opacity-0 pointer-events-none'
      )}
    >
      {/* Top overlay row: Checkbox + index pill left | Drag handle + rotation badge right */}
      <div className="flex items-center justify-between gap-1 px-2 pt-2 pb-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <Checkbox
            checked={checked}
            disabled={busy}
            aria-label={`Select page ${index + 1} (${page.sourceName}, page ${page.sourcePageNum})`}
            onCheckedChange={(state) => onToggleSelect(state === true)}
          />
          <span className="inline-flex min-w-[22px] h-5 items-center justify-center rounded-[4px] bg-surface-subtle px-1.5 font-mono text-[11px] font-semibold text-foreground tabular-nums">
            {index + 1}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {page.rotation !== 0 && (
            <span className="rounded-[4px] bg-primary-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary-ink tabular-nums">
              {page.rotation}°
            </span>
          )}
          {allowReorder && (
            <ActionTooltip label="Drag to reorder">
              <button
                ref={handleRef}
                type="button"
                disabled={busy}
                aria-label={`Reorder handle for page ${index + 1}`}
                style={{ touchAction: 'none' }}
                className="inline-flex size-7 items-center justify-center rounded-[5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40"
              >
                <GripVertical className="size-3.5" />
              </button>
            </ActionTooltip>
          )}
        </div>
      </div>

      {/* Real page thumbnail stage */}
      <button
        type="button"
        disabled={busy}
        onClick={onZoom}
        aria-label={`Preview page ${index + 1} from ${page.sourceName}`}
        className="relative mx-2 mb-1.5 aspect-[3/4] overflow-hidden rounded-[6px] bg-surface-sunken p-2 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1"
      >
        {page.thumbUrl ? (
          <img
            src={page.thumbUrl}
            alt={`${page.sourceName} page ${page.sourcePageNum}`}
            draggable={false}
            style={{
              transform:
                page.rotation === 90 || page.rotation === 270
                  ? `rotate(${page.rotation}deg) scale(0.75)`
                  : page.rotation === 180
                    ? 'rotate(180deg)'
                    : undefined,
            }}
            className="max-w-full max-h-full w-auto h-auto object-contain rounded-[2px] shadow-[var(--shadow-bench)] transition-transform duration-200 pointer-events-none"
          />
        ) : page.thumbLoading ? (
          <MediaThumbSkeleton className="w-full h-full rounded-[6px]" />
        ) : (
          <div className="flex flex-col items-center gap-1.5 text-muted-foreground">
            <FileText className="size-7 stroke-[1.5]" />
            <span className="font-mono text-[11px] tabular-nums">p.{page.sourcePageNum}</span>
          </div>
        )}

        {/* Quick hover/focus dock */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-surface-elevated/92 border border-border-control/35 px-2 py-0.5 text-[10px] font-medium text-foreground opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity inline-flex items-center gap-1 shadow-[var(--shadow-bench)]"
        >
          <ZoomIn className="size-3" />
          Zoom
        </span>
      </button>

      {/* Bottom caption + resting affordance cue (accessible overflow menu) */}
      <div className="flex items-center justify-between gap-1 border-t border-border-subtle px-2 py-1.5">
        <div className="min-w-0 flex-1">
          <p
            className="truncate font-mono text-[11px] font-medium text-foreground"
            title={page.sourceName}
          >
            {page.sourceName}
          </p>
          <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
            p.{page.sourcePageNum}
          </p>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={busy}
              aria-label={`Actions for page ${index + 1}`}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40"
            >
              <MoreHorizontal className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onZoom}>
              <ZoomIn />
              Preview larger
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onRotate}>
              <RotateCw />
              Rotate 90°
            </DropdownMenuItem>
            {onDuplicate && (
              <DropdownMenuItem onSelect={onDuplicate}>
                <Copy />
                Duplicate page
              </DropdownMenuItem>
            )}
            {allowReorder && onMoveRelative && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={index === 0} onSelect={() => onMoveRelative(-1)}>
                  <ArrowLeft />
                  Move earlier
                </DropdownMenuItem>
                <DropdownMenuItem disabled={index === total - 1} onSelect={() => onMoveRelative(1)}>
                  <ArrowRight />
                  Move later
                </DropdownMenuItem>
              </>
            )}
            {onDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                  <Trash2 />
                  Remove page
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
};

/**
 * Reusable real per-page visual organizer backed by `@atlaskit/pragmatic-drag-and-drop`.
 * Includes checkboxes, floating Bulk Action Bar, resting overflow affordance,
 * zoom lightbox, delete collapse with focus transfer, and polite live region announcements.
 */
export const VisualPageBoard: React.FC<VisualPageBoardProps> = ({
  pages,
  selectedIds,
  busy,
  onToggleSelect,
  onClearSelection,
  onSelectAll,
  onReorder,
  onMoveRelative,
  onRotate,
  onDuplicate,
  onDelete,
  onAddClick,
  showAddTile = true,
  selectionMode = 'bulk',
  allowReorder = true,
  emptyHint,
  boardKey = DEFAULT_BOARD_KEY,
  announcement = '',
}) => {
  const { draggingId, overId } = useSortableBoard(
    boardKey,
    busy || !allowReorder || !onReorder,
    (fromId, toId) => onReorder?.(fromId, toId)
  );
  const [removingIds, setRemovingIds] = useState<Set<string>>(new Set());
  const [zoomIdx, setZoomIdx] = useState<number | null>(null);
  const [zoomUrl, setZoomUrl] = useState<string>('');
  const [zoomLoading, setZoomLoading] = useState(false);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const zoomUrlRef = useRef<string>('');

  const selectedCount = selectedIds.size;
  const activeZoomPage = zoomIdx !== null ? pages[zoomIdx] ?? null : null;

  // Render crisp high-res preview when lightbox opens
  useEffect(() => {
    if (!activeZoomPage) {
      if (zoomUrlRef.current) {
        URL.revokeObjectURL(zoomUrlRef.current);
        zoomUrlRef.current = '';
      }
      setZoomUrl('');
      return;
    }

    let cancelled = false;
    setZoomLoading(true);
    renderSinglePdfPagePreview(activeZoomPage.sourceFile, activeZoomPage.sourcePageNum, 960)
      .then((info) => {
        if (cancelled) {
          if (info.thumbUrl) URL.revokeObjectURL(info.thumbUrl);
          return;
        }
        if (zoomUrlRef.current) URL.revokeObjectURL(zoomUrlRef.current);
        zoomUrlRef.current = info.thumbUrl;
        setZoomUrl(info.thumbUrl);
      })
      .catch(() => {
        if (!cancelled) setZoomUrl(activeZoomPage.thumbUrl ?? '');
      })
      .finally(() => {
        if (!cancelled) setZoomLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeZoomPage]);

  const handleAnimatedDelete = (ids: string[]) => {
    if (!onDelete || ids.length === 0 || busy) return;
    // Pick next focus target before removing
    const firstRemovedIdx = pages.findIndex((p) => ids.includes(p.id));
    const remaining = pages.filter((p) => !ids.includes(p.id));
    const nextFocusId =
      remaining[Math.min(Math.max(0, firstRemovedIdx), remaining.length - 1)]?.id ?? null;

    setRemovingIds(new Set(ids));
    window.setTimeout(() => {
      onDelete(ids);
      setRemovingIds(new Set());
      if (nextFocusId) {
        window.requestAnimationFrame(() => {
          const targetEl = cardRefs.current.get(nextFocusId);
          targetEl?.querySelector<HTMLElement>('button')?.focus();
        });
      }
    }, 200);
  };

  const hintText =
    emptyHint ??
    (selectionMode === 'include'
      ? 'Check pages to include · Click a page to preview larger'
      : 'Drag handles to reorder · Check pages for bulk actions');

  return (
    <div className="relative space-y-3">
      {/* Polite live region mounted before updates */}
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>

      {/* Selection summary line when helpful */}
      {pages.length > 0 && (
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{hintText}</span>
          <button
            type="button"
            disabled={busy}
            onClick={selectedCount === pages.length ? onClearSelection : onSelectAll}
            className="font-medium text-primary-ink hover:underline underline-offset-2 whitespace-nowrap min-h-[32px] px-1"
          >
            {selectedCount === pages.length ? 'Deselect all' : 'Select all'}
          </button>
        </div>
      )}

      {/* Real per-page thumbnail grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
        {pages.map((page, idx) => {
          const isSelected = selectedIds.has(page.id);
          return (
            <PageCard
              key={page.id}
              page={page}
              index={idx}
              total={pages.length}
              checked={isSelected}
              selected={selectionMode === 'bulk' ? isSelected : false}
              dimmed={selectionMode === 'include' && !isSelected}
              allowReorder={allowReorder && Boolean(onReorder)}
              boardKey={boardKey}
              busy={busy}
              isDragging={draggingId === page.id}
              isDropTarget={overId === page.id && draggingId !== page.id}
              isRemoving={removingIds.has(page.id)}
              onToggleSelect={(checked) => onToggleSelect(page.id, checked)}
              onMoveRelative={onMoveRelative ? (delta) => onMoveRelative(page.id, delta) : undefined}
              onRotate={() => onRotate([page.id])}
              onDuplicate={onDuplicate ? () => onDuplicate(page.id) : undefined}
              onDelete={onDelete ? () => handleAnimatedDelete([page.id]) : undefined}
              onZoom={() => setZoomIdx(idx)}
              cardRef={(el) => {
                if (el) cardRefs.current.set(page.id, el);
                else cardRefs.current.delete(page.id);
              }}
            />
          );
        })}

        {/* Dashed + Add PDFs tile matching sibling card height */}
        {showAddTile && onAddClick && (
          <button
            type="button"
            disabled={busy}
            onClick={onAddClick}
            className="h-full min-h-[220px] rounded-lg border-[1.5px] border-dashed border-border-control bg-transparent text-muted-foreground hover:border-primary hover:bg-primary-soft/25 hover:text-foreground transition-[border-color,background-color,color] flex flex-col items-center justify-center gap-2 p-4 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:opacity-50"
          >
            <Plus className="size-5" />
            <span className="text-xs font-semibold">Add PDFs</span>
            <span className="font-mono text-[11px]">PDF</span>
          </button>
        )}
      </div>

      {/* Animated Floating Bulk Action Bar */}
      {selectionMode === 'bulk' && selectedCount > 0 && (
        <div
          role="toolbar"
          aria-label="Bulk page actions"
          className="sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[var(--z-sticky)] mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-1.5 rounded-full border border-border-control/50 bg-surface-elevated px-3 py-1.5 shadow-[var(--shadow-floating)] animate-rb-dialog-in"
        >
          <span className="px-2 font-mono text-xs font-semibold text-foreground tabular-nums whitespace-nowrap">
            {selectedCount} selected
          </span>
          <span className="h-4 w-px bg-border-subtle" aria-hidden="true" />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => onRotate(Array.from(selectedIds))}
            className="rounded-full"
          >
            <RotateCw className="size-3.5" />
            Rotate
          </Button>
          {onDelete && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => handleAnimatedDelete(Array.from(selectedIds))}
              className="rounded-full text-destructive-ink hover:bg-destructive-soft hover:text-destructive-ink"
            >
              <Trash2 className="size-3.5" />
              Delete
            </Button>
          )}
          <ActionTooltip label="Clear selection">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Clear selection"
              onClick={onClearSelection}
              className="size-8 min-h-[32px] min-w-[32px] rounded-full"
            >
              <X className="size-3.5" />
            </Button>
          </ActionTooltip>
        </div>
      )}

      {/* Zoom Lightbox */}
      <AppDialog
        open={activeZoomPage !== null}
        onClose={() => setZoomIdx(null)}
        ariaLabel={activeZoomPage ? `Preview page ${(zoomIdx ?? 0) + 1}` : 'Page preview'}
        maxWidthClassName="max-w-3xl"
      >
        {activeZoomPage && zoomIdx !== null && (
          <>
            <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-mono text-xs font-semibold text-foreground">
                  {activeZoomPage.sourceName}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  Original page {activeZoomPage.sourcePageNum}
                  {activeZoomPage.rotation ? ` · Rotated ${activeZoomPage.rotation}°` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <ActionTooltip label="Previous page">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Previous page"
                    disabled={zoomIdx <= 0}
                    onClick={() => setZoomIdx((i) => (i !== null && i > 0 ? i - 1 : i))}
                  >
                    <ChevronLeft className="size-4" />
                  </Button>
                </ActionTooltip>
                <span className="px-1 font-mono text-xs font-medium text-foreground tabular-nums">
                  {zoomIdx + 1} / {pages.length}
                </span>
                <ActionTooltip label="Next page">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Next page"
                    disabled={zoomIdx >= pages.length - 1}
                    onClick={() =>
                      setZoomIdx((i) => (i !== null && i < pages.length - 1 ? i + 1 : i))
                    }
                  >
                    <ChevronRight className="size-4" />
                  </Button>
                </ActionTooltip>
                <ActionTooltip label="Rotate 90°">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Rotate 90 degrees"
                    onClick={() => onRotate([activeZoomPage.id])}
                  >
                    <RotateCw className="size-4" />
                  </Button>
                </ActionTooltip>
                <ActionTooltip label="Close preview">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Close preview"
                    onClick={() => setZoomIdx(null)}
                  >
                    <X className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-surface-sunken p-4 flex items-center justify-center min-h-[320px]">
              {zoomLoading ? (
                <MediaThumbSkeleton className="w-[340px] max-w-full aspect-[3/4] rounded-md" />
              ) : zoomUrl ? (
                <img
                  src={zoomUrl}
                  alt={`${activeZoomPage.sourceName} page ${activeZoomPage.sourcePageNum}`}
                  style={{
                    transform: activeZoomPage.rotation
                      ? `rotate(${activeZoomPage.rotation}deg)`
                      : undefined,
                  }}
                  className="max-h-[65dvh] w-auto object-contain rounded-[4px] bg-white shadow-[var(--shadow-floating)] transition-transform duration-200"
                />
              ) : (
                <FileText className="size-10 text-muted-foreground" />
              )}
            </div>
          </>
        )}
      </AppDialog>
    </div>
  );
};
