/**
 * Pure pixel-level foreground matte helpers for ImageBackgroundTool.
 * Node-testable (depends only on typed arrays, no DOM globals).
 */

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

/** Parse a #rrggbb hex string into RGB components, falling back to white. */
export function parseHexRgb(hex: string): RgbColor {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { r: 255, g: 255, b: 255 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

/**
 * Sample the average color of the 4 corners (5x5 pixel blocks) to auto-detect
 * a uniform/studio backdrop color when the user does not pick a pixel manually.
 */
export function sampleCornerBackdropColor(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): RgbColor {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return { r: 255, g: 255, b: 255 };
  }
  const block = Math.min(5, Math.max(1, Math.floor(Math.min(width, height) / 10)));
  const corners = [
    [0, 0],
    [Math.max(0, width - block), 0],
    [0, Math.max(0, height - block)],
    [Math.max(0, width - block), Math.max(0, height - block)],
  ];
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (const [sx, sy] of corners) {
    for (let y = sy; y < Math.min(height, sy + block); y++) {
      for (let x = sx; x < Math.min(width, sx + block); x++) {
        const idx = (y * width + x) * 4;
        if (rgba[idx + 3] < 20) continue;
        sumR += rgba[idx];
        sumG += rgba[idx + 1];
        sumB += rgba[idx + 2];
        count++;
      }
    }
  }
  if (count === 0) return { r: 255, g: 255, b: 255 };
  return {
    r: Math.round(sumR / count),
    g: Math.round(sumG / count),
    b: Math.round(sumB / count),
  };
}

/**
 * Build a smooth 0..255 foreground alpha mask from a target backdrop RGB color.
 * Uses Euclidean RGB distance with a soft feather ramp between `tolerance` and
 * `tolerance + feather` so studio walls, logos, and solid screens cut out cleanly.
 * When `edgeConnectedOnly` is true, flood-fills from image edges first so matching
 * interior subject pixels (e.g. white shirt on a white wall) stay opaque.
 */
export function buildColorKeyAlphaMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  keyColor: RgbColor,
  tolerance: number,
  feather: number,
  edgeConnectedOnly = true
): Uint8Array {
  const total = width * height;
  const alpha = new Uint8Array(total);
  if (total === 0 || rgba.length < total * 4) return alpha;

  const lowDist = Math.max(1, tolerance * 3.2);
  const highDist = Math.max(lowDist + 1, lowDist + Math.max(4, feather * 2.4));

  const colorDist = (pixelIdx: number) => {
    const o = pixelIdx * 4;
    const dr = rgba[o] - keyColor.r;
    const dg = rgba[o + 1] - keyColor.g;
    const db = rgba[o + 2] - keyColor.b;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  if (!edgeConnectedOnly) {
    for (let i = 0; i < total; i++) {
      const srcAlpha = rgba[i * 4 + 3];
      if (srcAlpha === 0) {
        alpha[i] = 0;
        continue;
      }
      const d = colorDist(i);
      if (d <= lowDist) alpha[i] = 0;
      else if (d >= highDist) alpha[i] = srcAlpha;
      else {
        const t = (d - lowDist) / (highDist - lowDist);
        alpha[i] = Math.round(t * srcAlpha);
      }
    }
    return alpha;
  }

  // BFS from border pixels for background connectivity
  alpha.fill(255);
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const tryEnqueue = (idx: number) => {
    if (visited[idx]) return;
    visited[idx] = 1;
    const srcAlpha = rgba[idx * 4 + 3];
    if (srcAlpha === 0) {
      alpha[idx] = 0;
      queue[tail++] = idx;
      return;
    }
    const d = colorDist(idx);
    if (d <= highDist) {
      if (d <= lowDist) alpha[idx] = 0;
      else {
        const t = (d - lowDist) / (highDist - lowDist);
        alpha[idx] = Math.round(t * srcAlpha);
      }
      if (d <= (lowDist + highDist) * 0.65) {
        queue[tail++] = idx;
      }
    }
  };

  for (let x = 0; x < width; x++) {
    tryEnqueue(x);
    if (height > 1) tryEnqueue((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    tryEnqueue(y * width);
    if (width > 1) tryEnqueue(y * width + (width - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) tryEnqueue(idx - 1);
    if (x + 1 < width) tryEnqueue(idx + 1);
    if (y > 0) tryEnqueue(idx - width);
    if (y + 1 < height) tryEnqueue(idx + width);
  }

  // Preserve original transparency where input was already transparent
  for (let i = 0; i < total; i++) {
    if (rgba[i * 4 + 3] < alpha[i]) {
      alpha[i] = rgba[i * 4 + 3];
    }
  }
  return alpha;
}

/**
 * Sample a pixel at normalized image coordinates (0..1) and return its #rrggbb hex.
 * Returns null if bounds are invalid or the sampled pixel is already transparent.
 */
export function samplePixelHexAtRatio(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  xRatio: number,
  yRatio: number
): string | null {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) return null;
  const cx = Math.min(width - 1, Math.max(0, Math.round(Math.min(1, Math.max(0, xRatio)) * (width - 1))));
  const cy = Math.min(height - 1, Math.max(0, Math.round(Math.min(1, Math.max(0, yRatio)) * (height - 1))));
  const idx = (cy * width + cx) * 4;
  if (rgba[idx + 3] < 10) return null;
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(rgba[idx])}${toHex(rgba[idx + 1])}${toHex(rgba[idx + 2])}`;
}

/**
 * Return the fraction (0..1) of pixels in an alpha mask whose opacity is at or below
 * `transparentCutoff` (default 12 / 255, ~5% opacity).
 */
export function computeTransparentRatio(
  alphaMask: Uint8Array,
  transparentCutoff = 12
): number {
  if (alphaMask.length === 0) return 0;
  let transparentCount = 0;
  for (let i = 0; i < alphaMask.length; i++) {
    if (alphaMask[i] <= transparentCutoff) transparentCount++;
  }
  return transparentCount / alphaMask.length;
}

/**
 * Refine a floating-point 0..1 foreground confidence mask (from MediaPipe)
 * into a crisp 0..255 alpha mask with controllable threshold & softness.
 */
export function refineProbabilityMask(
  probs: Float32Array | number[],
  threshold = 0.5,
  softness = 0.14
): Uint8Array {
  const out = new Uint8Array(probs.length);
  const half = Math.max(0.01, softness / 2);
  const lo = Math.max(0, threshold - half);
  const hi = Math.min(1, threshold + half);
  const span = Math.max(0.001, hi - lo);
  for (let i = 0; i < probs.length; i++) {
    const p = probs[i];
    if (p <= lo) out[i] = 0;
    else if (p >= hi) out[i] = 255;
    else out[i] = Math.round(((p - lo) / span) * 255);
  }
  return out;
}
