import { MAX_MEDIA_FILE_BYTES, buildAtempoChain, getFileExtension } from './audioUtils.ts';

export type VideoOutputFormat = 'mp4' | 'webm' | 'mov';

export const VIDEO_FORMAT_META: Record<
  VideoOutputFormat,
  { label: string; ext: string; mime: string }
> = {
  mp4: { label: 'MP4', ext: 'mp4', mime: 'video/mp4' },
  webm: { label: 'WebM', ext: 'webm', mime: 'video/webm' },
  mov: { label: 'MOV', ext: 'mov', mime: 'video/quicktime' },
};

export function validateVideoFile(file: File): string | null {
  const allowedExt = /\.(mp4|webm|mov|mkv|m4v|avi)$/i.test(file.name);
  if (!file.type.startsWith('video/') && !allowedExt) {
    return 'Unsupported file type. Select an MP4, WebM, MOV, or MKV video.';
  }
  if (file.size === 0) {
    return 'Selected file is empty (0 bytes).';
  }
  if (file.size > MAX_MEDIA_FILE_BYTES) {
    return 'File exceeds the 250 MB browser safety limit.';
  }
  return null;
}

/** libx264 with yuv420p requires even width and height. */
export function makeEven(value: number): number {
  const rounded = Math.round(value);
  const even = rounded % 2 === 0 ? rounded : rounded - 1;
  return Math.max(2, even);
}

export interface VideoCropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Clamps and snaps video crop coordinates to even dimensions inside source bounds. */
export function clampVideoCropRect(
  crop: VideoCropRect,
  mediaWidth: number,
  mediaHeight: number,
  minSize = 32
): VideoCropRect {
  const maxW = makeEven(Math.max(2, mediaWidth));
  const maxH = makeEven(Math.max(2, mediaHeight));
  const minW = Math.min(maxW, makeEven(Math.max(2, minSize)));
  const minH = Math.min(maxH, makeEven(Math.max(2, minSize)));

  const w = Math.max(minW, Math.min(maxW, makeEven(crop.w)));
  const h = Math.max(minH, Math.min(maxH, makeEven(crop.h)));
  const x = Math.max(0, Math.min(maxW - w, makeEven(crop.x)));
  const y = Math.max(0, Math.min(maxH - h, makeEven(crop.y)));
  return { x, y, w, h };
}

export function getVideoCodecArgs(
  format: VideoOutputFormat,
  crf = 23,
  preset: 'ultrafast' | 'superfast' | 'veryfast' = 'ultrafast'
): string[] {
  if (format === 'webm') {
    return ['-c:v', 'libvpx', '-b:v', '1200k', '-deadline', 'realtime', '-cpu-used', '4', '-c:a', 'libvorbis'];
  }
  return [
    '-c:v',
    'libx264',
    '-preset',
    preset,
    '-crf',
    String(crf),
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
  ];
}

export function getVideoExtension(filename: string): string {
  return getFileExtension(filename, 'mp4');
}

export interface VideoMergeResolutionPreset {
  id: '720p' | '480p' | 'vertical' | 'square';
  label: string;
  w: number;
  h: number;
}

export const VIDEO_MERGE_RESOLUTIONS: VideoMergeResolutionPreset[] = [
  { id: '720p', label: '1280×720 (16:9 HD)', w: 1280, h: 720 },
  { id: '480p', label: '854×480 (16:9 SD)', w: 854, h: 480 },
  { id: 'vertical', label: '720×1280 (9:16 Vertical)', w: 720, h: 1280 },
  { id: 'square', label: '720×720 (1:1 Square)', w: 720, h: 720 },
];

/**
 * Picks the best merge preset matching the largest input clip (capped at 720p)
 * so small or portrait clips are not needlessly upscaled or letterboxed.
 */
export function suggestMergeResolutionId(
  clips: Array<{ width?: number; height?: number }>
): VideoMergeResolutionPreset['id'] {
  const sized = clips.filter(
    (c): c is { width: number; height: number } =>
      typeof c.width === 'number' &&
      c.width > 0 &&
      typeof c.height === 'number' &&
      c.height > 0
  );
  if (sized.length === 0) return '720p';

  let largest = sized[0];
  for (let i = 1; i < sized.length; i++) {
    if (sized[i].width * sized[i].height > largest.width * largest.height) {
      largest = sized[i];
    }
  }

  if (largest.height > largest.width * 1.15) return 'vertical';
  if (Math.abs(largest.width - largest.height) <= Math.max(largest.width, largest.height) * 0.15) {
    return 'square';
  }
  if (largest.width <= 960 && largest.height <= 540) return '480p';
  return '720p';
}

export type VideoSpeedEncodeMode = 'smaller' | 'quality' | 'copy';

export interface VideoSpeedArgsOptions {
  inputName: string;
  outputName: string;
  outputFormat: VideoOutputFormat;
  speed: number;
  muteAudio: boolean;
  encodeMode: VideoSpeedEncodeMode;
}

/**
 * Build FFmpeg speed arguments with normalized zero-start PTS/audio timestamps and
 * `-shortest` stream trimming so audio, video, and output duration stay tightly aligned.
 */
export function buildVideoSpeedArgs({
  inputName,
  outputName,
  outputFormat,
  speed,
  muteAudio,
  encodeMode,
}: VideoSpeedArgsOptions): string[] {
  const safeSpeed = Math.max(0.25, Math.min(4.0, Number.isFinite(speed) ? speed : 1));
  const ptsFactor = (1 / safeSpeed).toFixed(6).replace(/\.?0+$/, '');
  const audioFilter = `asetpts=PTS-STARTPTS,${buildAtempoChain(safeSpeed)}`;

  if (encodeMode === 'copy' && outputFormat === 'mp4') {
    if (muteAudio) {
      return [
        '-itsscale',
        ptsFactor,
        '-i',
        inputName,
        '-map',
        '0:v:0',
        '-c:v',
        'copy',
        '-an',
        '-movflags',
        '+faststart',
        outputName,
      ];
    }
    return [
      '-itsscale',
      ptsFactor,
      '-i',
      inputName,
      '-i',
      inputName,
      '-map',
      '0:v:0',
      '-c:v',
      'copy',
      '-map',
      '1:a?',
      '-af',
      audioFilter,
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-shortest',
      '-movflags',
      '+faststart',
      outputName,
    ];
  }

  const crf = encodeMode === 'smaller' ? 28 : 23;
  const vf = `setpts=${ptsFactor}*(PTS-STARTPTS),scale=trunc(iw/2)*2:trunc(ih/2)*2`;
  const codecArgs = getVideoCodecArgs(outputFormat, crf, 'superfast');
  const audioArgs = muteAudio
    ? ['-an']
    : ['-map', '0:v:0', '-map', '0:a?', '-af', audioFilter, '-shortest'];

  return ['-i', inputName, '-vf', vf, ...codecArgs, ...audioArgs, outputName];
}

/**
 * Build FFmpeg filter_complex graph for Boomerang (forward + reversed bounce),
 * optionally reversing and concatenating audio alongside video.
 */
export function buildBoomerangFilterComplex(withAudio: boolean): string {
  const vfBase = 'scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1';
  if (withAudio) {
    return `[0:v]${vfBase},split[v0][v1];[v1]reverse[vr];[0:a]aresample=44100,asplit[a0][a1];[a1]areverse[ar];[v0][a0][vr][ar]concat=n=2:v=1:a=1[vout][aout]`;
  }
  return `[0:v]${vfBase},split[v0][v1];[v1]reverse[vr];[v0][vr]concat=n=2:v=1:a=0[vout]`;
}
