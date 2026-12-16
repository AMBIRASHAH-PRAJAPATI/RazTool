import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';

let ffmpegInstance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;

const FFMPEG_CDN_BASES = [
  'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm',
  'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm',
];

async function createAndLoadFFmpeg(): Promise<FFmpeg> {
  const ffmpeg = new FFmpeg();
  const customBase = (import.meta.env.VITE_FFMPEG_BASE_URL || '').trim().replace(/\/$/, '');
  const bases = customBase ? [customBase, ...FFMPEG_CDN_BASES] : FFMPEG_CDN_BASES;

  let lastError: unknown;
  for (const base of bases) {
    try {
      const coreURL = await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript');
      const wasmURL = await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm');
      await ffmpeg.load({ coreURL, wasmURL });
      ffmpegInstance = ffmpeg;
      return ffmpeg;
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Failed to load FFmpeg core');
}

export async function getFFmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance?.loaded) return ffmpegInstance;
  if (!loadPromise) {
    loadPromise = createAndLoadFFmpeg().catch((err) => {
      loadPromise = null;
      throw err;
    });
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

  onStatus?.('Loading FFmpeg.wasm engine...');
  const ffmpeg = await getFFmpeg();

  const progressHandler = ({ progress }: { progress: number }) => {
    if (Number.isFinite(progress)) {
      const clamped = Math.max(0, Math.min(100, Math.round(progress * 100)));
      onProgress?.(clamped);
    }
  };

  ffmpeg.on('progress', progressHandler);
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
      throw new Error(`FFmpeg exited with code ${exitCode}`);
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
    for (const item of fileList) {
      await ffmpeg.deleteFile(item.name).catch(() => {});
    }
    await ffmpeg.deleteFile(outputName).catch(() => {});
  }
}
