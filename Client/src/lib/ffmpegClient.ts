import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';

let ffmpegInstance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;

async function createAndLoadFFmpeg(): Promise<FFmpeg> {
  const ffmpeg = new FFmpeg();

  try {
    const coreURL = await toBlobURL('/ffmpeg/ffmpeg-core.js', 'text/javascript');
    const wasmURL = await toBlobURL('/ffmpeg/ffmpeg-core.wasm', 'application/wasm');
    await ffmpeg.load({ coreURL, wasmURL });
  } catch {
    const cdnBase = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm';
    const coreURL = await toBlobURL(`${cdnBase}/ffmpeg-core.js`, 'text/javascript');
    const wasmURL = await toBlobURL(`${cdnBase}/ffmpeg-core.wasm`, 'application/wasm');
    await ffmpeg.load({ coreURL, wasmURL });
  }

  ffmpegInstance = ffmpeg;
  return ffmpeg;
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
    } catch {}
    ffmpegInstance = null;
  }
  loadPromise = null;
}

export interface FFmpegRunOptions {
  inputFile: File;
  inputName: string;
  outputName: string;
  outputMime: string;
  args: string[];
  onProgress?: (percent: number) => void;
  onStatus?: (message: string) => void;
}

export async function runFFmpegJob({
  inputFile,
  inputName,
  outputName,
  outputMime,
  args,
  onProgress,
  onStatus,
}: FFmpegRunOptions): Promise<Blob> {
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
    onStatus?.('Reading file into local workspace...');
    await ffmpeg.writeFile(inputName, await fetchFile(inputFile));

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
    await ffmpeg.deleteFile(inputName).catch(() => {});
    await ffmpeg.deleteFile(outputName).catch(() => {});
  }
}
