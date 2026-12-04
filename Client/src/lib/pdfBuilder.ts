export type PdfPageSize = 'a4' | 'letter' | 'fit';

interface PageImage {
  jpegBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
}

const PAGE_DIMS_PT: Record<'a4' | 'letter', { w: number; h: number }> = {
  a4: { w: 595.28, h: 841.89 },
  letter: { w: 612, h: 792 },
};

async function imageFileToJpeg(file: File): Promise<PageImage> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not decode image: ${file.name}`));
      el.src = url;
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    // White background so transparent PNGs render cleanly in PDF
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode JPEG page.'))),
        'image/jpeg',
        0.92
      );
    });
    const jpegBytes = new Uint8Array(await blob.arrayBuffer());
    return { jpegBytes, widthPx: w, heightPx: h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function buildPdfFromImages(
  files: File[],
  pageSize: PdfPageSize,
  marginPt = 24
): Promise<Blob> {
  const pages = await Promise.all(files.map(imageFileToJpeg));
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // obj 0 is free
  let bytePos = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    bytePos += bytes.byteLength;
  };
  const pushStr = (str: string) => pushBytes(encoder.encode(str));

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  const pageCount = pages.length;
  // Objects:
  // 1: Catalog
  // 2: Pages
  // For each page i (0..N-1):
  //   pageObj = 3 + i * 3
  //   contentObj = 4 + i * 3
  //   imgObj = 5 + i * 3

  const pageRefs: string[] = [];
  for (let i = 0; i < pageCount; i++) {
    pageRefs.push(`${3 + i * 3} 0 R`);
  }

  // Obj 1: Catalog
  offsets.push(bytePos);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Obj 2: Pages
  offsets.push(bytePos);
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pageCount} >>\nendobj\n`);

  for (let i = 0; i < pageCount; i++) {
    const p = pages[i];
    const pageObjId = 3 + i * 3;
    const contentObjId = 4 + i * 3;
    const imgObjId = 5 + i * 3;

    let boxW: number;
    let boxH: number;
    let drawW: number;
    let drawH: number;
    let drawX: number;
    let drawY: number;

    if (pageSize === 'fit') {
      boxW = p.widthPx * 0.75;
      boxH = p.heightPx * 0.75;
      drawW = boxW;
      drawH = boxH;
      drawX = 0;
      drawY = 0;
    } else {
      const dims = PAGE_DIMS_PT[pageSize];
      boxW = dims.w;
      boxH = dims.h;
      const availW = Math.max(10, boxW - marginPt * 2);
      const availH = Math.max(10, boxH - marginPt * 2);
      const scale = Math.min(availW / p.widthPx, availH / p.heightPx);
      drawW = p.widthPx * scale;
      drawH = p.heightPx * scale;
      drawX = (boxW - drawW) / 2;
      drawY = (boxH - drawH) / 2;
    }

    const contentStream = `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm\n/Im0 Do\nQ\n`;

    // Page object
    offsets.push(bytePos);
    pushStr(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${boxW.toFixed(2)} ${boxH.toFixed(2)}] /Resources << /XObject << /Im0 ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );

    // Content stream object
    offsets.push(bytePos);
    pushStr(`${contentObjId} 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);

    // Image XObject
    offsets.push(bytePos);
    pushStr(
      `${imgObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.widthPx} /Height ${p.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.byteLength} >>\nstream\n`
    );
    pushBytes(p.jpegBytes);
    pushStr('\nendstream\nendobj\n');
  }

  const xrefOffset = bytePos;
  const totalObjs = offsets.length;
  pushStr(`xref\n0 ${totalObjs}\n0000000000 65535 f \n`);
  for (let i = 1; i < totalObjs; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const merged = new Uint8Array(bytePos);
  let cursor = 0;
  for (const c of chunks) {
    merged.set(c, cursor);
    cursor += c.byteLength;
  }
  return new Blob([merged.buffer], { type: 'application/pdf' });
}
