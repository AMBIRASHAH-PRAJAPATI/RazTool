import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Download,
  FilePlus2,
  PackageCheck,
  RotateCcw,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SliderField } from '@/components/ui/slider';
import { SegmentedControl } from '@/components/ui/segmented';
import { ColorPicker } from '@/components/ui/color-picker';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import {
  canvasToBlob,
  createOutputCanvas,
  downloadBlob,
  loadImageElement,
  stripExtension,
  validateImageFile,
} from '@/lib/imageUtils';
import { buildZipBlob } from '@/lib/zipBuilder';
import { useIsMobile } from '@/lib/useIsMobile';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useSnapshotHistory } from '@/lib/useSnapshotHistory';
import {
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
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const isMobile = useIsMobile();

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

  const hasFreshResult = Boolean(zipBlob && !isStale && icons.length > 0 && sourceFile);
  const modifiedCount =
    (bgMode !== 'transparent' ? 1 : 0) +
    (paddingPct !== 8 ? 1 : 0) +
    (radiusPct !== 18 ? 1 : 0) +
    (appName !== 'My App' ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <label htmlFor="app-icon-name" className="text-xs font-semibold text-foreground">
              App name
            </label>
            <HelpTooltip
              label="Where App Name is used"
              text="Saved inside the generated site.webmanifest file for Android and desktop shortcuts."
            />
          </div>
          <Input
            id="app-icon-name"
            type="text"
            maxLength={32}
            value={appName}
            onFocus={history.beginGesture}
            onBlur={history.endGesture}
            onChange={(e) => {
              history.commitGestureOnce();
              setAppName(e.target.value);
            }}
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            size="sm"
            variant={showSafeZone ? 'secondary' : 'outline'}
            aria-pressed={showSafeZone}
            onClick={() => setShowSafeZone((v) => !v)}
          >
            <CircleDashed className="size-3.5" />
            {showSafeZone ? 'Hide safe zone' : 'Show safe zone'}
          </Button>
          <HelpTooltip
            label="About maskable safe zone"
            text="The dashed circle marks the inner 80% kept visible when Android shells clip maskable icons."
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-border-subtle">
        <SliderField
          label="Padding"
          value={paddingPct}
          unit="%"
          min={0}
          max={24}
          onValueChange={(v) => {
            history.pushSnapshot();
            setPaddingPct(v);
          }}
        />
        {bgMode === 'solid' && (
          <SliderField
            label="Corner radius"
            value={radiusPct}
            unit="%"
            min={0}
            max={50}
            onValueChange={(v) => {
              history.pushSnapshot();
              setRadiusPct(v);
            }}
          />
        )}
      </div>

      {modifiedCount > 0 && (
        <div className="flex justify-end pt-2 border-t border-border-subtle">
          <Button type="button" variant="ghost" size="sm" onClick={handleResetSettings}>
            Reset defaults
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.svg"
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
            accept="image/*,.png,.jpg,.jpeg,.webp,.svg"
            title="Drop a logo to build Favicon + PWA icons"
            formatsHint="PNG, SVG, JPG, WebP · 16px–512px + ICO + manifest"
            limitHint="Recommended: 512×512 px or SVG"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      )}

      {sourceFile && previewUrl.url && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={generating || undefined}
            aria-hidden={generating || undefined}
            className="divide-y divide-border-subtle"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {dims.w}×{dims.h} · 8 PNG + ICO
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace logo">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace logo"
                      disabled={generating}
                      onClick={() => replaceInputRef.current?.click()}
                    >
                      <FilePlus2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Undo">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Undo"
                      disabled={!history.canUndo || generating}
                      onClick={history.undo}
                    >
                      <Undo2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Start over">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Start over"
                      disabled={generating}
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
                  controlsId="app-icon-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult && zipBlob ? (
                  <Button
                    type="button"
                    onClick={() => {
                      downloadBlob(zipBlob, `${stripExtension(sourceFile.name)}_icons.zip`);
                      toast.success('ZIP download started');
                    }}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download ZIP
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={generating}
                    disabled={generating}
                    onClick={handleGenerate}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!generating && <Sparkles className="size-4" />}
                    Build icon pack
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="app-icon-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize icon pack"
                description="Set app name, safe zone guide, padding, and radius."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {Math.min(dims.w, dims.h) > 0 &&
                Math.min(dims.w, dims.h) < 256 &&
                sourceFile.type !== 'image/svg+xml' &&
                !sourceFile.name.toLowerCase().endsWith('.svg') && (
                  <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                    <span>Source is under 256 px, so 512 px icons may look soft. Use a higher-resolution PNG or SVG.</span>
                  </p>
                )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <SegmentedControl
                  value={bgMode}
                  onValueChange={(next) => {
                    if (bgMode !== next) {
                      history.pushSnapshot();
                      setBgMode(next);
                    }
                  }}
                  ariaLabel="Icon background mode"
                  size="sm"
                  options={[
                    { value: 'transparent', label: 'Transparent' },
                    { value: 'solid', label: 'Solid color' },
                  ]}
                />

                {bgMode === 'solid' && (
                  <ColorPicker
                    value={bgHex}
                    ariaLabel="Icon background color"
                    onValueChange={(hex) => {
                      history.pushSnapshot();
                      setBgHex(hex);
                    }}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-6 p-5 rounded-lg bg-surface-sunken">
                <div className="flex flex-col items-center gap-1.5">
                  <div
                    style={{
                      width: '96px',
                      height: '96px',
                      backgroundColor: bgMode === 'solid' ? bgHex : '#ffffff',
                      padding: `${Math.max(2, Math.round((96 * Math.max(12, paddingPct)) / 100))}px`,
                    }}
                    className="relative border border-border-subtle flex items-center justify-center overflow-hidden shadow-xs"
                  >
                    <img src={previewUrl.url} alt="" className="w-full h-full object-contain" />
                    {showSafeZone && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-[10%] rounded-full border-2 border-dashed border-primary/85"
                      />
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-muted-foreground">Maskable</span>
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
                      className="border border-border-subtle flex items-center justify-center overflow-hidden shadow-xs"
                    >
                      <img src={previewUrl.url} alt="" className="w-full h-full object-contain" />
                    </div>
                    <span className="text-[11px] font-mono text-muted-foreground tabular-nums">{sz}px</span>
                  </div>
                ))}
              </div>

              {isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Settings changed. Build again to update the ZIP bundle.
                </p>
              )}
              {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
            </div>
          </div>

          {hasFreshResult && zipBlob && (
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
                    <p className="text-sm font-semibold text-foreground">Icon pack ready</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                      8 PNGs + favicon.ico + site.webmanifest · {formatBytes(zipBlob.size)}
                    </p>
                  </div>
                </div>
                <ActionTooltip label="Download ZIP">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download icon pack ZIP"
                    onClick={() => {
                      downloadBlob(zipBlob, `${stripExtension(sourceFile.name)}_icons.zip`);
                      toast.success('ZIP download started');
                    }}
                    className="shrink-0"
                  >
                    <PackageCheck className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>

              <ul className="divide-y divide-border-subtle border-y border-border-subtle">
                {icons.map((icon) => (
                  <li key={icon.filename} className="py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src={icon.url} alt="" className="size-8 rounded border border-border-subtle object-contain bg-surface-sunken shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-mono font-semibold text-foreground truncate">{icon.filename}</p>
                        <p className="text-[11px] font-mono text-muted-foreground">{icon.label}</p>
                      </div>
                    </div>
                    <ActionTooltip label={`Download ${icon.filename}`}>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Download ${icon.filename}`}
                        onClick={() => downloadBlob(icon.blob, icon.filename)}
                        className="size-9 shrink-0"
                      >
                        <Download className="size-4" />
                      </Button>
                    </ActionTooltip>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <ProcessingStageOverlay
            open={generating}
            title="Building icon pack…"
            progress={null}
            stage="process"
            detail="Rendering 8 PNG sizes, favicon.ico, and manifest"
          />
        </div>
      )}
    </div>
  );
};

export default AppIconGeneratorTool;
