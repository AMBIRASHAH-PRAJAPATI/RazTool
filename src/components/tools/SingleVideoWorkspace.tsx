import { useCallback, useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { AlertTriangle, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { useVideoMetadataTimeout } from '@/lib/useVideoMetadataGuard';
import {
  VIDEO_FORMAT_META,
  type VideoOutputFormat,
  getVideoExtension,
  validateVideoFile,
} from '@/lib/videoUtils';
import {
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  ResultMediaCompare,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

export interface LoadedVideoMeta {
  file: File;
  previewUrl: string;
  duration: number;
  width: number;
  height: number;
}

interface SingleVideoWorkspaceProps {
  actionLabel: string;
  actionIcon: React.ReactNode;
  outputSuffix: string;
  formats?: VideoOutputFormat[];
  defaultFormat?: VideoOutputFormat;
  /** Extra serialized settings from child tool so changing any control invalidates old results. */
  settingsKey?: string;
  /** Live playback speed synced to the source video preview player (default 1). */
  previewPlaybackRate?: number;
  /** Return an error string to block processing before starting FFmpeg. */
  validateBeforeProcess?: (meta: LoadedVideoMeta) => string | null;
  onVideoLoaded?: (meta: LoadedVideoMeta) => void;
  /** Optional handler to reset child tool controls while keeping the loaded video. */
  onResetSettings?: (meta: LoadedVideoMeta) => void;
  buildFFmpegArgs: (params: {
    inputName: string;
    outputName: string;
    outputFormat: VideoOutputFormat;
    meta: LoadedVideoMeta;
  }) => string[];
  /** Optional custom multi-pass FFmpeg execution (overrides single-pass `buildFFmpegArgs`). */
  executeCustom?: (ctx: {
    inputFile: File;
    meta: LoadedVideoMeta;
    outputFormat: VideoOutputFormat;
    setStatus: (text: string) => void;
    setProgress: (pct: number | null) => void;
    isCancelled: () => boolean;
  }) => Promise<Blob>;
  renderPreviewToolbar?: (meta: LoadedVideoMeta) => React.ReactNode;
  renderPreviewOverlay?: (meta: LoadedVideoMeta) => React.ReactNode;
  renderControls: (ctx: {
    meta: LoadedVideoMeta;
    videoRef: React.RefObject<HTMLVideoElement | null>;
    outputFormat: VideoOutputFormat;
    setOutputFormat: (fmt: VideoOutputFormat) => void;
    processing: boolean;
  }) => React.ReactNode;
}

const DEFAULT_VIDEO_FORMATS: VideoOutputFormat[] = ['mp4', 'webm'];

const SingleVideoWorkspace: React.FC<SingleVideoWorkspaceProps> = ({
  actionLabel,
  actionIcon,
  outputSuffix,
  formats = DEFAULT_VIDEO_FORMATS,
  defaultFormat = formats[0],
  settingsKey: childSettingsKey = '',
  previewPlaybackRate = 1,
  validateBeforeProcess,
  onVideoLoaded,
  onResetSettings,
  buildFFmpegArgs,
  executeCustom,
  renderPreviewToolbar,
  renderPreviewOverlay,
  renderControls,
}) => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const previewUrlMgr = useObjectUrl();
  const [meta, setMeta] = useState<LoadedVideoMeta | null>(null);
  const [outputFormat, setOutputFormat] = useState<VideoOutputFormat>(defaultFormat);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const job = useToolJob<{ format: VideoOutputFormat }>();

  const fullSettingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${sourceFile.lastModified}:${outputFormat}:${childSettingsKey}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(fullSettingsKey);
  }, [fullSettingsKey, job.syncSettingsKey]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.playbackRate = Math.max(0.25, Math.min(4, previewPlaybackRate));
    el.preservesPitch = true;
  }, [previewPlaybackRate, previewUrlMgr.url]);

  const handleFileSelected = (file: File) => {
    const err = validateVideoFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }
    job.clearResult();
    job.setError('');
    previewUrlMgr.setFromBlob(file);
    setSourceFile(file);
    setMeta(null);
  };

  const handleMetadata = () => {
    const el = videoRef.current;
    if (!el || !sourceFile || !previewUrlMgr.url) return;
    el.playbackRate = Math.max(0.25, Math.min(4, previewPlaybackRate));
    el.preservesPitch = true;
    // Nudge past frame 0 when overlay hides native controls so a paused frame always renders.
    if (renderPreviewOverlay && el.paused && el.currentTime === 0 && Number.isFinite(el.duration) && el.duration > 0.1) {
      try {
        el.currentTime = Math.min(0.1, el.duration * 0.05);
      } catch {
        // Ignore seek restrictions on streams that block initial seek.
      }
    }
    const loaded: LoadedVideoMeta = {
      file: sourceFile,
      previewUrl: previewUrlMgr.url,
      duration: Number.isFinite(el.duration) ? el.duration : 0,
      width: el.videoWidth || 640,
      height: el.videoHeight || 360,
    };
    setMeta(loaded);
    onVideoLoaded?.(loaded);
  };

  const handleProcess = async () => {
    if (!meta) return;
    const guardErr = validateBeforeProcess?.(meta);
    if (guardErr) {
      job.setError(guardErr);
      return;
    }

    const ts = Date.now();
    const inputExt = getVideoExtension(meta.file.name);
    const outMeta = VIDEO_FORMAT_META[outputFormat];
    const base = meta.file.name.replace(/\.[^.]+$/, '');
    const inputName = `vid_in_${ts}.${inputExt}`;
    const outputName = `vid_out_${ts}.${outMeta.ext}`;

    const args = buildFFmpegArgs({ inputName, outputName, outputFormat, meta });

    await job.runJob({
      settingsKey: fullSettingsKey,
      ext: outMeta.ext,
      formatLabel: outMeta.label,
      filename: `${base}_${outputSuffix}.${outMeta.ext}`,
      verifyKind: 'video',
      meta: { format: outputFormat },
      execute: ({ setStatus, setProgress, isCancelled }) =>
        executeCustom
          ? executeCustom({
              inputFile: meta.file,
              meta,
              outputFormat,
              setStatus,
              setProgress,
              isCancelled,
            })
          : runFFmpegJob({
              inputFile: meta.file,
              inputName,
              outputName,
              outputMime: outMeta.mime,
              args,
              onProgress: setProgress,
              onStatus: setStatus,
            }),
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
  };

  const handleReset = useCallback(() => {
    job.clearResult();
    job.setError('');
    previewUrlMgr.clear();
    setSourceFile(null);
    setMeta(null);
  }, [job, previewUrlMgr]);

  const failCorruptMetadata = useCallback(
    (msg: string) => {
      previewUrlMgr.clear();
      setSourceFile(null);
      setMeta(null);
      job.setError(msg);
    },
    [job, previewUrlMgr]
  );

  useVideoMetadataTimeout(
    Boolean(sourceFile && previewUrlMgr.url && !meta),
    sourceFile?.name,
    failCorruptMetadata
  );

  const outputIsLarger = Boolean(job.snapshot && sourceFile && job.snapshot.size > sourceFile.size * 1.05);

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="video"
          accept="video/*,.mp4,.webm,.mov,.mkv"
          title="Drop a local video file to load it"
          formatsLabel="MP4, WebM, MOV, MKV"
          onFileSelected={handleFileSelected}
        />
      )}

      {!sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && previewUrlMgr.url && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)}${
              meta ? ` · ${meta.width}×${meta.height} · ${formatTimeSeconds(meta.duration)}` : ' · Reading metadata...'
            }`}
            onReset={handleReset}
            onResetSettings={meta && onResetSettings ? () => onResetSettings(meta) : undefined}
            accept="video/*,.mp4,.webm,.mov,.mkv"
            onFileSelected={handleFileSelected}
          />

          {meta && renderPreviewToolbar?.(meta)}

          <div className={`flex justify-center bg-black rounded-md ${renderPreviewOverlay ? 'p-3' : 'overflow-hidden'}`}>
            <div className="relative inline-flex max-w-full">
              <video
                ref={videoRef}
                controls={!renderPreviewOverlay}
                playsInline
                preload="metadata"
                src={previewUrlMgr.url}
                onLoadedMetadata={handleMetadata}
                onError={() =>
                  failCorruptMetadata(
                    `Could not decode "${sourceFile.name}". The file may be corrupted or use an unsupported codec.`
                  )
                }
                className="w-auto max-w-full max-h-[360px] block"
              />
              {meta && renderPreviewOverlay?.(meta)}
            </div>
          </div>

          {meta && renderControls({ meta, videoRef, outputFormat, setOutputFormat, processing: job.processing })}

          {meta && (
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-3 border-t border-border">
              <div className="space-y-1.5">
                <span className="text-xs font-mono text-muted-foreground block">Output format</span>
                <div className="grid grid-cols-2 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
                  {formats.map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      aria-pressed={outputFormat === fmt}
                      disabled={job.processing}
                      onClick={() => setOutputFormat(fmt)}
                      className={`min-h-[44px] px-3.5 text-xs font-mono uppercase rounded-sm transition-colors ${
                        outputFormat === fmt
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {VIDEO_FORMAT_META[fmt].label}
                    </button>
                  ))}
                </div>
              </div>

              <Button
                type="button"
                onClick={handleProcess}
                disabled={job.processing}
                loading={job.processing}
                className="w-full sm:w-auto min-h-[44px]"
              >
                {!job.processing && actionIcon}
                {job.processing ? 'Processing…' : actionLabel}
              </Button>
            </div>
          )}
          {job.processing && (
            <ProcessingStatusBar
              status={job.statusText || 'Processing video locally…'}
              progress={job.progress}
              onCancel={() => job.cancel(resetFFmpeg)}
            />
          )}
          {sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            durationLabel={
              job.snapshot.width && job.snapshot.height
                ? `${job.snapshot.width}×${job.snapshot.height}${
                    job.snapshot.durationSec ? ` · ${formatTimeSeconds(job.snapshot.durationSec)}` : ''
                  }`
                : job.snapshot.durationSec
                  ? formatTimeSeconds(job.snapshot.durationSec)
                  : undefined
            }
            onReset={handleReset}
          />
          {outputIsLarger && sourceFile && (
            <p className="inline-flex items-start gap-2 text-xs font-mono font-medium text-warning-ink">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Output ({formatBytes(job.snapshot.size)}) is larger than your original (
                {formatBytes(sourceFile.size)}) due to container and re-encoding settings.
              </span>
            </p>
          )}
          <ResultMediaCompare
            kind="video"
            processedUrl={job.snapshot.url}
            originalUrl={previewUrlMgr.url || undefined}
            processedMetaText={formatBytes(job.snapshot.size)}
            originalMetaText={sourceFile ? formatBytes(sourceFile.size) : undefined}
          />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download {job.snapshot.formatLabel}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default SingleVideoWorkspace;
