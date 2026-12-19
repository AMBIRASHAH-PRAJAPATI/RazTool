import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  AUDIO_FORMAT_META,
  formatTimeSeconds,
  getAudioCodecArgs,
  getFileExtension,
} from '../src/lib/audioUtils.ts';
import { buildZipBlob } from '../src/lib/zipBuilder.ts';
import { MEDIA_TOOLS, getRegistrySummary } from '../src/data/toolsCatalog.ts';

const CLIENT_ROOT = resolve(import.meta.dirname, '..');

test('tool registry has unique ids/slugs, valid metadata, and matches toolDetail routes', () => {
  const summary = getRegistrySummary();
  const ids = new Set<string>();
  const slugs = new Set<string>();
  const validCategories = new Set(['audio', 'video', 'image-pdf', 'utilities']);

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
  assert.ok(summary.localCount >= 32, `Expected at least 32 local browser tools, got ${summary.localCount}`);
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
});

test('buildZipBlob outputs valid store-mode ZIP signatures and central directory', async () => {
  const payloadA = new TextEncoder().encode('hello raztool');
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

  const rrConfigSource = readFileSync(resolve(CLIENT_ROOT, 'react-router.config.ts'), 'utf8');
  assert.ok(rrConfigSource.includes("p.endsWith('/') ? p : `${p}/`"));

  assert.ok(readFileSync(resolve(CLIENT_ROOT, 'public/favicon.svg'), 'utf8').includes('<svg'));
  assert.ok(readFileSync(resolve(CLIENT_ROOT, 'public/manifest.webmanifest'), 'utf8').includes('RazTool'));
  assert.ok(readFileSync(resolve(CLIENT_ROOT, 'public/og-image.png')).byteLength > 1024);
});
