import { useEffect, useState } from 'react';
import { AlertTriangle, CircleDashed, Download, PackageCheck, RotateCcw, Sparkles, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import {
  canvasToBlob,
  createOutputCanvas,
  downloadBlob,
  loadImageElement,
  stripExtension,
  validateImageFile,
} from '@/lib/imageUtils';
import { buildZipBlob } from '@/lib/zipBuilder';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useSnapshotHistory } from '@/lib/useSnapshotHistory';
import {
  ImageFileHeader,
  MediaDropzone,
  StaleResultNotice,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

interface IconSettingsSnapshot {
  bgMode: 'transparent' | 'solid';
  bgHex: string;
  paddingPct: number;
  radiusPct: number;
  appName: string;
}

interface IconTarget {
  filename: string;
  size: number;
  label: string;
  forceSquare?: boolean;
}

const ICON_TARGETS: IconTarget[] = [
  { filename: 'favicon-16x16.png', size: 16, label: 'Browser Tab 16px' },
  { filename: 'favicon-32x32.png', size: 32, label: 'Favicon 32px' },
  { filename: 'favicon-48x48.png', size: 48, label: 'Google Search 48px' },
  { filename: 'favicon-96x96.png', size: 96, label: 'High-DPI 96px' },
  { filename: 'apple-touch-icon.png', size: 180, label: 'Apple Touch 180px' },
  { filename: 'icon-192.png', size: 192, label: 'PWA 192px' },
  { filename: 'icon-512.png', size: 512, label: 'PWA 512px' },
  { filename: 'icon-maskable-512.png', size: 512, label: 'Maskable 512px', forceSquare: true },
];

/** Builds a multi-size PNG-in-ICO file (16/32/48px) with zero external dependencies. */
function buildIcoBlob(entries: { size: number; png: Uint8Array }[]): Blob {
  const headerSize = 6 + entries.length * 16;
  const totalSize = headerSize + entries.reduce((sum, e) => sum + e.png.byteLength, 0);
  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  view.setUint16(0, 0, true); // Reserved
  view.setUint16(2, 1, true); // Type: 1 = icon
  view.setUint16(4, entries.length, true);

  let offset = headerSize;
  entries.forEach((entry, idx) => {
    const dir = 6 + idx * 16;
    const dim = entry.size >= 256 ? 0 : entry.size;
    view.setUint8(dir, dim);
    view.setUint8(dir + 1, dim);
    view.setUint8(dir + 2, 0); // Color palette
    view.setUint8(dir + 3, 0); // Reserved
    view.setUint16(dir + 4, 1, true); // Color planes
    view.setUint16(dir + 6, 32, true); // Bits per pixel
    view.setUint32(dir + 8, entry.png.byteLength, true);
    view.setUint32(dir + 12, offset, true);
    bytes.set(entry.png, offset);
    offset += entry.png.byteLength;
  });

  return new Blob([buffer], { type: 'image/x-icon' });
}

interface GeneratedIcon {
  filename: string;
  size: number;
  label: string;
  blob: Blob;
  url: string;
}

function drawRoundedClip(ctx: CanvasRenderingContext2D, size: number, radiusPx: number) {
  ctx.beginPath();
  ctx.moveTo(radiusPx, 0);
  ctx.lineTo(size - radiusPx, 0);
  ctx.quadraticCurveTo(size, 0, size, radiusPx);
  ctx.lineTo(size, size - radiusPx);
  ctx.quadraticCurveTo(size, size, size - radiusPx, size);
  ctx.lineTo(radiusPx, size);
  ctx.quadraticCurveTo(0, size, 0, size - radiusPx);
  ctx.lineTo(0, radiusPx);
  ctx.quadraticCurveTo(0, 0, radiusPx, 0);
  ctx.closePath();
}

const AppIconGeneratorTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const previewUrl = useObjectUrl();

  const [bgMode, setBgMode] = useState<'transparent' | 'solid'>('transparent');
  const [bgHex, setBgHex] = useState('#141413');
  const [paddingPct, setPaddingPct] = useState(8);
  const [radiusPct, setRadiusPct] = useState(18);
  const [appName, setAppName] = useState('My App');
  const [showSafeZone, setShowSafeZone] = useState(true);

  const history = useSnapshotHistory<IconSettingsSnapshot>(
    () => ({ bgMode, bgHex, paddingPct, radiusPct, appName }),
    (snap) => {
      setBgMode(snap.bgMode);
      setBgHex(snap.bgHex);
      setPaddingPct(snap.paddingPct);
      setRadiusPct(snap.radiusPct);
      setAppName(snap.appName);
    }
  );

  const [icons, setIcons] = useState<GeneratedIcon[]>([]);
  const [zipBlob, setZipBlob] = useState<Blob | null>(null);
  const [completedKey, setCompletedKey] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');

  const revokeGenerated = (list: GeneratedIcon[]) => {
    list.forEach((it) => URL.revokeObjectURL(it.url));
  };

  useEffect(() => {
    return () => {
      revokeGenerated(icons);
    };
  }, [icons]);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${bgMode}:${bgHex}:${paddingPct}:${radiusPct}:${appName}`
    : '';
  const isStale = Boolean(zipBlob && completedKey && settingsKey !== completedKey);

  const handleFileSelected = async (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      setError(`"${file.name}": ${err}`);
      return;
    }
    try {
      const { img, url } = await loadImageElement(file);
      revokeGenerated(icons);
      history.clearHistory();
      setIcons([]);
      setZipBlob(null);
      setCompletedKey('');
      setError('');
      setSourceFile(file);
      setDims({ w: img.naturalWidth, h: img.naturalHeight });
      previewUrl.setUrl(url);
    } catch {
      setError(`Could not decode "${file.name}". Try PNG, SVG, JPG, or WebP.`);
    }
  };

  const handleGenerate = async () => {
    if (!sourceFile) return;
    setGenerating(true);
    setError('');
    revokeGenerated(icons);
    setIcons([]);
    setZipBlob(null);

    try {
      const { img, url } = await loadImageElement(sourceFile);
      const nextIcons: GeneratedIcon[] = [];

      try {
        for (const target of ICON_TARGETS) {
          const s = target.size;
          const { canvas, ctx } = createOutputCanvas(s, s, false);
          const pad = Math.round((s * (target.forceSquare ? Math.max(12, paddingPct) : paddingPct)) / 100);
          const r = target.forceSquare ? 0 : Math.round((s * radiusPct) / 100);

          if (r > 0 && bgMode === 'solid') {
            ctx.save();
            drawRoundedClip(ctx, s, r);
            ctx.clip();
          }

          if (bgMode === 'solid' || target.forceSquare) {
            ctx.fillStyle = bgMode === 'solid' ? bgHex : '#ffffff';
            ctx.fillRect(0, 0, s, s);
          }

          const inner = Math.max(4, s - pad * 2);
          const scale = Math.min(inner / Math.max(1, img.naturalWidth), inner / Math.max(1, img.naturalHeight));
          const dw = img.naturalWidth * scale;
          const dh = img.naturalHeight * scale;
          const dx = (s - dw) / 2;
          const dy = (s - dh) / 2;

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, dx, dy, dw, dh);

          if (r > 0 && bgMode === 'solid') {
            ctx.restore();
          }

          const blob = await canvasToBlob(canvas, 'image/png');
          nextIcons.push({
            filename: target.filename,
            size: s,
            label: target.label,
            blob,
            url: URL.createObjectURL(blob),
          });
        }
      } finally {
        URL.revokeObjectURL(url);
      }

      const icoSizes = new Set([16, 32, 48]);
      const icoInputs: { size: number; png: Uint8Array }[] = [];
      for (const item of nextIcons) {
        if (icoSizes.has(item.size)) {
          icoInputs.push({ size: item.size, png: new Uint8Array(await item.blob.arrayBuffer()) });
        }
      }
      const icoBlob = buildIcoBlob(icoInputs);
      nextIcons.push({
        filename: 'favicon.ico',
        size: 48,
        label: 'Multi-size ICO (16–48px)',
        blob: icoBlob,
        url: URL.createObjectURL(icoBlob),
      });

      const manifestJson = JSON.stringify(
        {
          name: appName.trim() || stripExtension(sourceFile.name),
          short_name: (appName.trim() || stripExtension(sourceFile.name)).slice(0, 14),
          icons: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        null,
        2
      );

      const zipEntries = [
        ...nextIcons.map((item) => ({ name: item.filename, blob: item.blob })),
        {
          name: 'site.webmanifest',
          blob: new Blob([manifestJson], { type: 'application/manifest+json' }),
        },
      ];

      setIcons(nextIcons);
      setZipBlob(await buildZipBlob(zipEntries));
      setCompletedKey(settingsKey);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Icon pack generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleResetSettings = () => {
    history.pushSnapshot();
    setBgMode('transparent');
    setBgHex('#141413');
    setPaddingPct(8);
    setRadiusPct(18);
    setAppName('My App');
  };

  const handleReset = () => {
    revokeGenerated(icons);
    history.clearHistory();
    setIcons([]);
    setZipBlob(null);
    setCompletedKey('');
    previewUrl.clear();
    setSourceFile(null);
    setDims({ w: 0, h: 0 });
    setError('');
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.svg"
          title="Drop a logo or square graphic to build a full Favicon + PWA icon ZIP"
          formatsLabel="PNG, SVG, JPG, WebP · Exports 16px–512px PNGs, favicon.ico & webmanifest"
          maxSizeLabel="Recommended source: 512×512 px or SVG"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && previewUrl.url && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}`}
            onReset={handleReset}
            accept="image/*,.png,.jpg,.jpeg,.webp,.svg"
            onFileSelected={handleFileSelected}
          />

          {Math.min(dims.w, dims.h) > 0 &&
            Math.min(dims.w, dims.h) < 256 &&
            sourceFile.type !== 'image/svg+xml' &&
            !sourceFile.name.toLowerCase().endsWith('.svg') && (
            <p
              role="status"
              aria-live="polite"
              className="flex items-start gap-2 text-xs font-medium text-amber-700 dark:text-amber-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Your source image is smaller than 256 px, so large 512 px icons may look soft. Use a higher-resolution PNG or SVG for sharper results.
              </span>
            </p>
          )}

          {/* Live Adaptive + Maskable Preview */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
              <div className="flex items-center gap-2">
                <ActionTooltip label="Undo">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Undo"
                    disabled={!history.canUndo || generating}
                    onClick={history.undo}
                    className="min-h-[44px] min-w-[44px]"
                  >
                    <Undo2 className="w-4 h-4" />
                  </Button>
                </ActionTooltip>
                <ActionTooltip label="Reset settings">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Reset settings"
                    disabled={generating}
                    onClick={handleResetSettings}
                    className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <div className="flex items-center gap-2 ml-auto">
                <Button
                  type="button"
                  size="sm"
                  variant={showSafeZone ? 'secondary' : 'outline'}
                  aria-pressed={showSafeZone}
                  onClick={() => setShowSafeZone((v) => !v)}
                  className="min-h-[44px] text-xs font-mono"
                >
                  <CircleDashed className="w-3.5 h-3.5 mr-1.5" />
                  Safe zone
                </Button>
                <HelpTooltip
                  label="About maskable safe zone"
                  text="The dashed circle marks the inner 80% safe area kept visible when Android and launcher shells clip your maskable icon into circles or squircles."
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-6 p-5 rounded-md bg-secondary/40">
              <div className="flex flex-col items-center gap-1.5">
                <div
                  style={{
                    width: '96px',
                    height: '96px',
                    backgroundColor: bgMode === 'solid' ? bgHex : '#ffffff',
                    padding: `${Math.max(2, Math.round((96 * Math.max(12, paddingPct)) / 100))}px`,
                  }}
                  className="relative border border-border/70 flex items-center justify-center overflow-hidden shadow-xs"
                >
                  <img src={previewUrl.url} alt="" className="w-full h-full object-contain" />
                  {showSafeZone && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-[10%] rounded-full border-2 border-dashed border-primary/85"
                    />
                  )}
                </div>
                <span className="text-[10px] font-mono text-muted-foreground">Maskable</span>
              </div>

              {[96, 48, 32].map((sz) => (
                <div key={sz} className="flex flex-col items-center gap-1.5">
                  <div
                    style={{
                      width: `${sz}px`,
                      height: `${sz}px`,
                      borderRadius: bgMode === 'solid' ? `${Math.round((sz * radiusPct) / 100)}px` : '8px',
                      backgroundColor: bgMode === 'solid' ? bgHex : 'transparent',
                      padding: `${Math.max(2, Math.round((sz * paddingPct) / 100))}px`,
                    }}
                    className="border border-border/70 flex items-center justify-center overflow-hidden shadow-xs"
                  >
                    <img src={previewUrl.url} alt="" className="w-full h-full object-contain" />
                  </div>
                  <span className="text-[10px] font-mono text-muted-foreground">{sz}px</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4 pt-3 border-t border-border">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <span className="text-xs font-mono text-muted-foreground block">Background</span>
                <div className="grid grid-cols-2 gap-1 rounded border border-border bg-background p-1">
                  {([
                    { id: 'transparent', label: 'Transparent' },
                    { id: 'solid', label: 'Solid Color' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={bgMode === opt.id}
                      onClick={() => {
                        if (bgMode !== opt.id) {
                          history.pushSnapshot();
                          setBgMode(opt.id);
                        }
                      }}
                      className={`min-h-[44px] text-xs font-mono rounded-sm transition-colors ${
                        bgMode === opt.id
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <label className="text-xs font-mono text-muted-foreground">App Name</label>
                  <HelpTooltip
                    label="Where App Name is used"
                    text="Saved inside the generated site.webmanifest file for Android and desktop shortcuts."
                  />
                </div>
                <input
                  type="text"
                  maxLength={32}
                  value={appName}
                  onFocus={history.beginGesture}
                  onBlur={history.endGesture}
                  onChange={(e) => {
                    history.commitGestureOnce();
                    setAppName(e.target.value);
                  }}
                  className="w-full h-11 px-3 text-sm bg-background border border-border rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              {bgMode === 'solid' && (
                <div className="flex items-center gap-2 text-xs font-mono">
                  <input
                    type="color"
                    aria-label="Icon background color"
                    value={bgHex}
                    onClick={history.beginGesture}
                    onBlur={history.endGesture}
                    onChange={(e) => {
                      history.commitGestureOnce();
                      setBgHex(e.target.value);
                    }}
                    className="h-11 w-11 p-0.5 bg-background border border-border rounded cursor-pointer"
                  />
                  <span>Bg {bgHex.toUpperCase()}</span>
                </div>
              )}

              <div className="space-y-1">
                <div className="flex justify-between items-center text-xs font-mono">
                  <span className="text-muted-foreground inline-flex items-center gap-1">
                    <span>Padding</span>
                    <HelpTooltip
                      label="About icon padding"
                      text="Adds breathing room around your logo inside each icon box so rounded Android maskable icons do not trim the edges."
                    />
                  </span>
                  <span className="font-semibold">{paddingPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={24}
                  value={paddingPct}
                  onPointerDown={history.beginGesture}
                  onPointerUp={history.endGesture}
                  onPointerCancel={history.endGesture}
                  onBlur={history.endGesture}
                  onKeyDown={history.beginGesture}
                  onChange={(e) => {
                    history.commitGestureOnce();
                    setPaddingPct(parseInt(e.target.value, 10));
                  }}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>

              {bgMode === 'solid' && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Corner radius</span>
                    <span className="font-semibold">{radiusPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={50}
                    value={radiusPct}
                    onPointerDown={history.beginGesture}
                    onPointerUp={history.endGesture}
                    onPointerCancel={history.endGesture}
                    onBlur={history.endGesture}
                    onKeyDown={history.beginGesture}
                    onChange={(e) => {
                      history.commitGestureOnce();
                      setRadiusPct(parseInt(e.target.value, 10));
                    }}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="border-y border-border py-2.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div>
              <span className="text-[11px] text-muted-foreground block">PNG sizes</span>
              <span className="font-semibold text-foreground">16, 32, 48, 96, 180, 192, 512px</span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Extras</span>
              <span className="font-semibold text-foreground">favicon.ico + Maskable + manifest</span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Background</span>
              <span className="font-semibold text-foreground">
                {bgMode === 'solid' ? bgHex.toUpperCase() : 'Transparent'}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Export</span>
              <span className="font-semibold text-foreground">ZIP Bundle</span>
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={generating}
              onClick={handleGenerate}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Sparkles className="w-4 h-4 mr-1.5" />
              {generating ? 'Building Icon Pack...' : 'Generate Icon Pack (ZIP)'}
            </Button>
          </div>
        </div>
      )}

      {isStale && <StaleResultNotice message="Settings changed. Generate again to update the icon pack." />}

      {zipBlob && !isStale && icons.length > 0 && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
            <span className="text-sm font-semibold text-foreground">
              Ready: 8 PNG Icons + favicon.ico + site.webmanifest
            </span>
            <Button
              type="button"
              onClick={() => downloadBlob(zipBlob, `${stripExtension(sourceFile.name)}_icons.zip`)}
              className="min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <PackageCheck className="w-4 h-4 mr-1.5" />
              Download All ZIP ({formatBytes(zipBlob.size)})
            </Button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {icons.map((icon) => (
              <div key={icon.filename} className="border border-border rounded-md p-3 bg-background flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img src={icon.url} alt="" className="w-9 h-9 rounded border border-border object-contain bg-card shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-mono font-semibold truncate">{icon.filename}</div>
                    <div className="text-[10px] font-mono text-muted-foreground">{icon.label}</div>
                  </div>
                </div>
                <ActionTooltip label={`Download ${icon.filename}`}>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Download ${icon.filename}`}
                    onClick={() => downloadBlob(icon.blob, icon.filename)}
                    className="shrink-0 w-11 h-11 min-w-[44px] min-h-[44px] p-0"
                  >
                    <Download className="w-4 h-4" />
                  </Button>
                </ActionTooltip>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default AppIconGeneratorTool;
