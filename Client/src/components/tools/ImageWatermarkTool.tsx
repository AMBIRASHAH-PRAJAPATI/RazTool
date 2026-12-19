import { useEffect, useState } from 'react';
import { Download, Stamp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  downloadBlob,
  loadImageElement,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import {
  ImageFileHeader,
  MediaDropzone,
  StaleResultNotice,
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
  const [mode, setMode] = useState<'text' | 'image'>('text');
  const [text, setText] = useState('Sample Watermark');
  const [textColor, setTextColor] = useState('#ffffff');
  const [fontSize, setFontSize] = useState(36);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState('');
  const [logoScale, setLogoScale] = useState(20);
  const [opacity, setOpacity] = useState(0.65);
  const [position, setPosition] = useState<WatermarkPos>('bottom-right');
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');

  useEffect(() => {
    if (!logoFile) {
      setLogoPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setLogoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${mode}:${text}:${textColor}:${fontSize}:${logoFile?.name ?? ''}:${logoScale}:${opacity}:${position}:${outputMime}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded }) => {
      setOutputMime(loaded.type === 'image/jpeg' ? 'image/jpeg' : 'image/png');
    });

  const handleApply = () => {
    if (mode === 'text' && !text.trim()) {
      setError('Enter watermark text first.');
      return;
    }
    if (mode === 'image' && !logoFile) {
      setError('Choose a watermark logo image first.');
      return;
    }
    return exportImage(
      outputMime,
      0.92,
      async (img, { createCanvas }) => {
        const { canvas, ctx } = createCanvas(img.naturalWidth, img.naturalHeight);
        ctx.drawImage(img, 0, 0);
        ctx.save();
        ctx.globalAlpha = opacity;

        const pad = Math.max(16, Math.round(Math.min(canvas.width, canvas.height) * 0.04));

        if (mode === 'text') {
          ctx.font = `bold ${fontSize}px sans-serif`;
          ctx.fillStyle = textColor;
          ctx.shadowColor = 'rgba(0,0,0,0.45)';
          ctx.shadowBlur = 4;
          const textW = ctx.measureText(text).width;
          const textH = fontSize;

          let x = pad;
          let y = pad + textH;
          if (position === 'top-right') x = canvas.width - textW - pad;
          else if (position === 'center') {
            x = (canvas.width - textW) / 2;
            y = (canvas.height + textH) / 2;
          } else if (position === 'bottom-left') y = canvas.height - pad;
          else if (position === 'bottom-right') {
            x = canvas.width - textW - pad;
            y = canvas.height - pad;
          }
          ctx.fillText(text, x, y);
        } else if (logoFile) {
          let logoUrl = '';
          try {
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
            } else if (position === 'bottom-left') y = canvas.height - targetH - pad;
            else if (position === 'bottom-right') {
              x = canvas.width - targetW - pad;
              y = canvas.height - targetH - pad;
            }
            ctx.drawImage(logoImg, x, y, targetW, targetH);
          } finally {
            if (logoUrl) URL.revokeObjectURL(logoUrl);
          }
        }

        ctx.restore();
        return canvas;
      },
      'Watermark failed.',
      settingsKey
    );
  };

  const handleReset = () => reset(() => setLogoFile(null));

  const overlayPosClass =
    position === 'top-left'
      ? 'top-3 left-3'
      : position === 'top-right'
        ? 'top-3 right-3'
        : position === 'center'
          ? 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'
          : position === 'bottom-left'
            ? 'bottom-3 left-3'
            : 'bottom-3 right-3';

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
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}`}
            onReset={handleReset}
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
            onFileSelected={handleFileSelected}
          />

          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <div className="relative inline-block overflow-hidden rounded border border-border">
              <img src={previewUrl} alt="Watermark live preview" className="max-h-[280px] w-auto block" />
              {mode === 'text' && text.trim() && (
                <span
                  style={{
                    color: textColor,
                    opacity,
                    fontSize: `${Math.max(12, Math.round(fontSize * 0.45))}px`,
                    textShadow: '0 1px 4px rgba(0,0,0,0.5)',
                  }}
                  className={`absolute font-bold pointer-events-none whitespace-nowrap ${overlayPosClass}`}
                >
                  {text}
                </span>
              )}
              {mode === 'image' && logoPreviewUrl && (
                <img
                  src={logoPreviewUrl}
                  alt="Logo overlay preview"
                  style={{ width: `${logoScale}%`, opacity }}
                  className={`absolute h-auto pointer-events-none ${overlayPosClass}`}
                />
              )}
            </div>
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

      {isResultStale && <StaleResultNotice />}

      {resultBlob && resultUrl && resultSnapshot && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`${resultSnapshot.ext.toUpperCase()} · ${resultSnapshot.width}×${resultSnapshot.height}`}
            sizeBytes={resultSnapshot.size}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Watermarked preview" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_watermarked.${resultSnapshot.ext}`)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download {resultSnapshot.ext.toUpperCase()}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImageWatermarkTool;
