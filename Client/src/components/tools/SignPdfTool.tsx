import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download, Eraser, ImagePlus, PenTool, Type } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stripExtension, validateImageFile } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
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

type SignSourceMode = 'draw' | 'type' | 'upload';
type TypeStyle = 'script' | 'serif' | 'sans';

const INK_COLORS = [
  { label: 'Black', hex: '#141413' },
  { label: 'Blue Ink', hex: '#1d4ed8' },
  { label: 'Red', hex: '#dc2626' },
];

const TYPE_FONT_CSS: Record<TypeStyle, string> = {
  script: 'italic 600 58px Georgia, "Times New Roman", serif',
  serif: '600 52px Georgia, serif',
  sans: '700 50px Inter, system-ui, sans-serif',
};

function renderTypedSignaturePngDataUrl(text: string, style: TypeStyle, colorHex: string): string {
  const label = text.trim() || 'Signature';
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 180;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = colorHex;
  ctx.font = TYPE_FONT_CSS[style];
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(label, canvas.width / 2, canvas.height / 2, canvas.width - 40);
  return canvas.toDataURL('image/png');
}

async function decodeSignatureToPngBytes(
  mode: SignSourceMode,
  drawCanvas: HTMLCanvasElement | null,
  typedText: string,
  typeStyle: TypeStyle,
  inkHex: string,
  uploadedFile: File | null
): Promise<Uint8Array> {
  if (mode === 'draw') {
    if (!drawCanvas) throw new Error('Signature pad is not ready.');
    const blob = await new Promise<Blob | null>((res) => drawCanvas.toBlob(res, 'image/png'));
    if (!blob) throw new Error('Could not capture signature canvas.');
    return new Uint8Array(await blob.arrayBuffer());
  }
  if (mode === 'type') {
    const dataUrl = renderTypedSignaturePngDataUrl(typedText, typeStyle, inkHex);
    const resp = await fetch(dataUrl);
    return new Uint8Array(await resp.arrayBuffer());
  }
  if (!uploadedFile) throw new Error('Upload a PNG or JPG signature image first.');
  if (uploadedFile.type === 'image/png') {
    return new Uint8Array(await uploadedFile.arrayBuffer());
  }
  const url = URL.createObjectURL(uploadedFile);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode uploaded signature image.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0);
    const pngBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (!pngBlob) throw new Error('Could not convert signature image to PNG.');
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

const SignPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [targetPage, setTargetPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);

  const [signMode, setSignMode] = useState<SignSourceMode>('draw');
  const [inkHex, setInkHex] = useState('#141413');
  const [strokePx, setStrokePx] = useState(3);
  const [drawStrokeCount, setDrawStrokeCount] = useState(0);

  const [typedName, setTypedName] = useState('A. Sharma');
  const [typeStyle, setTypeStyle] = useState<TypeStyle>('script');
  const [typedDataUrl, setTypedDataUrl] = useState('');

  const [uploadedSig, setUploadedSig] = useState<File | null>(null);
  const uploadedPreview = useObjectUrl();
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const [posXPct, setPosXPct] = useState(72);
  const [posYPct, setPosYPct] = useState(82);
  const [widthPct, setWidthPct] = useState(26);

  const padRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const job = useToolJob<{ pageCount: number }>();

  useEffect(() => {
    if (signMode === 'type') {
      setTypedDataUrl(renderTypedSignaturePngDataUrl(typedName, typeStyle, inkHex));
    }
  }, [signMode, typedName, typeStyle, inkHex]);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${targetPage}:${signMode}:${inkHex}:${drawStrokeCount}:${typedName}:${typeStyle}:${uploadedSig?.name ?? ''}:${posXPct}:${posYPct}:${widthPct}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const loadPagePreview = async (file: File, pageNum: number) => {
    setInspecting(true);
    try {
      const info = await renderSinglePdfPagePreview(file, pageNum, 560);
      setPageCount(info.pageCount);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
    } finally {
      setInspecting(false);
    }
  };

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    job.setError('');
    try {
      await loadPagePreview(file, 1);
      job.clearResult();
      setSourceFile(file);
      setTargetPage(1);
    } catch {
      job.setError(`"${file.name}" could not be read. Encrypted or corrupted PDFs must be unlocked first.`);
    }
  };

  const handlePageChange = async (nextPage: number) => {
    if (!sourceFile || pageCount <= 0) return;
    const clamped = Math.max(1, Math.min(pageCount, nextPage));
    setTargetPage(clamped);
    try {
      await loadPagePreview(sourceFile, clamped);
    } catch {
      // Keep prior preview if transient error occurs.
    }
  };

  const getPadCoords = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = padRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const handlePadDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = padRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPadCoords(e);
    lastPtRef.current = pt;
    ctx.strokeStyle = inkHex;
    ctx.fillStyle = inkHex;
    ctx.lineWidth = strokePx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, strokePx / 2, 0, Math.PI * 2);
    ctx.fill();
  };

  const handlePadMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = padRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !lastPtRef.current) return;
    const pt = getPadCoords(e);
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const handlePadUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPtRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDrawStrokeCount((c) => c + 1);
  };

  const clearPad = () => {
    const canvas = padRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setDrawStrokeCount(0);
  };

  const handleUploadSig = (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      job.setError(`Signature image: ${err}`);
      return;
    }
    job.setError('');
    setUploadedSig(file);
    uploadedPreview.setFromBlob(file);
    setSignMode('upload');
  };

  const handleStageClick = (e: PointerEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nextX = Math.max(10, Math.min(90, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
    const nextY = Math.max(8, Math.min(92, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
    setPosXPct(nextX);
    setPosYPct(nextY);
  };

  const handleApplySign = async () => {
    if (!sourceFile) return;
    if (signMode === 'draw' && drawStrokeCount === 0) {
      job.setError('Draw your signature on the pad first (or switch to Type / Upload).');
      return;
    }
    if (signMode === 'type' && !typedName.trim()) {
      job.setError('Enter your name or initials for the typed signature.');
      return;
    }
    if (signMode === 'upload' && !uploadedSig) {
      job.setError('Upload a PNG or JPG signature image first.');
      return;
    }

    const base = stripExtension(sourceFile.name);
    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · Signed page ${targetPage}`,
      filename: `${base}_signed.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount },
      execute: async ({ setStatus, setProgress }) => {
        setStatus('Embedding signature cleanly...');
        setProgress(25);
        const pngBytes = await decodeSignatureToPngBytes(
          signMode,
          padRef.current,
          typedName,
          typeStyle,
          inkHex,
          uploadedSig
        );

        const { PDFDocument } = await import('pdf-lib');
        const doc = await PDFDocument.load(await sourceFile.arrayBuffer());
        const sigImg = await doc.embedPng(pngBytes);
        const page = doc.getPages()[targetPage - 1];
        if (!page) throw new Error(`Page ${targetPage} was not found.`);

        const crop = page.getCropBox();
        const drawW = Math.max(36, (crop.width * widthPct) / 100);
        const drawH = drawW * (sigImg.height / Math.max(1, sigImg.width));

        const rawX = crop.x + (crop.width * posXPct) / 100 - drawW / 2;
        const rawY = crop.y + crop.height * (1 - posYPct / 100) - drawH / 2;
        const clampedX = Math.max(crop.x + 8, Math.min(crop.x + crop.width - drawW - 8, rawX));
        const clampedY = Math.max(crop.y + 8, Math.min(crop.y + crop.height - drawH - 8, rawY));

        page.drawImage(sigImg, {
          x: clampedX,
          y: clampedY,
          width: drawW,
          height: drawH,
        });

        setProgress(85);
        setStatus('Saving signed PDF...');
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
    uploadedPreview.clear();
    setSourceFile(null);
    setUploadedSig(null);
    setPageCount(0);
    clearPad();
  };

  const activeSigPreviewUrl =
    signMode === 'type' ? typedDataUrl : signMode === 'upload' ? uploadedPreview.url : '';

  return (
    <div className="space-y-5">
      {!sourceFile && !inspecting && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a PDF to draw, type, or stamp your signature locally"
          formatsLabel="PDF · Preserves vector text losslessly"
          maxSizeLabel="Max 50 MB in browser memory"
          onFileSelected={handleFileSelected}
        />
      )}

      {inspecting && !sourceFile && <ProcessingStatusBar status="Rendering PDF page 1..." progress={null} />}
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

          {/* Interactive Page Placement Stage */}
          {previewThumb.url && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                <span>Click anywhere on page {targetPage} to place signature</span>
                {pageCount > 1 && (
                  <div className="flex items-center gap-1.5">
                    <span>Page:</span>
                    <input
                      type="number"
                      min={1}
                      max={pageCount}
                      value={targetPage}
                      onChange={(e) => handlePageChange(parseInt(e.target.value, 10) || 1)}
                      className="w-16 h-8 px-2 text-xs font-mono bg-background border border-border rounded text-foreground"
                    />
                    <span>/ {pageCount}</span>
                  </div>
                )}
              </div>

              <div className="flex justify-center bg-secondary/40 rounded-md p-4">
                <div
                  ref={stageRef}
                  onPointerDown={handleStageClick}
                  className="relative inline-block max-w-[340px] border border-border rounded overflow-hidden bg-white shadow-sm cursor-crosshair select-none"
                >
                  <img src={previewThumb.url} alt={`PDF page ${targetPage} signature placement`} className="w-full h-auto block" />
                  <div
                    aria-hidden="true"
                    style={{
                      left: `${posXPct}%`,
                      top: `${posYPct}%`,
                      width: `${widthPct}%`,
                      transform: 'translate(-50%, -50%)',
                    }}
                    className="pointer-events-none absolute border-2 border-dashed border-primary bg-primary/10 rounded px-1 py-0.5 flex items-center justify-center min-h-[24px]"
                  >
                    {activeSigPreviewUrl ? (
                      <img src={activeSigPreviewUrl} alt="" className="w-full h-auto object-contain" />
                    ) : (
                      <span className="text-[10px] font-mono font-bold text-foreground">
                        {signMode === 'draw' && drawStrokeCount > 0 ? 'Drawn Signature' : 'Signature Box'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Signature Builder */}
          <div className="space-y-4 p-4 rounded-md bg-background border border-border">
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'draw', label: 'Draw', icon: PenTool },
                { id: 'type', label: 'Type', icon: Type },
                { id: 'upload', label: 'Upload Image', icon: ImagePlus },
              ] as const).map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={signMode === tab.id}
                    onClick={() => setSignMode(tab.id)}
                    className={`min-h-[42px] px-2.5 text-xs font-mono rounded border inline-flex items-center justify-center gap-1.5 transition-colors ${
                      signMode === tab.id
                        ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {signMode === 'draw' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">Ink:</span>
                    {INK_COLORS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        aria-label={c.label}
                        onClick={() => setInkHex(c.hex)}
                        style={{ backgroundColor: c.hex }}
                        className={`w-6 h-6 rounded-full border ${
                          inkHex === c.hex ? 'ring-2 ring-primary ring-offset-1 border-foreground' : 'border-foreground/30'
                        }`}
                      />
                    ))}
                    <label className="inline-flex items-center gap-1.5 ml-2 text-muted-foreground">
                      <span>Stroke</span>
                      <input
                        type="range"
                        min={2}
                        max={7}
                        value={strokePx}
                        onChange={(e) => setStrokePx(parseInt(e.target.value, 10))}
                        className="w-20 accent-lime-600 cursor-pointer"
                      />
                    </label>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={clearPad} className="min-h-[34px]">
                    <Eraser className="w-3.5 h-3.5 mr-1" />
                    Clear Pad
                  </Button>
                </div>

                <canvas
                  ref={padRef}
                  width={560}
                  height={180}
                  onPointerDown={handlePadDown}
                  onPointerMove={handlePadMove}
                  onPointerUp={handlePadUp}
                  onPointerCancel={handlePadUp}
                  className="w-full h-36 bg-white border border-dashed border-foreground/30 rounded-md touch-none cursor-crosshair"
                />
              </div>
            )}

            {signMode === 'type' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    maxLength={40}
                    value={typedName}
                    onChange={(e) => setTypedName(e.target.value)}
                    placeholder="Type full name or initials..."
                    className="w-full h-11 px-3 text-sm bg-card border border-border rounded-md"
                  />
                  <div className="grid grid-cols-3 gap-1 rounded border border-border bg-card p-1">
                    {([
                      { id: 'script', label: 'Script' },
                      { id: 'serif', label: 'Serif' },
                      { id: 'sans', label: 'Sans' },
                    ] as const).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        aria-pressed={typeStyle === st.id}
                        onClick={() => setTypeStyle(st.id)}
                        className={`min-h-[36px] text-xs font-mono rounded-sm transition-colors ${
                          typeStyle === st.id
                            ? 'bg-accent text-accent-foreground font-semibold'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
                {typedDataUrl && (
                  <div className="h-20 bg-white border border-border rounded flex items-center justify-center p-2">
                    <img src={typedDataUrl} alt="Typed signature preview" className="max-h-full w-auto" />
                  </div>
                )}
              </div>
            )}

            {signMode === 'upload' && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded border border-border bg-card">
                <span className="text-xs font-mono text-muted-foreground truncate">
                  {uploadedSig ? `Selected: ${uploadedSig.name}` : 'Choose a transparent PNG or JPG signature scan'}
                </span>
                <input
                  ref={uploadInputRef}
                  type="file"
                  accept="image/*,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleUploadSig(f);
                  }}
                />
                <Button type="button" size="sm" variant="outline" onClick={() => uploadInputRef.current?.click()} className="min-h-[38px]">
                  <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
                  {uploadedSig ? 'Change Signature' : 'Choose Image'}
                </Button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border/60">
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Width</span>
                  <span className="font-semibold">{widthPct}%</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={55}
                  value={widthPct}
                  onChange={(e) => setWidthPct(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Left → Right</span>
                  <span className="font-semibold">{posXPct}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={90}
                  value={posXPct}
                  onChange={(e) => setPosXPct(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Top → Bottom</span>
                  <span className="font-semibold">{posYPct}%</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={92}
                  value={posYPct}
                  onChange={(e) => setPosYPct(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
            </div>
          </div>

          <EstimatePanel
            items={[
              { label: 'Signed page', value: `Page ${targetPage} of ${pageCount}` },
              { label: 'Signature mode', value: signMode.toUpperCase() },
              { label: 'Width', value: `${widthPct}% of page` },
              { label: 'Output', value: 'Lossless PDF' },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing}
              onClick={handleApplySign}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <PenTool className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Signing PDF...' : 'Apply Signature & Export PDF'}
            </Button>
          </div>
        </div>
      )}

      {job.processing && (
        <ProcessingStatusBar status={job.statusText} progress={job.progress} onCancel={() => job.cancel()} />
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
              Download Signed PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default SignPdfTool;
