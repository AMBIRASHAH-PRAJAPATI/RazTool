export const WATERMARK_SNAP_ANGLES = [-180, -135, -90, -45, 0, 45, 90, 135, 180] as const;

export function normalizeWatermarkAngle(deg: number): number {
  let a = Math.round(deg);
  while (a > 180) a -= 360;
  while (a < -180) a += 360;
  return a;
}

/**
 * Snaps angle to 15-degree increments when Shift is held, or within +/-4 deg
 * of cardinal/diagonal snap angles (0, +/-45, +/-90, +/-135, +/-180).
 */
export function snapWatermarkAngle(rawDeg: number, shiftKey = false): number {
  const norm = normalizeWatermarkAngle(rawDeg);
  if (shiftKey) {
    return normalizeWatermarkAngle(Math.round(norm / 15) * 15);
  }
  const hit = WATERMARK_SNAP_ANGLES.find((target) => Math.abs(norm - target) <= 4);
  return hit !== undefined ? hit : norm;
}

export function clampWatermarkPct(value: number, min = 5, max = 95): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function clampWatermarkFontPt(value: number, min = 4, max = 500): number {
  if (!Number.isFinite(value)) return 44;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function clampWatermarkFontPx(value: number, min = 4, max = 5000): number {
  if (!Number.isFinite(value)) return 36;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export interface TileGridResult {
  cols: number;
  rows: number;
  points: Array<{ cx: number; cy: number; xPct: number; yPct: number }>;
}

/**
 * Computes tiled watermark center points kept safely inside page bounds
 * so edge columns/rows are never clipped when rotated.
 */
export function computeWatermarkTileGrid(
  pageW: number,
  pageH: number,
  stampW: number,
  stampH: number,
  angleDeg: number
): TileGridResult {
  const safeW = Math.max(100, pageW);
  const safeH = Math.max(100, pageH);
  const rad = (Math.abs(angleDeg) * Math.PI) / 180;
  const rotW = Math.abs(stampW * Math.cos(rad)) + Math.abs(stampH * Math.sin(rad));
  const rotH = Math.abs(stampW * Math.sin(rad)) + Math.abs(stampH * Math.cos(rad));

  const insetX = Math.min(safeW * 0.26, Math.max(safeW * 0.14, rotW * 0.62));
  const insetY = Math.min(safeH * 0.26, Math.max(safeH * 0.11, rotH * 0.62));
  const availW = Math.max(40, safeW - insetX * 2);
  const availH = Math.max(40, safeH - insetY * 2);

  const cols = Math.max(2, Math.min(3, Math.floor(availW / Math.max(110, rotW + 32)) + 1));
  const rows = Math.max(2, Math.min(4, Math.floor(availH / Math.max(90, rotH + 36)) + 1));

  const points: TileGridResult['points'] = [];
  for (let r = 0; r < rows; r++) {
    const cy = rows === 1 ? safeH / 2 : insetY + (availH * r) / (rows - 1);
    for (let c = 0; c < cols; c++) {
      const cx = cols === 1 ? safeW / 2 : insetX + (availW * c) / (cols - 1);
      points.push({
        cx,
        cy,
        xPct: Number(((cx / safeW) * 100).toFixed(2)),
        yPct: Number(((1 - cy / safeH) * 100).toFixed(2)),
      });
    }
  }

  return { cols, rows, points };
}
