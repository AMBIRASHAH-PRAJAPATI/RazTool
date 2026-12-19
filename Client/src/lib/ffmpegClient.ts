import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';

let ffmpegInstance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;

const FFMPEG_CDN_BASES = [
  'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm',
  'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm',
];

async function fetchToBlobUrlWithProgress(
  url: string,
  mimeType: string,
  onPercent?: (percent: number) => void
): Promise<string> {
  if (!onPercent) {
    return toBlobURL(url, mimeType);
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching ${url}`);
  }
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (!response.body || !Number.isFinite(contentLength) || contentLength <= 0) {
    const buffer = await response.arrayBuffer();
    return URL.createObjectURL(new Blob([buffer], { type: mimeType }));
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  let lastReported = -1;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(new Uint8Array(value));
      loaded += value.byteLength;
      const pct = Math.min(99, Math.round((loaded / contentLength) * 100));
      if (pct !== lastReported) {
        lastReported = pct;
        onPercent(pct);
      }
    }
  }

  onPercent(100);
  return URL.createObjectURL(new Blob(chunks, { type: mimeType }));
}

async function createAndLoadFFmpeg(onStatus?: (message: string) => void): Promise<FFmpeg> {
  const ffmpeg = new FFmpeg();
  const customBase = (import.meta.env.VITE_FFMPEG_BASE_URL || '').trim().replace(/\/$/, '');
  const bases = customBase ? [customBase, ...FFMPEG_CDN_BASES] : FFMPEG_CDN_BASES;

  let lastError: unknown;
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    let coreURL = '';
    let wasmURL = '';
    try {
      const sourceLabel =
        i === 0
          ? 'Downloading FFmpeg.wasm engine'
          : `Primary engine source unavailable — trying fallback (${i + 1}/${bases.length})`;
      onStatus?.(`${sourceLabel} (first use only, cached by browser)...`);
      coreURL = await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript');
      wasmURL = await fetchToBlobUrlWithProgress(
        `${base}/ffmpeg-core.wasm`,
        'application/wasm',
        onStatus
          ? (pct) => {
              onStatus(`${sourceLabel} (${pct}%) — cached after first download`);
            }
          : undefined
      );
      onStatus?.('Initializing local media engine...');
      await ffmpeg.load({ coreURL, wasmURL });
      ffmpegInstance = ffmpeg;
      return ffmpeg;
    } catch (err) {
      if (coreURL.startsWith('blob:')) URL.revokeObjectURL(coreURL);
      if (wasmURL.startsWith('blob:')) URL.revokeObjectURL(wasmURL);
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? new Error(`Could not load FFmpeg.wasm from any source (${lastError.message}). Check your connection and retry.`)
    : new Error('Could not load FFmpeg.wasm from any source. Check your connection and retry.');
}

export async function getFFmpeg(onStatus?: (message: string) => void): Promise<FFmpeg> {
  if (ffmpegInstance?.loaded) return ffmpegInstance;
  if (!loadPromise) {
    loadPromise = createAndLoadFFmpeg(onStatus).catch((err) => {
      loadPromise = null;
      throw err;
    });
  } else {
    onStatus?.('Waiting for FFmpeg.wasm engine...');
  }
  return loadPromise;
}

export function resetFFmpeg(): void {
  if (ffmpegInstance) {
    try {
      ffmpegInstance.terminate();
    } catch {
      // Ignore termination errors when resetting FFmpeg worker.
    }
    ffmpegInstance = null;
  }
  loadPromise = null;
}

export interface FFmpegInputFile {
  file: File;
  name: string;
}

export interface FFmpegRunOptions {
  inputFile?: File;
  inputName?: string;
  inputs?: FFmpegInputFile[];
  outputName: string;
  outputMime: string;
  args: string[];
  onProgress?: (percent: number) => void;
  onStatus?: (message: string) => void;
}

export async function runFFmpegJob({
  inputFile,
  inputName,
  inputs,
  outputName,
  outputMime,
  args,
  onProgress,
  onStatus,
}: FFmpegRunOptions): Promise<Blob> {
  const fileList: FFmpegInputFile[] =
    inputs && inputs.length > 0
      ? inputs
      : inputFile && inputName
        ? [{ file: inputFile, name: inputName }]
        : [];

  if (fileList.length === 0) {
    throw new Error('No input file provided.');
  }

  const ffmpeg = await getFFmpeg(onStatus);

  const progressHandler = ({ progress }: { progress: number }) => {
    if (Number.isFinite(progress)) {
      const clamped = Math.max(0, Math.min(100, Math.round(progress * 100)));
      onProgress?.(clamped);
    }
  };

  const recentLogs: string[] = [];
  const logHandler = ({ message }: { message: string }) => {
    const line = message?.trim();
    if (!line) return;
    recentLogs.push(line);
    if (recentLogs.length > 15) recentLogs.shift();
  };

  ffmpeg.on('progress', progressHandler);
  ffmpeg.on('log', logHandler);
  try {
    onStatus?.(
      fileList.length > 1
        ? `Reading ${fileList.length} files into local workspace...`
        : 'Reading file into local workspace...'
    );
    for (const item of fileList) {
      await ffmpeg.writeFile(item.name, await fetchFile(item.file));
    }

    onStatus?.('Processing media locally...');
    const exitCode = await ffmpeg.exec(args);
    if (exitCode !== 0) {
      const detail = recentLogs
        .filter((l) => !/^frame=|^size=/i.test(l))
        .slice(-4)
        .join(' | ');
      throw new Error(
        detail ? `FFmpeg exited with code ${exitCode}: ${detail}` : `FFmpeg exited with code ${exitCode}`
      );
    }

    const data = await ffmpeg.readFile(outputName);
    if (!(data instanceof Uint8Array)) {
      throw new Error('Unexpected FFmpeg output format.');
    }
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    return new Blob([copy.buffer], { type: outputMime });
  } finally {
    ffmpeg.off('progress', progressHandler);
    ffmpeg.off('log', logHandler);
    for (const item of fileList) {
      await ffmpeg.deleteFile(item.name).catch(() => {});
    }
    await ffmpeg.deleteFile(outputName).catch(() => {});
  }
}
