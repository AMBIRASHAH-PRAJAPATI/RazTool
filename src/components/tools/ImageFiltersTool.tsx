import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SliderField } from '@/components/ui/slider';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import {
  downloadBlob,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useIsMobile } from '@/lib/useIsMobile';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

type FilterPreset = 'normal' | 'bw' | 'sepia' | 'blur' | 'pixelate' | 'custom';

const ImageFiltersTool = () => {
  const {
    sourceFile,
    previewUrl,
    dims,
    error,
    setError,
    isProcessing,
    resultBlob,
    resultUrl,
    resultSnapshot,
    isResultStale,
    syncSettingsKey,
    selectFile,
    exportImage,
    reset,
  } = useImageWorkspace();

  const [activePreset, setActivePreset] = useState<FilterPreset>('normal');
  const [grayscale, setGrayscale] = useState(0);
  const [sepia, setSepia] = useState(0);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(100);
  const [blur, setBlur] = useState(0);
  const [pixelate, setPixelate] = useState(1);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const isMobile = useIsMobile();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${grayscale}:${sepia}:${brightness}:${contrast}:${saturate}:${blur}:${pixelate}:${outputMime}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  const filterCss = `grayscale(${grayscale}%) sepia(${sepia}%) brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) blur(${blur}px)`;

  // Render exact preview using the same pixelate + filter pipeline as export
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !previewUrl) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const maxPreview = 720;
      const scale = Math.min(1, maxPreview / Math.max(w, h));
      const pw = Math.max(1, Math.round(w * scale));
      const ph = Math.max(1, Math.round(h * scale));
      canvas.width = pw;
      canvas.height = ph;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, pw, ph);
      if (pixelate > 1) {
        const smallW = Math.max(1, Math.floor(w / pixelate));
        const smallH = Math.max(1, Math.floor(h / pixelate));
        const off = document.createElement('canvas');
        off.width = smallW;
        off.height = smallH;
        const offCtx = off.getContext('2d');
        if (!offCtx) return;
        offCtx.filter = filterCss;
        offCtx.drawImage(img, 0, 0, smallW, smallH);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, 0, 0, smallW, smallH, 0, 0, pw, ph);
      } else {
        ctx.imageSmoothingEnabled = true;
        ctx.filter = filterCss;
        ctx.drawImage(img, 0, 0, pw, ph);
      }
    };
    img.src = previewUrl;
    return () => {
      cancelled = true;
    };
  }, [previewUrl, filterCss, pixelate]);

  const applyPreset = (name: FilterPreset) => {
    setActivePreset(name);
    setGrayscale(name === 'bw' ? 100 : 0);
    setSepia(name === 'sepia' ? 100 : 0);
    setBrightness(100);
    setContrast(name === 'bw' ? 115 : 100);
    setSaturate(name === 'bw' ? 0 : 100);
    setBlur(name === 'blur' ? 6 : 0);
    setPixelate(name === 'pixelate' ? 14 : 1);
  };

  const handleFileSelected = (file: File) => selectFile(file);

  const handleApply = () =>
    exportImage(
      outputMime,
      0.92,
      (img, { createCanvas }) => {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const { canvas, ctx } = createCanvas(w, h);

        if (pixelate > 1) {
          const smallW = Math.max(1, Math.floor(w / pixelate));
          const smallH = Math.max(1, Math.floor(h / pixelate));
          const off = document.createElement('canvas');
          off.width = smallW;
          off.height = smallH;
          const offCtx = off.getContext('2d');
          if (!offCtx) throw new Error('Canvas 2D context unavailable.');
          offCtx.filter = filterCss;
          offCtx.drawImage(img, 0, 0, smallW, smallH);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(off, 0, 0, smallW, smallH, 0, 0, w, h);
        } else {
          ctx.filter = filterCss;
          ctx.drawImage(img, 0, 0, w, h);
        }
        return canvas;
      },
      'Filter export failed.',
      settingsKey
    );

  const handleReset = () => reset(() => applyPreset('normal'));
  const hasFreshResult = Boolean(resultBlob && resultUrl && resultSnapshot && !isResultStale);
  const modifiedCount =
    (activePreset !== 'normal' ? 1 : 0) + (outputMime !== 'image/png' ? 1 : 0);

  const presetButtons = (
    <div className="flex flex-wrap gap-1.5">
      {([
        { id: 'normal', label: 'Normal' },
        { id: 'bw', label: 'B&W' },
        { id: 'sepia', label: 'Sepia' },
        { id: 'blur', label: 'Soft blur' },
        { id: 'pixelate', label: 'Pixelate' },
      ] as const).map((p) => (
        <button
          key={p.id}
          type="button"
          aria-pressed={activePreset === p.id}
          onClick={() => applyPreset(p.id)}
          className={`min-h-[38px] px-3 text-xs font-medium rounded-md border transition-colors ${
            activePreset === p.id
              ? 'border-primary bg-primary-soft text-primary-ink'
              : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
          }`}
        >
          {p.label}
        </button>
      ))}
    </div>
  );

  const customizeFields = (
    <div className="space-y-4">
      {isMobile && (
        <div className="space-y-1.5 pb-3 border-b border-border-subtle">
          <span className="text-xs font-semibold text-foreground block">Filters</span>
          {presetButtons}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[
          { label: 'Grayscale', val: grayscale, min: 0, max: 100, unit: '%', set: setGrayscale },
          { label: 'Brightness', val: brightness, min: 50, max: 150, unit: '%', set: setBrightness },
          { label: 'Contrast', val: contrast, min: 50, max: 150, unit: '%', set: setContrast },
          { label: 'Saturation', val: saturate, min: 0, max: 200, unit: '%', set: setSaturate },
          { label: 'Blur', val: blur, min: 0, max: 16, unit: 'px', set: setBlur },
          { label: 'Pixelate', val: pixelate, min: 1, max: 32, unit: 'px', set: setPixelate },
        ].map((s) => (
          <SliderField
            key={s.label}
            label={s.label}
            value={s.val}
            unit={s.unit}
            min={s.min}
            max={s.max}
            onValueChange={(v) => {
              setActivePreset('custom');
              s.set(v);
            }}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
        <SegmentedControl
          value={outputMime}
          onValueChange={setOutputMime}
          ariaLabel="Output format"
          size="sm"
          options={[
            { value: 'image/png', label: 'PNG' },
            { value: 'image/jpeg', label: 'JPG' },
            { value: 'image/webp', label: 'WEBP' },
          ]}
        />
        {modifiedCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              applyPreset('normal');
              setOutputMime('image/png');
            }}
          >
            Reset defaults
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile && (
        <div className="space-y-3">
          <FileDropzone
            kind="image"
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
            title="Drop an image to apply filters"
            formatsHint="PNG, JPG, WebP, GIF, BMP"
            limitHint="Max 50 MB"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      )}

      {sourceFile && previewUrl && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={isProcessing || undefined}
            aria-hidden={isProcessing || undefined}
            className="divide-y divide-border-subtle"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {dims.w}×{dims.h} · {outputMime.split('/')[1]?.toUpperCase() || 'PNG'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace image">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace image"
                      disabled={isProcessing}
                      onClick={() => replaceInputRef.current?.click()}
                    >
                      <FilePlus2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Start over">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Start over"
                      disabled={isProcessing}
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
                  controlsId="img-filters-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult && resultBlob && resultSnapshot ? (
                  <Button
                    type="button"
                    onClick={() => {
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_filtered.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download {resultSnapshot.ext.toUpperCase()}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={isProcessing}
                    disabled={isProcessing}
                    onClick={handleApply}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!isProcessing && <SlidersHorizontal className="size-4" />}
                    Apply &amp; Export
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="img-filters-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize filters"
                description="Fine-tune color sliders and output format."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {!isMobile && presetButtons}

              <div className="flex justify-center bg-surface-sunken rounded-lg p-4">
                <canvas
                  ref={previewCanvasRef}
                  aria-label="Live filtered image preview"
                  className="max-h-[380px] max-w-full w-auto h-auto rounded border border-border-subtle shadow-sm"
                />
              </div>

              {isResultStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Filter settings changed. Apply again to update the download.
                </p>
              )}
              {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
            </div>
          </div>

          {hasFreshResult && resultBlob && resultUrl && resultSnapshot && (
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
                      {stripExtension(sourceFile.name)}_filtered.{resultSnapshot.ext} · {formatBytes(resultSnapshot.size)} · {resultSnapshot.width}×{resultSnapshot.height}
                    </p>
                  </div>
                </div>
                <ActionTooltip label={`Download ${resultSnapshot.ext.toUpperCase()}`}>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label={`Download ${resultSnapshot.ext.toUpperCase()}`}
                    onClick={() => {
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_filtered.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img src={resultUrl} alt="Filtered output" className="max-h-[260px] w-auto rounded border border-border-subtle object-contain" />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={isProcessing}
            title="Rendering filtered image…"
            progress={null}
            stage="process"
            detail="Applying pixel filters locally"
          />
        </div>
      )}
    </div>
  );
};

export default ImageFiltersTool;
