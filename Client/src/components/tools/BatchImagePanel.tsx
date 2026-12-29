import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  GripVertical,
  PackageCheck,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip } from '@/components/ui/tooltip';
import { useDragReorder } from '@/lib/useDragReorder';
import type { BatchQueueItem, BatchResultItem } from '@/lib/useImageBatch';
import { downloadBlob } from '@/lib/imageUtils';
import { captureEvent } from '@/lib/posthog';
import { formatBytes } from './ToolWorkspaceShell';

interface BatchImagePanelProps {
  items: BatchQueueItem[];
  results: BatchResultItem[];
  zipBlob: Blob | null;
  zipFilename: string;
  processing: boolean;
  progress: { done: number; total: number };
  isStale: boolean;
  accept: string;
  onAddFiles: (files: FileList | File[]) => void;
  onRemoveItem: (id: string) => void;
  onReorderItem?: (fromIndex: number, toIndex: number) => void;
  onClearAll: () => void;
}

export const BatchImagePanel: React.FC<BatchImagePanelProps> = ({
  items,
  results,
  zipBlob,
  zipFilename,
  processing,
  progress,
  isStale,
  accept,
  onAddFiles,
  onRemoveItem,
  onReorderItem,
  onClearAll,
}) => {
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [inspectView, setInspectView] = useState<'original' | 'processed'>('original');
  const [inspectDims, setInspectDims] = useState<{ w: number; h: number } | null>(null);

  const canReorder = Boolean(onReorderItem);
  const { dragIdx, dragOverIdx, getItemDragProps } = useDragReorder(
    processing || !canReorder,
    (from, to) => onReorderItem?.(from, to)
  );

  const totalInputBytes = items.reduce((s, i) => s + i.file.size, 0);
  const totalOutputBytes = results.reduce((s, r) => s + r.size, 0);
  const savedPct =
    totalInputBytes > 0 && results.length > 0
      ? Math.round(((totalInputBytes - totalOutputBytes) / totalInputBytes) * 100)
      : 0;

  const inspectItem = useMemo(
    () => items.find((i) => i.id === inspectId) ?? null,
    [items, inspectId]
  );
  const inspectResult = useMemo(
    () => (!isStale && inspectId ? results.find((r) => r.id === inspectId) ?? null : null),
    [results, inspectId, isStale]
  );

  useEffect(() => {
    if (inspectId && !inspectItem) {
      setInspectId(null);
    }
  }, [inspectId, inspectItem]);

  useEffect(() => {
    if (!inspectId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectId]);

  const openInspect = (id: string, defaultTab: 'original' | 'processed' = 'original') => {
    setInspectDims(null);
    setInspectView(defaultTab);
    setInspectId(id);
  };

  return (
    <div className="space-y-4">
      {/* Queue Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
        <div className="min-w-0">
          <p className="text-sm font-mono font-semibold text-foreground">
            Batch queue ({items.length} {items.length === 1 ? 'image' : 'images'} ·{' '}
            {formatBytes(totalInputBytes)})
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <input
            ref={addInputRef}
            type="file"
            multiple
            accept={accept}
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                captureEvent('tool_file_selected', {
                  method: 'picker',
                  file_kind: 'image',
                  file_count: e.target.files.length,
                });
                onAddFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={processing}
            onClick={() => addInputRef.current?.click()}
            className="min-h-[44px]"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            Add images
          </Button>
          <ActionTooltip label="Clear all images">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Clear all images"
              disabled={processing}
              onClick={onClearAll}
              className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-destructive"
            >
              <RotateCcw className="w-4 h-4" />
            </Button>
          </ActionTooltip>
        </div>
      </div>

      {/* Queue List (supports Drag-and-Drop sorting + Click-to-Inspect + 44px Remove) */}
      <ul className="divide-y divide-border border-y border-border bg-background max-h-[280px] overflow-y-auto">
        {items.map((item, idx) => {
          const isDragSource = dragIdx === idx;
          const isDragTarget = dragOverIdx === idx && dragIdx !== idx;

          return (
            <li
              key={item.id}
              {...(canReorder ? getItemDragProps(idx) : {})}
              className={`px-2 py-2 flex items-center justify-between gap-2 transition-colors ${
                isDragTarget ? 'bg-primary/10' : ''
              } ${isDragSource ? 'opacity-50' : ''}`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {canReorder && (
                  <GripVertical
                    className="w-4 h-4 text-muted-foreground cursor-grab shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span className="text-xs font-mono text-muted-foreground w-5 shrink-0">{idx + 1}.</span>

                <ActionTooltip label="Inspect image">
                  <button
                    type="button"
                    aria-label={`Inspect ${item.file.name}`}
                    onClick={() => openInspect(item.id, 'original')}
                    className="relative w-11 h-11 rounded border border-border overflow-hidden shrink-0 bg-secondary group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <img
                      src={item.thumbUrl}
                      alt={item.file.name}
                      draggable={false}
                      className="w-full h-full object-cover pointer-events-none"
                    />
                    <span className="absolute inset-0 bg-black/0 group-hover:bg-black/35 flex items-center justify-center transition-colors">
                      <Eye className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                    </span>
                  </button>
                </ActionTooltip>

                <div className="min-w-0">
                  <p className="text-xs font-mono font-medium text-foreground truncate" title={item.file.name}>
                    {item.file.name}
                  </p>
                  <p className="text-[11px] font-mono text-muted-foreground">{formatBytes(item.file.size)}</p>
                </div>
              </div>

              <button
                type="button"
                aria-label={`Remove ${item.file.name}`}
                disabled={processing}
                onClick={() => onRemoveItem(item.id)}
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-md hover:bg-destructive/10 text-muted-foreground hover:text-destructive shrink-0 disabled:opacity-30 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </li>
          );
        })}
      </ul>

      {processing && (
        <p className="py-2 text-xs font-mono text-foreground" role="status" aria-live="polite">
          Processing {progress.done} of {progress.total} images locally...
        </p>
      )}

      {/* Batch Output Results (flat layout inside result panel, no nested stacked boxes) */}
      {items.length > 0 && results.length > 0 && !isStale && zipBlob && (
        <div className="pt-3 border-t border-border space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <CheckCircle2 className="w-4 h-4 text-lime-700 dark:text-lime-400 shrink-0" />
              <span className="font-semibold text-foreground">
                {results.length} files ready · {formatBytes(totalInputBytes)} →{' '}
                {formatBytes(totalOutputBytes)}
              </span>
              <span className="text-muted-foreground">
                ({savedPct >= 0 ? `${savedPct}% smaller` : `${Math.abs(savedPct)}% larger`})
              </span>
            </div>
            <Button
              type="button"
              onClick={() => downloadBlob(zipBlob, zipFilename)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <PackageCheck className="w-4 h-4 mr-1.5" />
              Download All ZIP ({formatBytes(zipBlob.size)})
            </Button>
          </div>

          <ul className="divide-y divide-border border-y border-border max-h-[240px] overflow-y-auto">
            {results.map((r) => (
              <li
                key={r.id}
                className="py-2 px-1 flex items-center justify-between gap-2 text-xs font-mono"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate" title={r.name}>
                    {r.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatBytes(r.origSize)} → {formatBytes(r.size)}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <ActionTooltip label="Inspect result">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Inspect output ${r.name}`}
                      onClick={() => openInspect(r.id, 'processed')}
                      className="min-h-[44px] min-w-[44px]"
                    >
                      <Eye className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Download file">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label={`Download ${r.name}`}
                      onClick={() => downloadBlob(r.blob, r.name)}
                      className="min-h-[44px] min-w-[44px]"
                    >
                      <Download className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Click-to-Inspect Lightbox Modal */}
      {inspectItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect ${inspectItem.file.name}`}
          onClick={() => setInspectId(null)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-card border border-border rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[88dvh]"
          >
            <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-mono font-semibold text-foreground truncate">
                  {inspectView === 'processed' && inspectResult
                    ? inspectResult.name
                    : inspectItem.file.name}
                </p>
                <p className="text-xs font-mono text-muted-foreground">
                  {inspectView === 'processed' && inspectResult
                    ? `${formatBytes(inspectResult.size)} (was ${formatBytes(inspectResult.origSize)})`
                    : formatBytes(inspectItem.file.size)}
                  {inspectDims ? ` · ${inspectDims.w}×${inspectDims.h}` : ''}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {inspectResult && (
                  <div className="inline-flex rounded-md border border-border bg-background p-0.5 text-xs font-mono">
                    <button
                      type="button"
                      onClick={() => {
                        setInspectDims(null);
                        setInspectView('original');
                      }}
                      className={`px-2.5 min-h-[44px] rounded-sm ${
                        inspectView === 'original'
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Original
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInspectDims(null);
                        setInspectView('processed');
                      }}
                      className={`px-2.5 min-h-[44px] rounded-sm ${
                        inspectView === 'processed'
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Processed
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  aria-label="Close inspect modal"
                  onClick={() => setInspectId(null)}
                  className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 bg-secondary/30 flex-1 overflow-auto flex items-center justify-center">
              <img
                src={
                  inspectView === 'processed' && inspectResult
                    ? inspectResult.url
                    : inspectItem.thumbUrl
                }
                alt={inspectItem.file.name}
                onLoad={(e) => {
                  const el = e.currentTarget;
                  if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                    setInspectDims({ w: el.naturalWidth, h: el.naturalHeight });
                  }
                }}
                className="max-w-full max-h-[65dvh] w-auto h-auto rounded border border-border object-contain bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
