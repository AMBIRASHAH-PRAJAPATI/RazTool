import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  buildTelemetryErrorContext,
  sanitizePosthogEvent,
  sanitizePosthogLog,
  sanitizeTelemetryError,
} from '../src/lib/posthog.ts';
import {
  buildPdfDiffReport,
  comparePdfPages,
  computeTextChanges,
  normalizeCompareText,
} from '../src/lib/pdfCompareUtils.ts';
import {
  buildBoomerangFilterComplex,
  buildVideoSpeedArgs,
  clampVideoCropRect,
  suggestMergeResolutionId,
} from '../src/lib/videoUtils.ts';
import {
  clampWatermarkFontPt,
  clampWatermarkFontPx,
  clampWatermarkPct,
  computeWatermarkTileGrid,
  snapWatermarkAngle,
} from '../src/lib/watermarkUtils.ts';
import {
  AUDIO_FORMAT_META,
  buildAtempoChain,
  buildAudioConcatFilter,
  buildAudioMetadataArgs,
  formatTimeSeconds,
  getAudioCodecArgs,
  getFileExtension,
} from '../src/lib/audioUtils.ts';
import { applyPdfMetadata } from '../src/lib/pdfMetadataUtils.ts';
import { PDF_MARGIN_PRESETS } from '../src/lib/pdfBuilder.ts';
import { buildZipBlob, dedupeFilenames } from '../src/lib/zipBuilder.ts';
import {
  computePerPageBudgetBytes,
  findBlobUnderTargetBytes,
} from '../src/lib/targetSizeSearch.ts';
import {
  commitReorderStep,
  createInitialPdfPageScope,
  formatPageListCompact,
  moveArrayItem,
  parsePageRanges,
  removePositionsByRange,
  resolveOptionalPageRange,
  resolvePdfPageScope,
  swapArrayItems,
  undoReorderStep,
} from '../src/lib/pdfPageRanges.ts';
import {
  computePdfCropMarginsBox,
  computePdfPageNumberCoords,
  computePdfResizePlacement,
  formatPageNumberLabel,
  hexToPdfRgb,
  joinPdfTextItems,
} from '../src/lib/pdfLibHelpers.ts';
import {
  applySurfaceSmooth,
  computeCombinedImageLayout,
  computeImageResizePlacement,
  computeTargetDimensions,
  IMAGE_RESIZE_PRESETS,
} from '../src/lib/imageEnhance.ts';
import { CROP_PRESET_LIST, parseOptionalFormMaxKb } from '../src/lib/formCropPresets.ts';
import {
  normalizeWinAnsiText,
  parseDocxFile,
  renderWordBlocksToPdf,
  validateDocxFile,
} from '../src/lib/wordToPdfUtils.ts';
import {
  buildDocxBlobFromPages,
  buildPdfWordBlocksFromItems,
  extractHorizontalRulesFromOpList,
  extractPdfLibFontDescriptors,
  extractPdfOpListGraphics,
  inspectSfntFontStyle,
  stripBulletPrefixFromSpans,
  stripNumberPrefixFromSpans,
} from '../src/lib/pdfToWordUtils.ts';
import {
  buildExcelAllSheetsZip,
  convertExcelSheetToOutput,
  parseExcelWorkbook,
  validateExcelFile,
} from '../src/lib/excelUtils.ts';
import {
  boxToCanvasPixels,
  findTextRedactionBoxes,
  moveRedactionBox,
  normalizeRedactionBox,
} from '../src/lib/pdfRedactUtils.ts';
import {
  buildColorKeyAlphaMask,
  computeTransparentRatio,
  parseHexRgb,
  refineProbabilityMask,
  sampleCornerBackdropColor,
  samplePixelHexAtRatio,
} from '../src/lib/backgroundMatte.ts';
import {
  convertCsvToJson,
  convertJsonToCsv,
  decodeUtf8TextSafely,
  flattenRecord,
  sanitizeCsvCell,
  validateDataFile,
} from '../src/lib/csvJsonUtils.ts';
import {
  detectMagicSignature,
  resolveOcrPdfPages,
  validateOcrFileWithSignature,
} from '../src/lib/ocrUtils.ts';
import {
  protectPdfBytes,
  validatePdfForProtection,
  validateProtectionPasswords,
} from '../src/lib/protectPdfUtils.ts';
import {
  MEDIA_TOOLS,
  getCatalogSeoKeywords,
  getPrerenderPaths,
  getRegistrySummary,
  getRelatedTools,
  getSitemapPaths,
  matchesToolQuery,
} from '../src/data/toolsCatalog.ts';

const CLIENT_ROOT = resolve(import.meta.dirname, '..');

test('tool registry has unique ids/slugs, valid metadata, and matches toolDetail routes', () => {
  const summary = getRegistrySummary();
  const ids = new Set<string>();
  const slugs = new Set<string>();
  const validCategories = new Set(['audio', 'video', 'image', 'pdf', 'utilities']);

  const toolDetailSource = readFileSync(resolve(CLIENT_ROOT, 'src/page/toolDetail.tsx'), 'utf8');

  for (const tool of MEDIA_TOOLS) {
    assert.ok(!ids.has(tool.id), `Duplicate tool id: ${tool.id}`);
    assert.ok(!slugs.has(tool.slug), `Duplicate tool slug: ${tool.slug}`);
    ids.add(tool.id);
    slugs.add(tool.slug);

    assert.ok(validCategories.has(tool.category), `Invalid category on ${tool.slug}: ${tool.category}`);
    assert.ok(tool.inputs.length > 0, `Missing inputs on ${tool.slug}`);
    assert.ok(tool.outputs.length > 0, `Missing outputs on ${tool.slug}`);
    assert.ok(tool.steps.length > 0, `Missing steps on ${tool.slug}`);
    assert.ok(tool.faqs.length > 0, `Missing faqs on ${tool.slug}`);

    assert.ok(
      toolDetailSource.includes(`'${tool.slug}':`),
      `Slug '${tool.slug}' is missing from TOOL_COMPONENTS in toolDetail.tsx`
    );
  }

  assert.equal(summary.localCount, MEDIA_TOOLS.filter((t) => t.processingMode === 'browser').length);
  assert.ok(summary.localCount >= 57, `Expected at least 57 local browser tools, got ${summary.localCount}`);

  const imageIds = MEDIA_TOOLS.filter((t) => t.category === 'image').map((t) => t.id);
  assert.deepEqual(
    imageIds.slice(0, 6),
    [
      'image-cropper',
      'image-compressor',
      'image-background',
      'image-converter',
      'image-combine-split',
      'image-upscaler',
    ],
    'Image tools should follow prioritized ordering'
  );
});

test('audio codec args keep M4A faststart and Vorbis VBR quality safe', () => {
  assert.equal(AUDIO_FORMAT_META.aac.ext, 'm4a');
  assert.equal(AUDIO_FORMAT_META.aac.mime, 'audio/mp4');

  const aacArgs = getAudioCodecArgs('aac', '192k');
  assert.deepEqual(aacArgs, ['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart']);

  const ogg320 = getAudioCodecArgs('ogg', '320k');
  assert.deepEqual(ogg320, ['-c:a', 'libvorbis', '-q:a', '9']);
  assert.ok(!ogg320.includes('-b:a'), 'OGG should use VBR -q:a instead of CBR -b:a');

  assert.deepEqual(getAudioCodecArgs('mp3', '128k'), ['-c:a', 'libmp3lame', '-b:a', '128k']);
  assert.deepEqual(getAudioCodecArgs('wav'), ['-c:a', 'pcm_s16le']);
  assert.deepEqual(getAudioCodecArgs('flac'), ['-c:a', 'flac']);
});

test('audio formatting and extension helpers handle edge cases', () => {
  assert.equal(formatTimeSeconds(-5), '0:00.0');
  assert.equal(formatTimeSeconds(Number.NaN), '0:00.0');
  assert.equal(formatTimeSeconds(0), '0:00.0');
  assert.equal(formatTimeSeconds(65.4), '1:05.4');
  assert.equal(getFileExtension('clip.MP4'), 'mp4');
  assert.equal(getFileExtension('noext', 'wav'), 'wav');
  assert.equal(buildAtempoChain(0.25), 'atempo=0.5,atempo=0.5');
  assert.equal(buildAtempoChain(4), 'atempo=2.0,atempo=2');
  assert.equal(buildAtempoChain(1.25), 'atempo=1.25');
});

test('buildZipBlob outputs valid store-mode ZIP signatures and central directory', async () => {
  const payloadA = new TextEncoder().encode('hello razwebtools');
  const payloadB = new TextEncoder().encode('tile two data 12345');

  const zipBlob = await buildZipBlob([
    { name: 'tile_1.txt', blob: new Blob([payloadA]) },
    { name: 'tile_2.txt', blob: new Blob([payloadB]) },
  ]);

  assert.equal(zipBlob.type, 'application/zip');
  const buf = await zipBlob.arrayBuffer();
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  // First local file header signature PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);
  // End of central directory record PK\x05\x06 at tail (22 bytes)
  const eocdOffset = bytes.byteLength - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 8, true), 2);
  assert.equal(view.getUint16(eocdOffset + 10, true), 2);
  // First entry filename starts at offset 30
  const firstName = new TextDecoder().decode(bytes.subarray(30, 30 + 'tile_1.txt'.length));
  assert.equal(firstName, 'tile_1.txt');
  assert.deepEqual(dedupeFilenames(['photo.webp', 'photo.webp', 'PHOTO.webp', 'pic.png']), [
    'photo.webp',
    'photo_2.webp',
    'PHOTO_3.webp',
    'pic.png',
  ]);
});

test('video/error utility contracts stay intact', () => {
  const videoUtilsSource = readFileSync(resolve(CLIENT_ROOT, 'src/lib/videoUtils.ts'), 'utf8');
  assert.ok(videoUtilsSource.includes("preset: 'ultrafast' | 'superfast' | 'veryfast' = 'ultrafast'"));
  assert.ok(videoUtilsSource.includes("'-pix_fmt'") && videoUtilsSource.includes("'yuv420p'"));

  const useToolJobSource = readFileSync(resolve(CLIENT_ROOT, 'src/lib/useToolJob.ts'), 'utf8');
  assert.ok(useToolJobSource.includes('matches no streams'));
  assert.ok(useToolJobSource.includes('out of memory'));
  assert.ok(useToolJobSource.includes('invalid data found'));
  assert.ok(useToolJobSource.includes('runIdRef'));
});

test('SEO and public branding assets exist in Client/public', () => {
  const seoSource = readFileSync(resolve(CLIENT_ROOT, 'src/lib/seo.ts'), 'utf8');
  assert.ok(seoSource.includes('og-image.png'));
  assert.ok(seoSource.includes('summary_large_image'));
  assert.ok(seoSource.includes('withTrailingSlash'));
  assert.ok(seoSource.includes('isLocalOrigin'), 'seo.ts must guard against localhost SITE_URL in production builds');

  const rrConfigSource = readFileSync(resolve(CLIENT_ROOT, 'react-router.config.ts'), 'utf8');
  assert.ok(rrConfigSource.includes("p.endsWith('/') ? p : `${p}/`"));
  assert.ok(rrConfigSource.includes('isLocalOrigin'), 'sitemap generator must not emit localhost URLs');

  const homePageSource = readFileSync(resolve(CLIENT_ROOT, 'src/page/home.tsx'), 'utf8');
  const toolsPageSource = readFileSync(resolve(CLIENT_ROOT, 'src/page/tools.tsx'), 'utf8');
  const homeDataRaw = readFileSync(resolve(CLIENT_ROOT, 'src/data/homeData.json'), 'utf8');
  assert.ok(!homePageSource.includes('57'), 'home.tsx meta should derive tool count dynamically');
  assert.ok(!toolsPageSource.includes('57'), 'tools.tsx meta should derive tool count dynamically');
  assert.ok(homeDataRaw.includes(`All ${MEDIA_TOOLS.length}`), 'homeData.json should match current catalog count');

  assert.ok(readFileSync(resolve(CLIENT_ROOT, 'public/favicon.svg'), 'utf8').includes('<svg'));
  assert.ok(readFileSync(resolve(CLIENT_ROOT, 'public/favicon.ico')).byteLength > 22);
  for (const icon of ['favicon-16x16.png', 'favicon-32x32.png', 'favicon-48x48.png', 'favicon-96x96.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) {
    assert.ok(readFileSync(resolve(CLIENT_ROOT, `public/${icon}`)).byteLength > 100, `Missing or empty public/${icon}`);
  }
  assert.ok(readFileSync(resolve(CLIENT_ROOT, 'public/manifest.webmanifest'), 'utf8').includes('RazWebTools'));
  assert.ok(readFileSync(resolve(CLIENT_ROOT, 'public/og-image.png')).byteLength > 1024);

  const headersFile = readFileSync(resolve(CLIENT_ROOT, 'public/_headers'), 'utf8');
  assert.ok(headersFile.includes('X-Content-Type-Options: nosniff'));
  assert.ok(headersFile.includes('X-Frame-Options: DENY'));
  assert.ok(headersFile.includes('Referrer-Policy:'));

  const viteCfg = readFileSync(resolve(CLIENT_ROOT, 'vite.config.ts'), 'utf8');
  assert.ok(viteCfg.includes('sourcemap: false'), 'vite.config.ts must disable production source maps');
});

test('imageEnhance smooths skin-tone spots while leaving non-skin backgrounds and hard edges intact', () => {
  const w = 9;
  const h = 9;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (x < 5) {
        // Warm skin patch (R=215, G=162, B=135) with a mild reddish blemish spot at (2, 4)
        const isSpot = x === 2 && y === 4;
        data[idx] = isSpot ? 195 : 215;
        data[idx + 1] = isSpot ? 132 : 162;
        data[idx + 2] = isSpot ? 115 : 135;
      } else {
        // Cool sky/shirt patch (R=60, G=140, B=210) with a detail pixel at (7, 4)
        const isDetail = x === 7 && y === 4;
        data[idx] = isDetail ? 40 : 60;
        data[idx + 1] = isDetail ? 110 : 140;
        data[idx + 2] = isDetail ? 185 : 210;
      }
      data[idx + 3] = 255;
    }
  }

  applySurfaceSmooth(data, w, h, 80, true);

  const skinSpotGreen = data[(4 * w + 2) * 4 + 1];
  const nonSkinDetailRed = data[(4 * w + 7) * 4];
  const skinEdgeRed = data[(4 * w + 4) * 4];
  const skyEdgeRed = data[(4 * w + 5) * 4];
  assert.ok(skinSpotGreen > 142, `Expected skin spot G to soften toward 162, got ${skinSpotGreen}`);
  assert.equal(nonSkinDetailRed, 40, 'Expected non-skin detail pixel to remain completely untouched');
  assert.ok(skinEdgeRed >= 205, `Expected skin/background edge preserved on skin side, got ${skinEdgeRed}`);
  assert.equal(skyEdgeRed, 60, 'Expected skin/background edge preserved on sky side');

  const capped = computeTargetDimensions(2000, 1000, 4);
  assert.deepEqual(capped, { width: 6000, height: 3000, capped: true });
  assert.deepEqual(computeTargetDimensions(800, 600, 2), { width: 1600, height: 1200, capped: false });
});

test('findBlobUnderTargetBytes converges below target and falls back safely when unreachable', async () => {
  const mockEncode = async (q: number) => new Blob([new Uint8Array(Math.round(q * 1000))]);

  const under = await findBlobUnderTargetBytes(420, mockEncode);
  assert.ok(under.size <= 420 && under.size >= 380, `Expected <= 420 bytes near optimal quality, got ${under.size}`);

  const tinyFloor = await findBlobUnderTargetBytes(20, mockEncode);
  assert.equal(tinyFloor.size, 60, 'Expected minQ fallback (60 bytes) when target is below floor');

  const firstPageBudget = computePerPageBudgetBytes(500 * 1024, 5, 0, 0);
  const rolledBudget = computePerPageBudgetBytes(500 * 1024, 5, 40 * 1024, 1);
  assert.ok(rolledBudget > firstPageBudget, 'Unused page budget should roll forward to remaining pages');
});

test('parsePageRanges and formatPageListCompact handle ranges, dedupe, and bounds', () => {
  assert.deepEqual(parsePageRanges('1-3, 5, 3, 7-8', 10), { pages: [1, 2, 3, 5, 7, 8] });
  assert.equal(formatPageListCompact([1, 2, 3, 5, 7, 8]), '1-3, 5, 7-8');
  assert.ok(parsePageRanges('0, 2', 5).error, 'Should reject page 0');
  assert.ok(parsePageRanges('5-2', 5).error, 'Should reject reversed range');
  assert.ok(parsePageRanges('2-9', 5).error, 'Should reject page above max');
});

test('swapArrayItems and moveArrayItem preserve immutability and guard bounds', () => {
  const initial = ['p1', 'p2', 'p3', 'p4'];
  assert.deepEqual(swapArrayItems(initial, 0, 3), ['p4', 'p2', 'p3', 'p1']);
  assert.deepEqual(swapArrayItems(initial, 1, 1), initial);
  assert.deepEqual(swapArrayItems(initial, -1, 2), initial);
  assert.deepEqual(swapArrayItems(initial, 1, 9), initial);
  assert.deepEqual(moveArrayItem(initial, 3, 1), ['p1', 'p4', 'p2', 'p3']);
  assert.deepEqual(moveArrayItem(initial, 0, 2), ['p2', 'p3', 'p1', 'p4']);
  assert.deepEqual(moveArrayItem(initial, -1, 2), initial);
  assert.deepEqual(moveArrayItem(initial, 0, 8), initial);
  assert.deepEqual(initial, ['p1', 'p2', 'p3', 'p4']);
});

test('backgroundMatte helpers remove edge-connected backdrops while preserving interior subjects', () => {
  assert.deepEqual(parseHexRgb('#2563eb'), { r: 37, g: 99, b: 235 });
  assert.deepEqual(parseHexRgb('invalid'), { r: 255, g: 255, b: 255 });

  // 5x5 image with white border background and a dark subject containing a white center pixel
  const w = 5;
  const h = 5;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const isBorder = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      const isCenterSpot = x === 2 && y === 2;
      const val = isBorder || isCenterSpot ? 250 : 30;
      rgba[i] = val;
      rgba[i + 1] = val;
      rgba[i + 2] = val;
      rgba[i + 3] = 255;
    }
  }

  const corner = sampleCornerBackdropColor(rgba, w, h);
  assert.deepEqual(corner, { r: 250, g: 250, b: 250 });

  const edgeMask = buildColorKeyAlphaMask(rgba, w, h, corner, 15, 10, true);
  assert.equal(edgeMask[0], 0, 'Border background pixel should be transparent');
  assert.equal(edgeMask[1 * w + 1], 255, 'Subject ring pixel should stay opaque');
  assert.equal(edgeMask[2 * w + 2], 255, 'Enclosed white interior highlight should stay opaque');

  const probMask = refineProbabilityMask([0.1, 0.5, 0.9], 0.5, 0.2);
  assert.equal(probMask[0], 0);
  assert.equal(probMask[1], 128);
  assert.equal(probMask[2], 255);

  // Eyedropper normalized sampling picks exact pixel hex and skips transparent void
  const greenPx = new Uint8ClampedArray([
    0, 0, 0, 0,       255, 0, 0, 255,
    16, 185, 129, 255, 0, 0, 255, 255,
  ]);
  assert.equal(samplePixelHexAtRatio(greenPx, 2, 2, 0, 0), null);
  assert.equal(samplePixelHexAtRatio(greenPx, 2, 2, 1, 0), '#ff0000');
  assert.equal(samplePixelHexAtRatio(greenPx, 2, 2, 0, 1), '#10b981');

  // Transparent coverage warning helper
  const mostlyClear = new Uint8Array(100).fill(0);
  mostlyClear[0] = 255;
  assert.equal(computeTransparentRatio(mostlyClear), 0.99);
  assert.equal(computeTransparentRatio(new Uint8Array(0)), 0);
});

test('high-intent conversion SEO keywords map to target catalog tools', () => {
  const byId = new Map(MEDIA_TOOLS.map((t) => [t.id, t]));
  assert.ok(byId.get('image-converter')?.keywords?.includes('png to jpg'));
  assert.ok(byId.get('image-converter')?.keywords?.includes('png to webp'));
  assert.ok(byId.get('image-converter')?.keywords?.includes('jpg to png'));
  assert.ok(byId.get('image-to-pdf')?.keywords?.includes('jpg to pdf'));
  assert.ok(byId.get('image-to-pdf')?.keywords?.includes('png to pdf'));
  assert.ok(byId.get('pdf-to-image')?.keywords?.includes('pdf to jpg'));
  assert.ok(byId.get('pdf-to-image')?.keywords?.includes('pdf to png'));
  assert.ok(byId.get('image-cropper')?.keywords?.includes('passport size photo maker'));
  assert.ok(byId.get('image-background')?.keywords?.includes('background remover'));
  assert.ok(byId.get('watermark-pdf')?.keywords?.includes('watermark pdf'));
  assert.ok(byId.get('pdf-page-numbers')?.keywords?.includes('add page numbers to pdf'));
  assert.ok(byId.get('crop-pdf')?.keywords?.includes('crop pdf'));
  assert.ok(byId.get('pdf-to-text')?.keywords?.includes('pdf to text'));
  assert.ok(byId.get('pdf-metadata')?.keywords?.includes('pdf metadata editor'));
  assert.ok(byId.get('unlock-pdf')?.keywords?.includes('unlock pdf'));
  assert.ok(byId.get('sign-pdf')?.keywords?.includes('sign pdf'));
  assert.ok(byId.get('resize-pdf')?.keywords?.includes('resize pdf'));
  assert.ok(byId.get('pdf-grayscale')?.keywords?.includes('grayscale pdf'));
  assert.ok(byId.get('flatten-pdf')?.keywords?.includes('flatten pdf'));
  assert.ok(byId.get('pdf-extract-images')?.keywords?.includes('extract images from pdf'));
  assert.ok(byId.get('audio-denoise')?.keywords?.includes('audio noise reducer'));
  assert.ok(byId.get('audio-reverse')?.keywords?.includes('reverse audio'));
  assert.ok(byId.get('video-loop-reverse')?.keywords?.includes('loop video'));
  assert.ok(byId.get('app-icon-generator')?.keywords?.includes('favicon generator'));
  assert.ok(byId.get('qr-code')?.keywords?.includes('qr code generator'));

  // Every catalog tool should define dedicated SEO metadata for search snippets.
  for (const tool of MEDIA_TOOLS) {
    assert.ok(tool.seoTitle && tool.seoTitle.trim().length > 10, `Missing seoTitle for ${tool.slug}`);
    assert.ok(tool.seoDescription && tool.seoDescription.trim().length > 20, `Missing seoDescription for ${tool.slug}`);
  }

  // Hub SEO keyword list includes every tool's primary keyword without duplicates.
  const hubKeywords = new Set(getCatalogSeoKeywords(['pdf editor', 'qr']).map((k) => k.toLowerCase()));
  assert.ok(hubKeywords.has('pdf editor'));
  assert.ok(hubKeywords.has('qr'));
  for (const tool of MEDIA_TOOLS) {
    const primary = (tool.keywords?.[0] ?? tool.name).toLowerCase();
    assert.ok(hubKeywords.has(primary), `Hub keywords missing "${primary}" for ${tool.slug}`);
  }

  // Single-word, multi-word, broad, and Hinglish queries resolve to matching tools.
  const searchChecks: [string, string][] = [
    ['qr', 'qr-code'],
    ['qr scanner', 'qr-code'],
    ['pdf remove password', 'unlock-pdf'],
    ['excel json', 'excel-to-csv'],
    ['jpg 50kb', 'image-compressor'],
    ['pdf se word', 'pdf-to-word'],
    ['word se pdf', 'word-to-pdf'],
    ['pdf size kam', 'compress-pdf'],
    ['photo ka size kam', 'image-compressor'],
    ['background hatao', 'image-background'],
    ['pdf editor', 'sign-pdf'],
  ];
  for (const [query, expectedId] of searchChecks) {
    const tool = byId.get(expectedId);
    assert.ok(tool && matchesToolQuery(tool, query), `Expected "${query}" to match ${expectedId}`);
  }
});

test('pdfLibHelpers handle PDF bottom-left crop geometry, page numbering, RGB hex, and text join', () => {
  assert.deepEqual(hexToPdfRgb('#ffffff'), { r: 1, g: 1, b: 1 });
  assert.equal(formatPageNumberLabel(2, 10, 'of', 'Draft'), 'Draft 2 of 10');
  assert.equal(formatPageNumberLabel(1, 5, 'page'), 'Page 1 of 5');

  const centered = computePdfPageNumberCoords(600, 800, 'bottom-center', 24, 40, 11);
  assert.deepEqual(centered, { x: 280, y: 24 });

  const topRight = computePdfPageNumberCoords(600, 800, 'top-right', 20, 50, 12);
  assert.equal(topRight.x, 530);
  assert.ok(topRight.y > 760);

  // Bottom-left origin: bottom trim raises y, top+bottom together reduce height
  const cropBox = computePdfCropMarginsBox(0, 0, 500, 1000, {
    top: 10,
    right: 10,
    bottom: 20,
    left: 10,
  });
  assert.deepEqual(cropBox, { x: 50, y: 200, width: 400, height: 700 });

  const joined = joinPdfTextItems([
    { str: 'Hello', transform: [1, 0, 0, 1, 10, 700] },
    { str: 'World', transform: [1, 0, 0, 1, 45, 700] },
    { str: 'Line 2', transform: [1, 0, 0, 1, 10, 680] },
  ]);
  assert.equal(joined, 'Hello World\nLine 2');

  const a4Portrait = computePdfResizePlacement(1000, 500, 'a4', 'portrait', 'contain', 12);
  assert.equal(a4Portrait.targetW, 595.28);
  assert.equal(a4Portrait.targetH, 841.89);
  assert.ok(a4Portrait.drawW <= 595.28 - 24);

  const a4AutoLandscape = computePdfResizePlacement(1000, 500, 'a4', 'auto', 'contain', 12);
  assert.equal(a4AutoLandscape.targetW, 841.89);
  assert.equal(a4AutoLandscape.targetH, 595.28);
});

test('catalog tool counts, related slugs, and tool safety guards hold', () => {
  assert.equal(MEDIA_TOOLS.length, 66);
  const slugSet = new Set(MEDIA_TOOLS.map((t) => t.slug));
  const phase7Tools = MEDIA_TOOLS.filter((t) => t.phase === 7);
  assert.equal(phase7Tools.length, 16);
  for (const t of phase7Tools) {
    assert.ok(t.relatedSlugs && t.relatedSlugs.length === 3, `${t.slug} missing 3 relatedSlugs`);
    for (const rel of t.relatedSlugs) {
      assert.ok(slugSet.has(rel) && rel !== t.slug, `${t.slug} has invalid related slug ${rel}`);
    }
  }

  const denoiseSrc = readFileSync(resolve(CLIENT_ROOT, 'src/components/tools/AudioDenoiseTool.tsx'), 'utf8');
  assert.ok(denoiseSrc.includes('Math.min(-20'), 'AudioDenoiseTool must clamp afftdn nf <= -20');

  const jobSrc = readFileSync(resolve(CLIENT_ROOT, 'src/lib/useToolJob.ts'), 'utf8');
  const clearBeforeRun = jobSrc.slice(jobSrc.indexOf('setProcessing(true);'), jobSrc.indexOf('await execute('));
  assert.ok(!clearBeforeRun.includes('resultUrlMgr.clear()'), 'useToolJob must not wipe prior snapshot before execute succeeds');

  const extractSrc = readFileSync(resolve(CLIENT_ROOT, 'src/components/tools/ExtractPdfImagesTool.tsx'), 'utf8');
  assert.ok(
    extractSrc.includes('resolvePdfJsObj') &&
      extractSrc.includes('isStale && !processing') &&
      extractSrc.includes('role="status"') &&
      extractSrc.includes('Output format changed.')
  );

  const graySrc = readFileSync(resolve(CLIENT_ROOT, 'src/components/tools/GrayscalePdfTool.tsx'), 'utf8');
  assert.ok(
    graySrc.includes('lum >= 165 ? 255 : 0') &&
      graySrc.includes('Pages become images, so text will not be selectable')
  );

  const metaSrc =
    readFileSync(resolve(CLIENT_ROOT, 'src/components/tools/PdfMetadataTool.tsx'), 'utf8') +
    readFileSync(resolve(CLIENT_ROOT, 'src/lib/pdfMetadataUtils.ts'), 'utf8');
  assert.ok(metaSrc.includes('infoDict.delete('));
});

test('pdf page scopes and zero-margin page numbers validate bounds cleanly', () => {
  const init = createInitialPdfPageScope(5);
  assert.deepEqual(resolvePdfPageScope(init, 5).pages, [1, 2, 3, 4, 5]);
  assert.deepEqual(init.selectedPages, []);
  assert.ok(resolvePdfPageScope({ ...init, mode: 'selected' }, 5).error);
  assert.deepEqual(
    resolvePdfPageScope({ ...init, mode: 'selected', selectedPages: [4, 2, 99] }, 5).pages,
    [2, 4]
  );
  assert.deepEqual(
    resolvePdfPageScope({ ...init, mode: 'custom', customText: '1, 3-5' }, 5).pages,
    [1, 3, 4, 5]
  );
  assert.ok(resolvePdfPageScope({ ...init, mode: 'custom', customText: '5-24' }, 5).error);

  const zeroBottom = computePdfPageNumberCoords(600, 800, 'bottom-left', 0, 30, 5);
  assert.equal(zeroBottom.x, 0);
  assert.equal(zeroBottom.y, 2);

  const jobSrc = readFileSync(resolve(CLIENT_ROOT, 'src/lib/useToolJob.ts'), 'utf8');
  assert.ok(jobSrc.includes('prevSyncedKeyRef.current !== nextKey'));
  const wmSrc = readFileSync(resolve(CLIENT_ROOT, 'src/components/tools/WatermarkPdfTool.tsx'), 'utf8');
  assert.ok(wmSrc.includes('PdfPageScopeSelector'));

  const bySlug = new Map(MEDIA_TOOLS.map((t) => [t.slug, t]));
  for (const t of MEDIA_TOOLS) {
    const outLower = t.outputs.map((o) => o.toLowerCase());
    assert.equal(new Set(outLower).size, outLower.length, `${t.slug} has duplicate outputs`);
    const inLower = t.inputs.map((i) => i.toLowerCase());
    assert.equal(new Set(inLower).size, inLower.length, `${t.slug} has duplicate inputs`);
  }
  assert.ok(bySlug.get('qr-code')?.inputs.includes('GIF'));
  assert.deepEqual(bySlug.get('qr-code')?.outputs, ['PNG', 'SVG', 'Copy']);
  assert.ok(bySlug.get('watermark-pdf')?.inputs.includes('WebP'));
  assert.ok(bySlug.get('sign-pdf')?.inputs.includes('WebP'));
  assert.ok(bySlug.get('reorder-pdf')?.limitations.join(' ').includes('80 pages'));
  assert.ok(!bySlug.get('pdf-page-numbers')?.steps.join(' ').includes('Start on page'));
  assert.ok(!bySlug.get('video-merger')?.limitations.join(' ').includes('Video only (mute)'));
});

test('removed social downloaders and extension references stay absent from client sources', () => {
  const routesSrc = readFileSync(resolve(CLIENT_ROOT, 'src/routes.ts'), 'utf8');
  const rrConfigSrc = readFileSync(resolve(CLIENT_ROOT, 'react-router.config.ts'), 'utf8');
  const homeDataSrc = readFileSync(resolve(CLIENT_ROOT, 'src/data/homeData.json'), 'utf8');
  const catalogSrc = readFileSync(resolve(CLIENT_ROOT, 'src/data/toolsCatalog.ts'), 'utf8');
  const navSrc = readFileSync(resolve(CLIENT_ROOT, 'src/components/navbar.tsx'), 'utf8');
  const footerSrc = readFileSync(resolve(CLIENT_ROOT, 'src/components/Footer.tsx'), 'utf8');
  const searchSrc = readFileSync(resolve(CLIENT_ROOT, 'src/components/SearchModal.tsx'), 'utf8');
  const legalSrc = readFileSync(resolve(CLIENT_ROOT, 'src/page/legal.tsx'), 'utf8');

  for (const [label, src] of [
    ['routes.ts', routesSrc],
    ['react-router.config.ts', rrConfigSrc],
    ['homeData.json', homeDataSrc],
    ['toolsCatalog.ts', catalogSrc],
    ['navbar.tsx', navSrc],
    ['Footer.tsx', footerSrc],
    ['SearchModal.tsx', searchSrc],
    ['legal.tsx', legalSrc],
  ] as const) {
    assert.ok(!/youtube|instagram|platformTools|YOUTUBE_TOOL_CARDS/i.test(src), `Found removed platform term in ${label}`);
    assert.ok(!/\breel\b|\breels\b/i.test(src), `Found Reels reference in ${label}`);
    assert.ok(!/extension/i.test(src), `Found removed extension term in ${label}`);
  }
});

test('tool registry metadata, design tokens, layout order, and copy standards hold', () => {
  const slugSet = new Set(MEDIA_TOOLS.map((t) => t.slug));
  const answers = new Set<string>();
  const jargonRe =
    /CropBox|MediaBox|Info dictionary|PKCS#12|AcroForm|Operator XObject|MIT\/Apache|afftdn|areverse|setpts|palettegen|videoWidth|-c:v copy|-c copy|\(-vn\)/i;

  for (const tool of MEDIA_TOOLS) {
    assert.ok(tool.maxSize.trim().length > 0, `Missing maxSize on ${tool.slug}`);
    assert.ok(tool.directAnswer.trim().length > 20, `Missing directAnswer on ${tool.slug}`);
    assert.ok(!answers.has(tool.directAnswer), `Duplicate directAnswer on ${tool.slug}`);
    answers.add(tool.directAnswer);

    assert.ok(tool.faqs.length >= 2, `Expected at least 2 FAQs on ${tool.slug}`);
    assert.equal(tool.relatedSlugs.length, 3, `Expected 3 relatedSlugs on ${tool.slug}`);
    const related = getRelatedTools(tool, 3);
    assert.equal(related.length, 3);
    for (const rel of tool.relatedSlugs) {
      assert.ok(slugSet.has(rel) && rel !== tool.slug, `Invalid relatedSlug ${rel} on ${tool.slug}`);
    }

    const combinedCopy = [
      tool.description,
      tool.directAnswer,
      ...tool.limitations,
      ...tool.steps,
      ...tool.faqs.flatMap((f) => [f.question, f.answer]),
    ].join('\n');
    assert.ok(!jargonRe.test(combinedCopy), `Found internal jargon in ${tool.slug} copy`);
  }

  // Shared search matcher covers synonyms, formats, and category names
  assert.ok(matchesToolQuery(MEDIA_TOOLS[0], 'ringtone maker'));
  assert.ok(matchesToolQuery(MEDIA_TOOLS[0], 'MP3'));
  assert.equal(getSitemapPaths().length, MEDIA_TOOLS.length + 3);
  assert.equal(getPrerenderPaths().length, MEDIA_TOOLS.length + 4);

  const cssSrc = readFileSync(resolve(CLIENT_ROOT, 'src/index.css'), 'utf8');
  for (const token of ['--space-page-x:', '--space-card:', '--touch-target:', '--duration-fast:', '--ease-standard:']) {
    assert.ok(cssSrc.includes(token), `Missing design token ${token}`);
  }

  const detailSrc = readFileSync(resolve(CLIENT_ROOT, 'src/page/toolDetail.tsx'), 'utf8');
  assert.ok(!detailSrc.includes('Common uses:'), 'Common uses keyword strip should be removed');
  assert.ok(!detailSrc.includes('{tool.engine}'), 'Internal engine badge should not render in tool header');
  assert.ok(detailSrc.includes('SoftwareApplication'));
  assert.ok(detailSrc.indexOf('Frequently asked questions') < detailSrc.indexOf('Related tools'));
});

test('CSV and JSON utilities flatten nested objects, reject binary files, and block formula injection', async () => {
  assert.equal(sanitizeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(sanitizeCsvCell('+1+1'), "'+1+1");
  assert.equal(sanitizeCsvCell('-2+3'), "'-2+3");
  assert.equal(sanitizeCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(sanitizeCsvCell('\t=1+1'), "'\t=1+1");
  assert.equal(sanitizeCsvCell(-42.5), '-42.5');
  assert.equal(sanitizeCsvCell('-42.5'), '-42.5');

  const flat = flattenRecord({
    id: 1,
    user: { name: 'Asha', meta: { tier: 'pro' } },
    tags: ['a', 'b'],
  });
  assert.deepEqual(flat, {
    id: 1,
    'user.name': 'Asha',
    'user.meta.tier': 'pro',
    tags: '["a","b"]',
  });

  const csvOut = await convertJsonToCsv(
    JSON.stringify([
      { '=bad': '=1+1', user: { name: 'Rohan' }, note: '-cmd|calc' },
    ])
  );
  assert.equal(csvOut.rowCount, 1);
  assert.ok(csvOut.text.startsWith("'=bad,user.name,note\n'=1+1,Rohan,'-cmd|calc"));

  const jsonOut = await convertCsvToJson('name,score\nAsha,94\n', { dynamicTyping: true });
  assert.equal(jsonOut.rowCount, 1);
  assert.deepEqual(JSON.parse(jsonOut.text), [{ name: 'Asha', score: 94 }]);

  assert.throws(
    () => decodeUtf8TextSafely(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00]).buffer, 'fake.csv'),
    /binary data/i
  );
  assert.ok(validateDataFile(new File([], 'empty.csv')));
  assert.ok(validateDataFile(new File(['a,b'], 'photo.png', { type: 'image/png' })));
  assert.ok(validateDataFile(new File(['{}'], 'data.json', { type: 'application/json' }), 'csv-to-json'));
  assert.ok(validateDataFile(new File(['a,b'], 'rows.csv', { type: 'text/csv' }), 'json-to-csv'));
  assert.equal(validateDataFile(new File(['a,b'], 'rows.csv', { type: 'text/csv' }), 'csv-to-json'), null);
  assert.equal(validateDataFile(new File(['{}'], 'data.json', { type: 'application/json' }), 'json-to-csv'), null);
});

test('OCR utilities validate magic signatures and enforce PDF page caps', async () => {
  assert.equal(detectMagicSignature(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])), 'pdf');
  assert.equal(
    detectMagicSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'png'
  );
  assert.equal(detectMagicSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'jpeg');
  assert.equal(detectMagicSignature(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])), 'gif');
  assert.equal(detectMagicSignature(new Uint8Array([0x42, 0x4d, 0x00, 0x00])), 'bmp');
  assert.equal(detectMagicSignature(new Uint8Array([0x48, 0x65, 0x6c, 0x6c, 0x6f])), 'unknown');

  const spoofedPdf = new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03])], 'fake.pdf', {
    type: 'application/pdf',
  });
  const spoofCheck = await validateOcrFileWithSignature(spoofedPdf);
  assert.ok('error' in spoofCheck);

  const validPng = new File(
    [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])],
    'scan.png',
    { type: 'image/png' }
  );
  const pngCheck = await validateOcrFileWithSignature(validPng);
  assert.deepEqual(pngCheck, { kind: 'image', signature: 'png' });

  assert.deepEqual(
    resolveOcrPdfPages({ mode: 'custom', selectedPages: [], customText: '1-20' }, 40).pages,
    Array.from({ length: 20 }, (_, i) => i + 1)
  );
  assert.deepEqual(
    resolveOcrPdfPages({ mode: 'selected', selectedPages: [2, 5, 9], customText: '' }, 10).pages,
    [2, 5, 9]
  );
  assert.ok(resolveOcrPdfPages({ mode: 'all', selectedPages: [], customText: '' }, 25).error);
  assert.ok(resolveOcrPdfPages({ mode: 'custom', selectedPages: [], customText: '8-3' }, 10).error);
});

test('protectPdfBytes encrypts PDFs losslessly and validates passwords and signatures', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.addPage([300, 300]).drawText('Confidential RazWebTools PDF');
  const plainBytes = await doc.save();

  const encrypted = await protectPdfBytes({
    pdfBytes: plainBytes,
    userPassword: 'open-secret',
    ownerPassword: 'owner-secret',
    permissions: { allowPrinting: true, allowCopying: false, allowModifying: false },
  });
  const encStr = new TextDecoder().decode(encrypted);
  assert.ok(encStr.startsWith('%PDF-'));
  assert.ok(encStr.includes('/Encrypt'));

  await assert.rejects(
    () => protectPdfBytes({ pdfBytes: encrypted, userPassword: 'new-pass' }),
    /already password-protected/i
  );

  assert.ok(
    await validateProtectionPasswords({
      userPassword: 'abc',
      confirmPassword: 'abc',
      ownerPassword: '',
    })
  );
  assert.ok(
    await validateProtectionPasswords({
      userPassword: 'pass1',
      confirmPassword: 'pass2',
      ownerPassword: '',
    })
  );
  assert.ok(
    await validateProtectionPasswords({
      userPassword: '🔒secret',
      confirmPassword: '🔒secret',
      ownerPassword: '',
    })
  );
  assert.equal(
    await validateProtectionPasswords({
      userPassword: 'valid-pass',
      confirmPassword: 'valid-pass',
      ownerPassword: '',
    }),
    null
  );

  const spoof = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'bad.pdf', {
    type: 'application/pdf',
  });
  assert.ok(await validatePdfForProtection(spoof));
});

test('removePositionsByRange and reorder history helpers handle bounds and atomic undo', () => {
  const sample = ['p1', 'p2', 'p3', 'p4', 'p5'];
  const deleted = removePositionsByRange(sample, '2, 4-5');
  assert.equal(deleted.error, undefined);
  assert.equal(deleted.removedCount, 3);
  assert.deepEqual(deleted.nextList, ['p1', 'p3']);

  const allBlocked = removePositionsByRange(sample, '1-5');
  assert.ok(allBlocked.error);
  assert.deepEqual(allBlocked.nextList, sample);

  const outOfBounds = removePositionsByRange(sample, '2-9');
  assert.ok(outOfBounds.error);

  const s0 = { items: sample, past: [] as string[][] };
  const s1 = commitReorderStep(s0, (prev) => swapArrayItems(prev, 0, 4));
  const sNoOp = commitReorderStep(s1, (prev) => prev);
  assert.equal(s1.past.length, 1);
  assert.equal(sNoOp.past.length, 1);

  const s2 = commitReorderStep(s1, (prev) => removePositionsByRange(prev, '2-3').nextList);
  assert.deepEqual(s2.items, ['p5', 'p4', 'p1']);
  assert.equal(s2.past.length, 2);

  const u1 = undoReorderStep(s2);
  assert.deepEqual(u1.items, ['p5', 'p2', 'p3', 'p4', 'p1']);
  assert.equal(u1.past.length, 1);

  const u2 = undoReorderStep(u1);
  assert.deepEqual(u2.items, sample);
  assert.equal(u2.past.length, 0);
});

test('form photo crop presets enforce valid ratios, dimensions, and KB bounds', () => {
  const formPresets = CROP_PRESET_LIST.filter((p) => p.group === 'form');
  assert.ok(formPresets.length >= 6);
  for (const preset of formPresets) {
    assert.ok(preset.targetPx && preset.targetPx.w > 0 && preset.targetPx.h > 0, `${preset.id} missing targetPx`);
    assert.ok(preset.ratio && Math.abs(preset.ratio - preset.targetPx.w / preset.targetPx.h) < 0.01);
  }
  assert.deepEqual(parseOptionalFormMaxKb(''), { value: null });
  assert.deepEqual(parseOptionalFormMaxKb('20'), { value: 20 });
  assert.ok(parseOptionalFormMaxKb('2').error);
  assert.ok(parseOptionalFormMaxKb('9999').error);
  assert.ok(parseOptionalFormMaxKb('abc').error);
});

test('wordToPdf validates DOCX packages, normalizes WinAnsi, and outputs selectable PDFs', async () => {
  const legacyDoc = new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], 'notes.doc', {
    type: 'application/msword',
  });
  assert.match((await validateDocxFile(legacyDoc)) ?? '', /\.docx/i);

  const spoofDocx = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'fake.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  assert.ok(await validateDocxFile(spoofDocx));

  const norm = normalizeWinAnsiText('“Hello” — test•item… A → B ≥ 1 🚀');
  assert.equal(norm.text, '"Hello" - test*item... A -> B >= 1 ?');
  assert.equal(norm.replacedCount, 1);

  const longLines = Array.from({ length: 45 }, (_, idx) => ({
    type: 'paragraph' as const,
    runs: [{ text: `Paragraph ${idx + 1}: Sample structured document sentence wrapping across lines cleanly.` }],
  }));
  const pdfOut = await renderWordBlocksToPdf(
    [
      { type: 'heading', level: 1, text: 'Quarterly Review' },
      { type: 'list-item', marker: '1.', runs: [{ text: 'First agenda item', bold: true }] },
      { type: 'table', rows: [['Metric', 'Status'], ['Uptime', '99.9%']] },
      ...longLines,
    ],
    { paper: 'a4', margin: 'normal', baseFontSize: 11, includeImages: true }
  );
  assert.ok(pdfOut.pageCount >= 2, 'Long Word block sequence should paginate across pages');
  assert.equal(new TextDecoder().decode(pdfOut.bytes.slice(0, 5)), '%PDF-');
});

test('pdfToWord groups headings, split rows, and tables while stripping icon glyphs', async () => {
  const blocks = buildPdfWordBlocksFromItems(
    [
      { str: 'Ambirashah Prajapati', transform: [20, 0, 0, 20, 210, 760], width: 170, fontName: 'g_bold' },
      { str: '§', transform: [11, 0, 0, 11, 50, 730], width: 8, fontName: 'FontAwesome5Free' },
      { str: 'Bhopal, India', transform: [11, 0, 0, 11, 65, 730], width: 70, fontName: 'g_reg' },
      { str: 'IIIT Bhopal', transform: [11, 0, 0, 11, 50, 700], width: 65, fontName: 'g_bold' },
      { str: 'Dec 2021 - May 2025', transform: [11, 0, 0, 11, 430, 700], width: 110, fontName: 'g_bold' },
      { str: 'Category', transform: [11, 0, 0, 11, 120, 670], width: 50, fontName: 'g_bold' },
      { str: 'Status', transform: [11, 0, 0, 11, 250, 670], width: 40, fontName: 'g_bold' },
      { str: 'Direct map', transform: [11, 0, 0, 11, 120, 650], width: 55, fontName: 'g_reg' },
      { str: 'Done and verified', transform: [11, 0, 0, 11, 250, 650], width: 90, fontName: 'g_reg' },
      { str: '• Key takeaway one wraps close to the right edge before', transform: [11, 0, 0, 11, 50, 620], width: 455, fontName: 'g_reg' },
      { str: 'wrapped continuation.', transform: [11, 0, 0, 11, 60, 607], width: 110, fontName: 'g_reg' },
    ],
    { g_bold: { fontFamily: 'Helvetica-Bold' }, g_reg: { fontFamily: 'Helvetica' } }
  );
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[1].text, 'Bhopal, India');
  assert.equal(blocks[2].type, 'split-row');
  assert.equal(blocks[3].type, 'table');
  if (blocks[3].type === 'table') {
    assert.equal(blocks[3].rows.length, 2);
    assert.deepEqual(blocks[3].rows[0], ['Category', 'Status']);
  }
  assert.equal(blocks[4].type, 'list-item');
  assert.match(blocks[4].text, /wrapped continuation/);

  const resumeLike = buildPdfWordBlocksFromItems(
    [
      { str: '• Built workers and fixed ', transform: [10, 0, 0, 10, 60, 580], width: 120, fontName: 'f_reg' },
      { str: '50+ issues.', transform: [10, 0, 0, 10, 182, 580], width: 60, fontName: 'f_bold' },
      { str: 'Edopia | AI Platform - Go, Svelte 5', transform: [10, 0, 0, 10, 58, 566], width: 210, fontName: 'f_it' },
    ],
    {
      f_reg: { fontFamily: 'serif', bold: false, italic: false },
      f_bold: { fontFamily: 'serif', bold: true, italic: false },
      f_it: { fontFamily: 'serif', bold: false, italic: true },
    }
  );
  assert.equal(resumeLike.length, 2);
  assert.equal(resumeLike[0].type, 'list-item');
  if (resumeLike[0].type === 'list-item') {
    assert.ok(resumeLike[0].spans.some((s) => s.bold && s.text.includes('50+ issues')));
    assert.equal(resumeLike[0].spans[0].fontSize, 10);
    assert.equal(resumeLike[0].spans[0].fontFamily, 'serif');
  }
  assert.equal(resumeLike[1].type, 'paragraph');
  if (resumeLike[1].type === 'paragraph') {
    assert.ok(resumeLike[1].spans.some((s) => s.italic && s.text.includes('Edopia')));
  }

  // Verify binary SFNT head + OS/2 parser detects Bold (700) & Italic flags accurately.
  const fakeSfnt = new Uint8Array(12 + 32 + 46 + 64);
  const dv = new DataView(fakeSfnt.buffer);
  dv.setUint32(0, 0x00010000, false);
  dv.setUint16(4, 2, false);
  // Table 0: 'head' at offset 44, length 46
  fakeSfnt.set([0x68, 0x65, 0x61, 0x64], 12);
  dv.setUint32(20, 44, false);
  dv.setUint32(24, 46, false);
  dv.setUint16(44 + 44, 0x03, false); // macStyle bold + italic
  // Table 1: 'OS/2' at offset 90, length 64
  fakeSfnt.set([0x4f, 0x53, 0x2f, 0x32], 28);
  dv.setUint32(36, 90, false);
  dv.setUint32(40, 64, false);
  dv.setUint16(90 + 4, 700, false); // usWeightClass 700
  dv.setUint16(90 + 62, 0x21, false); // fsSelection Bold + Italic
  assert.deepEqual(inspectSfntFontStyle(fakeSfnt), { bold: true, italic: true, weight: 700 });

  // Verify pdf-lib FontDescriptor extraction inspects BaseFont styles cleanly.
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const samplePdf = await PDFDocument.create();
  const samplePage = samplePdf.addPage([612, 792]);
  const timesBold = await samplePdf.embedFont(StandardFonts.TimesRomanBold);
  samplePage.drawText('Test', { x: 40, y: 700, size: 12, font: timesBold });
  const descMap = await extractPdfLibFontDescriptors(await samplePdf.save());
  assert.ok(descMap.size > 0, 'extractPdfLibFontDescriptors should read embedded font dicts');

  // Verify isolated middle-dot bullet spans strip cleanly (no double bullets) and vector underlines attach to tokens.
  const stripped = stripBulletPrefixFromSpans([
    { text: '·', fontSize: 8 },
    { text: ' Developed RPCs', fontSize: 9.5 },
  ]);
  assert.equal(stripped.length, 1);
  assert.equal(stripped[0].text, 'Developed RPCs');

  const rules = extractHorizontalRulesFromOpList(
    {
      fnArray: [91],
      argsArray: [[20, [[0, 60, 498, 1, 145, 498]], [60, 498, 145, 498]]],
    },
    { save: 10, restore: 11, transform: 12, constructPath: 91 }
  );
  assert.equal(rules.length, 1);
  const underlinedBlocks = buildPdfWordBlocksFromItems(
    [
      { str: 'Awarded ', transform: [10, 0, 0, 10, 20, 500], width: 38, fontName: 'g_reg' },
      { str: 'Best Paper Award', transform: [10, 0, 0, 10, 60, 500], width: 85, fontName: 'g_reg' },
    ],
    { g_reg: { fontFamily: 'serif' } },
    rules
  );
  assert.equal(underlinedBlocks[0].type, 'paragraph');
  if (underlinedBlocks[0].type === 'paragraph') {
    const underlinedSpan = underlinedBlocks[0].spans.find((s) => s.text.includes('Best Paper Award'));
    assert.equal(underlinedSpan?.underline, true);
  }

  const blob = await buildDocxBlobFromPages(
    [
      {
        pageNum: 1,
        blocks,
        rawText: blocks.map((b) => (b.type === 'table' ? b.rows.flat().join(' ') : b.text)).join('\n'),
        wordCount: 16,
      },
    ],
    { title: 'Report', detectHeadings: true, includePageBreaks: true }
  );
  assert.ok(blob.size > 1000, 'Generated DOCX blob should be non-trivial');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(bytes[0], 0x50); // 'P'
  assert.equal(bytes[1], 0x4b); // 'K'
  const textView = new TextDecoder().decode(bytes);
  assert.ok(textView.includes('word/document.xml'), 'DOCX ZIP should contain word/document.xml');
});

test('pdfToWord extracts colors, links, table merges/fills, dividers, images, and native numbering', async () => {
  const opsTable = {
    save: 10,
    restore: 11,
    transform: 12,
    setLineWidth: 2,
    setFillRGBColor: 59,
    setStrokeRGBColor: 58,
    setFillCMYKColor: 61,
    setTextMatrix: 42,
    showText: 44,
    constructPath: 91,
    fillStroke: 24,
    stroke: 20,
    fill: 22,
  };

  const graphics = extractPdfOpListGraphics(
    {
      fnArray: [
        opsTable.setFillRGBColor,
        opsTable.setTextMatrix,
        opsTable.showText,
        opsTable.setFillCMYKColor,
        opsTable.setStrokeRGBColor,
        opsTable.setLineWidth,
        opsTable.constructPath,
        opsTable.constructPath,
        opsTable.constructPath,
        opsTable.constructPath,
      ],
      argsArray: [
        ['#1D4ED8'],
        [[1, 0, 0, 1, 50, 740]],
        [[{ unicode: 'Visit Docs' }]],
        [0.1, 0.05, 0, 0.05],
        ['#2563EB'],
        [1.5],
        [24, [[0, 46, 682, 1, 46, 706, 1, 310, 706, 1, 310, 682, 4]]],
        [22, [[0, 50, 736, 1, 50, 739, 1, 105, 739, 1, 105, 736, 4]]],
        [20, [[0, 35, 500, 1, 35, 560]]],
        [20, [[0, 40, 450, 1, 68, 450, 1, 62, 454, 1, 68, 450, 1, 62, 446]]],
      ],
    },
    opsTable
  );

  assert.equal(graphics.textColors[0]?.color, '#1D4ED8');
  assert.equal(graphics.rects.length, 1);
  assert.equal(graphics.verticalRules.length, 1);
  assert.equal(graphics.arrows[0]?.direction, 'right');

  const tinyPngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  const blocks = buildPdfWordBlocksFromItems(
    [
      { str: 'Visit Docs', transform: [11, 0, 0, 11, 50, 740], width: 55, fontName: 'g_reg' },
      { str: 'Summary Header', transform: [10, 0, 0, 10, 50, 695], width: 220, fontName: 'g_bold' },
      { str: 'Metric', transform: [10, 0, 0, 10, 50, 665], width: 40, fontName: 'g_bold' },
      { str: 'Score', transform: [10, 0, 0, 10, 220, 665], width: 35, fontName: 'g_bold' },
      { str: '1. ', transform: [10, 0, 0, 10, 50, 620], width: 12, fontName: 'g_reg' },
      { str: 'First numbered step', transform: [10, 0, 0, 10, 64, 620], width: 95, fontName: 'g_reg' },
    ],
    { g_bold: { fontFamily: 'Helvetica-Bold' }, g_reg: { fontFamily: 'Helvetica' } },
    undefined,
    {
      graphics,
      links: [{ url: 'https://example.com/docs', rect: [48, 735, 110, 752] }],
      images: [{ x: 50, y: 580, widthPt: 40, heightPt: 40, dataUrl: tinyPngDataUrl }],
    }
  );

  const linkPara = blocks.find((b) => b.type === 'paragraph' && b.text.includes('Visit Docs'));
  assert.ok(linkPara && linkPara.type === 'paragraph');
  assert.equal(linkPara.spans[0].color, '#1D4ED8');
  assert.equal(linkPara.spans[0].underline, true);
  assert.equal(linkPara.spans[0].linkUrl, 'https://example.com/docs');

  const richTable = blocks.find((b) => b.type === 'table');
  assert.ok(richTable && richTable.type === 'table' && richTable.cells);
  assert.equal(richTable.cells[0][0].colspan, 2);
  assert.equal(richTable.cells[0][0].borderColor, '#2563EB');

  const numbered = blocks.find((b) => b.type === 'list-item');
  assert.ok(numbered && numbered.type === 'list-item');
  assert.equal(numbered.numbered, true);
  assert.equal(stripNumberPrefixFromSpans(numbered.spans)[0].text, 'First numbered step');

  assert.ok(blocks.some((b) => b.type === 'image'));
  assert.ok(blocks.some((b) => b.type === 'divider' && b.orientation === 'vertical'));

  const docxBlob = await buildDocxBlobFromPages(
    [{ pageNum: 1, blocks, rawText: 'Visit Docs', wordCount: 10 }],
    { title: 'Styled Export', detectHeadings: true, includePageBreaks: false }
  );
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await docxBlob.arrayBuffer());
  const docXml = await zip.file('word/document.xml')!.async('string');
  const numberingXml = await zip.file('word/numbering.xml')?.async('string');
  assert.ok(docXml.includes('w:color w:val="1D4ED8"'), 'DOCX should preserve extracted RGB color');
  assert.ok(docXml.includes('w:hyperlink'), 'DOCX should export clickable ExternalHyperlink');
  assert.ok(docXml.includes('w:gridSpan w:val="2"'), 'DOCX should export merged table colspan');
  assert.ok(numberingXml && numberingXml.includes('decimal'), 'DOCX should write native decimal numbering');
  assert.ok(Object.keys(zip.files).some((k) => k.startsWith('word/media/')), 'DOCX should embed image media');

  // Verify table row border lines do not leak as standalone dividers, bordered columns split tight cells,
  // and whitespace gaps before links remain unstyled (preventing underscore artifacts).
  const denseGridGraphics = extractPdfOpListGraphics(
    {
      fnArray: [
        opsTable.setStrokeRGBColor,
        opsTable.constructPath,
        opsTable.constructPath,
        opsTable.constructPath,
      ],
      argsArray: [
        ['#D4D4D4'],
        [24, [[0, 48, 600, 1, 48, 650, 1, 420, 650, 1, 420, 600, 4]]],
        [20, [[0, 220, 600, 1, 220, 650]]],
        [20, [[0, 48, 625, 1, 420, 625]]],
      ],
    },
    opsTable
  );
  const denseBlocks = buildPdfWordBlocksFromItems(
    [
      { str: '+91 9425737961', transform: [10, 0, 0, 10, 50, 700], width: 70, fontName: 'g_reg' },
      { str: 'rajp@example.com', transform: [10, 0, 0, 10, 130, 700], width: 85, fontName: 'g_reg' },
      { str: 'Armenian (Eastern and Western)', transform: [9, 0, 0, 9, 52, 635], width: 162, fontName: 'g_reg' },
      { str: 'Azerbaijani', transform: [9, 0, 0, 9, 224, 635], width: 60, fontName: 'g_reg' },
      { str: 'Bosnian', transform: [9, 0, 0, 9, 52, 612], width: 45, fontName: 'g_reg' },
      { str: 'Bulgarian', transform: [9, 0, 0, 9, 224, 612], width: 55, fontName: 'g_reg' },
    ],
    { g_reg: { fontFamily: 'Helvetica' } },
    undefined,
    {
      graphics: denseGridGraphics,
      links: [{ url: 'mailto:rajp@example.com', rect: [128, 695, 220, 712] }],
    }
  );
  const contactPara = denseBlocks.find((b) => b.type === 'paragraph' && b.text.includes('rajp@example.com'));
  assert.ok(contactPara && contactPara.type === 'paragraph');
  const linkedSpan = contactPara.spans.find((s) => s.linkUrl === 'mailto:rajp@example.com');
  assert.ok(linkedSpan && linkedSpan.text === 'rajp@example.com', 'Gap space before link must remain outside linked span');

  // Verify black, non-underlined PDF links export explicit color="000000" and u="none" inside <w:hyperlink>
  // so Word/Docs do not override them back to default blue underlined style.
  const blackLinkBlob = await buildDocxBlobFromPages(
    [{ pageNum: 1, blocks: [contactPara], rawText: contactPara.text, wordCount: 2 }],
    { title: 'Black Link Export', detectHeadings: false, includePageBreaks: false }
  );
  const blackLinkZip = await JSZip.loadAsync(await blackLinkBlob.arrayBuffer());
  const blackLinkXml = await blackLinkZip.file('word/document.xml')!.async('string');
  assert.ok(blackLinkXml.includes('w:hyperlink'), 'Black link must keep w:hyperlink');
  assert.ok(blackLinkXml.includes('w:color w:val="000000"'), 'Black link must emit explicit black color');
  assert.ok(blackLinkXml.includes('w:u w:val="none"'), 'Non-underlined link must emit explicit w:u val="none"');

  const tightTable = denseBlocks.find((b) => b.type === 'table');
  assert.ok(tightTable && tightTable.type === 'table');
  assert.equal(tightTable.rows[0][0], 'Armenian (Eastern and Western)');
  assert.equal(tightTable.rows[0][1], 'Azerbaijani');
  assert.ok(!denseBlocks.some((b) => b.type === 'divider'), 'Table row borders must not leak as standalone dividers');

  // Verify partial underline on a long merged Typst line doesn't underline the entire line,
  // misaligned captions above a table stay outside, and centered left-column labels pair with right cells.
  const partialUnderlineRules = extractPdfOpListGraphics(
    {
      fnArray: [opsTable.constructPath],
      argsArray: [[20, [[0, 95, 748, 1, 165, 748]]]],
    },
    opsTable
  );
  const edgeBlocks = buildPdfWordBlocksFromItems(
    [
      {
        str: 'Awarded Best Paper Award at Scopus-indexed International Conference in 2023.',
        transform: [10, 0, 0, 10, 50, 750],
        width: 390,
        fontName: 'g_reg',
      },
      { str: 'Effective Date', transform: [9, 0, 0, 9, 50, 710], width: 65, fontName: 'g_bold' },
      { str: 'Applies Jan 1', transform: [9, 0, 0, 9, 130, 710], width: 60, fontName: 'g_reg' },
      { str: 'Test Type', transform: [9, 0, 0, 9, 50, 680], width: 45, fontName: 'g_bold' },
      { str: 'Tier 1', transform: [9, 0, 0, 9, 260, 680], width: 30, fontName: 'g_bold' },
      { str: 'Standard', transform: [9, 0, 0, 9, 260, 668], width: 42, fontName: 'g_reg' },
      { str: 'Live audio', transform: [9, 0, 0, 9, 50, 610], width: 45, fontName: 'g_bold' },
      { str: 'Real-time call', transform: [9, 0, 0, 9, 140, 610], width: 65, fontName: 'g_reg' },
      { str: 'Interactive Voice Response.', transform: [9, 0, 0, 9, 140, 594], width: 120, fontName: 'g_reg' },
      { str: 'IVR', transform: [9, 0, 0, 9, 50, 588], width: 18, fontName: 'g_bold' },
      { str: 'Score recording.', transform: [9, 0, 0, 9, 140, 582], width: 75, fontName: 'g_reg' },
    ],
    { g_bold: { fontFamily: 'Helvetica-Bold' }, g_reg: { fontFamily: 'Helvetica' } },
    undefined,
    { graphics: partialUnderlineRules }
  );
  const longPara = edgeBlocks.find((b) => b.type === 'paragraph' && b.text.includes('Scopus-indexed'));
  assert.ok(longPara && longPara.type === 'paragraph');
  assert.ok(!longPara.spans[0].underline, 'Short partial underline must not mark an entire long merged line');
  const deliveryTable = edgeBlocks.find(
    (b) => b.type === 'table' && b.rows.some((r) => r[0] === 'IVR')
  );
  assert.ok(deliveryTable && deliveryTable.type === 'table');
  const ivrRow = deliveryTable.rows.find((r) => r[0] === 'IVR');
  assert.ok(ivrRow && ivrRow[1].includes('Interactive Voice Response.') && ivrRow[1].includes('Score recording.'));

  // Verify 3-column Add-Ons table with sparse 2-segment centered rows keeps 3 columns
  // and spans cols 1..2 centered without adding a phantom 4th column.
  const addOnsBlocks = buildPdfWordBlocksFromItems(
    [
      { str: 'Effective Jan 1', transform: [9, 0, 0, 9, 50, 740], width: 65, fontName: 'g_bold' },
      { str: '| Applies immediately', transform: [9, 0, 0, 9, 175, 740], width: 80, fontName: 'g_reg' },
      { str: 'Add-On', transform: [9, 0, 0, 9, 50, 700], width: 40, fontName: 'g_bold' },
      { str: 'Live Tests', transform: [9, 0, 0, 9, 250, 700], width: 45, fontName: 'g_bold' },
      { str: 'IVR Tests', transform: [9, 0, 0, 9, 410, 700], width: 42, fontName: 'g_bold' },
      { str: 'Toll Free', transform: [9, 0, 0, 9, 50, 682], width: 45, fontName: 'g_reg' },
      { str: '$3 per test', transform: [9, 0, 0, 9, 250, 682], width: 45, fontName: 'g_reg' },
      { str: '—', transform: [9, 0, 0, 9, 410, 682], width: 8, fontName: 'g_reg' },
      { str: 'Proctoring', transform: [9, 0, 0, 9, 50, 664], width: 45, fontName: 'g_reg' },
      { str: '$20 per test — all test types', transform: [9, 0, 0, 9, 305, 664], width: 110, fontName: 'g_reg' },
    ],
    { g_bold: { fontFamily: 'Helvetica-Bold' }, g_reg: { fontFamily: 'Helvetica' } }
  );
  assert.equal(addOnsBlocks[0].type, 'paragraph', 'Misaligned subtitle line above table must remain a paragraph');
  const addOnsTbl = addOnsBlocks.find((b) => b.type === 'table');
  assert.ok(addOnsTbl && addOnsTbl.type === 'table' && addOnsTbl.cells);
  assert.equal(addOnsTbl.rows[0].length, 3, 'Must stay 3 columns without phantom column');
  assert.equal(addOnsTbl.cells[2][1].colspan, 2);
  assert.equal(addOnsTbl.cells[2][1].align, 'center');

  // Verify strikethrough rules, inline highlights, side-by-side link precision (no '|' bleed),
  // right-aligned signatures, and nested sub-bullets export cleanly to .docx.
  const richEdgeGraphics = extractPdfOpListGraphics(
    {
      fnArray: [
        opsTable.constructPath, // strikethrough line at y = y0 + 3.5 for 10pt text
        opsTable.setFillRGBColor,
        opsTable.constructPath, // compact yellow inline highlight behind 'Sale'
      ],
      argsArray: [
        [20, [[0, 50, 743.5, 1, 88, 743.5]]],
        ['#FEF08A'],
        [22, [[0, 96, 738, 1, 96, 752, 1, 132, 752, 1, 132, 738, 4]]],
      ],
    },
    opsTable
  );
  const richEdgeBlocks = buildPdfWordBlocksFromItems(
    [
      { str: '$100', transform: [10, 0, 0, 10, 50, 740], width: 38, fontName: 'g_reg' },
      { str: 'Sale', transform: [10, 0, 0, 10, 100, 740], width: 28, fontName: 'g_bold' },
      { str: 'Live', transform: [10, 0, 0, 10, 420, 710], width: 24, fontName: 'g_bold' },
      { str: '|', transform: [10, 0, 0, 10, 446, 710], width: 4, fontName: 'g_reg' },
      { str: 'GitHub', transform: [10, 0, 0, 10, 452, 710], width: 36, fontName: 'g_bold' },
      { str: '• Main bullet item text', transform: [10, 0, 0, 10, 50, 680], width: 200, fontName: 'g_reg' },
      { str: '• Nested sub-bullet detail', transform: [10, 0, 0, 10, 72, 664], width: 160, fontName: 'g_reg' },
      { str: 'Signed by Owner', transform: [10, 0, 0, 10, 405, 620], width: 85, fontName: 'g_reg' },
    ],
    { g_bold: { fontFamily: 'Helvetica-Bold' }, g_reg: { fontFamily: 'Helvetica' } },
    undefined,
    {
      graphics: richEdgeGraphics,
      links: [
        { url: 'https://live.example.com', rect: [418, 706, 446, 722] },
        { url: 'https://github.com/org/repo', rect: [450, 706, 490, 722] },
      ],
    }
  );
  const strikePara = richEdgeBlocks.find((b) => b.type === 'paragraph' && b.text.includes('$100'));
  assert.ok(strikePara && strikePara.type === 'paragraph');
  assert.equal(strikePara.spans.find((s) => s.text.includes('$100'))?.strike, true);
  assert.equal(strikePara.spans.find((s) => s.text.includes('Sale'))?.highlight, '#FEF08A');
  assert.ok(!richEdgeBlocks.some((b) => b.type === 'divider'), 'Strikethrough must not leak as <hr>');

  const multiLinkPara = richEdgeBlocks.find((b) => b.type === 'paragraph' && b.text.includes('GitHub'));
  assert.ok(multiLinkPara && multiLinkPara.type === 'paragraph');
  const pipeSpan = multiLinkPara.spans.find((s) => s.text.trim() === '|');
  assert.ok(!pipeSpan?.linkUrl, 'Separator pipe between side-by-side links must stay unlinked');
  assert.equal(multiLinkPara.spans.find((s) => s.text.includes('Live'))?.linkUrl, 'https://live.example.com');
  assert.equal(multiLinkPara.spans.find((s) => s.text.includes('GitHub'))?.linkUrl, 'https://github.com/org/repo');

  const listBlocks = richEdgeBlocks.filter((b) => b.type === 'list-item');
  assert.equal(listBlocks.length, 2);
  if (listBlocks[1].type === 'list-item') assert.equal(listBlocks[1].level, 1);

  const rightSig = richEdgeBlocks.find((b) => b.type === 'paragraph' && b.text.includes('Signed by Owner'));
  assert.ok(rightSig && rightSig.type === 'paragraph');
  assert.equal(rightSig.align, 'right');

  const richEdgeDocx = await buildDocxBlobFromPages(
    [{ pageNum: 1, blocks: richEdgeBlocks, rawText: 'edge cases', wordCount: 15 }],
    { title: 'Edge Cases', detectHeadings: true, includePageBreaks: false }
  );
  const richEdgeZip = await JSZip.loadAsync(await richEdgeDocx.arrayBuffer());
  const richEdgeXml = await richEdgeZip.file('word/document.xml')!.async('string');
  assert.ok(richEdgeXml.includes('<w:strike/>'), 'DOCX must emit <w:strike/>');
  assert.ok(richEdgeXml.includes('FEF08A'), 'DOCX must emit inline highlight shading');
  assert.ok(richEdgeXml.includes('w:val="right"'), 'DOCX must emit right alignment');
});

test('wordToPdf preserves colors, highlights, underlines, table merges/shading/borders, and native arrows', async () => {
  const docx = await import('docx');
  const {
    AlignmentType,
    BorderStyle,
    Document,
    Packer,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun,
    UnderlineType,
    WidthType,
  } = docx;

  const doc = new Document({
    numbering: {
      config: [
        {
          reference: 'num-test',
          levels: [{ level: 0, format: docx.LevelFormat.DECIMAL, text: '%1.' }],
        },
      ],
    },
    sections: [
      {
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [
              new TextRun({
                text: 'Alert A → B',
                color: 'DC2626',
                highlight: 'yellow',
                underline: { type: UnderlineType.SINGLE },
                strike: true,
                bold: true,
              }),
            ],
          }),
          new Paragraph({
            bullet: { level: 0 },
            children: [new TextRun('Bullet item one')],
          }),
          new Paragraph({
            numbering: { reference: 'num-test', level: 0 },
            children: [new TextRun('Numbered step one')],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    columnSpan: 2,
                    shading: { fill: 'E8F0FE', type: ShadingType.CLEAR, color: 'auto' },
                    borders: {
                      top: { style: BorderStyle.SINGLE, size: 12, color: '1D4ED8' },
                      bottom: { style: BorderStyle.SINGLE, size: 12, color: '1D4ED8' },
                      left: { style: BorderStyle.SINGLE, size: 12, color: '1D4ED8' },
                      right: { style: BorderStyle.SINGLE, size: 12, color: '1D4ED8' },
                    },
                    children: [new Paragraph({ children: [new TextRun({ text: 'Merged Header', color: '1D4ED8' })] })],
                  }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({ rowSpan: 2, children: [new Paragraph('Span Left')] }),
                  new TableCell({ children: [new Paragraph('Row 1 Right')] }),
                ],
              }),
              new TableRow({
                children: [new TableCell({ children: [new Paragraph('Row 2 Right')] })],
              }),
            ],
          }),
        ],
      },
    ],
  });

  const buf = await Packer.toBuffer(doc);
  const docxFile = new File([new Uint8Array(buf)], 'styled.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const parsed = await parseDocxFile(docxFile);
  assert.ok(parsed.blocks.length >= 2);
  const p0 = parsed.blocks[0];
  assert.equal(p0.type, 'paragraph');
  if (p0.type === 'paragraph') {
    assert.equal(p0.align, 'right');
    assert.equal(p0.runs[0].color, '#DC2626');
    assert.equal(p0.runs[0].highlight, '#FEF08A');
    assert.equal(p0.runs[0].underline, true);
    assert.equal(p0.runs[0].strike, true);
    assert.ok(p0.runs[0].text.includes('→'), 'Arrow glyph should stay intact');
  }

  const bulletItem = parsed.blocks.find((b) => b.type === 'list-item' && b.runs.some((r) => r.text.includes('Bullet')));
  const numberedItem = parsed.blocks.find((b) => b.type === 'list-item' && b.runs.some((r) => r.text.includes('Numbered')));
  assert.ok(bulletItem && bulletItem.type === 'list-item' && bulletItem.marker === '*');
  assert.ok(numberedItem && numberedItem.type === 'list-item' && numberedItem.marker === '1.');

  const tbl = parsed.blocks.find((b) => b.type === 'table');
  assert.ok(tbl && tbl.type === 'table' && tbl.cells);
  if (tbl && tbl.type === 'table' && tbl.cells) {
    assert.equal(tbl.cells[0][0].colspan, 2);
    assert.equal(tbl.cells[0][0].fillColor, '#E8F0FE');
    assert.equal(tbl.cells[0][0].borderColor, '#1D4ED8');
    assert.equal(tbl.cells[1][0].rowspan, 2);
    assert.equal(tbl.cells[2][0].mergedContinuation, true);
  }

  const pdfOut = await renderWordBlocksToPdf(parsed.blocks, {
    paper: 'a4',
    margin: 'normal',
    baseFontSize: 11,
    includeImages: true,
  });
  assert.equal(pdfOut.substitutedChars, 0, 'Native arrows should not trigger glyph substitution');
  assert.equal(new TextDecoder().decode(pdfOut.bytes.slice(0, 5)), '%PDF-');
});

test('excelUtils validate XLSX workbooks, parse sheets, guard formulas, and zip exports', async () => {
  assert.match((await validateExcelFile(new File([], 'empty.xlsx'))) || '', /empty/i);
  assert.match(
    (await validateExcelFile(new File(['legacy'], 'old.xls', { type: 'application/vnd.ms-excel' }))) || '',
    /legacy \.xls/i
  );
  assert.match(
    (await validateExcelFile(new File(['not-a-zip'], 'fake.xlsx'))) || '',
    /ZIP package/i
  );

  // Build a minimal valid two-sheet .xlsx package in memory using buildZipBlob.
  const xmlBlob = (xml: string) => new Blob([xml], { type: 'application/xml' });
  const xlsxBlob = await buildZipBlob([
    {
      name: '[Content_Types].xml',
      blob: xmlBlob(
        '<?xml version="1.0" encoding="UTF-8"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '</Types>'
      ),
    },
    {
      name: '_rels/.rels',
      blob: xmlBlob(
        '<?xml version="1.0" encoding="UTF-8"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '</Relationships>'
      ),
    },
    {
      name: 'xl/workbook.xml',
      blob: xmlBlob(
        '<?xml version="1.0" encoding="UTF-8"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<sheets><sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" r:id="rId2"/></sheets>' +
          '</workbook>'
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      blob: xmlBlob(
        '<?xml version="1.0" encoding="UTF-8"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
          '</Relationships>'
      ),
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      blob: xmlBlob(
        '<?xml version="1.0" encoding="UTF-8"?>' +
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
          '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Name</t></is></c><c r="C1" t="inlineStr"><is><t>Formula</t></is></c></row>' +
          '<row r="2"><c r="A2" t="inlineStr"><is><t> Asha </t></is></c><c r="B2"><v>42</v></c><c r="C2" t="inlineStr"><is><t>=CMD()</t></is></c></row>' +
          '</sheetData></worksheet>'
      ),
    },
    {
      name: 'xl/worksheets/sheet2.xml',
      blob: xmlBlob(
        '<?xml version="1.0" encoding="UTF-8"?>' +
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
          '<row r="1"><c r="A1" t="inlineStr"><is><t>Topic</t></is></c></row>' +
          '<row r="2"><c r="A2" t="inlineStr"><is><t>Verified</t></is></c></row>' +
          '</sheetData></worksheet>'
      ),
    },
  ]);

  const xlsxFile = new File([await xlsxBlob.arrayBuffer()], 'report.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  assert.equal(await validateExcelFile(xlsxFile), null);

  const sheets = await parseExcelWorkbook(await xlsxFile.arrayBuffer());
  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].name, 'Sales');
  assert.equal(sheets[1].name, 'Notes');

  const csvOut = await convertExcelSheetToOutput(sheets[0], {
    format: 'csv',
    firstRowAsHeader: true,
    skipEmptyRows: true,
    trimCells: true,
    delimiter: ',',
    protectFormulas: true,
    prettyJson: true,
  });
  assert.deepEqual(csvOut.columns, ['Name', 'Name (2)', 'Formula']);
  assert.ok(csvOut.text.includes('Asha,42,\'=CMD()'), 'Formula injection prefix and trimming should apply');

  const jsonOut = await convertExcelSheetToOutput(sheets[0], {
    format: 'json',
    firstRowAsHeader: true,
    skipEmptyRows: true,
    trimCells: true,
    delimiter: ',',
    protectFormulas: true,
    prettyJson: true,
  });
  const parsedJson = JSON.parse(jsonOut.text);
  assert.equal(parsedJson[0].Name, 'Asha');
  assert.equal(parsedJson[0]['Name (2)'], 42);

  const zipOut = await buildExcelAllSheetsZip(sheets, 'report', {
    format: 'csv',
    firstRowAsHeader: true,
    skipEmptyRows: true,
    trimCells: true,
    delimiter: ',',
    protectFormulas: true,
    prettyJson: true,
  });
  assert.equal(zipOut.exportedCount, 2);
  const zipBytes = new Uint8Array(await zipOut.blob.arrayBuffer());
  const zipText = new TextDecoder().decode(zipBytes);
  assert.ok(zipText.includes('Sales.csv') && zipText.includes('Notes.csv'));
});

test('pdfRedactUtils normalize boxes, clamp moves, map pixels, and match text spans', () => {
  // Too-tiny click (<0.6%) must be ignored cleanly
  assert.equal(normalizeRedactionBox(10, 10, 10.2, 10.2, 1, 'tiny'), null);

  // Reverse corner drag normalizes top-left + width/height within [0..100] and preserves per-box fill
  const box = normalizeRedactionBox(40, 60, 15, 20, 2, 'b1', 'manual', '#ffffff');
  assert.ok(box);
  assert.deepEqual(box, {
    id: 'b1',
    pageNum: 2,
    xPct: 15,
    yPct: 20,
    wPct: 25,
    hPct: 40,
    fillHex: '#ffffff',
    source: 'manual',
  });

  // Moving beyond edge clamps safely inside page bounds
  const moved = moveRedactionBox(box!, 90, 90);
  assert.equal(moved.xPct, 75);
  assert.equal(moved.yPct, 60);

  // Canvas pixel mapping adds 1px safety bleed inside bounds
  const px = boxToCanvasPixels(box!, 1000, 1000);
  assert.deepEqual(px, { x: 149, y: 199, width: 252, height: 402 });

  // Case-insensitive phrase match spanning multiple PDF tokens computes accurate percentage box
  const hits = findTextRedactionBoxes(
    [
      { str: 'Account ', transform: [12, 0, 0, 12, 60, 700], width: 45 },
      { str: 'SSN: ', transform: [12, 0, 0, 12, 105, 700], width: 30 },
      { str: '123-45', transform: [12, 0, 0, 12, 136, 700], width: 40 },
      { str: '-6789', transform: [12, 0, 0, 12, 176, 700], width: 30 },
    ],
    600,
    800,
    1,
    '123-45-6789'
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0].pageNum, 1);
  assert.ok(hits[0].xPct > 20 && hits[0].xPct < 24);
  assert.ok(hits[0].wPct > 11 && hits[0].wPct < 14);
  assert.ok(hits[0].yPct > 10 && hits[0].yPct < 14);
});

test('pdfCompareUtils compute line/word diffs, apply ignore options, and build reports', async () => {
  assert.equal(normalizeCompareText('  Hello   world \r\n\n  Next line  ', true), 'Hello world\nNext line');

  const lineChanges = await computeTextChanges(
    'Clause 1\nOld payment term\nClause 3',
    'Clause 1\nNew payment term\nClause 3',
    { granularity: 'line', ignoreCase: false, ignoreWhitespace: true }
  );
  assert.ok(lineChanges.some((c) => c.removed && c.value.includes('Old payment term')));
  assert.ok(lineChanges.some((c) => c.added && c.value.includes('New payment term')));

  const caseIgnored = await computeTextChanges('Hello World', 'hello   world', {
    granularity: 'line',
    ignoreCase: true,
    ignoreWhitespace: true,
  });
  assert.ok(caseIgnored.every((c) => !c.added && !c.removed));

  const wordDiff = await computeTextChanges('Total due is $100 today.', 'Total due is $250 today.', {
    granularity: 'word',
    ignoreCase: false,
    ignoreWhitespace: false,
  });
  assert.ok(wordDiff.some((c) => c.removed && c.value.includes('100')));
  assert.ok(wordDiff.some((c) => c.added && c.value.includes('250')));

  const pagesA = [
    { pageNum: 1, text: 'Header line\nSame content' },
    { pageNum: 2, text: 'Original section text' },
  ];
  const pagesB = [
    { pageNum: 1, text: 'Header line\nSame content' },
    { pageNum: 2, text: 'Revised section text' },
    { pageNum: 3, text: 'Added appendix page' },
  ];

  const perPageAll = await comparePdfPages(pagesA, pagesB, {
    mode: 'per-page',
    granularity: 'line',
    ignoreCase: false,
    ignoreWhitespace: true,
    onlyChangedPages: false,
  });
  assert.equal(perPageAll.identical, false);
  assert.equal(perPageAll.comparedUnits, 3);
  assert.equal(perPageAll.changedUnits, 2);
  assert.equal(perPageAll.unchangedUnits, 1);
  assert.equal(perPageAll.sections[0].status, 'unchanged');
  assert.equal(perPageAll.sections[1].status, 'modified');
  assert.equal(perPageAll.sections[2].status, 'added');

  const perPageFiltered = await comparePdfPages(pagesA, pagesB, {
    mode: 'per-page',
    granularity: 'line',
    ignoreCase: false,
    ignoreWhitespace: true,
    onlyChangedPages: true,
  });
  assert.equal(perPageFiltered.sections.length, 2);
  assert.equal(perPageFiltered.sections[0].pageNum, 2);

  const wholeDoc = await comparePdfPages(pagesA, pagesB, {
    mode: 'whole-doc',
    granularity: 'word',
    ignoreCase: true,
    ignoreWhitespace: true,
    onlyChangedPages: false,
  });
  assert.equal(wholeDoc.comparedUnits, 1);
  assert.equal(wholeDoc.sections[0].label, 'Full Document');

  const mdReport = buildPdfDiffReport(perPageFiltered, 'md', 'draft-v1.pdf', 'draft-v2.pdf');
  assert.ok(mdReport.includes('# PDF Text Comparison Report'));
  assert.ok(mdReport.includes('draft-v1.pdf') && mdReport.includes('Added appendix page'));
  assert.ok(!mdReport.includes('--'));

  const txtReport = buildPdfDiffReport(perPageFiltered, 'txt', 'draft-v1.pdf', 'draft-v2.pdf');
  assert.ok(txtReport.includes('PDF TEXT COMPARISON REPORT'));
  assert.ok(txtReport.includes('+ Revised section text'));
});

test('suggestMergeResolutionId matches largest clip dimensions up to 720p', () => {
  assert.equal(suggestMergeResolutionId([]), '720p');
  assert.equal(
    suggestMergeResolutionId([{ width: 640, height: 360 }, { width: 854, height: 480 }]),
    '480p'
  );
  assert.equal(
    suggestMergeResolutionId([{ width: 640, height: 360 }, { width: 1920, height: 1080 }]),
    '720p'
  );
  assert.equal(
    suggestMergeResolutionId([{ width: 720, height: 1280 }, { width: 640, height: 360 }]),
    'vertical'
  );
  assert.equal(suggestMergeResolutionId([{ width: 1080, height: 1080 }]), 'square');
});

test('resolveOptionalPageRange handles blank and custom page ranges safely', () => {
  assert.deepEqual(resolveOptionalPageRange('', 4), { pages: [1, 2, 3, 4] });
  assert.deepEqual(resolveOptionalPageRange('   ', 3), { pages: [1, 2, 3] });
  assert.deepEqual(resolveOptionalPageRange('1-2, 4', 5), { pages: [1, 2, 4] });
  const bad = resolveOptionalPageRange('2-8', 5);
  assert.ok(bad.error && bad.error.includes('out of bounds'));

  const jobSrc = readFileSync(resolve(CLIENT_ROOT, 'src/lib/useToolJob.ts'), 'utf8');
  assert.ok(jobSrc.includes('currentKey !== null'), 'Empty settingsKey must still mark prior snapshot stale');
});

test('buildAudioConcatFilter and PDF_MARGIN_PRESETS produce expected filter strings and margins', () => {
  const noGap = buildAudioConcatFilter(3, 0);
  assert.ok(!noGap.includes('apad='));
  assert.ok(noGap.endsWith('[a0][a1][a2]concat=n=3:v=0:a=1[outa]'));

  const gapped = buildAudioConcatFilter(3, 1.5);
  assert.ok(gapped.includes('[0:a]') && gapped.includes(',apad=pad_len=66150[a0]'));
  assert.ok(gapped.includes('[1:a]') && gapped.includes(',apad=pad_len=66150[a1]'));
  assert.ok(!gapped.includes(',apad=pad_len=66150[a2]'));

  const clampedMax = buildAudioConcatFilter(2, 10);
  assert.ok(clampedMax.includes(',apad=pad_len=132300[a0]'));

  assert.equal(PDF_MARGIN_PRESETS.none.marginPt, 0);
  assert.equal(PDF_MARGIN_PRESETS.narrow.marginPt, 12);
  assert.equal(PDF_MARGIN_PRESETS.normal.marginPt, 24);
});

test('computeCombinedImageLayout swaps dimensions on 90-degree rotation and computes gaps', () => {
  const horiz = computeCombinedImageLayout(
    [
      { width: 200, height: 100, rotateDeg: 0 },
      { width: 200, height: 100, rotateDeg: 90 },
    ],
    'horizontal',
    5
  );
  // Second image rotated 90 deg becomes 100x200; baseCross = 200 => gap = 10
  assert.equal(horiz.gapPx, 10);
  assert.equal(horiz.fullW, 310);
  assert.equal(horiz.fullH, 200);
  assert.equal(horiz.placements[0].y, 50);
  assert.equal(horiz.placements[1].x, 210);

  const vert = computeCombinedImageLayout(
    [
      { width: 100, height: 50, rotateDeg: 90 },
      { width: 120, height: 60, rotateDeg: 0 },
    ],
    'vertical',
    0
  );
  assert.equal(vert.fullW, 120);
  assert.equal(vert.fullH, 160);
  assert.equal(vert.placements[0].x, 35);
  assert.equal(vert.placements[1].y, 100);
});

test('clampVideoCropRect enforces even coordinates inside video frame bounds', () => {
  const vertical = clampVideoCropRect({ x: 219, y: 3, w: 203, h: 360 }, 640, 360);
  assert.deepEqual(vertical, { x: 218, y: 0, w: 202, h: 360 });
  assert.equal(vertical.x % 2, 0);
  assert.equal(vertical.y % 2, 0);
  assert.equal(vertical.w % 2, 0);
  assert.equal(vertical.h % 2, 0);

  const clampedRight = clampVideoCropRect({ x: 500, y: 200, w: 400, h: 300 }, 640, 360);
  assert.deepEqual(clampedRight, { x: 240, y: 60, w: 400, h: 300 });
});

test('watermarkUtils snap angles and compute safe non-clipping tiled grid centers', () => {
  assert.equal(snapWatermarkAngle(42), 45);
  assert.equal(snapWatermarkAngle(-93), -90);
  assert.equal(snapWatermarkAngle(2, false), 0);
  assert.equal(snapWatermarkAngle(18, false), 18);
  assert.equal(snapWatermarkAngle(18, true), 15);
  assert.equal(clampWatermarkPct(120, 8, 92), 92);
  assert.equal(clampWatermarkFontPx(2500), 2500);
  assert.equal(clampWatermarkFontPx(9999), 5000);
  assert.equal(clampWatermarkFontPt(2), 4);
  assert.equal(clampWatermarkFontPt(400), 400);

  const grid = computeWatermarkTileGrid(595, 842, 160, 32, 35);
  assert.ok(grid.cols >= 2 && grid.rows >= 2);
  for (const pt of grid.points) {
    assert.ok(pt.xPct > 10 && pt.xPct < 90, `xPct ${pt.xPct} too close to page edge`);
    assert.ok(pt.yPct > 10 && pt.yPct < 90, `yPct ${pt.yPct} too close to page edge`);
  }
});

test('buildVideoSpeedArgs normalizes PTS timestamps and applies -shortest for stream parity', () => {
  const reencode = buildVideoSpeedArgs({
    inputName: 'in.mp4',
    outputName: 'out.mp4',
    outputFormat: 'mp4',
    speed: 1.5,
    muteAudio: false,
    encodeMode: 'smaller',
  });
  const vfIdx = reencode.indexOf('-vf');
  assert.ok(vfIdx !== -1 && reencode[vfIdx + 1].includes('0.666667*(PTS-STARTPTS)'));
  const afIdx = reencode.indexOf('-af');
  assert.ok(afIdx !== -1 && reencode[afIdx + 1].startsWith('asetpts=PTS-STARTPTS,atempo=1.5'));
  assert.ok(reencode.includes('-shortest'));

  const mutedCopy = buildVideoSpeedArgs({
    inputName: 'in.mp4',
    outputName: 'out.mp4',
    outputFormat: 'mp4',
    speed: 4,
    muteAudio: true,
    encodeMode: 'copy',
  });
  assert.ok(mutedCopy.includes('-itsscale') && mutedCopy.includes('0.25'));
  assert.ok(mutedCopy.includes('-an'));

  const boomAudio = buildBoomerangFilterComplex(true);
  assert.ok(boomAudio.includes('asplit[a0][a1]') && boomAudio.includes('areverse[ar]') && boomAudio.includes('a=1[vout][aout]'));
  const boomSilent = buildBoomerangFilterComplex(false);
  assert.ok(boomSilent.includes('a=0[vout]'));
});

test('audio and PDF metadata helpers strip tags/dates cleanly and sync XMP', async () => {
  const stripArgs = buildAudioMetadataArgs('in.mp3', 'out.mp3', { title: 'x' }, true);
  assert.deepEqual(stripArgs, ['-i', 'in.mp3', '-map', '0:a', '-map_metadata', '-1', '-c', 'copy', 'out.mp3']);

  const { PDFDocument, PDFName, PDFRawStream } = await import('pdf-lib');
  const seed = await PDFDocument.create();
  seed.addPage([200, 200]);
  seed.setTitle('Secret Draft');
  seed.setAuthor('Alice');
  seed.setCreationDate(new Date('2024-01-01T00:00:00Z'));
  seed.setModificationDate(new Date('2024-02-01T00:00:00Z'));
  const seedBytes = await seed.save();

  const updated = await applyPdfMetadata(seedBytes, {
    mode: 'update',
    tags: {
      title: 'Public Release & <Notes>',
      author: 'Bob',
      subject: 'Summary',
      keywords: 'pdf, clean',
      creator: 'RazWebTools',
      producer: 'pdf-lib',
    },
  });
  const docUpdated = await PDFDocument.load(updated.bytes, { updateMetadata: false });
  assert.equal(docUpdated.getTitle(), 'Public Release & <Notes>');
  assert.equal(docUpdated.getAuthor(), 'Bob');
  const xmpRef = docUpdated.catalog.get(PDFName.of('Metadata'));
  assert.ok(xmpRef, 'Updated PDF should contain synced XMP Metadata stream');
  const xmpObj = docUpdated.context.lookup(xmpRef);
  assert.ok(xmpObj instanceof PDFRawStream);
  const xmpText = new TextDecoder().decode(xmpObj.contents);
  assert.ok(xmpText.includes('Public Release &amp; &lt;Notes&gt;'));
  assert.ok(xmpText.includes('Bob'));

  const stripped = await applyPdfMetadata(updated.bytes, { mode: 'strip' });
  const docStripped = await PDFDocument.load(stripped.bytes, { updateMetadata: false });
  assert.equal(docStripped.context.trailerInfo.Info, undefined);
  assert.equal(docStripped.catalog.get(PDFName.of('Metadata')), undefined);
  assert.equal(docStripped.getTitle(), undefined);
  assert.equal(docStripped.getAuthor(), undefined);
  assert.equal(docStripped.getCreationDate(), undefined);
  assert.equal(docStripped.getModificationDate(), undefined);
});

test('computeImageResizePlacement computes Fit, Fill, and Stretch geometry accurately', () => {
  const fit = computeImageResizePlacement(2000, 1000, 1000, 1000, 'contain');
  assert.equal(fit.drawW, 1000);
  assert.equal(fit.drawH, 500);
  assert.equal(fit.drawX, 0);
  assert.equal(fit.drawY, 250);
  assert.equal(fit.padPxY, 500);
  assert.equal(fit.croppedPxX, 0);

  const fill = computeImageResizePlacement(2000, 1000, 1000, 1000, 'cover');
  assert.equal(fill.drawW, 2000);
  assert.equal(fill.drawH, 1000);
  assert.equal(fill.drawX, -500);
  assert.equal(fill.drawY, 0);
  assert.equal(fill.croppedPxX, 1000);
  assert.equal(fill.padPxY, 0);

  const stretch = computeImageResizePlacement(2000, 1000, 1000, 1000, 'stretch');
  assert.equal(stretch.drawW, 1000);
  assert.equal(stretch.drawH, 1000);
  assert.equal(stretch.drawX, 0);
  assert.equal(stretch.drawY, 0);

  assert.ok(IMAGE_RESIZE_PRESETS.some((p) => p.group === 'social' && p.w === 1080 && p.h === 1080));
  assert.ok(IMAGE_RESIZE_PRESETS.some((p) => p.group === 'print' && p.detail === '300 DPI'));
});

test('PostHog telemetry sanitizers redact quoted/unquoted filenames and local paths', () => {
  assert.equal(
    sanitizeTelemetryError('Unable to decode "My Secret Passport.pdf" in this browser.'),
    'Unable to decode "[redacted]" in this browser.'
  );
  assert.equal(
    sanitizeTelemetryError("Could not read 'tax return 2027.xlsx'"),
    "Could not read '[redacted]'"
  );
  assert.equal(
    sanitizeTelemetryError('Could not decode image: passport_2027.jpg'),
    'Could not decode image: [redacted-file]'
  );
  assert.equal(
    sanitizeTelemetryError('Failed to open C:\\Users\\Alice\\Documents\\contract.pdf'),
    'Failed to open [redacted-path]'
  );
  assert.equal(
    sanitizeTelemetryError('Failed to open /Users/alice/Downloads/private_scan.pdf'),
    'Failed to open [redacted-path]'
  );
  assert.equal(
    sanitizeTelemetryError("Can't decode this .pdf file."),
    "Can't decode this .pdf file."
  );

  const failedEvent = sanitizePosthogEvent({
    event: 'tool_processing_failed',
    properties: { error_message: 'Bad file: bank_statement.pdf', output_format: 'pdf' },
  });
  assert.equal(failedEvent.properties?.error_message, 'Bad file: [redacted-file]');
  assert.equal(failedEvent.properties?.output_format, 'pdf');

  const excEvent = sanitizePosthogEvent({
    event: '$exception',
    properties: {
      $exception_message: 'Could not decode image: id_card.png',
      $exception_values: ['Unable to open "My Resume.pdf"'],
      $exception_list: [{ type: 'Error', value: 'Read /Users/bob/Desktop/report.docx failed' }],
    },
  });
  assert.equal(excEvent.properties?.$exception_message, 'Could not decode image: [redacted-file]');
  assert.deepEqual(excEvent.properties?.$exception_values, ['Unable to open "[redacted]"']);
  assert.deepEqual(excEvent.properties?.$exception_list, [
    { type: 'Error', value: 'Read [redacted-path] failed' },
  ]);

  const logRecord = sanitizePosthogLog({
    body: 'failed on secret.pdf',
    attributes: { error_message: 'Worksheet "Payroll Q4" has no rows' },
  });
  assert.equal(logRecord.body, 'failed on [redacted-file]');
  assert.equal(logRecord.attributes?.error_message, 'Worksheet "[redacted]" has no rows');

  const pdfBuilderSrc = readFileSync(resolve(CLIENT_ROOT, 'src/lib/pdfBuilder.ts'), 'utf8');
  assert.ok(
    !pdfBuilderSrc.includes('Could not decode image: ${file.name}'),
    'pdfBuilder.ts must not interpolate raw file.name into Error'
  );
  const posthogSrc = readFileSync(resolve(CLIENT_ROOT, 'src/lib/posthog.ts'), 'utf8');
  assert.ok(posthogSrc.includes('before_send:'), 'posthog.ts must configure before_send');
  assert.ok(posthogSrc.includes('beforeSend:'), 'posthog.ts must configure logs.beforeSend');

  // Diagnostic context: keeps error_type, source, stage, safe frame, and sanitized raw_error
  const chromeErr = new TypeError('Invalid data found in secret_doc.pdf');
  chromeErr.stack =
    'TypeError: Invalid data found in secret_doc.pdf\n    at encodePdf (https://razwebtools.pages.dev/assets/pdf-abc123.js?v=1:42:17)\n    at run (https://razwebtools.pages.dev/assets/index.js:10:5)';
  const ctx = buildTelemetryErrorContext(chromeErr, 'tool-job', 'Compressing page 3...', 'Friendly message');
  assert.deepEqual(ctx, {
    error_type: 'TypeError',
    error_source: 'tool-job',
    error_stage: 'Compressing page 3...',
    error_location: 'encodePdf @ pdf-abc123.js:42:17',
    raw_error: 'Invalid data found in [redacted-file]',
  });

  const ffErr = new RangeError('Bad value');
  ffErr.stack = 'parseSheet@https://razwebtools.pages.dev/assets/excel-99.js:8:12\n';
  const ffCtx = buildTelemetryErrorContext(ffErr, 'image-batch', 'zip', 'Bad value');
  assert.equal(ffCtx.error_location, 'parseSheet @ excel-99.js:8:12');
  assert.equal(ffCtx.raw_error, undefined);

  const scrubbedCtxEvent = sanitizePosthogEvent({
    event: 'tool_processing_failed',
    properties: {
      error_message: 'Failed',
      raw_error: 'Cannot read /Users/alice/Downloads/tax.pdf',
      error_stage: 'Reading "private report.pdf"',
    },
  });
  assert.equal(scrubbedCtxEvent.properties?.raw_error, 'Cannot read [redacted-path]');
  assert.equal(scrubbedCtxEvent.properties?.error_stage, 'Reading "[redacted]"');
});
