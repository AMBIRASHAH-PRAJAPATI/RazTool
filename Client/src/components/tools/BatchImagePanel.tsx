import React, { useRef } from 'react';
import { CheckCircle2, Download, PackageCheck, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { BatchQueueItem, BatchResultItem } from '@/lib/useImageBatch';
import { downloadBlob } from '@/lib/imageUtils';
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
  onClearAll,
}) => {
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const totalInputBytes = items.reduce((s, i) => s + i.file.size, 0);
  const totalOutputBytes = results.reduce((s, r) => s + r.size, 0);
  const savedPct =
    totalInputBytes > 0 && results.length > 0
      ? Math.round(((totalInputBytes - totalOutputBytes) / totalInputBytes) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* Queue Header + List */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
        <div className="min-w-0">
          <p className="text-sm font-mono font-semibold text-foreground">
            Batch queue ({items.length} {items.length === 1 ? 'image' : 'images'} · {formatBytes(totalInputBytes)})
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={addInputRef}
            type="file"
            multiple
            accept={accept}
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
            onChange={(e) => {
              if (e.target.files) onAddFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={processing}
            onClick={() => addInputRef.current?.click()}
            className="min-h-[40px]"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            Add images
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={processing}
            onClick={onClearAll}
            className="min-h-[40px] text-muted-foreground hover:text-destructive"
          >
            <RotateCcw className="w-3.5 h-3.5 mr-1" />
            Clear all
          </Button>
        </div>
      </div>

      <ul className="divide-y divide-border border border-border rounded-md bg-background max-h-[260px] overflow-y-auto">
        {items.map((item, idx) => (
          <li key={item.id} className="px-3 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-xs font-mono text-muted-foreground w-5 shrink-0">{idx + 1}.</span>
              <img
                src={item.thumbUrl}
                alt={item.file.name}
                className="w-9 h-9 object-cover rounded border border-border shrink-0"
              />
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
              className="w-9 h-9 inline-flex items-center justify-center rounded hover:bg-destructive/10 text-destructive shrink-0 disabled:opacity-30"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </li>
        ))}
      </ul>

      {processing && (
        <div className="p-3 rounded-md border border-border bg-secondary/40 text-xs font-mono text-foreground">
          Processing {progress.done} of {progress.total} images locally...
        </div>
      )}

      {/* Batch Output Results */}
      {results.length > 0 && !isStale && zipBlob && (
        <div className="p-4 rounded-lg border border-foreground/20 bg-secondary/20 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-border">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <CheckCircle2 className="w-4 h-4 text-lime-700 dark:text-lime-400 shrink-0" />
              <span className="font-semibold text-foreground">
                {results.length} files ready · {formatBytes(totalInputBytes)} → {formatBytes(totalOutputBytes)}
              </span>
              <span className="px-2 py-0.5 rounded bg-accent text-accent-foreground border border-foreground/15 font-semibold">
                {savedPct >= 0 ? `${savedPct}% smaller` : `${Math.abs(savedPct)}% larger`}
              </span>
            </div>
            <Button
              type="button"
              onClick={() => downloadBlob(zipBlob, zipFilename)}
              className="w-full sm:w-auto min-h-[42px] bg-foreground text-background hover:opacity-90"
            >
              <PackageCheck className="w-4 h-4 mr-1.5" />
              Download All ZIP ({formatBytes(zipBlob.size)})
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[240px] overflow-y-auto">
            {results.map((r) => (
              <div
                key={r.id}
                className="px-3 py-2 rounded border border-border bg-card flex items-center justify-between gap-2 text-xs font-mono"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate" title={r.name}>
                    {r.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatBytes(r.origSize)} → {formatBytes(r.size)}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => downloadBlob(r.blob, r.name)}
                  className="min-h-[34px] shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
