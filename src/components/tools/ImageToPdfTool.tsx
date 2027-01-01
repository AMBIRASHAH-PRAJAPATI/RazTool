import { useEffect, useMemo, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  CopyPlus,
  Download,
  FileImage,
  FilePlus2,
  GripVertical,
  RotateCcw,
  RotateCw,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import { NumberField } from '@/components/ui/number-field';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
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
import { useIsMobile } from '@/lib/useIsMobile';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
import {
  ToolErrorBanner,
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
  const [maxImageSide, setMaxImageSide] = useState(1400);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();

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
    toast.success('Download started');
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    urlsToRevokeRef.current.forEach((u) => URL.revokeObjectURL(u));
    urlsToRevokeRef.current = [];
    setBoard({ items: [], past: [] });
  };

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const modifiedCount =
    (pageSize !== 'a4' ? 1 : 0) +
    (pageSize !== 'fit' && marginPreset !== 'normal' ? 1 : 0) +
    (sizeMode !== 'balanced' ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <span className="text-xs font-semibold text-foreground block">Quality &amp; compression</span>
        <SegmentedControl
          value={sizeMode}
          onValueChange={(v) => setSizeMode(v)}
          ariaLabel="PDF quality preset"
          size="sm"
          className="flex-wrap w-full sm:w-auto"
          options={[
            ...SIZE_PRESETS.map((opt) => ({ value: opt.id as PdfSizePresetId, label: opt.label })),
            { value: 'target' as PdfSizePresetId, label: 'Target KB' },
          ]}
        />
      </div>

      {sizeMode === 'target' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border-subtle">
          <div className="space-y-1.5">
            <label htmlFor="pdf-target-kb" className="text-xs font-semibold text-foreground block">
              Max KB
            </label>
            <NumberField
              id="pdf-target-kb"
              value={targetKb}
              onValueChange={(kb) => setTargetKb(kb)}
              min={50}
              max={20480}
              step={50}
              unit="KB"
              ariaLabel="Target maximum KB"
              disabled={job.processing}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pdf-max-side" className="text-xs font-semibold text-foreground block">
              Page scale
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
          <div className="sm:col-span-2 flex flex-wrap gap-1.5">
            {TARGET_KB_PRESETS.map((kb) => (
              <button
                key={kb}
                type="button"
                aria-pressed={targetKb === kb}
                disabled={job.processing}
                onClick={() => setTargetKb(kb)}
                className={`min-h-[36px] px-3 text-xs font-mono rounded-md border transition-colors ${
                  targetKb === kb
                    ? 'border-primary bg-primary-soft text-primary-ink font-semibold'
                    : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {kb >= 1000 ? `${kb / 1000} MB` : `${kb} KB`}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-border-subtle">
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-foreground block">Page size</span>
          <SegmentedControl
            value={pageSize}
            onValueChange={setPageSize}
            ariaLabel="Page size"
            size="sm"
            options={[
              { value: 'a4', label: 'A4' },
              { value: 'letter', label: 'Letter' },
              { value: 'fit', label: 'Fit Image' },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-foreground">Margins</span>
            <HelpTooltip
              label="Page margins"
              text="White padding around each image on A4 and Letter pages. Fit Image matches page dimensions directly."
            />
          </div>
          <SegmentedControl
            value={pageSize === 'fit' ? 'none' : marginPreset}
            onValueChange={(v) => setMarginPreset(v)}
            ariaLabel="Page margins"
            size="sm"
            options={MARGIN_OPTIONS.map((m) => ({
              value: m,
              label: PDF_MARGIN_PRESETS[m].label,
              disabled: pageSize === 'fit',
            }))}
          />
        </div>
      </div>

      {modifiedCount > 0 && (
        <div className="flex justify-end pt-2 border-t border-border-subtle">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setPageSize('a4');
              setMarginPreset('normal');
              setSizeMode('balanced');
              setTargetKb(500);
              setMaxImageSide(1400);
            }}
          >
            Reset defaults
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
        disabled={job.processing}
        onChange={(e) => {
          handleAddFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {images.length === 0 && (
        <div className="space-y-3">
          <FileDropzone
            kind="image"
            multiple
            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            title="Drop PNG, JPG, or WebP images"
            formatsHint="PNG, JPG, WebP · reorder into a multi-page PDF"
            limitHint="Max 50 MB each"
            onFiles={(files) => {
              const dt = new DataTransfer();
              files.forEach((f) => dt.items.add(f));
              handleAddFiles(dt.files);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {images.length > 0 && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified flat single-row toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="text-xs sm:text-sm font-semibold text-foreground font-mono tabular-nums">
                  {images.length} {images.length === 1 ? 'image' : 'images'} · {formatBytes(totalInputBytes)}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {pageSize === 'a4' ? 'A4' : pageSize === 'letter' ? 'Letter' : 'Fit'} ·{' '}
                  {marginPt === 0 ? 'No margin' : `${marginPt}pt`} ·{' '}
                  {sizeMode === 'target' ? `≤${targetKb} KB` : activePreset.label}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Add images">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Add images"
                      disabled={job.processing}
                      onClick={() => inputRef.current?.click()}
                    >
                      <FilePlus2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Undo">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Undo"
                      disabled={job.processing || history.length === 0}
                      onClick={handleUndo}
                    >
                      <Undo2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Reverse order">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Reverse order"
                      disabled={job.processing || images.length < 2}
                      onClick={handleReverseOrder}
                    >
                      <ArrowUpDown className="size-4" />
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
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((v) => !v)}
                  controlsId="img-to-pdf-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult ? (
                  <Button
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download PDF
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing}
                    onClick={handleBuildPdf}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <FileImage className="size-4" />}
                    Create PDF ({images.length}p)
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="img-to-pdf-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize PDF output"
                description="Choose quality, target KB, page size, and margins."
              >
                {customizeFields}
              </AppDrawer>
            )}

            {/* Flat hairline-divided image list inside sunken stage */}
            <div className="p-4 sm:p-5 bg-surface-sunken/40 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>Drag rows to reorder pages</span>
                <HelpTooltip
                  label="Organizing PDF pages"
                  text="Drag rows to reorder, rotate any image 90 degrees, or duplicate a page before building the PDF."
                />
              </div>

              <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-card overflow-hidden">
                {images.map((item, idx) => {
                  const isDragSource = dragIdx === idx;
                  const isDragTarget = dragOverIdx === idx && dragIdx !== idx;

                  return (
                    <li
                      key={item.id}
                      {...getItemDragProps(idx)}
                      className={`px-3 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 transition-colors ${
                        isDragTarget ? 'bg-primary-soft/50' : 'bg-card'
                      } ${isDragSource ? 'opacity-50' : ''}`}
                    >
                      <div className="min-w-0 flex-1 flex items-center gap-2.5">
                        <GripVertical
                          className="w-4 h-4 text-muted-foreground cursor-grab shrink-0"
                          aria-hidden="true"
                        />
                        <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-surface-subtle text-foreground tabular-nums shrink-0">
                          {idx + 1}
                        </span>
                        <div className="w-11 h-11 rounded border border-border-subtle bg-white overflow-hidden flex items-center justify-center shrink-0">
                          <img
                            src={item.thumbUrl}
                            alt={`Page ${idx + 1} thumbnail`}
                            draggable={false}
                            style={{ transform: `rotate(${item.rotateDeg}deg)` }}
                            className="w-full h-full object-contain pointer-events-none transition-transform"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-mono font-medium text-foreground truncate" title={item.file.name}>
                            {item.file.name}
                          </p>
                          <p className="text-[11px] font-mono text-muted-foreground tabular-nums mt-0.5">
                            {formatBytes(item.file.size)}
                            {item.rotateDeg !== 0 ? ` · ${item.rotateDeg}°` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-0.5 shrink-0 pt-1.5 sm:pt-0 border-t sm:border-t-0 border-border-subtle/60">
                        <ActionTooltip label="Rotate 90°">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Rotate ${item.file.name} 90 degrees`}
                            disabled={job.processing}
                            onClick={() => rotateItem(idx)}
                            className="size-9"
                          >
                            <RotateCw className="size-4" />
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
                            className="size-9"
                          >
                            <CopyPlus className="size-4" />
                          </Button>
                        </ActionTooltip>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Move ${item.file.name} up`}
                          disabled={job.processing || idx === 0}
                          onClick={() => moveItem(idx, -1)}
                          className="size-9"
                        >
                          <ArrowUp className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Move ${item.file.name} down`}
                          disabled={job.processing || idx === images.length - 1}
                          onClick={() => moveItem(idx, 1)}
                          className="size-9"
                        >
                          <ArrowDown className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Remove ${item.file.name}`}
                          disabled={job.processing}
                          onClick={() => removeItem(item.id)}
                          className="size-9 text-muted-foreground hover:text-destructive-ink"
                        >
                          <X className="size-4" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Pages or layout changed. Create PDF again to update the download.
                </p>
              )}
              {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
            </div>
          </div>

          {hasFreshResult && job.snapshot && (
            <div className="px-4 py-4 sm:px-5 space-y-3 bg-card animate-rb-fade-in">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex size-8 items-center justify-center rounded-full bg-success-soft text-success-ink shrink-0">
                    <svg className="size-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M5 13l4 4L19 7"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="rb-check-path"
                      />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">Ready to download</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                      {job.snapshot.filename} · {formatBytes(job.snapshot.size)}
                      {job.snapshot.meta && job.snapshot.meta.totalInputBytes > 0
                        ? ` (from ${formatBytes(job.snapshot.meta.totalInputBytes)})`
                        : ''}
                    </p>
                  </div>
                </div>
                <ActionTooltip label="Download PDF">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download PDF"
                    onClick={handleDownload}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              {targetBytes && job.snapshot.size > targetBytes && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    Smallest PDF at {maxImageSide}px scale is {formatBytes(job.snapshot.size)} (above {targetKb} KB). Switch Page scale to 1000 px or use fewer images.
                  </span>
                </p>
              )}
              <PdfOutputPreview blob={job.snapshot.blob} label="Generated PDF preview" />
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Building PDF…'}
            progress={job.progress}
            stage="process"
            detail={`Combining ${images.length} ${images.length === 1 ? 'image' : 'images'}`}
            onCancel={() => {
              job.cancel();
              toast.info('PDF build cancelled');
            }}
          />
        </div>
      )}
    </div>
  );
};

export default ImageToPdfTool;
