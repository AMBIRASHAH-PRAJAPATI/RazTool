import React, { useEffect, useMemo, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CopyPlus,
  Download,
  FileImage,
  GripVertical,
  Plus,
  RotateCcw,
  RotateCw,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { MAX_MEDIA_FILE_BYTES } from '@/lib/audioUtils';
import {
  PDF_MARGIN_PRESETS,
  type PdfMarginPresetId,
  type PdfPageSize,
  buildPdfFromImages,
} from '@/lib/pdfBuilder';
import {
  commitReorderStep,
  moveArrayItem,
  undoReorderStep,
  type ReorderHistoryState,
} from '@/lib/pdfPageRanges';
import { useDragReorder } from '@/lib/useDragReorder';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
import {
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

interface ImageItem {
  id: string;
  file: File;
  thumbUrl: string;
  rotateDeg: 0 | 90 | 180 | 270;
}

type PdfSizePresetId = 'high' | 'balanced' | 'compact' | 'target';

const SIZE_PRESETS: {
  id: Exclude<PdfSizePresetId, 'target'>;
  label: string;
  quality: number;
  maxSide: number;
  hint: string;
}[] = [
  { id: 'balanced', label: 'Balanced', quality: 0.78, maxSide: 1800, hint: 'Crisp & compact' },
  { id: 'compact', label: 'Compact', quality: 0.58, maxSide: 1200, hint: 'Smallest file' },
  { id: 'high', label: 'High Quality', quality: 0.92, maxSide: 0, hint: 'Full resolution' },
];

const TARGET_KB_PRESETS = [200, 500, 1000, 2000];
const MARGIN_OPTIONS: PdfMarginPresetId[] = ['none', 'narrow', 'normal'];

function makeImageId(prefix = 'img'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

const ImageToPdfTool = () => {
  const [board, setBoard] = useState<ReorderHistoryState<ImageItem>>({ items: [], past: [] });
  const images = board.items;
  const history = board.past;

  const [pageSize, setPageSize] = useState<PdfPageSize>('a4');
  const [marginPreset, setMarginPreset] = useState<PdfMarginPresetId>('normal');
  const [sizeMode, setSizeMode] = useState<PdfSizePresetId>('balanced');
  const [targetKb, setTargetKb] = useState(500);
  const [targetKbDraft, setTargetKbDraft] = useState('500');
  const [maxImageSide, setMaxImageSide] = useState(1400);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const urlsToRevokeRef = useRef<string[]>([]);
  const job = useToolJob<{ pageCount: number; totalInputBytes: number }>();
  const { syncSettingsKey } = job;

  useEffect(() => {
    return () => {
      urlsToRevokeRef.current.forEach((u) => URL.revokeObjectURL(u));
      urlsToRevokeRef.current = [];
    };
  }, []);

  const totalInputBytes = useMemo(
    () => images.reduce((acc, item) => acc + item.file.size, 0),
    [images]
  );

  const marginPt = pageSize === 'fit' ? 0 : PDF_MARGIN_PRESETS[marginPreset].marginPt;
  const settingsKey = `${images
    .map((i) => `${i.id}:${i.file.size}:${i.rotateDeg}`)
    .join('|')}::${pageSize}::m${marginPt}::${sizeMode}::${
    sizeMode === 'target' ? `${targetKb}kb:${maxImageSide}` : ''
  }`;

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const commitImages = (updater: (prev: ImageItem[]) => ImageItem[]) => {
    setBoard((prev) => commitReorderStep(prev, updater));
  };

  const { dragIdx, dragOverIdx, getItemDragProps } = useDragReorder(
    job.processing,
    (from, to) => {
      job.setError('');
      commitImages((prev) => moveArrayItem(prev, from, to));
    }
  );

  const handleAddFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    job.setError('');

    const next: ImageItem[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
        next.forEach((item) => URL.revokeObjectURL(item.thumbUrl));
        job.setError(`"${file.name}": Unsupported image type. Use PNG, JPG, or WebP.`);
        return;
      }
      if (file.size === 0) {
        next.forEach((item) => URL.revokeObjectURL(item.thumbUrl));
        job.setError(`"${file.name}": Empty file.`);
        return;
      }
      next.push({
        id: makeImageId(),
        file,
        thumbUrl: URL.createObjectURL(file),
        rotateDeg: 0,
      });
    }

    const addedBytes = next.reduce((acc, item) => acc + item.file.size, 0);
    if (totalInputBytes + addedBytes > MAX_MEDIA_FILE_BYTES) {
      next.forEach((item) => URL.revokeObjectURL(item.thumbUrl));
      job.setError('Total image size exceeds the 250 MB browser safety limit.');
      return;
    }

    urlsToRevokeRef.current.push(...next.map((n) => n.thumbUrl));
    commitImages((prev) => [...prev, ...next]);
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= images.length) return;
    commitImages((prev) => moveArrayItem(prev, index, target));
  };

  const rotateItem = (index: number) => {
    commitImages((prev) =>
      prev.map((item, i) =>
        i === index
          ? { ...item, rotateDeg: ((item.rotateDeg + 90) % 360) as ImageItem['rotateDeg'] }
          : item
      )
    );
  };

  const duplicateItem = (index: number) => {
    const src = images[index];
    if (!src) return;
    if (totalInputBytes + src.file.size > MAX_MEDIA_FILE_BYTES) {
      job.setError('Duplicating this page exceeds the 250 MB browser memory limit.');
      return;
    }
    job.setError('');
    commitImages((prev) => {
      const copy = [...prev];
      copy.splice(index + 1, 0, { ...src, id: makeImageId('dup') });
      return copy;
    });
  };

  const removeItem = (id: string) => {
    commitImages((prev) => prev.filter((x) => x.id !== id));
  };

  const handleUndo = () => {
    if (history.length === 0 || job.processing) return;
    job.setError('');
    setBoard((prev) => undoReorderStep(prev));
  };

  const handleReverseOrder = () => {
    if (images.length < 2 || job.processing) return;
    commitImages((prev) => [...prev].reverse());
  };

  const commitTargetKb = (raw: string) => {
    const parsed = parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed)) {
      setTargetKbDraft(String(targetKb));
      return;
    }
    const clean = Math.max(50, Math.min(20480, parsed));
    setTargetKb(clean);
    setTargetKbDraft(String(clean));
  };

  const activePreset = SIZE_PRESETS.find((p) => p.id === sizeMode) ?? SIZE_PRESETS[0];
  const targetBytes = sizeMode === 'target' ? targetKb * 1024 : undefined;

  const handleBuildPdf = async () => {
    if (images.length === 0) {
      job.setError('Add at least 1 image to create a PDF.');
      return;
    }

    const count = images.length;
    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${count} ${count === 1 ? 'page' : 'pages'}`,
      filename: `razwebtools_images_${count}p.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: count, totalInputBytes },
      execute: async ({ setStatus }) => {
        setStatus(
          sizeMode === 'target'
            ? `Compressing ${count}-page PDF under ${targetKb} KB locally...`
            : `Generating ${count}-page PDF locally...`
        );
        return buildPdfFromImages(
          images.map((i) => i.file),
          pageSize,
          {
            marginPt,
            quality: activePreset.quality,
            maxImageSide: sizeMode === 'target' ? maxImageSide : activePreset.maxSide,
            targetBytes,
            rotations: images.map((i) => i.rotateDeg),
          }
        );
      },
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    urlsToRevokeRef.current.forEach((u) => URL.revokeObjectURL(u));
    urlsToRevokeRef.current = [];
    setBoard({ items: [], past: [] });
  };

  return (
    <div className="space-y-5">
      <div
        role="button"
        tabIndex={job.processing ? -1 : 0}
        aria-disabled={job.processing}
        onClick={() => !job.processing && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!job.processing && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e: React.DragEvent<HTMLDivElement>) => {
          e.preventDefault();
          if (!job.processing) handleAddFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center border-2 border-dashed border-border rounded-lg p-6 text-center bg-background hover:border-foreground/50 hover:bg-secondary/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          job.processing ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <div className="w-10 h-10 rounded-md bg-accent text-accent-foreground border border-foreground/15 flex items-center justify-center mb-2">
          <Plus className="w-5 h-5" />
        </div>
        <p className="text-sm font-semibold text-foreground">
          {images.length === 0 ? 'Add PNG, JPG, or WebP images' : 'Add more images'}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          Drag &amp; drop or choose multiple images · Processed locally into a multi-page PDF
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          disabled={job.processing}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            handleAddFiles(e.target.files);
            e.target.value = '';
          }}
          className="sr-only"
        />
      </div>

      {images.length === 0 && job.error && (
        <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />
      )}

      {images.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-4 sm:p-5 space-y-4">
          {/* Header Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-semibold text-foreground font-mono">
                Page order ({images.length} {images.length === 1 ? 'page' : 'pages'})
              </span>
              <HelpTooltip
                label="Organizing PDF pages"
                text="Drag rows to reorder, rotate any image 90 degrees, or duplicate a page before building the PDF."
              />
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <ActionTooltip label="Undo last change">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Undo last change"
                  disabled={job.processing || history.length === 0}
                  onClick={handleUndo}
                  className="min-h-[44px] min-w-[44px]"
                >
                  <Undo2 className="w-4 h-4" />
                </Button>
              </ActionTooltip>
              <ActionTooltip label="Reverse page order">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Reverse page order"
                  disabled={job.processing || images.length < 2}
                  onClick={handleReverseOrder}
                  className="min-h-[44px] min-w-[44px]"
                >
                  <ArrowUpDown className="w-4 h-4" />
                </Button>
              </ActionTooltip>
              <ActionTooltip label="Clear all images">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Clear all images"
                  disabled={job.processing}
                  onClick={handleReset}
                  className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-destructive"
                >
                  <RotateCcw className="w-4 h-4" />
                </Button>
              </ActionTooltip>
            </div>
          </div>

          {/* Draggable Image Page Cards */}
          <ul className="space-y-3 pt-1 pr-2">
            {images.map((item, idx) => {
              const isDragSource = dragIdx === idx;
              const isDragTarget = dragOverIdx === idx && dragIdx !== idx;

              return (
                <li
                  key={item.id}
                  {...getItemDragProps(idx)}
                  className={`relative rounded-md border px-3 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 bg-background transition-all ${
                    isDragTarget ? 'border-primary ring-2 ring-primary/40' : 'border-border'
                  } ${isDragSource ? 'opacity-50' : ''}`}
                >
                  <button
                    type="button"
                    disabled={job.processing}
                    aria-label={`Remove ${item.file.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeItem(item.id);
                    }}
                    className="absolute top-0 right-0 translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-destructive text-destructive-foreground border-2 border-card shadow flex items-center justify-center cursor-pointer hover:brightness-95 disabled:opacity-40 z-10 after:absolute after:-inset-2.5 after:content-['']"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>

                  <div className="min-w-0 flex-1 flex items-center gap-2.5">
                    <GripVertical
                      className="w-4 h-4 text-muted-foreground cursor-grab shrink-0"
                      aria-hidden="true"
                    />
                    <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-secondary border border-border shrink-0">
                      P{idx + 1}
                    </span>
                    <div className="w-11 h-11 rounded border border-border bg-white overflow-hidden flex items-center justify-center shrink-0">
                      <img
                        src={item.thumbUrl}
                        alt={`Page ${idx + 1} thumbnail`}
                        draggable={false}
                        style={{ transform: `rotate(${item.rotateDeg}deg)` }}
                        className="w-full h-full object-contain pointer-events-none transition-transform"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-mono font-medium text-foreground truncate" title={item.file.name}>
                        {item.file.name}
                      </p>
                      <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
                        {formatBytes(item.file.size)}
                        {item.rotateDeg !== 0 ? ` · Rotated ${item.rotateDeg}°` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 ml-auto">
                    <ActionTooltip label="Rotate 90°">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Rotate ${item.file.name} 90 degrees`}
                        disabled={job.processing}
                        onClick={() => rotateItem(idx)}
                        className="min-h-[44px] min-w-[44px]"
                      >
                        <RotateCw className="w-4 h-4" />
                      </Button>
                    </ActionTooltip>
                    <ActionTooltip label="Duplicate page">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Duplicate ${item.file.name}`}
                        disabled={job.processing}
                        onClick={() => duplicateItem(idx)}
                        className="min-h-[44px] min-w-[44px]"
                      >
                        <CopyPlus className="w-4 h-4" />
                      </Button>
                    </ActionTooltip>
                    <ActionTooltip label="Move up">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Move ${item.file.name} up`}
                        disabled={job.processing || idx === 0}
                        onClick={() => moveItem(idx, -1)}
                        className="min-h-[44px] min-w-[44px]"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </Button>
                    </ActionTooltip>
                    <ActionTooltip label="Move down">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Move ${item.file.name} down`}
                        disabled={job.processing || idx === images.length - 1}
                        onClick={() => moveItem(idx, 1)}
                        className="min-h-[44px] min-w-[44px]"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </Button>
                    </ActionTooltip>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Flat Compression Controls */}
          <div className="space-y-3 pt-2 border-t border-border/70">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">
                PDF compression &amp; file size
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {SIZE_PRESETS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={sizeMode === opt.id}
                    disabled={job.processing}
                    onClick={() => setSizeMode(opt.id)}
                    className={`min-h-[46px] px-3 py-1.5 text-left rounded border transition-colors ${
                      sizeMode === opt.id
                        ? 'bg-primary text-primary-foreground border-foreground/20'
                        : 'bg-background text-foreground border-border hover:border-foreground/40'
                    }`}
                  >
                    <div className="text-xs font-mono font-semibold">{opt.label}</div>
                    <div
                      className={`text-[11px] ${
                        sizeMode === opt.id ? 'text-primary-foreground/80' : 'text-muted-foreground'
                      }`}
                    >
                      {opt.hint}
                    </div>
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={sizeMode === 'target'}
                  disabled={job.processing}
                  onClick={() => setSizeMode('target')}
                  className={`min-h-[46px] px-3 py-1.5 text-left rounded border transition-colors ${
                    sizeMode === 'target'
                      ? 'bg-primary text-primary-foreground border-foreground/20'
                      : 'bg-background text-foreground border-border hover:border-foreground/40'
                  }`}
                >
                  <div className="text-xs font-mono font-semibold">Target KB</div>
                  <div
                    className={`text-[11px] ${
                      sizeMode === 'target' ? 'text-primary-foreground/80' : 'text-muted-foreground'
                    }`}
                  >
                    Auto-fit budget
                  </div>
                </button>
              </div>
            </div>

            {sizeMode === 'target' && (
              <div className="pt-2 space-y-2.5">
                <div className="grid grid-cols-4 gap-1.5">
                  {TARGET_KB_PRESETS.map((kb) => (
                    <button
                      key={kb}
                      type="button"
                      aria-pressed={targetKb === kb}
                      disabled={job.processing}
                      onClick={() => {
                        setTargetKb(kb);
                        setTargetKbDraft(String(kb));
                      }}
                      className={`min-h-[44px] text-xs font-mono rounded border transition-colors ${
                        targetKb === kb
                          ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                          : 'bg-background text-muted-foreground border-border hover:text-foreground'
                      }`}
                    >
                      {kb >= 1000 ? `${kb / 1000} MB` : `${kb} KB`}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="flex items-center gap-2">
                    <label htmlFor="pdf-target-kb" className="text-xs font-mono text-muted-foreground shrink-0">
                      Max KB:
                    </label>
                    <input
                      id="pdf-target-kb"
                      type="number"
                      inputMode="numeric"
                      min={50}
                      max={20480}
                      disabled={job.processing}
                      value={targetKbDraft}
                      onChange={(e) => setTargetKbDraft(e.target.value)}
                      onBlur={(e) => commitTargetKb(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitTargetKb(e.currentTarget.value);
                        }
                      }}
                      className="w-full h-11 px-3 text-xs font-mono bg-background border border-border rounded-md"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="pdf-max-side" className="text-xs font-mono text-muted-foreground shrink-0">
                      Page scale:
                    </label>
                    <AppSelect
                      id="pdf-max-side"
                      ariaLabel="Page scale"
                      value={String(maxImageSide)}
                      disabled={job.processing}
                      mono
                      className="w-full"
                      onValueChange={(v) => setMaxImageSide(Number(v))}
                      options={[
                        { value: '1800', label: '1800 px (Crisp)' },
                        { value: '1400', label: '1400 px (Balanced)' },
                        { value: '1000', label: '1000 px (Smallest)' },
                      ]}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Page Size + Margin Presets */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-border/70">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Page size</span>
              <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-background p-1">
                {([
                  { id: 'a4', label: 'A4' },
                  { id: 'letter', label: 'Letter' },
                  { id: 'fit', label: 'Fit Image' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={pageSize === opt.id}
                    disabled={job.processing}
                    onClick={() => setPageSize(opt.id)}
                    className={`min-h-[44px] px-2 text-xs font-mono rounded-sm transition-colors ${
                      pageSize === opt.id
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-mono text-muted-foreground">Page margins</span>
                <HelpTooltip
                  label="Page margins"
                  text="White padding around each image on A4 and Letter pages. Fit Image matches page dimensions directly with zero border."
                />
              </div>
              <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-background p-1">
                {MARGIN_OPTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={pageSize !== 'fit' && marginPreset === m}
                    disabled={job.processing || pageSize === 'fit'}
                    onClick={() => setMarginPreset(m)}
                    className={`min-h-[44px] px-2 text-xs font-mono rounded-sm transition-colors disabled:opacity-45 ${
                      (pageSize === 'fit' ? m === 'none' : marginPreset === m)
                        ? 'bg-accent text-accent-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {PDF_MARGIN_PRESETS[m].label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Unboxed Inline Summary */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-2.5 border-y border-border/70 text-xs font-mono text-muted-foreground">
            <span>
              <strong className="text-foreground">{images.length}</strong>{' '}
              {images.length === 1 ? 'page' : 'pages'} ({formatBytes(totalInputBytes)})
            </span>
            <span>
              Size:{' '}
              <strong className="text-foreground">
                {pageSize === 'a4' ? 'A4' : pageSize === 'letter' ? 'Letter' : 'Fit Image'}
              </strong>
            </span>
            <span>
              Margin: <strong className="text-foreground">{marginPt === 0 ? 'None' : `${marginPt} pt`}</strong>
            </span>
            <span>
              {sizeMode === 'target'
                ? `Target ≤ ${targetKb} KB`
                : `${activePreset.label} (${Math.round(activePreset.quality * 100)}%)`}
            </span>
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              onClick={handleBuildPdf}
              disabled={job.processing}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <FileImage className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Building PDF...' : `Generate PDF (${images.length}p)`}
            </Button>
          </div>
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {images.length > 0 && job.snapshot && job.isStale && (
        <StaleResultNotice message="Pages, order, margins, or size changed. Generate PDF again." />
      )}

      {images.length > 0 && job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          {job.snapshot.meta && job.snapshot.meta.totalInputBytes > 0 && (
            <p className="text-xs font-mono text-muted-foreground">
              Source images: {formatBytes(job.snapshot.meta.totalInputBytes)} → PDF:{' '}
              <strong className="text-foreground">{formatBytes(job.snapshot.size)}</strong>
            </p>
          )}
          {targetBytes && job.snapshot.size > targetBytes && (
            <p className="inline-flex items-start gap-2 text-xs font-mono font-medium text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Smallest PDF at current page scale ({maxImageSide}px) is{' '}
                {formatBytes(job.snapshot.size)} (above {targetKb} KB). Switch Page scale to 1000
                px or split into fewer pages.
              </span>
            </p>
          )}
          <PdfOutputPreview blob={job.snapshot.blob} label="Generated PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImageToPdfTool;
