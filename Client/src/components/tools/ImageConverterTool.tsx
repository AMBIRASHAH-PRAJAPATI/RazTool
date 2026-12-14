import { useEffect, useState } from 'react';
import { ArrowRightLeft, Download, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  canvasToBlob,
  downloadBlob,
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

const ImageConverterTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/jpeg');
  const [quality, setQuality] = useState(0.9);
  const [error, setError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  const [resultBlob, setResultBlob] = useState<Blob | null>(null);
  const [resultUrl, setResultUrl] = useState('');

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
  }, [previewUrl, resultUrl]);

  const clearResult = () => {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setResultUrl('');
    setResultBlob(null);
  };

  const handleFileSelected = async (file: File) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    clearResult();
    setError('');
    const err = validateImageFile(file);
    if (err) {
      setError(err);
      return;
    }
    try {
      const { img, url } = await loadImageElement(file);
      setSourceFile(file);
      setPreviewUrl(url);
      setDims({ w: img.naturalWidth || 800, h: img.naturalHeight || 800 });
      if (file.type === 'image/jpeg') setOutputMime('image/png');
      else setOutputMime('image/jpeg');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load image.');
    }
  };

  const handleConvert = async () => {
    if (!sourceFile) return;
    setError('');
    setIsProcessing(true);
    clearResult();
    let tempUrl = '';
    try {
      const { img, url } = await loadImageElement(sourceFile);
      tempUrl = url;
      const w = img.naturalWidth || dims.w;
      const h = img.naturalHeight || dims.h;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      if (outputMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.drawImage(img, 0, 0, w, h);
      const blob = await canvasToBlob(canvas, outputMime, quality);
      setResultBlob(blob);
      setResultUrl(URL.createObjectURL(blob));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Conversion failed.');
    } finally {
      if (tempUrl) URL.revokeObjectURL(tempUrl);
      setIsProcessing(false);
    }
  };

  const handleReset = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    clearResult();
    setPreviewUrl('');
    setSourceFile(null);
    setDims({ w: 0, h: 0 });
    setError('');
  };

  const ext = formatExtForMime(outputMime);

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.svg,.gif,.bmp"
          title="Drop an image to convert between PNG, JPG, and WebP"
          formatsLabel="PNG, JPG, WebP, SVG, GIF, BMP"
          maxSizeLabel="Recommended max: 50 MB"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && previewUrl && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div>
              <p className="text-sm font-mono font-semibold text-foreground">{sourceFile.name}</p>
              <p className="text-xs text-muted-foreground">
                {formatBytes(sourceFile.size)} · {dims.w}×{dims.h}
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleReset}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Change file
            </Button>
          </div>

          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={previewUrl} alt="Source preview" className="max-h-[260px] w-auto rounded border border-border" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Target format</span>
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
                    className={`px-3.5 py-1.5 text-xs font-mono rounded-sm transition-colors ${
                      outputMime === fmt.id
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-muted-foreground">Quality</span>
                <span className="font-semibold text-foreground">
                  {outputMime === 'image/png' ? 'Lossless' : `${Math.round(quality * 100)}%`}
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                disabled={outputMime === 'image/png'}
                value={quality}
                onChange={(e) => setQuality(parseFloat(e.target.value))}
                className="w-full accent-lime-600 cursor-pointer disabled:opacity-40"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={isProcessing}
              onClick={handleConvert}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <ArrowRightLeft className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Converting...' : `Convert to ${ext.toUpperCase()}`}
            </Button>
          </div>
        </div>
      )}

      {resultBlob && resultUrl && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={ext.toUpperCase()}
            sizeBytes={resultBlob.size}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Converted preview" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}.${ext}`)}
              className="bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download {ext.toUpperCase()}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImageConverterTool;
