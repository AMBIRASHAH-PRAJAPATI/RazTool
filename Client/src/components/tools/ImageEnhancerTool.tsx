import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Download, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  createOutputCanvas,
  downloadBlob,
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

type EnhancePreset = 'original' | 'auto' | 'sharp' | 'vivid' | 'lowlight' | 'custom';

interface EnhanceSettings {
  sharpen: number;
  autoContrast: number;
  exposure: number;
  vibrance: number;
  denoise: number;
  upscale: 1 | 1.5 | 2;
}

const DEFAULT_SETTINGS: EnhanceSettings = {
  sharpen: 45,
  autoContrast: 0,
  exposure: 0,
  vibrance: 0,
  denoise: 0,
  upscale: 1,
};

const PRESETS: {
  id: Exclude<EnhancePreset, 'custom'>;
  label: string;
  hint: string;
  values: Omit<EnhanceSettings, 'upscale'>;
}[] = [
  {
    id: 'original',
    label: 'Original Color',
    hint: 'Sharpen only, true colors',
    values: { sharpen: 45, autoContrast: 0, exposure: 0, vibrance: 0, denoise: 0 },
  },
  {
    id: 'auto',
    label: 'Auto Enhance',
    hint: 'Gentle tone & clarity',
    values: { sharpen: 35, autoContrast: 25, exposure: 2, vibrance: 10, denoise: 0 },
  },
  {
    id: 'sharp',
    label: 'Crisp & Sharp',
    hint: 'Stronger edge detail',
    values: { sharpen: 80, autoContrast: 0, exposure: 0, vibrance: 0, denoise: 0 },
  },
  {
    id: 'vivid',
    label: 'Bright & Vivid',
    hint: 'Lift light & color',
    values: { sharpen: 25, autoContrast: 35, exposure: 10, vibrance: 36, denoise: 0 },
  },
  {
    id: 'lowlight',
    label: 'Low-Light Clean',
    hint: 'Reduce grain & lift',
    values: { sharpen: 25, autoContrast: 45, exposure: 15, vibrance: 8, denoise: 55 },
  },
];

const MAX_EXPORT_SIDE = 6000;
const MAX_PREVIEW_SIDE = 1920;

const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

function sinc(x: number): number {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

function lanczosKernel(x: number, a = 3): number {
  const ax = Math.abs(x);
  if (ax >= a) return 0;
  return sinc(x) * sinc(x / a);
}

/**
 * Separable 2-pass Lanczos-3 resampling for crisp text/edges when upscaling
 * without altering original colors or introducing bilinear blur.
 */
function resizeLanczos3(src: ImageData, dstW: number, dstH: number): ImageData {
  const srcW = src.width;
  const srcH = src.height;
  const srcData = src.data;
  const a = 3;

  const buildWeights = (srcLen: number, dstLen: number) => {
    const scale = srcLen / dstLen;
    const filterScale = Math.max(1, scale);
    const radius = a * filterScale;
    const table: { start: number; weights: Float32Array }[] = new Array(dstLen);

    for (let i = 0; i < dstLen; i++) {
      const center = (i + 0.5) * scale - 0.5;
      const start = Math.max(0, Math.floor(center - radius));
      const end = Math.min(srcLen - 1, Math.ceil(center + radius));
      const count = end - start + 1;
      const weights = new Float32Array(count);
      let sum = 0;
      for (let j = 0; j < count; j++) {
        const w = lanczosKernel((start + j - center) / filterScale, a);
        weights[j] = w;
        sum += w;
      }
      if (sum !== 0) {
        for (let j = 0; j < count; j++) weights[j] /= sum;
      }
      table[i] = { start, weights };
    }
    return table;
  };

  // Pass 1: Horizontal (srcW x srcH -> dstW x srcH)
  const hWeights = buildWeights(srcW, dstW);
  const temp = new Float32Array(dstW * srcH * 4);
  for (let y = 0; y < srcH; y++) {
    const rowOff = y * srcW * 4;
    const outRowOff = y * dstW * 4;
    for (let x = 0; x < dstW; x++) {
      const { start, weights } = hWeights[x];
      let r = 0;
      let g = 0;
      let b = 0;
      let al = 0;
      for (let j = 0; j < weights.length; j++) {
        const w = weights[j];
        const idx = rowOff + (start + j) * 4;
        r += srcData[idx] * w;
        g += srcData[idx + 1] * w;
        b += srcData[idx + 2] * w;
        al += srcData[idx + 3] * w;
      }
      const oIdx = outRowOff + x * 4;
      temp[oIdx] = r;
      temp[oIdx + 1] = g;
      temp[oIdx + 2] = b;
      temp[oIdx + 3] = al;
    }
  }

  // Pass 2: Vertical (dstW x srcH -> dstW x dstH)
  const vWeights = buildWeights(srcH, dstH);
  const dst = new ImageData(dstW, dstH);
  const dstData = dst.data;
  for (let y = 0; y < dstH; y++) {
    const { start, weights } = vWeights[y];
    const outRowOff = y * dstW * 4;
    for (let x = 0; x < dstW; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let al = 0;
      for (let j = 0; j < weights.length; j++) {
        const w = weights[j];
        const idx = ((start + j) * dstW + x) * 4;
        r += temp[idx] * w;
        g += temp[idx + 1] * w;
        b += temp[idx + 2] * w;
        al += temp[idx + 3] * w;
      }
      const oIdx = outRowOff + x * 4;
      dstData[oIdx] = clampByte(r);
      dstData[oIdx + 1] = clampByte(g);
      dstData[oIdx + 2] = clampByte(b);
      dstData[oIdx + 3] = clampByte(al);
    }
  }

  return dst;
}

function applyDenoise(data: Uint8ClampedArray, w: number, h: number, strength: number) {
  if (strength <= 0) return;
  const copy = new Uint8ClampedArray(data);
  const blend = (strength / 100) * 0.65;
  const threshold = 24 + (strength / 100) * 44;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * 4;
      const r0 = copy[idx];
      const g0 = copy[idx + 1];
      const b0 = copy[idx + 2];
      const lum0 = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;

      let sr = r0;
      let sg = g0;
      let sb = b0;
      let sw = 1;

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nIdx = ((y + dy) * w + (x + dx)) * 4;
          const nr = copy[nIdx];
          const ng = copy[nIdx + 1];
          const nb = copy[nIdx + 2];
          const nLum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
          const diff = Math.abs(nLum - lum0);
          if (diff < threshold) {
            const weight = 1 - diff / threshold;
            sr += nr * weight;
            sg += ng * weight;
            sb += nb * weight;
            sw += weight;
          }
        }
      }

      data[idx] = clampByte(r0 + (sr / sw - r0) * blend);
      data[idx + 1] = clampByte(g0 + (sg / sw - g0) * blend);
      data[idx + 2] = clampByte(b0 + (sb / sw - b0) * blend);
    }
  }
}

function applyToneAndColor(
  data: Uint8ClampedArray,
  autoContrast: number,
  exposure: number,
  vibrance: number
) {
  if (autoContrast === 0 && exposure === 0 && vibrance === 0) return;

  let low = 0;
  let high = 255;
  const contrastMix = autoContrast / 100;

  if (contrastMix > 0) {
    const hist = new Uint32Array(256);
    const totalPixels = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      const lum = Math.min(255, Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]));
      hist[lum]++;
    }
    const lowCut = Math.floor(totalPixels * 0.01);
    const highCut = Math.floor(totalPixels * 0.99);
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= lowCut) {
        low = i;
        break;
      }
    }
    acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= highCut) {
        high = i;
        break;
      }
    }
  }

  const range = high - low;
  const canStretch = contrastMix > 0 && range > 12;
  const expMult = 1 + exposure / 100;
  const vibFactor = vibrance / 100;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (canStretch) {
      r += (((r - low) * 255) / range - r) * contrastMix;
      g += (((g - low) * 255) / range - g) * contrastMix;
      b += (((b - low) * 255) / range - b) * contrastMix;
    }

    if (exposure !== 0) {
      r *= expMult;
      g *= expMult;
      b *= expMult;
    }

    if (vibrance !== 0) {
      const maxC = Math.max(r, g, b);
      const avg = (r + g + b) / 3;
      const sat = maxC > 0 ? (maxC - Math.min(r, g, b)) / 255 : 0;
      const boost = vibFactor * (1 - sat * 0.65);
      r += (r - avg) * boost;
      g += (g - avg) * boost;
      b += (b - avg) * boost;
    }

    data[i] = clampByte(r);
    data[i + 1] = clampByte(g);
    data[i + 2] = clampByte(b);
  }
}

/**
 * Luminance-preserving unsharp mask so edges get crisper
 * without shifting original hues or adding color fringing.
 */
function applyLuminanceSharpen(data: Uint8ClampedArray, w: number, h: number, sharpen: number) {
  if (sharpen <= 0) return;
  const len = w * h;
  const lum = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const idx = i * 4;
    lum[i] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
  }

  const amount = (sharpen / 100) * 1.4;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const center = lum[p];
      const blur =
        (center * 4 + lum[p - w] + lum[p + w] + lum[p - 1] + lum[p + 1]) / 8;
      const delta = (center - blur) * amount;
      if (Math.abs(delta) < 0.35) continue;
      const idx = p * 4;
      data[idx] = clampByte(data[idx] + delta);
      data[idx + 1] = clampByte(data[idx + 1] + delta);
      data[idx + 2] = clampByte(data[idx + 2] + delta);
    }
  }
}

function computeTargetDimensions(w: number, h: number, upscale: 1 | 1.5 | 2) {
  const rawW = Math.max(1, Math.round(w * upscale));
  const rawH = Math.max(1, Math.round(h * upscale));
  const longest = Math.max(rawW, rawH);
  if (longest > MAX_EXPORT_SIDE) {
    const capScale = MAX_EXPORT_SIDE / longest;
    return {
      width: Math.max(1, Math.round(rawW * capScale)),
      height: Math.max(1, Math.round(rawH * capScale)),
      capped: true,
    };
  }
  return { width: rawW, height: rawH, capped: false };
}

function renderEnhancedImage(
  img: HTMLImageElement,
  settings: EnhanceSettings,
  outW: number,
  outH: number,
  fillWhite: boolean
): HTMLCanvasElement {
  const { canvas, ctx } = createOutputCanvas(outW, outH, fillWhite);
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;
  const isUpscaling = outW > srcW || outH > srcH;

  let imageData: ImageData;
  if (isUpscaling && srcW * srcH <= 4_500_000) {
    // High-quality separable Lanczos-3 upscale for crisp edges & text
    const srcCanvas = createOutputCanvas(srcW, srcH, fillWhite);
    srcCanvas.ctx.drawImage(img, 0, 0, srcW, srcH);
    const srcData = srcCanvas.ctx.getImageData(0, 0, srcW, srcH);
    imageData = resizeLanczos3(srcData, outW, outH);
    if (fillWhite) {
      // Ensure fully opaque white background on JPG exports
      const d = imageData.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 255) {
          const a = d[i + 3] / 255;
          d[i] = clampByte(d[i] * a + 255 * (1 - a));
          d[i + 1] = clampByte(d[i + 1] * a + 255 * (1 - a));
          d[i + 2] = clampByte(d[i + 2] * a + 255 * (1 - a));
          d[i + 3] = 255;
        }
      }
    }
    ctx.putImageData(imageData, 0, 0);
  } else {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, outW, outH);
    imageData = ctx.getImageData(0, 0, outW, outH);
  }

  const hasPixelOps =
    settings.denoise > 0 ||
    settings.autoContrast > 0 ||
    settings.exposure !== 0 ||
    settings.vibrance !== 0 ||
    settings.sharpen > 0;

  if (hasPixelOps) {
    const data = imageData.data;
    applyDenoise(data, outW, outH, settings.denoise);
    applyToneAndColor(data, settings.autoContrast, settings.exposure, settings.vibrance);
    applyLuminanceSharpen(data, outW, outH, settings.sharpen);
    ctx.putImageData(imageData, 0, 0);
  }

  return canvas;
}

const ImageEnhancerTool = () => {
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

  const [preset, setPreset] = useState<EnhancePreset>('original');
  const [settings, setSettings] = useState<EnhanceSettings>(DEFAULT_SETTINGS);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [quality, setQuality] = useState(0.92);
  const [comparePct, setComparePct] = useState(50);
  const [isComparing, setIsComparing] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const compareStageRef = useRef<HTMLDivElement | null>(null);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${settings.sharpen}:${settings.autoContrast}:${settings.exposure}:${settings.vibrance}:${settings.denoise}:${settings.upscale}:${outputMime}:${outputMime === 'image/png' ? 'lossless' : quality.toFixed(2)}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !previewUrl) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      // Keep preview at full native sharpness (capped at MAX_PREVIEW_SIDE for huge photos)
      const scale = Math.min(1, MAX_PREVIEW_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const pw = Math.max(1, Math.round(img.naturalWidth * scale));
      const ph = Math.max(1, Math.round(img.naturalHeight * scale));
      const enhanced = renderEnhancedImage(img, settings, pw, ph, outputMime === 'image/jpeg');
      canvas.width = pw;
      canvas.height = ph;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(enhanced, 0, 0);
    };
    img.src = previewUrl;
    return () => {
      cancelled = true;
    };
  }, [previewUrl, settings, outputMime]);

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded }) => {
      setOutputMime(loaded.type === 'image/jpeg' ? 'image/jpeg' : loaded.type === 'image/webp' ? 'image/webp' : 'image/png');
      setComparePct(50);
    });

  const handlePreset = (next: Exclude<EnhancePreset, 'custom'>) => {
    const found = PRESETS.find((p) => p.id === next);
    if (!found) return;
    setPreset(next);
    setSettings((prev) => ({ ...prev, ...found.values }));
  };

  const updateSlider = <K extends keyof Omit<EnhanceSettings, 'upscale'>>(key: K, value: number) => {
    setPreset('custom');
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const handleResetSettings = () => {
    setPreset('original');
    setSettings(DEFAULT_SETTINGS);
    setQuality(0.92);
    setComparePct(50);
  };

  const handleReset = () => reset(handleResetSettings);

  const handleEnhance = () =>
    exportImage(
      outputMime,
      quality,
      (img) => {
        const target = computeTargetDimensions(img.naturalWidth, img.naturalHeight, settings.upscale);
        return renderEnhancedImage(img, settings, target.width, target.height, outputMime === 'image/jpeg');
      },
      'Enhancement failed.',
      settingsKey
    );

  const updateCompareFromPointer = (clientX: number) => {
    const stage = compareStageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0) return;
    const next = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    setComparePct(next);
  };

  const handleCompareKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 2;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setComparePct((p) => Math.max(0, p - step));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setComparePct((p) => Math.min(100, p + step));
    }
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsComparing(true);
    updateCompareFromPointer(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!isComparing) return;
    updateCompareFromPointer(e.clientX);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsComparing(false);
  };

  const exportTarget =
    dims.w > 0 && dims.h > 0
      ? computeTargetDimensions(dims.w, dims.h, settings.upscale)
      : { width: 0, height: 0, capped: false };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
          title="Drop an image to sharpen, upscale cleanly, or balance tone"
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
            metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}${
              exportTarget.width > 0 && (exportTarget.width !== dims.w || exportTarget.height !== dims.h)
                ? ` → ${exportTarget.width}×${exportTarget.height}`
                : ''
            }`}
            onReset={handleReset}
            onResetSettings={handleResetSettings}
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
            onFileSelected={handleFileSelected}
          />

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
              <span>Drag divider to compare Enhanced vs Original</span>
              <span>{Math.round(comparePct)}% enhanced</span>
            </div>
            <div className="flex justify-center bg-secondary/40 rounded-md p-3">
              <div
                ref={compareStageRef}
                role="slider"
                tabIndex={0}
                aria-label="Before and after enhancement comparison slider"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(comparePct)}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onKeyDown={handleCompareKey}
                className="relative inline-block overflow-hidden rounded border border-border select-none touch-none cursor-ew-resize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <img
                  src={previewUrl}
                  alt="Original image"
                  draggable={false}
                  className="max-h-[360px] max-w-full w-auto block pointer-events-none"
                />
                <canvas
                  ref={previewCanvasRef}
                  aria-label="Enhanced preview"
                  style={{ clipPath: `inset(0 ${100 - comparePct}% 0 0)` }}
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                />
                <div
                  aria-hidden="true"
                  style={{ left: `${comparePct}%` }}
                  className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)] pointer-events-none"
                >
                  <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-primary border border-foreground text-primary-foreground text-[10px] font-mono font-bold flex items-center justify-center shadow">
                    ↔
                  </span>
                </div>
                <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/60 text-white text-[10px] font-mono pointer-events-none">
                  Enhanced
                </span>
                <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/60 text-white text-[10px] font-mono pointer-events-none">
                  Original
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-mono text-muted-foreground block">Preset</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {PRESETS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={preset === item.id}
                  onClick={() => handlePreset(item.id)}
                  className={`min-h-[48px] px-3 py-2 text-left rounded-md border transition-colors ${
                    preset === item.id
                      ? 'bg-primary text-primary-foreground border-foreground/20'
                      : 'bg-background text-foreground border-border hover:border-foreground/40'
                  }`}
                >
                  <div className="text-xs font-mono font-semibold">{item.label}</div>
                  <div
                    className={`text-[11px] ${
                      preset === item.id ? 'text-primary-foreground/80' : 'text-muted-foreground'
                    }`}
                  >
                    {item.hint}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              { key: 'sharpen' as const, label: 'Sharpen', min: 0, max: 100, unit: '%', val: settings.sharpen },
              { key: 'autoContrast' as const, label: 'Auto Contrast', min: 0, max: 100, unit: '%', val: settings.autoContrast },
              { key: 'exposure' as const, label: 'Exposure', min: -30, max: 30, unit: '%', val: settings.exposure },
              { key: 'vibrance' as const, label: 'Vibrance', min: -40, max: 60, unit: '%', val: settings.vibrance },
              { key: 'denoise' as const, label: 'Noise Reduction', min: 0, max: 100, unit: '%', val: settings.denoise },
            ].map((item) => (
              <div key={item.key} className="p-3 rounded-md bg-background border border-border space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">{item.label}</span>
                  <span className="font-semibold text-foreground">
                    {item.val > 0 && (item.key === 'exposure' || item.key === 'vibrance') ? '+' : ''}
                    {item.val}
                    {item.unit}
                  </span>
                </div>
                <input
                  type="range"
                  min={item.min}
                  max={item.max}
                  value={item.val}
                  aria-label={item.label}
                  onChange={(e) => updateSlider(item.key, parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
            ))}

            <div className="p-3 rounded-md bg-background border border-border space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-muted-foreground">Resolution</span>
                <span className="font-semibold text-foreground">{settings.upscale}×</span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {([1, 1.5, 2] as const).map((factor) => (
                  <button
                    key={factor}
                    type="button"
                    aria-pressed={settings.upscale === factor}
                    onClick={() => setSettings((prev) => ({ ...prev, upscale: factor }))}
                    className={`min-h-[36px] text-xs font-mono rounded border transition-colors ${
                      settings.upscale === factor
                        ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {factor}×
                  </button>
                ))}
              </div>
            </div>
          </div>

          {exportTarget.capped && (
            <p className="text-xs font-mono text-amber-800 dark:text-amber-300">
              Output dimensions are capped at {MAX_EXPORT_SIDE}px on the longest side to keep browser memory safe.
            </p>
          )}

          <p className="text-[11px] font-mono text-muted-foreground">
            Default &ldquo;Original Color&rdquo; preserves exact source colors while sharpening luminance and upscaling with Lanczos-3 resampling. No server uploads.
          </p>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2 border-t border-border">
            <div className="flex flex-wrap items-end gap-4">
              <div className="space-y-1.5">
                <span className="text-xs font-mono text-muted-foreground block">Output format</span>
                <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
                  {([
                    { id: 'image/png', label: 'PNG' },
                    { id: 'image/jpeg', label: 'JPG' },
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
              </div>

              {outputMime !== 'image/png' && (
                <div className="space-y-1 min-w-[140px]">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Quality</span>
                    <span className="font-semibold text-foreground">{Math.round(quality * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1}
                    step={0.02}
                    value={quality}
                    aria-label="Export quality"
                    onChange={(e) => setQuality(parseFloat(e.target.value))}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              )}
            </div>

            <Button
              type="button"
              disabled={isProcessing}
              onClick={handleEnhance}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Sparkles className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Enhancing...' : 'Enhance & Export'}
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
            <img src={resultUrl} alt="Enhanced output preview" className="max-h-[320px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_enhanced.${resultSnapshot.ext}`)}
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

export default ImageEnhancerTool;
