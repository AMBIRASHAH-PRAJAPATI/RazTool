import { MAX_MEDIA_FILE_BYTES, getFileExtension } from './audioUtils';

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
