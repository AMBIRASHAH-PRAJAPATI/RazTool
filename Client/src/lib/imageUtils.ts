import { findBlobUnderTargetBytes } from './targetSizeSearch';
import { triggerDownload } from './utils';

export type ImageOutputMime = 'image/png' | 'image/jpeg' | 'image/webp';

export const MAX_IMAGE_FILE_BYTES = 50 * 1024 * 1024; // 50 MB

export function validateImageFile(file: File): string | null {
  if (!file || file.size === 0) return 'Selected image file is empty.';
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    return 'Image exceeds the 50 MB browser limit. Choose a smaller file.';
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const allowedExts = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'];
  if (!file.type.startsWith('image/') && !allowedExts.includes(ext)) {
    return 'Unsupported file type. Please choose a PNG, JPG, WebP, GIF, BMP, or SVG image.';
  }
  return null;
}

export function formatExtForMime(mime: ImageOutputMime): 'png' | 'jpg' | 'webp' {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return 'png';
}

export function stripExtension(name: string): string {
  return name.replace(/\.[^.]+$/, '') || 'image';
}

export function loadImageElement(file: File): Promise<{ img: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Unable to decode "${file.name}" in this browser.`));
    };
    img.src = url;
  });
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: ImageOutputMime,
  quality = 0.92
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Failed to encode output image.'))),
      mime,
      mime === 'image/png' ? undefined : quality
    );
  });
}

export function createOutputCanvas(
  width: number,
  height: number,
  fillWhite = false
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  if (fillWhite) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  return { canvas, ctx };
}

export async function renderImageToBlob(
  file: File,
  outputMime: ImageOutputMime,
  quality: number,
  draw: (img: HTMLImageElement, helpers: { createCanvas: (w: number, h: number) => { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } }) => HTMLCanvasElement | Promise<HTMLCanvasElement>,
  targetBytes?: number
): Promise<Blob> {
  let tempUrl = '';
  try {
    const { img, url } = await loadImageElement(file);
    tempUrl = url;
    const canvas = await draw(img, {
      createCanvas: (w, h) => createOutputCanvas(w, h, outputMime === 'image/jpeg'),
    });
    if (targetBytes && targetBytes > 0 && outputMime !== 'image/png') {
      return await findBlobUnderTargetBytes(targetBytes, (q) => canvasToBlob(canvas, outputMime, q));
    }
    return await canvasToBlob(canvas, outputMime, quality);
  } finally {
    if (tempUrl) URL.revokeObjectURL(tempUrl);
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Lightweight pure-TypeScript JPEG EXIF APP1 parser.
 * Extracts common camera/metadata tags without external dependencies.
 */
export async function extractExifSummary(file: File): Promise<Record<string, string | number>> {
  const result: Record<string, string | number> = {};
  const buf = await file.slice(0, 128 * 1024).arrayBuffer();
  const view = new DataView(buf);
  if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) {
    return result;
  }

  let offset = 2;
  while (offset + 4 < view.byteLength) {
    const marker = view.getUint16(offset, false);
    offset += 2;
    if (marker === 0xffe1) {
      const app1Len = view.getUint16(offset, false);
      if (offset + 8 >= view.byteLength) break;
      const exifHeader = String.fromCharCode(
        view.getUint8(offset + 2),
        view.getUint8(offset + 3),
        view.getUint8(offset + 4),
        view.getUint8(offset + 5)
      );
      if (exifHeader !== 'Exif') {
        offset += app1Len;
        continue;
      }
      const tiffStart = offset + 8;
      if (tiffStart + 8 >= view.byteLength) break;
      const littleEndian = view.getUint16(tiffStart, false) === 0x4949;
      const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
      const ifd0 = tiffStart + firstIfdOffset;
      if (ifd0 + 2 >= view.byteLength) break;

      const entries = view.getUint16(ifd0, littleEndian);
      const TAG_NAMES: Record<number, string> = {
        0x010f: 'Camera Make',
        0x0110: 'Camera Model',
        0x0112: 'Orientation',
        0x0131: 'Software',
        0x0132: 'Date / Time',
        0x8825: 'GPS Info Offset',
      };

      for (let i = 0; i < entries; i++) {
        const entryOffset = ifd0 + 2 + i * 12;
        if (entryOffset + 12 > view.byteLength) break;
        const tag = view.getUint16(entryOffset, littleEndian);
        const type = view.getUint16(entryOffset + 2, littleEndian);
        const count = view.getUint32(entryOffset + 4, littleEndian);
        const label = TAG_NAMES[tag];
        if (!label) continue;

        if (tag === 0x8825) {
          result['GPS Metadata'] = 'Present';
          continue;
        }
        if (type === 3 && count === 1) {
          result[label] = view.getUint16(entryOffset + 8, littleEndian);
        } else if (type === 2 && count > 0 && count < 128) {
          const valOffset = count <= 4 ? entryOffset + 8 : tiffStart + view.getUint32(entryOffset + 8, littleEndian);
          if (valOffset + count <= view.byteLength) {
            let str = '';
            for (let c = 0; c < count - 1; c++) {
              const ch = view.getUint8(valOffset + c);
              if (ch === 0) break;
              str += String.fromCharCode(ch);
            }
            if (str.trim()) result[label] = str.trim();
          }
        }
      }
      break;
    } else if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) {
      break;
    } else {
      offset += view.getUint16(offset, false);
    }
  }
  return result;
}
