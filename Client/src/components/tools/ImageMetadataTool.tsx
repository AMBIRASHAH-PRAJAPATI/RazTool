import { useEffect, useState } from 'react';
import { Check, Copy, Download, RotateCcw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  canvasToBlob,
  downloadBlob,
  extractExifSummary,
  formatExtForMime,
  loadImageElement,
  stripExtension,
  validateImageFile,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import {
  MediaDropzone,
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
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [report, setReport] = useState<ImageMetadataReport | null>(null);
  const [copied, setCopied] = useState(false);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/jpeg');
  const [error, setError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  const [cleanBlob, setCleanBlob] = useState<Blob | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileSelected = async (file: File) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setCleanBlob(null);
    setCopied(false);
    setError('');
    const err = validateImageFile(file);
    if (err) {
      setError(err);
      return;
    }
    try {
      const [{ img, url }, exif] = await Promise.all([loadImageElement(file), extractExifSummary(file)]);
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const d = w > 0 && h > 0 ? gcd(w, h) : 1;
      setSourceFile(file);
      setPreviewUrl(url);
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
  };

  const handleCopyJson = async () => {
    if (!report) return;
    await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleStripExif = async () => {
    if (!sourceFile) return;
    setError('');
    setIsProcessing(true);
    let tempUrl = '';
    try {
      const { img, url } = await loadImageElement(sourceFile);
      tempUrl = url;
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      if (outputMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0);
      const blob = await canvasToBlob(canvas, outputMime, 0.94);
      setCleanBlob(blob);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to strip metadata.');
    } finally {
      if (tempUrl) URL.revokeObjectURL(tempUrl);
      setIsProcessing(false);
    }
  };

  const handleReset = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setSourceFile(null);
    setReport(null);
    setCleanBlob(null);
    setError('');
  };

  const ext = formatExtForMime(outputMime);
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
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div>
              <p className="text-sm font-mono font-semibold text-foreground">{report.fileName}</p>
              <p className="text-xs text-muted-foreground">
                {formatBytes(report.fileSizeBytes)} · {report.width}×{report.height} ({report.megapixels} MP)
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={handleCopyJson}>
                {copied ? <Check className="w-3.5 h-3.5 mr-1.5" /> : <Copy className="w-3.5 h-3.5 mr-1.5" />}
                {copied ? 'Copied' : 'Copy JSON'}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={handleReset}>
                <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                Change file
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

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-border">
            <div className="inline-flex rounded-md border border-border bg-background p-0.5">
              {([
                { id: 'image/jpeg', label: 'JPG' },
                { id: 'image/png', label: 'PNG' },
                { id: 'image/webp', label: 'WEBP' },
              ] as const).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setOutputMime(fmt.id)}
                  className={`px-3 py-1.5 text-xs font-mono rounded-sm transition-colors ${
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
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <ShieldCheck className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Cleaning...' : 'Strip Metadata & Export Clean Copy'}
            </Button>
          </div>
        </div>
      )}

      {cleanBlob && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader formatLabel={`${ext.toUpperCase()} · EXIF Stripped`} sizeBytes={cleanBlob.size} onReset={handleReset} />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(cleanBlob, `${stripExtension(sourceFile.name)}_clean.${ext}`)}
              className="bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Clean {ext.toUpperCase()}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImageMetadataTool;
