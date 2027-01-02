import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FilePlus2,
  RotateCcw,
  VolumeX,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { toast } from '@/components/ui/toast';
import { ActionTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { triggerDownload } from '@/lib/utils';
import { validateVideoFile } from '@/lib/videoUtils';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const MuteVideoTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [videoMeta, setVideoMeta] = useState<{ w: number; h: number; duration: number } | null>(null);
  const sourceUrl = useObjectUrl();
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const job = useToolJob<{ ext: string }>();

  const settingsKey = sourceFile ? `${sourceFile.name}:${sourceFile.size}:${sourceFile.lastModified}` : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = (file: File) => {
    const err = validateVideoFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }
    job.clearResult();
    job.setError('');
    setVideoMeta(null);
    setSourceFile(file);
    sourceUrl.setFromBlob(file);
  };

  const handleMute = async () => {
    if (!sourceFile) return;
    const extMatch = sourceFile.name.match(/\.([a-zA-Z0-9]+)$/);
    const inputExt = extMatch ? extMatch[1].toLowerCase() : 'mp4';
    const outExt = inputExt === 'webm' ? 'webm' : 'mp4';
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const inputName = `src_${Date.now()}.${inputExt}`;
    const outputName = `muted_${Date.now()}.${outExt}`;

    await job.runJob({
      settingsKey,
      ext: outExt,
      formatLabel: `${outExt.toUpperCase()} · Muted`,
      filename: `${base}_muted.${outExt}`,
      verifyKind: 'video',
      meta: { ext: outExt },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
          inputFile: sourceFile,
          inputName,
          outputName,
          outputMime: outExt === 'webm' ? 'video/webm' : 'video/mp4',
          args: ['-i', inputName, '-c:v', 'copy', '-an', outputName],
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
    sourceUrl.clear();
    setVideoMeta(null);
    setSourceFile(null);
  };

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const outExt = sourceFile?.name.toLowerCase().endsWith('.webm') ? 'WEBM' : 'MP4';

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept="video/*,.mp4,.webm,.mov,.mkv"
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
            accept="video/*,.mp4,.webm,.mov,.mkv"
            title="Drop a local video to remove audio"
            formatsHint="MP4, WebM, MOV, MKV"
            limitHint="Runs locally in your browser"
            onFiles={(files) => {
              if (files[0]) handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {sourceFile && (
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
                  {videoMeta ? ` · ${videoMeta.w}×${videoMeta.h} · ${formatTimeSeconds(videoMeta.duration)}` : ''} · {outExt}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace video">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace video"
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
                    Download {job.snapshot.ext.toUpperCase()}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing}
                    onClick={handleMute}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    {!job.processing && <VolumeX className="size-4" />}
                    Mute Video
                  </Button>
                )}
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              {sourceUrl.url && !hasFreshResult && (
                <div className="flex justify-center bg-black rounded-lg overflow-hidden">
                  <video
                    controls
                    playsInline
                    preload="metadata"
                    src={sourceUrl.url}
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth && Number.isFinite(v.duration)) {
                        setVideoMeta({ w: v.videoWidth, h: v.videoHeight, duration: v.duration });
                      }
                    }}
                    className="w-auto max-w-full max-h-[320px]"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 pt-3 border-t border-border-subtle font-mono text-xs text-muted-foreground tabular-nums">
                <span>
                  Resolution: <strong className="text-foreground">{videoMeta ? `${videoMeta.w}×${videoMeta.h}` : 'Detecting…'}</strong>
                </span>
                <span>
                  Duration: <strong className="text-foreground">{videoMeta ? formatTimeSeconds(videoMeta.duration) : 'Detecting…'}</strong>
                </span>
                <span>
                  Video: <strong className="text-foreground">{outExt} stream copy</strong>
                </span>
                <span>
                  Audio: <strong className="text-foreground">Removed (-an)</strong>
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
                <ActionTooltip label={`Download ${job.snapshot.ext.toUpperCase()}`}>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label={`Download ${job.snapshot.ext.toUpperCase()}`}
                    onClick={handleDownload}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <div className="flex justify-center bg-black rounded-lg overflow-hidden">
                <video controls src={job.snapshot.url} className="w-auto max-w-full max-h-[320px]" />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Removing audio track…'}
            progress={job.progress}
            stage="process"
            detail="Stream copying video locally"
            onCancel={() => job.cancel(resetFFmpeg)}
          />
        </div>
      )}
    </div>
  );
};

export default MuteVideoTool;
