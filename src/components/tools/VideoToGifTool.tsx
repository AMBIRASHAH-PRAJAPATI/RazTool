import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  Film,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { NumberField } from '@/components/ui/number-field';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { AppSelect } from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import { ActionTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useIsMobile } from '@/lib/useIsMobile';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { useVideoMetadataTimeout } from '@/lib/useVideoMetadataGuard';
import { triggerDownload } from '@/lib/utils';
import { getVideoExtension, validateVideoFile } from '@/lib/videoUtils';
import FilmstripTimeline from './FilmstripTimeline';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const VideoToGifTool = () => {
  const isMobile = useIsMobile();
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const previewUrl = useObjectUrl();
  const [duration, setDuration] = useState(0);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [startSec, setStartSec] = useState(0);
  const [clipLength, setClipLength] = useState(5);
  const [fps, setFps] = useState(12);
  const [width, setWidth] = useState(480);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const job = useToolJob<{ fps: number; width: number }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${startSec.toFixed(1)}:${clipLength.toFixed(1)}:${fps}:${width}`
    : '';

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
    setSourceFile(file);
    previewUrl.setFromBlob(file);
  };

  const handleMetadata = () => {
    const v = videoRef.current;
    const dur = v?.duration;
    if (dur && Number.isFinite(dur)) {
      setDuration(dur);
      setStartSec(0);
      setClipLength(Math.min(5, Math.max(1, Number(dur.toFixed(1)))));
    }
    if (v?.videoWidth && v?.videoHeight) {
      setVideoDims({ w: v.videoWidth, h: v.videoHeight });
    }
  };

  const handleConvert = async () => {
    if (!sourceFile) return;
    const ts = Date.now();
    const inputName = `gif_src_${ts}.${getVideoExtension(sourceFile.name)}`;
    const outputName = `out_${ts}.gif`;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const safeDur = Math.max(0.5, Math.min(15, clipLength));
    const filter = `fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`;

    await job.runJob({
      settingsKey,
      ext: 'gif',
      formatLabel: `GIF · ${fps} FPS · ${width}px`,
      filename: `${base}.gif`,
      verifyKind: 'gif',
      meta: { fps, width },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
          inputFile: sourceFile,
          inputName,
          outputName,
          outputMime: 'image/gif',
          args: ['-ss', startSec.toFixed(2), '-t', safeDur.toFixed(2), '-i', inputName, '-vf', filter, outputName],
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
    setSourceFile(null);
    setDuration(0);
    setVideoDims({ w: 0, h: 0 });
    setCustomizeOpen(false);
  };

  const failCorruptMetadata = useCallback(
    (msg: string) => {
      previewUrl.clear();
      setSourceFile(null);
      setDuration(0);
      setVideoDims({ w: 0, h: 0 });
      job.setError(msg);
    },
    [job, previewUrl]
  );

  useVideoMetadataTimeout(
    Boolean(sourceFile && previewUrl.url && duration === 0),
    sourceFile?.name,
    failCorruptMetadata
  );

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const estHeight = videoDims.w > 0 ? Math.max(1, Math.round((videoDims.h * width) / videoDims.w)) : 0;
  const estFrames = Math.round(Math.max(0.5, clipLength) * fps);
  const outputIsLarger = Boolean(job.snapshot && sourceFile && job.snapshot.size > sourceFile.size * 1.05);
  const modifiedCount = (fps !== 12 ? 1 : 0) + (width !== 480 ? 1 : 0);

  const customizeFields = (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-3 items-end">
      {duration > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:contents">
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-foreground block">Start</span>
            <NumberField
              ariaLabel="Start time in seconds"
              value={Number(startSec.toFixed(1))}
              min={0}
              max={Math.max(0, Number((duration - 0.5).toFixed(1)))}
              step={0.1}
              unit="s"
              disabled={job.processing}
              className="w-full"
              onValueChange={(val) => {
                if (!Number.isFinite(val)) return;
                setStartSec(Number(Math.max(0, Math.min(duration - 0.5, val)).toFixed(1)));
              }}
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-foreground block">Length</span>
            <NumberField
              ariaLabel="Clip length in seconds"
              value={Number(clipLength.toFixed(1))}
              min={0.5}
              max={Math.min(15, Math.max(0.5, Number((duration - startSec).toFixed(1))))}
              step={0.5}
              unit="s"
              disabled={job.processing}
              className="w-full"
              onValueChange={(val) => {
                if (!Number.isFinite(val)) return;
                const maxLen = Math.min(15, Math.max(0.5, duration - startSec));
                setClipLength(Number(Math.max(0.5, Math.min(maxLen, val)).toFixed(1)));
              }}
            />
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <span className="text-xs font-semibold text-foreground block">Frame rate (FPS)</span>
        <AppSelect
          ariaLabel="Frame rate"
          value={String(fps)}
          disabled={job.processing}
          mono
          className="w-full"
          onValueChange={(v) => setFps(Number(v))}
          options={[
            { value: '8', label: '8 FPS (Smallest)' },
            { value: '10', label: '10 FPS' },
            { value: '12', label: '12 FPS (Balanced)' },
            { value: '15', label: '15 FPS (Smooth)' },
          ]}
        />
      </div>

      <div className="space-y-1.5">
        <span className="text-xs font-semibold text-foreground block">Width</span>
        <AppSelect
          ariaLabel="GIF width"
          value={String(width)}
          disabled={job.processing}
          mono
          className="w-full"
          onValueChange={(v) => setWidth(Number(v))}
          options={[
            { value: '320', label: '320 px' },
            { value: '480', label: '480 px (Recommended)' },
            { value: '640', label: '640 px' },
          ]}
        />
      </div>
    </div>
  );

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
            title="Drop a video clip to convert to GIF"
            formatsHint="MP4, WebM, MOV, MKV"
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
                  {duration > 0 ? ` · ${formatTimeSeconds(duration)}` : ''} · {fps} FPS · {width}px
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

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((v) => !v)}
                  controlsId="video-to-gif-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult && job.snapshot ? (
                  <Button
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download GIF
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
                    Convert to GIF
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="video-to-gif-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize GIF export"
                description="Choose range timestamps, frame rate, and output width."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex justify-center bg-black rounded-lg overflow-hidden">
                <video
                  ref={videoRef}
                  controls
                  playsInline
                  preload="metadata"
                  src={previewUrl.url}
                  onLoadedMetadata={handleMetadata}
                  onError={() =>
                    failCorruptMetadata(
                      `Could not decode "${sourceFile.name}". The file may be corrupted or use an unsupported codec.`
                    )
                  }
                  className="w-auto max-w-full max-h-[320px]"
                />
              </div>

              {duration > 0 && (
                <div className="space-y-2 pt-3 border-t border-border-subtle">
                  <span className="font-mono text-xs text-muted-foreground tabular-nums block">
                    GIF range:{' '}
                    <strong className="text-foreground">
                      {formatTimeSeconds(startSec)} → {formatTimeSeconds(Math.min(duration, startSec + clipLength))} ({clipLength.toFixed(1)}s)
                    </strong>
                  </span>
                  <FilmstripTimeline
                    src={previewUrl.url}
                    duration={duration}
                    mode="range"
                    startSec={startSec}
                    endSec={Math.min(duration, startSec + clipLength)}
                    minSpanSec={0.5}
                    maxSpanSec={15}
                    disabled={job.processing}
                    onRangeChange={(s, e) => {
                      setStartSec(s);
                      setClipLength(Math.max(0.5, Number((e - s).toFixed(1))));
                    }}
                    onSeek={(t) => {
                      if (videoRef.current) videoRef.current.currentTime = t;
                    }}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 pt-3 border-t border-border-subtle font-mono text-xs text-muted-foreground tabular-nums">
                <span>
                  Dimensions: <strong className="text-foreground">{estHeight > 0 ? `${width}×${estHeight} px` : `${width}px wide`}</strong>
                </span>
                <span>
                  Length: <strong className="text-foreground">{clipLength.toFixed(1)}s</strong>
                </span>
                <span>
                  Frame rate: <strong className="text-foreground">{fps} FPS</strong>
                </span>
                <span>
                  Frames: <strong className="text-foreground">~{estFrames}</strong>
                </span>
              </div>

              {width >= 640 && fps >= 12 && (
                <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    640px GIFs at 12+ FPS often exceed the original MP4 file size. Lower width to 480px or FPS to 10 for smaller shares.
                  </span>
                </p>
              )}

              {job.snapshot && job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Settings changed. Convert again to update the GIF.
                </p>
              )}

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
                      {job.snapshot.filename} · {formatBytes(job.snapshot.size)} · {job.snapshot.formatLabel}
                    </p>
                  </div>
                </div>
                <ActionTooltip label="Download GIF">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download GIF"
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
                    GIF ({formatBytes(job.snapshot.size)}) is larger than the source video ({formatBytes(sourceFile.size)}). Lower FPS, width, or clip length to shrink it.
                  </span>
                </p>
              )}
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img src={job.snapshot.url} alt="Generated GIF" className="max-h-[320px] w-auto rounded" />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Generating GIF…'}
            progress={job.progress}
            stage="process"
            detail="Generating palette & GIF locally"
            onCancel={() => job.cancel(resetFFmpeg)}
          />
        </div>
      )}
    </div>
  );
};

export default VideoToGifTool;
