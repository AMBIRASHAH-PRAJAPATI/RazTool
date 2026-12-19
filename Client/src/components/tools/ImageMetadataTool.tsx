import { useEffect, useState } from 'react';
import { Check, Copy, Download, RotateCcw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  downloadBlob,
  extractExifSummary,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import {
  MediaDropzone,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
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

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
          title="Drop an image to inspect dimensions, EXIF tags, or strip metadata"
          formatsLabel="JPG, PNG, WebP, GIF, BMP"
          maxSizeLabel="Recommended max: 50 MB"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && report && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <div className="grid grid-cols-[minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_auto] items-start gap-3 pb-3 border-b border-border">
            <div className="min-w-0">
              <p className="text-sm font-mono font-semibold text-foreground line-clamp-2 break-all" title={report.fileName}>
                {report.fileName}
              </p>
              <p className="text-xs text-muted-foreground">
                {formatBytes(report.fileSizeBytes)} · {report.width}×{report.height} ({report.megapixels} MP)
              </p>
            </div>
            <div className="grid grid-cols-2 sm:flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={handleCopyJson} className="min-h-[44px] w-full sm:w-auto min-w-0">
                {copied ? <Check className="w-3.5 h-3.5 mr-1.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 mr-1.5 shrink-0" />}
                <span className="truncate">{copied ? 'Copied' : 'Copy JSON'}</span>
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={handleReset} className="min-h-[44px] w-full sm:w-auto min-w-0">
                <RotateCcw className="w-3.5 h-3.5 mr-1.5 shrink-0" />
                <span className="truncate">Change file</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            {[
              { label: 'Dimensions', value: `${report.width} × ${report.height}` },
              { label: 'Aspect Ratio', value: report.aspectRatio },
              { label: 'MIME Type', value: report.mimeType },
              { label: 'File Size', value: formatBytes(report.fileSizeBytes) },
            ].map((item) => (
              <div key={item.label} className="p-3 rounded-md bg-background border border-border">
                <span className="text-muted-foreground block text-[11px]">{item.label}</span>
                <span className="font-semibold text-foreground mt-0.5 block">{item.value}</span>
              </div>
            ))}
          </div>

          <div className="p-4 rounded-md bg-background border border-border space-y-2">
            <p className="text-xs font-mono font-semibold text-foreground">EXIF / Camera Metadata</p>
            {exifEntries.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No EXIF camera or GPS tags found in this file header.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                {exifEntries.map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-2 py-1 border-b border-border/60">
                    <span className="text-muted-foreground">{k}</span>
                    <span className="text-foreground font-semibold">{String(v)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-border">
            <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
              {([
                { id: 'image/jpeg', label: 'JPG' },
                { id: 'image/png', label: 'PNG' },
                { id: 'image/webp', label: 'WEBP' },
              ] as const).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  aria-pressed={outputMime === fmt.id}
                  onClick={() => setOutputMime(fmt.id)}
                  className={`min-h-[40px] px-3 text-xs font-mono rounded-sm transition-colors ${
                    outputMime === fmt.id
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>

            <Button
              type="button"
              disabled={isProcessing}
              onClick={handleStripExif}
              className="w-full sm:w-auto min-w-0 min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <ShieldCheck className="w-4 h-4 mr-1.5 shrink-0" />
              <span className="truncate">
                {isProcessing ? 'Cleaning...' : 'Strip Metadata & Export'}
              </span>
            </Button>
          </div>
        </div>
      )}

      {isResultStale && <StaleResultNotice />}

      {cleanBlob && resultSnapshot && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`${resultSnapshot.ext.toUpperCase()} · EXIF Stripped`}
            sizeBytes={resultSnapshot.size}
            onReset={handleReset}
          />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(cleanBlob, `${stripExtension(sourceFile.name)}_clean.${resultSnapshot.ext}`)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5 shrink-0" />
              Download Clean {resultSnapshot.ext.toUpperCase()}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImageMetadataTool;
