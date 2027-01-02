import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  Film,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { toast } from '@/components/ui/toast';
import { ActionTooltip } from '@/components/ui/tooltip';
import { MAX_MEDIA_FILE_BYTES, formatTimeSeconds } from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { triggerDownload } from '@/lib/utils';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const GifToMp4Tool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [gifDims, setGifDims] = useState<{ w: number; h: number } | null>(null);
  const previewUrl = useObjectUrl();
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const job = useToolJob<{ ext: string }>();

  const settingsKey = sourceFile ? `${sourceFile.name}:${sourceFile.size}:${sourceFile.lastModified}` : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = (file: File) => {
    if (file.type !== 'image/gif' && !/\.gif$/i.test(file.name)) {
      job.setError(`"${file.name}": Please select a valid animated GIF (.gif) file.`);
      return;
    }
    if (file.size === 0) {
      job.setError(`"${file.name}": Selected file is empty (0 bytes).`);
      return;
    }
    if (file.size > MAX_MEDIA_FILE_BYTES) {
      job.setError(`"${file.name}": File exceeds the 250 MB browser limit.`);
      return;
    }
    job.clearResult();
    job.setError('');
    setGifDims(null);
    setSourceFile(file);
    previewUrl.setFromBlob(file);
  };

  const handleConvert = async () => {
    if (!sourceFile) return;
    const ts = Date.now();
    const inputName = `in_${ts}.gif`;
    const outputName = `out_${ts}.mp4`;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');

    await job.runJob({
      settingsKey,
      ext: 'mp4',
      formatLabel: 'MP4',
      filename: `${base}.mp4`,
      verifyKind: 'video',
      meta: { ext: 'mp4' },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
          inputFile: sourceFile,
          inputName,
          outputName,
          outputMime: 'video/mp4',
          args: [
            '-i',
            inputName,
            '-movflags',
            '+faststart',
            '-c:v',
            'libx264',
            '-preset',
            'superfast',
            '-crf',
            '24',
            '-pix_fmt',
            'yuv420p',
            '-vf',
            'scale=trunc(iw/2)*2:trunc(ih/2)*2',
            outputName,
          ],
          onProgress: setProgress,
          onStatus: setStatus,
        }),
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
    toast.success('Download started');
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    previewUrl.clear();
    setGifDims(null);
    setSourceFile(null);
  };

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const outputIsLarger = Boolean(job.snapshot && sourceFile && job.snapshot.size > sourceFile.size * 1.05);

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/gif,.gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile && (
        <div className="space-y-3">
          <FileDropzone
            kind="video"
            accept="image/gif,.gif"
            title="Drop an animated GIF to convert to MP4"
            formatsHint="GIF"
            limitHint="Runs locally in your browser"
            onFiles={(files) => {
              if (files[0]) handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {sourceFile && previewUrl.url && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)}
                  {gifDims ? ` · ${gifDims.w}×${gifDims.h}` : ''} · MP4
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace GIF">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace GIF"
                      disabled={job.processing}
                      onClick={() => replaceInputRef.current?.click()}
                    >
                      <FilePlus2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Start over">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Start over"
                      disabled={job.processing}
                      onClick={handleReset}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                {hasFreshResult && job.snapshot ? (
                  <Button
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download MP4
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing}
                    onClick={handleConvert}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    {!job.processing && <Film className="size-4" />}
                    Convert to MP4
                  </Button>
                )}
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img
                  src={previewUrl.url}
                  alt="Source GIF"
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth && img.naturalHeight) {
                      setGifDims({ w: img.naturalWidth, h: img.naturalHeight });
                    }
                  }}
                  className="max-h-[300px] w-auto rounded"
                />
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 pt-3 border-t border-border-subtle font-mono text-xs text-muted-foreground tabular-nums">
                <span>
                  Container: <strong className="text-foreground">MP4 (faststart)</strong>
                </span>
                <span>
                  Codec: <strong className="text-foreground">H.264 (CRF 24)</strong>
                </span>
                <span>
                  Dimensions:{' '}
                  <strong className="text-foreground">
                    {gifDims
                      ? `${Math.max(2, Math.floor(gifDims.w / 2) * 2)}×${Math.max(2, Math.floor(gifDims.h / 2) * 2)}`
                      : '—'}
                  </strong>
                </span>
                <span>
                  Source GIF: <strong className="text-foreground">{formatBytes(sourceFile.size)}</strong>
                </span>
              </div>

              {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
            </div>
          </div>

          {hasFreshResult && job.snapshot && (
            <div className="px-4 py-4 sm:px-5 space-y-3 bg-card animate-rb-fade-in border-t border-border-subtle">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex size-8 items-center justify-center rounded-full bg-success-soft text-success-ink shrink-0">
                    <svg className="size-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M5 13l4 4L19 7"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="rb-check-path"
                      />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">Ready to download</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                      {job.snapshot.filename} · {formatBytes(job.snapshot.size)}
                      {job.snapshot.durationSec ? ` · ${formatTimeSeconds(job.snapshot.durationSec)}` : ''}
                    </p>
                  </div>
                </div>
                <ActionTooltip label="Download MP4">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download MP4"
                    onClick={handleDownload}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              {outputIsLarger && (
                <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    MP4 output ({formatBytes(job.snapshot.size)}) is larger than the original GIF ({formatBytes(sourceFile.size)}) due to source frame rate and H.264 encoding.
                  </span>
                </p>
              )}
              <div className="flex justify-center bg-black rounded-lg overflow-hidden">
                <video controls loop autoPlay muted playsInline src={job.snapshot.url} className="w-auto max-w-full max-h-[320px]" />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Converting GIF to MP4…'}
            progress={job.progress}
            stage="process"
            detail="Encoding locally with FFmpeg WASM"
            onCancel={() => job.cancel(resetFFmpeg)}
          />
        </div>
      )}
    </div>
  );
};

export default GifToMp4Tool;
