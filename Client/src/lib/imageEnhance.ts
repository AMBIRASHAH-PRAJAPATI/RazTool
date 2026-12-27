export type UpscaleFactor = 1 | 1.5 | 2 | 3 | 4;

export interface EnhanceSettings {
  smoothness: number;
  smoothSkinOnly: boolean;
  clarity: number;
  sharpen: number;
  autoContrast: number;
  exposure: number;
  vibrance: number;
  denoise: number;
  upscale: UpscaleFactor;
}

export const MAX_EXPORT_SIDE = 6000;
export const MAX_PREVIEW_SIDE = 1440;

const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Soft skin-tone likelihood [0..1] in YCbCr + RGB space with wide coverage
 * across fair, medium, olive, brown, and deep skin tones, and feathered edges
 * so clothing, skies, foliage, hair, and dark eyes stay untouched.
 */
export function computeSkinWeight(r: number, g: number, b: number): number {
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC < 40 || maxC - minC < 10) return 0; // Exclude dark hair/eyes and neutral whites/grays
  if (r <= g || r <= b) return 0;

  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

  // Feathered YCbCr ellipse/box (Cb ~ 76..132, Cr ~ 132..178)
  const cbW = smoothstep(70, 84, cb) * (1 - smoothstep(126, 136, cb));
  const crW = smoothstep(128, 138, cr) * (1 - smoothstep(170, 182, cr));
  const lumaW = smoothstep(32, 65, 0.299 * r + 0.587 * g + 0.114 * b);
  const warmDiffW = smoothstep(4, 16, r - g);

  return cbW * crW * lumaW * warmDiffW;
}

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
 * Separable 2-pass Lanczos-3 resampling for crisp edges & text when upscaling
 * without altering original colors or introducing bilinear blur.
 */
export function resizeLanczos3(src: ImageData, dstW: number, dstH: number): ImageData {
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

/**
 * Resolution-aware separable bilateral surface smoother.
 * When skinOnly=true (default), smooths only feathered skin-tone regions so eyes,
 * eyebrows, hair, clothing, skies, and background details stay sharp.
 */
export function applySurfaceSmooth(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  strength: number,
  skinOnly = true
) {
  if (strength <= 0 || w < 3 || h < 3) return;

  const radius = Math.max(2, Math.min(6, Math.round(Math.max(w, h) / 260)));
  const rangeThresh = 24 + (strength / 100) * 34;
  const maxBlend = (strength / 100) * 0.92;
  const len = w * h;

  const horiz = new Float32Array(len * 3);

  // Pass 1: Horizontal edge-preserving smooth
  for (let y = 0; y < h; y++) {
    const rowStart = y * w;
    for (let x = 0; x < w; x++) {
      const p = rowStart + x;
      const idx = p * 4;
      const r0 = data[idx];
      const g0 = data[idx + 1];
      const b0 = data[idx + 2];

      let sr = r0;
      let sg = g0;
      let sb = b0;
      let sw = 1;

      const minX = Math.max(0, x - radius);
      const maxX = Math.min(w - 1, x + radius);
      for (let nx = minX; nx <= maxX; nx++) {
        if (nx === x) continue;
        const nIdx = (rowStart + nx) * 4;
        const nr = data[nIdx];
        const ng = data[nIdx + 1];
        const nb = data[nIdx + 2];
        const diff =
          Math.abs(nr - r0) * 0.32 +
          Math.abs(ng - g0) * 0.5 +
          Math.abs(nb - b0) * 0.18;
        if (diff < rangeThresh) {
          const rw = 1 - diff / rangeThresh;
          const swSpatial = 1 - Math.abs(nx - x) / (radius + 1);
          const weight = rw * rw * swSpatial;
          sr += nr * weight;
          sg += ng * weight;
          sb += nb * weight;
          sw += weight;
        }
      }

      const hIdx = p * 3;
      horiz[hIdx] = sr / sw;
      horiz[hIdx + 1] = sg / sw;
      horiz[hIdx + 2] = sb / sw;
    }
  }

  // Pass 2: Vertical edge-preserving smooth + selective blend
  for (let y = 0; y < h; y++) {
    const minY = Math.max(0, y - radius);
    const maxY = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const idx = p * 4;
      const r0 = data[idx];
      const g0 = data[idx + 1];
      const b0 = data[idx + 2];

      const regionWeight = skinOnly ? computeSkinWeight(r0, g0, b0) : 1;
      if (regionWeight <= 0.01) continue;

      const hIdx0 = p * 3;
      const hr0 = horiz[hIdx0];
      const hg0 = horiz[hIdx0 + 1];
      const hb0 = horiz[hIdx0 + 2];

      let sr = hr0;
      let sg = hg0;
      let sb = hb0;
      let sw = 1;

      for (let ny = minY; ny <= maxY; ny++) {
        if (ny === y) continue;
        const nIdx = (ny * w + x) * 3;
        const nr = horiz[nIdx];
        const ng = horiz[nIdx + 1];
        const nb = horiz[nIdx + 2];
        const diff =
          Math.abs(nr - hr0) * 0.32 +
          Math.abs(ng - hg0) * 0.5 +
          Math.abs(nb - hb0) * 0.18;
        if (diff < rangeThresh) {
          const rw = 1 - diff / rangeThresh;
          const swSpatial = 1 - Math.abs(ny - y) / (radius + 1);
          const weight = rw * rw * swSpatial;
          sr += nr * weight;
          sg += ng * weight;
          sb += nb * weight;
          sw += weight;
        }
      }

      const smoothR = sr / sw;
      const smoothG = sg / sw;
      const smoothB = sb / sw;

      // Subtle blemish equalization: slightly stronger smoothing on reddish pimple spots inside skin
      const extraRedSpot =
        skinOnly && r0 - g0 > smoothR - smoothG + 5 && smoothG > g0 + 3 ? 0.14 : 0;
      const blend = Math.min(0.95, maxBlend * regionWeight + extraRedSpot * (strength / 100));

      data[idx] = clampByte(r0 + (smoothR - r0) * blend);
      data[idx + 1] = clampByte(g0 + (smoothG - g0) * blend);
      data[idx + 2] = clampByte(b0 + (smoothB - b0) * blend);
    }
  }
}

export function applyDenoise(data: Uint8ClampedArray, w: number, h: number, strength: number) {
  if (strength <= 0 || w < 3 || h < 3) return;
  const copy = new Uint8ClampedArray(data);
  const blend = (strength / 100) * 0.72;
  const threshold = 22 + (strength / 100) * 42;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * 4;
      const r0 = copy[idx];
      const g0 = copy[idx + 1];
      const b0 = copy[idx + 2];
      const lum0 = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;

      let sr = r0;
      let sg = g0;
      const sb0 = b0;
      let sb = sb0;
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

export function applyToneAndColor(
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

/** O(w*h) separable sliding-window box blur on luminance array. */
function boxBlurLuma(lum: Float32Array, w: number, h: number, radius: number): Float32Array {
  const horiz = new Float32Array(w * h);
  const out = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(w - 1, radius); x++) {
      sum += lum[row + x];
      count++;
    }
    for (let x = 0; x < w; x++) {
      horiz[row + x] = sum / count;
      const addIdx = x + radius + 1;
      const remIdx = x - radius;
      if (addIdx < w) {
        sum += lum[row + addIdx];
        count++;
      }
      if (remIdx >= 0) {
        sum -= lum[row + remIdx];
        count--;
      }
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(h - 1, radius); y++) {
      sum += horiz[y * w + x];
      count++;
    }
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / count;
      const addY = y + radius + 1;
      const remY = y - radius;
      if (addY < h) {
        sum += horiz[addY * w + x];
        count++;
      }
      if (remY >= 0) {
        sum -= horiz[remY * w + x];
        count--;
      }
    }
  }

  return out;
}

/**
 * Multi-scale luminance Clarity (mid-frequency micro-contrast) +
 * Halo-safe multi-radius edge sharpening. Keeps original hues untouched
 * and avoids re-sharpening smoothed skin pores when smoothness > 0.
 */
export function applyClarityAndSharpen(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  clarity: number,
  sharpen: number,
  upscale: number = 1,
  smoothness = 0,
  smoothSkinOnly = true
) {
  if ((clarity <= 0 && sharpen <= 0) || w < 3 || h < 3) return;

  const len = w * h;
  const lum = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const idx = i * 4;
    lum[i] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
  }

  const clarityRadius = Math.max(4, Math.min(14, Math.round(Math.max(w, h) / 140)));
  const clarityBlur = clarity > 0 ? boxBlurLuma(lum, w, h, clarityRadius) : null;

  const sharpRadius = upscale >= 1.5 ? 2 : 1;
  const sharpBlur = sharpen > 0 ? boxBlurLuma(lum, w, h, sharpRadius) : null;

  const clarityAmt = (clarity / 100) * 0.38;
  const sharpAmt = (sharpen / 100) * (upscale >= 1.5 ? 1.35 : 1.15);
  const detailGate = 0.4 + (smoothness / 100) * 2.5;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const y0 = lum[p];
      const idx = p * 4;

      // Attenuate sharpening/clarity inside smoothed skin regions when smoothness > 0
      let skinAtten = 1;
      if (smoothness > 0) {
        const sw = smoothSkinOnly ? computeSkinWeight(data[idx], data[idx + 1], data[idx + 2]) : 1;
        skinAtten = 1 - sw * Math.min(0.8, (smoothness / 100) * 0.85);
      }

      let delta = 0;

      if (clarityBlur) {
        // Protect shadows & highlights from clipping while punching midtone texture
        const midtoneGuard = smoothstep(8, 35, y0) * (1 - smoothstep(215, 248, y0));
        delta += (y0 - clarityBlur[p]) * clarityAmt * midtoneGuard * skinAtten;
      }

      if (sharpBlur) {
        const diff = y0 - sharpBlur[p];
        if (Math.abs(diff) >= detailGate) {
          // Local 3x3 min/max overshoot clamping prevents white/black halo ringing
          const minL = Math.min(y0, lum[p - 1], lum[p + 1], lum[p - w], lum[p + w]);
          const maxL = Math.max(y0, lum[p - 1], lum[p + 1], lum[p - w], lum[p + w]);
          const overshootTol = 8 + (sharpen / 100) * 12;
          const rawSharp = diff * sharpAmt * skinAtten;
          const clampedTarget = Math.max(
            minL - overshootTol,
            Math.min(maxL + overshootTol, y0 + rawSharp)
          );
          delta += clampedTarget - y0;
        }
      }

      if (Math.abs(delta) < 0.25) continue;

      data[idx] = clampByte(data[idx] + delta);
      data[idx + 1] = clampByte(data[idx + 1] + delta);
      data[idx + 2] = clampByte(data[idx + 2] + delta);
    }
  }
}

export function computeTargetDimensions(w: number, h: number, upscale: UpscaleFactor) {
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

function makeCanvas(width: number, height: number, fillWhite: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  if (fillWhite) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  return { canvas, ctx };
}

export function renderEnhancedImage(
  img: HTMLImageElement,
  settings: EnhanceSettings,
  outW: number,
  outH: number,
  fillWhite: boolean
): HTMLCanvasElement {
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;
  const isUpscaling = outW > srcW || outH > srcH;

  // Clean noise & skin spots at native source scale BEFORE upscaling so artifacts aren't enlarged
  let workingSrc: HTMLCanvasElement | HTMLImageElement = img;
  if (settings.denoise > 0 || settings.smoothness > 0) {
    const srcCanvas = makeCanvas(srcW, srcH, fillWhite);
    srcCanvas.ctx.drawImage(img, 0, 0, srcW, srcH);
    const srcData = srcCanvas.ctx.getImageData(0, 0, srcW, srcH);
    applyDenoise(srcData.data, srcW, srcH, settings.denoise);
    applySurfaceSmooth(srcData.data, srcW, srcH, settings.smoothness, settings.smoothSkinOnly);
    srcCanvas.ctx.putImageData(srcData, 0, 0);
    workingSrc = srcCanvas.canvas;
  }

  const { canvas, ctx } = makeCanvas(outW, outH, fillWhite);
  let imageData: ImageData;

  if (isUpscaling && srcW * srcH <= 8_000_000) {
    const srcCanvas =
      workingSrc instanceof HTMLCanvasElement
        ? workingSrc
        : (() => {
            const c = makeCanvas(srcW, srcH, fillWhite);
            c.ctx.drawImage(workingSrc, 0, 0, srcW, srcH);
            return c.canvas;
          })();
    const srcCtx = srcCanvas.getContext('2d')!;
    const srcData = srcCtx.getImageData(0, 0, srcW, srcH);
    imageData = resizeLanczos3(srcData, outW, outH);
    if (fillWhite) {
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
    ctx.drawImage(workingSrc, 0, 0, outW, outH);
    imageData = ctx.getImageData(0, 0, outW, outH);
  }

  const needsPostOps =
    settings.autoContrast > 0 ||
    settings.exposure !== 0 ||
    settings.vibrance !== 0 ||
    settings.clarity > 0 ||
    settings.sharpen > 0;

  if (needsPostOps) {
    const data = imageData.data;
    applyToneAndColor(data, settings.autoContrast, settings.exposure, settings.vibrance);
    applyClarityAndSharpen(
      data,
      outW,
      outH,
      settings.clarity,
      settings.sharpen,
      isUpscaling ? settings.upscale : 1,
      settings.smoothness,
      settings.smoothSkinOnly
    );
    ctx.putImageData(imageData, 0, 0);
  }

  return canvas;
}

export interface CombineImageDimensionInput {
  width: number;
  height: number;
  rotateDeg?: 0 | 90 | 180 | 270;
}

export interface CombinedImageLayout {
  fullW: number;
  fullH: number;
  gapPx: number;
  placements: Array<{
    width: number;
    height: number;
    x: number;
    y: number;
    rotateDeg: 0 | 90 | 180 | 270;
  }>;
}

/**
 * Computes full-resolution stitched canvas bounds and per-image center placements
 * accounting for per-image 90-degree rotations and gap percentage.
 */
export function computeCombinedImageLayout(
  items: CombineImageDimensionInput[],
  direction: 'horizontal' | 'vertical',
  gapPct: number
): CombinedImageLayout {
  if (items.length === 0) {
    return { fullW: 0, fullH: 0, gapPx: 0, placements: [] };
  }

  const oriented = items.map((it) => {
    const rot = ((((it.rotateDeg ?? 0) % 360) + 360) % 360) as 0 | 90 | 180 | 270;
    const swapped = rot === 90 || rot === 270;
    return {
      width: swapped ? it.height : it.width,
      height: swapped ? it.width : it.height,
      rotateDeg: rot,
    };
  });

  const baseCross =
    direction === 'horizontal'
      ? Math.max(...oriented.map((i) => i.height))
      : Math.max(...oriented.map((i) => i.width));
  const gapPx = Math.round((baseCross * Math.max(0, gapPct)) / 100);
  const totalGap = gapPx * Math.max(0, oriented.length - 1);

  const fullW =
    direction === 'horizontal'
      ? oriented.reduce((sum, i) => sum + i.width, 0) + totalGap
      : Math.max(...oriented.map((i) => i.width));
  const fullH =
    direction === 'vertical'
      ? oriented.reduce((sum, i) => sum + i.height, 0) + totalGap
      : Math.max(...oriented.map((i) => i.height));

  let cursor = 0;
  const placements = oriented.map((item) => {
    if (direction === 'horizontal') {
      const y = (fullH - item.height) / 2;
      const placed = { ...item, x: cursor, y };
      cursor += item.width + gapPx;
      return placed;
    }
    const x = (fullW - item.width) / 2;
    const placed = { ...item, x, y: cursor };
    cursor += item.height + gapPx;
    return placed;
  });

  return { fullW, fullH, gapPx, placements };
}

export type ImageResizeFitMode = 'contain' | 'cover' | 'stretch';

export interface ImageResizePreset {
  id: string;
  group: 'social' | 'print';
  label: string;
  w: number;
  h: number;
  detail: string;
}

export const IMAGE_RESIZE_PRESETS: ImageResizePreset[] = [
  { id: 'ig-square', group: 'social', label: 'IG Square', w: 1080, h: 1080, detail: '1:1' },
  { id: 'ig-portrait', group: 'social', label: 'IG Portrait', w: 1080, h: 1350, detail: '4:5' },
  { id: 'story-reel', group: 'social', label: 'Story / Reel', w: 1080, h: 1920, detail: '9:16' },
  { id: 'hd-16-9', group: 'social', label: 'YouTube / HD', w: 1920, h: 1080, detail: '16:9' },
  { id: 'og-social', group: 'social', label: 'Link Card', w: 1200, h: 630, detail: '1.9:1' },
  { id: 'x-header', group: 'social', label: 'Banner', w: 1500, h: 500, detail: '3:1' },
  { id: 'print-4x6', group: 'print', label: 'Print 4×6 in', w: 1200, h: 1800, detail: '300 DPI' },
  { id: 'print-5x7', group: 'print', label: 'Print 5×7 in', w: 1500, h: 2100, detail: '300 DPI' },
  { id: 'print-8x10', group: 'print', label: 'Print 8×10 in', w: 2400, h: 3000, detail: '300 DPI' },
  { id: 'print-a4', group: 'print', label: 'Print A4', w: 2480, h: 3508, detail: '300 DPI' },
];

export interface ImageResizePlacement {
  outW: number;
  outH: number;
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  croppedPxX: number;
  croppedPxY: number;
  padPxX: number;
  padPxY: number;
}

/**
 * Compute top-left Canvas 2D draw coordinates for resizing a source image into
 * `targetW × targetH` using Fit (`contain`), Fill (`cover`), or `stretch`.
 */
export function computeImageResizePlacement(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  fitMode: ImageResizeFitMode = 'contain'
): ImageResizePlacement {
  const outW = Math.max(1, Math.round(targetW));
  const outH = Math.max(1, Math.round(targetH));
  const sw = Math.max(1, srcW);
  const sh = Math.max(1, srcH);

  if (fitMode === 'stretch') {
    return {
      outW,
      outH,
      drawX: 0,
      drawY: 0,
      drawW: outW,
      drawH: outH,
      croppedPxX: 0,
      croppedPxY: 0,
      padPxX: 0,
      padPxY: 0,
    };
  }

  const scale =
    fitMode === 'cover'
      ? Math.max(outW / sw, outH / sh)
      : Math.min(outW / sw, outH / sh);
  const drawW = sw * scale;
  const drawH = sh * scale;
  const drawX = (outW - drawW) / 2;
  const drawY = (outH - drawH) / 2;

  return {
    outW,
    outH,
    drawX,
    drawY,
    drawW,
    drawH,
    croppedPxX: Math.max(0, Math.round(drawW - outW)),
    croppedPxY: Math.max(0, Math.round(drawH - outH)),
    padPxX: Math.max(0, Math.round(outW - drawW)),
    padPxY: Math.max(0, Math.round(outH - drawH)),
  };
}
