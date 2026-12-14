import { useEffect, useState } from 'react';
import { Download, RotateCcw, Stamp } from 'lucide-react';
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

type WatermarkPos = 'top-left' | 'top-right' | 'center' | 'bottom-left' | 'bottom-right';

const POSITIONS: { id: WatermarkPos; label: string }[] = [
  { id: 'top-left', label: 'Top Left' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'center', label: 'Center' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'bottom-right', label: 'Bottom Right' },
];

const ImageWatermarkTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [mode, setMode] = useState<'text' | 'image'>('text');
  const [text, setText] = useState('© RazTool');
  const [textColor, setTextColor] = useState('#ffffff');
  const [fontSize, setFontSize] = useState(36);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoScale, setLogoScale] = useState(20);
  const [opacity, setOpacity] = useState(0.65);
  const [position, setPosition] = useState<WatermarkPos>('bottom-right');
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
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
      setDims({ w: img.naturalWidth, h: img.naturalHeight });
      if (file.type === 'image/jpeg') setOutputMime('image/jpeg');
      else setOutputMime('image/png');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load image.');
    }
  };

  const handleApply = async () => {
    if (!sourceFile) return;
    if (mode === 'text' && !text.trim()) {
      setError('Enter watermark text first.');
      return;
    }
    if (mode === 'image' && !logoFile) {
      setError('Choose a watermark logo image first.');
      return;
    }
    setError('');
    setIsProcessing(true);
    clearResult();
    let baseUrl = '';
    let logoUrl = '';
    try {
      const { img, url } = await loadImageElement(sourceFile);
      baseUrl = url;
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
      ctx.save();
      ctx.globalAlpha = opacity;

      const pad = Math.max(16, Math.round(Math.min(canvas.width, canvas.height) * 0.04));

      if (mode === 'text') {
        ctx.font = `bold ${fontSize}px sans-serif`;
        ctx.fillStyle = textColor;
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = 4;
        const metrics = ctx.measureText(text);
        const textW = metrics.width;
        const textH = fontSize;

        let x = pad;
        let y = pad + textH;
        if (position === 'top-right') {
          x = canvas.width - textW - pad;
        } else if (position === 'center') {
          x = (canvas.width - textW) / 2;
          y = (canvas.height + textH) / 2;
        } else if (position === 'bottom-left') {
          y = canvas.height - pad;
        } else if (position === 'bottom-right') {
          x = canvas.width - textW - pad;
          y = canvas.height - pad;
        }
        ctx.fillText(text, x, y);
      } else if (logoFile) {
        const loadedLogo = await loadImageElement(logoFile);
        logoUrl = loadedLogo.url;
        const logoImg = loadedLogo.img;
        const targetW = Math.max(16, Math.round((canvas.width * logoScale) / 100));
        const targetH = Math.max(16, Math.round((targetW * logoImg.naturalHeight) / logoImg.naturalWidth));

        let x = pad;
        let y = pad;
        if (position === 'top-right') x = canvas.width - targetW - pad;
        else if (position === 'center') {
          x = (canvas.width - targetW) / 2;
          y = (canvas.height - targetH) / 2;
        } else if (position === 'bottom-left') {
          y = canvas.height - targetH - pad;
        } else if (position === 'bottom-right') {
          x = canvas.width - targetW - pad;
          y = canvas.height - targetH - pad;
        }
        ctx.drawImage(logoImg, x, y, targetW, targetH);
      }

      ctx.restore();
      const blob = await canvasToBlob(canvas, outputMime, 0.92);
      setResultBlob(blob);
      setResultUrl(URL.createObjectURL(blob));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Watermark failed.');
    } finally {
      if (baseUrl) URL.revokeObjectURL(baseUrl);
      if (logoUrl) URL.revokeObjectURL(logoUrl);
      setIsProcessing(false);
    }
  };

  const handleReset = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    clearResult();
    setPreviewUrl('');
    setSourceFile(null);
    setLogoFile(null);
    setDims({ w: 0, h: 0 });
    setError('');
  };

  const ext = formatExtForMime(outputMime);

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
          title="Drop an image to add a text or logo watermark"
          formatsLabel="PNG, JPG, WebP, GIF, BMP"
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

          <div className="inline-flex rounded-md border border-border bg-background p-0.5">
            {(['text', 'image'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`px-3.5 py-1.5 text-xs font-mono rounded-sm transition-colors ${
                  mode === m ? 'bg-primary text-primary-foreground font-semibold' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {m === 'text' ? 'Text Watermark' : 'Logo Image'}
              </button>
            ))}
          </div>

          {mode === 'text' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Watermark text</label>
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-background border border-border rounded-md"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Size ({fontSize}px) &amp; Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={10}
                    max={200}
                    value={fontSize}
                    onChange={(e) => setFontSize(Math.max(10, parseInt(e.target.value, 10) || 24))}
                    className="w-full h-10 px-2.5 text-sm font-mono bg-background border border-border rounded-md"
                  />
                  <input
                    type="color"
                    value={textColor}
                    onChange={(e) => setTextColor(e.target.value)}
                    className="h-10 w-12 p-1 bg-background border border-border rounded-md cursor-pointer"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Logo image (PNG recommended)</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setLogoFile(e.target.files?.[0] ?? null)}
                  className="text-xs font-mono file:mr-3 file:px-3 file:py-1.5 file:rounded file:border file:border-border file:bg-background file:text-foreground cursor-pointer"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Logo width</span>
                  <span>{logoScale}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={60}
                  value={logoScale}
                  onChange={(e) => setLogoScale(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Position</span>
              <div className="flex flex-wrap gap-1.5">
                {POSITIONS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPosition(p.id)}
                    className={`px-2.5 py-1 text-xs font-mono rounded border transition-colors ${
                      position === p.id
                        ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                        : 'bg-background text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-muted-foreground">Opacity</span>
                <span className="font-semibold text-foreground">{Math.round(opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={opacity}
                onChange={(e) => setOpacity(parseFloat(e.target.value))}
                className="w-full accent-lime-600 cursor-pointer"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="inline-flex rounded-md border border-border bg-background p-0.5">
              {([
                { id: 'image/png', label: 'PNG' },
                { id: 'image/jpeg', label: 'JPG' },
                { id: 'image/webp', label: 'WEBP' },
              ] as const).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setOutputMime(fmt.id)}
                  className={`px-3 py-1.5 text-xs font-mono rounded-sm transition-colors ${
                    outputMime === fmt.id ? 'bg-primary text-primary-foreground font-semibold' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>

            <Button
              type="button"
              disabled={isProcessing}
              onClick={handleApply}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Stamp className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Applying...' : 'Apply Watermark'}
            </Button>
          </div>
        </div>
      )}

      {resultBlob && resultUrl && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader formatLabel={ext.toUpperCase()} sizeBytes={resultBlob.size} onReset={handleReset} />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Watermarked preview" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_watermarked.${ext}`)}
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

export default ImageWatermarkTool;
