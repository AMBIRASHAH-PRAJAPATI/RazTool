export const MAX_MEDIA_FILE_BYTES = 250 * 1024 * 1024; // 250 MB safety cap

export type AudioOutputFormat = 'mp3' | 'wav' | 'aac' | 'ogg' | 'flac';

export const AUDIO_FORMAT_META: Record<
  AudioOutputFormat,
  { label: string; ext: string; mime: string; lossy: boolean }
> = {
  mp3: { label: 'MP3', ext: 'mp3', mime: 'audio/mpeg', lossy: true },
  wav: { label: 'WAV', ext: 'wav', mime: 'audio/wav', lossy: false },
  aac: { label: 'M4A (AAC)', ext: 'm4a', mime: 'audio/mp4', lossy: true },
  ogg: { label: 'OGG', ext: 'ogg', mime: 'audio/ogg', lossy: true },
  flac: { label: 'FLAC', ext: 'flac', mime: 'audio/flac', lossy: false },
};

const OGG_QUALITY_MAP: Record<string, string> = {
  '128k': '4',
  '192k': '6',
  '320k': '9',
};

export function getAudioCodecArgs(format: AudioOutputFormat, bitrate = '192k'): string[] {
  switch (format) {
    case 'mp3':
      return ['-c:a', 'libmp3lame', '-b:a', bitrate];
    case 'wav':
      return ['-c:a', 'pcm_s16le'];
    case 'aac':
      // Package AAC inside an indexed M4A/MP4 container so browsers read exact duration & bitrate
      return ['-c:a', 'aac', '-b:a', bitrate, '-movflags', '+faststart'];
    case 'ogg':
      // Use Vorbis VBR quality mode so mono and stereo inputs both succeed without encoder rejections
      return ['-c:a', 'libvorbis', '-q:a', OGG_QUALITY_MAP[bitrate] ?? '6'];
    case 'flac':
      return ['-c:a', 'flac'];
  }
}

export function validateAudioFile(file: File): string | null {
  const allowedExt = /\.(mp3|wav|aac|m4a|ogg|flac|opus)$/i.test(file.name);
  if (!file.type.startsWith('audio/') && !allowedExt) {
    return 'Unsupported file type. Select an MP3, WAV, AAC, M4A, OGG, or FLAC audio file.';
  }
  if (file.size === 0) {
    return 'Selected file is empty (0 bytes).';
  }
  if (file.size > MAX_MEDIA_FILE_BYTES) {
    return 'File exceeds the 250 MB browser safety limit.';
  }
  return null;
}

export function getFileExtension(filename: string, fallback = 'mp3'): string {
  const match = filename.match(/\.([a-zA-Z0-9]+)$/);
  return match ? match[1].toLowerCase() : fallback;
}

export function formatTimeSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00.0';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem.toFixed(1)}`;
}

export function computeWaveformPeaks(buffer: AudioBuffer, buckets = 160): number[] {
  const channel = buffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(channel.length / buckets));
  const peaks: number[] = [];

  for (let i = 0; i < buckets; i++) {
    const start = i * blockSize;
    const end = Math.min(channel.length, start + blockSize);
    let max = 0;
    for (let j = start; j < end; j++) {
      const val = Math.abs(channel[j]);
      if (val > max) max = val;
    }
    peaks.push(max);
  }
  return peaks;
}

export function encodeAudioBufferToWav(
  buffer: AudioBuffer,
  startSec = 0,
  endSec = buffer.duration
): Blob {
  const sampleRate = buffer.sampleRate;
  const numChannels = buffer.numberOfChannels;
  const startSample = Math.max(0, Math.floor(startSec * sampleRate));
  const endSample = Math.min(buffer.length, Math.floor(endSec * sampleRate));
  const frameCount = Math.max(1, endSample - startSample);

  const bytesPerSample = 2; // 16-bit PCM
  const dataSize = frameCount * numChannels * bytesPerSample;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < frameCount; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = buffer.getChannelData(ch)[startSample + i] ?? 0;
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * FFmpeg's `atempo` filter only accepts [0.5, 2.0] per stage.
 * Chain stages cleanly to support any speed multiplier from 0.25x to 4.0x.
 */
export function buildAtempoChain(speed: number): string {
  const clamped = Math.max(0.25, Math.min(4.0, Number.isFinite(speed) ? speed : 1));
  const stages: string[] = [];
  let rem = clamped;

  while (rem < 0.5 - 1e-6) {
    stages.push('atempo=0.5');
    rem /= 0.5;
  }
  while (rem > 2.0 + 1e-6) {
    stages.push('atempo=2.0');
    rem /= 2.0;
  }
  stages.push(`atempo=${rem.toFixed(4).replace(/\.?0+$/, '')}`);
  return stages.join(',');
}

/**
 * Builds an FFmpeg filter_complex graph that concatenates `trackCount` audio inputs
 * with an optional `gapSec` (0..3s) silence pad between adjacent tracks.
 */
export function buildAudioConcatFilter(trackCount: number, gapSec = 0): string {
  const safeCount = Math.max(1, Math.floor(trackCount));
  const clampedGap = Math.max(0, Math.min(3, Number.isFinite(gapSec) ? gapSec : 0));
  const gapSamples = Math.round(clampedGap * 44100);

  const filterInputs = Array.from({ length: safeCount }, (_, idx) => {
    const padSuffix = gapSamples > 0 && idx < safeCount - 1 ? `,apad=pad_len=${gapSamples}` : '';
    return `[${idx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo${padSuffix}[a${idx}]`;
  }).join(';');

  const concatRefs = Array.from({ length: safeCount }, (_, idx) => `[a${idx}]`).join('');
  return `${filterInputs};${concatRefs}concat=n=${safeCount}:v=0:a=1[outa]`;
}

/**
 * Build FFmpeg `-c copy` metadata arguments for updating editable audio tags
 * or stripping all container metadata and attached cover-art streams.
 */
export function buildAudioMetadataArgs(
  inputName: string,
  outputName: string,
  tags: Record<string, string>,
  stripAll: boolean
): string[] {
  if (stripAll) {
    return ['-i', inputName, '-map', '0:a', '-map_metadata', '-1', '-c', 'copy', outputName];
  }
  const metadataArgs = Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]);
  return ['-i', inputName, '-c', 'copy', ...metadataArgs, outputName];
}
