import { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download, ImagePlus, Stamp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stripExtension, validateImageFile } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import { parsePageRanges } from '@/lib/pdfPageRanges';
import { hexToPdfRgb } from '@/lib/pdfLibHelpers';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

type WatermarkType = 'text' | 'image';
type WatermarkPlacement = 'diagonal' | 'tiled' | 'center' | 'bottom-right' | 'top-right';
type PageScope = 'all' | 'range';

const COLOR_SWATCHES = ['#141413', '#dc2626', '#2563eb', '#65a30d', '#ffffff'];

async function toPngBytes(file: File): Promise<Uint8Array> {
  if (file.type === 'image/png') {
    return new Uint8Array(await file.arrayBuffer());
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode watermark logo image.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0);
    const pngBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (!pngBlob) throw new Error('Could not encode watermark logo as PNG.');
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

const WatermarkPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);

  const [wmType, setWmType] = useState<WatermarkType>('text');
  const [wmText, setWmText] = useState('CONFIDENTIAL');
  const [placement, setPlacement] = useState<WatermarkPlacement>('diagonal');
  const [fontSize, setFontSize] = useState(44);
  const [opacityPct, setOpacityPct] = useState(32);
  const [colorHex, setColorHex] = useState('#141413');
  const [angleDeg, setAngleDeg] = useState(35);

  const [logoFile, setLogoFile] = useState<File | null>(null);
  const logoPreview = useObjectUrl();
  const [logoScalePct, setLogoScalePct] = useState(28);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [scope, setScope] = useState<PageScope>('all');
  const [rangeText, setRangeText] = useState('');

  const job = useToolJob<{ pageCount: number }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${wmType}:${wmText}:${placement}:${fontSize}:${opacityPct}:${colorHex}:${angleDeg}:${logoFile?.name ?? ''}:${logoScalePct}:${scope}:${rangeText}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    job.setError('');
    setInspecting(true);
    try {
      const info = await renderSinglePdfPagePreview(file, 1, 520);
      job.clearResult();
      setSourceFile(file);
      setPageCount(info.pageCount);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      setRangeText(`1-${info.pageCount}`);
      if (info.thumbUrl) {
        previewThumb.setUrl(info.thumbUrl);
      } else {
        previewThumb.clear();
      }
    } catch {
      job.setError(`"${file.name}" could not be read. Encrypted or corrupted PDFs are not supported.`);
    } finally {
      setInspecting(false);
    }
  };

  const handleLogoSelected = (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      job.setError(`Logo image: ${err}`);
      return;
    }
    job.setError('');
    setLogoFile(file);
    logoPreview.setFromBlob(file);
    setWmType('image');
  };

  const handleApply = async () => {
    if (!sourceFile) return;

    if (wmType === 'text' && !wmText.trim()) {
      job.setError('Enter watermark text before exporting.');
      return;
    }
    if (wmType === 'image' && !logoFile) {
      job.setError('Choose a PNG or JPG logo image for image watermark mode.');
      return;
    }

    let targetPages: number[] = [];
    if (scope === 'all') {
      targetPages = Array.from({ length: pageCount }, (_, i) => i + 1);
    } else {
      const parsed = parsePageRanges(rangeText, pageCount);
      if (parsed.error) {
        job.setError(parsed.error);
        return;
      }
      targetPages = parsed.pages;
    }

    const base = stripExtension(sourceFile.name);
    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${targetPages.length} ${targetPages.length === 1 ? 'page' : 'pages'} stamped`,
      filename: `${base}_watermarked.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        setStatus('Loading PDF document...');
        setProgress(10);
        const { PDFDocument, StandardFonts, degrees, rgb } = await import('pdf-lib');
        const bytes = await sourceFile.arrayBuffer();
        const doc = await PDFDocument.load(bytes);

        const opacity = Math.max(0.05, Math.min(1, opacityPct / 100));
        const effAngle =
          placement === 'diagonal' || placement === 'tiled' ? angleDeg : 0;

        let textFont: Awaited<ReturnType<typeof doc.embedFont>> | null = null;
        let embeddedImg: Awaited<ReturnType<typeof doc.embedPng>> | null = null;

        if (wmType === 'text') {
          textFont = await doc.embedFont(StandardFonts.HelveticaBold);
        } else if (logoFile) {
          setStatus('Embedding watermark image...');
          const pngBytes = await toPngBytes(logoFile);
          embeddedImg = await doc.embedPng(pngBytes);
        }

        const pdfRgb = hexToPdfRgb(colorHex);
        const textColor = rgb(pdfRgb.r, pdfRgb.g, pdfRgb.b);
        const allPages = doc.getPages();

        for (let idx = 0; idx < targetPages.length; idx++) {
          if (isCancelled()) throw new Error('Cancelled');
          const page = allPages[targetPages[idx] - 1];
          if (!page) continue;

          const crop = page.getCropBox();
          const originX = crop.x;
          const originY = crop.y;
          const w = crop.width;
          const h = crop.height;

          if (wmType === 'text' && textFont) {
            const label = wmText.trim();
            const textW = textFont.widthOfTextAtSize(label, fontSize);
            if (placement === 'tiled') {
              const stepX = Math.max(textW + 60, w * 0.45);
              const stepY = Math.max(fontSize * 3, h * 0.28);
              for (let py = stepY * 0.4; py < h; py += stepY) {
                for (let px = 24; px < w; px += stepX) {
                  page.drawText(label, {
                    x: originX + px,
                    y: originY + py,
                    size: fontSize,
                    font: textFont,
                    color: textColor,
                    opacity,
                    rotate: degrees(effAngle),
                  });
                }
              }
            } else {
              let x = originX + (w - textW) / 2;
              let y = originY + (h - fontSize * 0.7) / 2;
              if (placement === 'diagonal') {
                const rad = (effAngle * Math.PI) / 180;
                x = originX + w / 2 - (textW / 2) * Math.cos(rad);
                y = originY + h / 2 - (textW / 2) * Math.sin(rad);
              } else if (placement === 'bottom-right') {
                x = originX + Math.max(24, w - textW - 28);
                y = originY + 28;
              } else if (placement === 'top-right') {
                x = originX + Math.max(24, w - textW - 28);
                y = originY + Math.max(24, h - fontSize - 24);
              }
              page.drawText(label, {
                x,
                y,
                size: fontSize,
                font: textFont,
                color: textColor,
                opacity,
                rotate: degrees(effAngle),
              });
            }
          } else if (embeddedImg) {
            const drawW = Math.max(24, (w * logoScalePct) / 100);
            const drawH = drawW * (embeddedImg.height / Math.max(1, embeddedImg.width));
            if (placement === 'tiled') {
              const stepX = Math.max(drawW + 48, w * 0.45);
              const stepY = Math.max(drawH + 48, h * 0.3);
              for (let py = 36; py < h; py += stepY) {
                for (let px = 36; px < w; px += stepX) {
                  page.drawImage(embeddedImg, {
                    x: originX + px,
                    y: originY + py,
                    width: drawW,
                    height: drawH,
                    opacity,
                    rotate: degrees(effAngle),
                  });
                }
              }
            } else {
              let x = originX + (w - drawW) / 2;
              let y = originY + (h - drawH) / 2;
              if (placement === 'bottom-right') {
                x = originX + Math.max(20, w - drawW - 24);
                y = originY + 24;
              } else if (placement === 'top-right') {
                x = originX + Math.max(20, w - drawW - 24);
                y = originY + Math.max(20, h - drawH - 24);
              }
              page.drawImage(embeddedImg, {
                x,
                y,
                width: drawW,
                height: drawH,
                opacity,
                rotate: degrees(effAngle),
              });
            }
          }

          setProgress(15 + Math.round(((idx + 1) / targetPages.length) * 75));
        }

        setStatus('Saving watermarked PDF...');
        const outBytes = await doc.save();
        setProgress(100);
        return new Blob([outBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      },
    });
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    previewThumb.clear();
    logoPreview.clear();
    setSourceFile(null);
    setLogoFile(null);
    setPageCount(0);
  };

  const previewFontPx = Math.max(10, Math.round((fontSize / Math.max(300, pageSizePt.w)) * 280));

  return (
    <div className="space-y-5">
      {!sourceFile && !inspecting && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a PDF to stamp a text or logo watermark"
          formatsLabel="PDF · Preserves vector text losslessly"
          maxSizeLabel="Max 50 MB in browser memory"
          onFileSelected={handleFileSelected}
        />
      )}

      {inspecting && <ProcessingStatusBar status="Rendering page 1 preview..." progress={null} />}
      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && pageCount > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'} · ${pageSizePt.w}×${pageSizePt.h} pt`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          {/* Live Page 1 Watermark Preview */}
          {previewThumb.url && (
            <div className="flex justify-center bg-secondary/40 rounded-md p-4">
              <div className="relative inline-block max-w-[300px] border border-border rounded overflow-hidden bg-white shadow-sm select-none">
                <img
                  src={previewThumb.url}
                  alt="PDF page 1 watermark preview"
                  className="w-full h-auto block"
                />
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 flex overflow-hidden p-4 ${
                    placement === 'bottom-right'
                      ? 'items-end justify-end'
                      : placement === 'top-right'
                        ? 'items-start justify-end'
                        : 'items-center justify-center'
                  }`}
                >
                  {wmType === 'text' ? (
                    <span
                      style={{
                        color: colorHex,
                        opacity: opacityPct / 100,
                        fontSize: `${previewFontPx}px`,
                        transform:
                          placement === 'diagonal' || placement === 'tiled'
                            ? `rotate(${-angleDeg}deg)`
                            : undefined,
                      }}
                      className="font-sans font-bold tracking-tight whitespace-nowrap"
                    >
                      {wmText || 'WATERMARK'}
                    </span>
                  ) : (
                    logoPreview.url && (
                      <img
                        src={logoPreview.url}
                        alt=""
                        style={{
                          width: `${logoScalePct}%`,
                          opacity: opacityPct / 100,
                          transform:
                            placement === 'diagonal' || placement === 'tiled'
                              ? `rotate(${-angleDeg}deg)`
                              : undefined,
                        }}
                        className="h-auto object-contain"
                      />
                    )
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Watermark Type & Controls */}
          <div className="space-y-4 p-4 rounded-md bg-background border border-border">
            <div className="grid grid-cols-2 gap-2">
              {([
                { id: 'text', label: 'Text Watermark' },
                { id: 'image', label: 'Image / Logo Stamp' },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={wmType === t.id}
                  onClick={() => setWmType(t.id)}
                  className={`min-h-[42px] px-3 text-xs font-mono rounded border transition-colors ${
                    wmType === t.id
                      ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                      : 'bg-card text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {wmType === 'text' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-mono text-muted-foreground block">
                    Watermark text
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={wmText}
                    onChange={(e) => setWmText(e.target.value)}
                    placeholder="CONFIDENTIAL"
                    className="w-full h-11 px-3 text-sm font-mono bg-card border border-border rounded-md"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-mono text-muted-foreground block">Color</span>
                  <div className="flex items-center gap-1.5">
                    {COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Color ${hex}`}
                        onClick={() => setColorHex(hex)}
                        style={{ backgroundColor: hex }}
                        className={`w-7 h-7 rounded-full border transition-transform ${
                          colorHex.toLowerCase() === hex
                            ? 'border-primary ring-2 ring-primary/50 scale-105'
                            : 'border-foreground/30'
                        }`}
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="Custom watermark color"
                      value={colorHex}
                      onChange={(e) => setColorHex(e.target.value)}
                      className="h-9 w-9 p-0.5 bg-card border border-border rounded cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded border border-border bg-card">
                <span className="text-xs font-mono text-muted-foreground truncate">
                  {logoFile ? `Stamp: ${logoFile.name}` : 'Upload PNG or JPG watermark logo'}
                </span>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleLogoSelected(f);
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => logoInputRef.current?.click()}
                  className="min-h-[40px]"
                >
                  <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
                  {logoFile ? 'Change Logo' : 'Choose Logo'}
                </Button>
              </div>
            )}

            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Placement</span>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {([
                  { id: 'diagonal', label: 'Diagonal' },
                  { id: 'tiled', label: 'Tiled Grid' },
                  { id: 'center', label: 'Center' },
                  { id: 'bottom-right', label: 'Bottom Right' },
                  { id: 'top-right', label: 'Top Right' },
                ] as const).map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    aria-pressed={placement === pos.id}
                    onClick={() => setPlacement(pos.id)}
                    className={`min-h-[38px] px-2.5 text-xs font-mono rounded border transition-colors ${
                      placement === pos.id
                        ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {wmType === 'text' ? (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Font size</span>
                    <span className="font-semibold">{fontSize} pt</span>
                  </div>
                  <input
                    type="range"
                    min={14}
                    max={72}
                    value={fontSize}
                    onChange={(e) => setFontSize(parseInt(e.target.value, 10))}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Logo width</span>
                    <span className="font-semibold">{logoScalePct}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={65}
                    value={logoScalePct}
                    onChange={(e) => setLogoScalePct(parseInt(e.target.value, 10))}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              )}

              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Opacity</span>
                  <span className="font-semibold">{opacityPct}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={90}
                  value={opacityPct}
                  onChange={(e) => setOpacityPct(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>

              {(placement === 'diagonal' || placement === 'tiled') && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Angle</span>
                    <span className="font-semibold">{angleDeg}°</span>
                  </div>
                  <input
                    type="range"
                    min={-60}
                    max={60}
                    step={5}
                    value={angleDeg}
                    onChange={(e) => setAngleDeg(parseInt(e.target.value, 10))}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-border/60">
              <div className="inline-flex rounded-md border border-border bg-card p-1 shrink-0">
                {([
                  { id: 'all', label: `All pages (${pageCount})` },
                  { id: 'range', label: 'Page range' },
                ] as const).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={scope === s.id}
                    onClick={() => setScope(s.id)}
                    className={`min-h-[36px] px-3 text-xs font-mono rounded-sm transition-colors ${
                      scope === s.id
                        ? 'bg-accent text-accent-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              {scope === 'range' && (
                <input
                  type="text"
                  value={rangeText}
                  onChange={(e) => setRangeText(e.target.value)}
                  placeholder={`e.g. 1-3, ${pageCount}`}
                  className="flex-1 h-10 px-3 text-xs font-mono bg-card border border-border rounded-md"
                />
              )}
            </div>
          </div>

          <EstimatePanel
            items={[
              { label: 'Total pages', value: `${pageCount}` },
              { label: 'Watermark', value: wmType === 'text' ? `"${wmText.slice(0, 14) || 'Text'}"` : logoFile?.name || 'Image' },
              { label: 'Placement', value: placement },
              { label: 'Output', value: 'Lossless PDF' },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing}
              onClick={handleApply}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Stamp className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Stamping PDF...' : 'Watermark & Export PDF'}
            </Button>
          </div>
        </div>
      )}

      {job.processing && (
        <ProcessingStatusBar
          status={job.statusText}
          progress={job.progress}
          onCancel={() => job.cancel()}
        />
      )}

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => job.snapshot && triggerDownload(job.snapshot.url, job.snapshot.filename)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Watermarked PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default WatermarkPdfTool;
