import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FilePlus2,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import {
  downloadBlob,
  extractExifSummary,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

interface ImageMetadataReport {
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  width: number;
  height: number;
  megapixels: string;
  aspectRatio: string;
  exif: Record<string, string | number>;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

const ImageMetadataTool = () => {
  const {
    sourceFile,
    previewUrl,
    error,
    setError,
    isProcessing,
    resultBlob: cleanBlob,
    resultSnapshot,
    isResultStale,
    syncSettingsKey,
    selectFile,
    exportImage,
    reset,
  } = useImageWorkspace();
  const [report, setReport] = useState<ImageMetadataReport | null>(null);
  const [copied, setCopied] = useState(false);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/jpeg');
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const settingsKey = sourceFile ? `${sourceFile.name}:${sourceFile.size}:${outputMime}` : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  const handleFileSelected = async (file: File) => {
    setCopied(false);
    await selectFile(file, async ({ width: w, height: h }) => {
      try {
        const exif = await extractExifSummary(file);
        const d = w > 0 && h > 0 ? gcd(w, h) : 1;
        if (file.type === 'image/png') setOutputMime('image/png');
        else if (file.type === 'image/webp') setOutputMime('image/webp');
        else setOutputMime('image/jpeg');
        setReport({
          fileName: file.name,
          mimeType: file.type || 'Unknown',
          fileSizeBytes: file.size,
          width: w,
          height: h,
          megapixels: ((w * h) / 1_000_000).toFixed(2),
          aspectRatio: `${Math.round(w / d)}:${Math.round(h / d)}`,
          exif,
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to inspect image metadata.');
      }
    });
  };

  const handleCopyJson = async () => {
    if (!report) return;
    await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
    setCopied(true);
    toast.success('JSON copied');
    setTimeout(() => setCopied(false), 1800);
  };

  const handleStripExif = () =>
    exportImage(
      outputMime,
      0.94,
      (img, { createCanvas }) => {
        const { canvas, ctx } = createCanvas(img.naturalWidth, img.naturalHeight);
        ctx.drawImage(img, 0, 0);
        return canvas;
      },
      'Failed to strip metadata.',
      settingsKey
    );

  const handleReset = () => reset(() => setReport(null));

  const exifEntries = report ? Object.entries(report.exif) : [];
  const hasFreshResult = Boolean(cleanBlob && resultSnapshot && !isResultStale);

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
            title="Drop an image to inspect or strip EXIF metadata"
            formatsHint="JPG, PNG, WebP, GIF, BMP"
            limitHint="Max 50 MB"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      )}

      {sourceFile && report && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={isProcessing || undefined}
            aria-hidden={isProcessing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified flat single-row toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={report.fileName}>
                  {report.fileName}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(report.fileSizeBytes)} · {report.width}×{report.height} ({report.megapixels} MP)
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
                  <ActionTooltip label="Copy JSON">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Copy JSON report"
                      onClick={handleCopyJson}
                    >
                      {copied ? <Check className="size-4 text-success-ink" /> : <Copy className="size-4" />}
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

                {hasFreshResult && cleanBlob && resultSnapshot ? (
                  <Button
                    type="button"
                    onClick={() => {
                      downloadBlob(cleanBlob, `${stripExtension(sourceFile.name)}_clean.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download {resultSnapshot.ext.toUpperCase()}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={isProcessing}
                    disabled={isProcessing}
                    onClick={handleStripExif}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    {!isProcessing && <ShieldCheck className="size-4" />}
                    Strip EXIF
                  </Button>
                )}
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-5">
              {previewUrl && (
                <div className="flex justify-center bg-surface-sunken rounded-lg p-4">
                  <img
                    src={previewUrl}
                    alt={report.fileName}
                    className="max-h-[240px] w-auto rounded border border-border-subtle object-contain"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-y border-border-subtle font-mono text-xs tabular-nums">
                {[
                  { label: 'Dimensions', value: `${report.width}×${report.height}` },
                  { label: 'Aspect ratio', value: report.aspectRatio },
                  { label: 'MIME type', value: report.mimeType },
                  { label: 'File size', value: formatBytes(report.fileSizeBytes) },
                ].map((item) => (
                  <div key={item.label}>
                    <span className="text-muted-foreground block text-[11px]">{item.label}</span>
                    <span className="font-semibold text-foreground mt-0.5 block truncate">{item.value}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">EXIF / Camera tags</p>
                {exifEntries.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No EXIF camera or GPS tags found in this file header.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 font-mono text-xs ph-no-capture">
                    {exifEntries.map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-2 py-1.5 border-b border-border-subtle">
                        <span className="text-muted-foreground">{k}</span>
                        <span className="text-foreground font-semibold truncate">{String(v)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
                <span className="text-xs font-medium text-muted-foreground">Clean export format</span>
                <SegmentedControl
                  value={outputMime}
                  onValueChange={setOutputMime}
                  ariaLabel="Clean export format"
                  size="sm"
                  options={[
                    { value: 'image/jpeg', label: 'JPG' },
                    { value: 'image/png', label: 'PNG' },
                    { value: 'image/webp', label: 'WEBP' },
                  ]}
                />
              </div>

              {isResultStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Export format changed. Strip EXIF again to update the download.
                </p>
              )}
              {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
            </div>
          </div>

          {hasFreshResult && cleanBlob && resultSnapshot && (
            <div className="px-4 py-4 sm:px-5 space-y-2 bg-card animate-rb-fade-in">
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
                    <p className="text-sm font-semibold text-foreground">Metadata stripped</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                      {stripExtension(sourceFile.name)}_clean.{resultSnapshot.ext} · {formatBytes(resultSnapshot.size)}
                    </p>
                  </div>
                </div>
                <ActionTooltip label="Download clean image">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download clean image"
                    onClick={() => {
                      downloadBlob(cleanBlob, `${stripExtension(sourceFile.name)}_clean.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={isProcessing}
            title="Stripping metadata…"
            progress={null}
            stage="process"
            detail="Re-encoding clean image pixels locally"
          />
        </div>
      )}
    </div>
  );
};

export default ImageMetadataTool;
