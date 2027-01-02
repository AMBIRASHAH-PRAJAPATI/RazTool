import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { SegmentedControl } from '@/components/ui/segmented';
import { toast } from '@/components/ui/toast';
import { ActionTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useIsMobile } from '@/lib/useIsMobile';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { useVideoMetadataTimeout } from '@/lib/useVideoMetadataGuard';
import { triggerDownload } from '@/lib/utils';
import {
  VIDEO_FORMAT_META,
  type VideoOutputFormat,
  getVideoExtension,
  validateVideoFile,
} from '@/lib/videoUtils';
import {
  ResultMediaCompare,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

export interface LoadedVideoMeta {
  file: File;
  previewUrl: string;
  duration: number;
  width: number;
  height: number;
}

export interface VideoRenderCtx {
  meta: LoadedVideoMeta;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  outputFormat: VideoOutputFormat;
  setOutputFormat: (fmt: VideoOutputFormat) => void;
  processing: boolean;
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
  /** Optional count of modified child options shown as badge on CustomizeToggle. */
  customizeModifiedCount?: number;
  /** Optional Customize drawer title/description. */
  customizeTitle?: string;
  customizeDescription?: string;
  /** Hide Output format row inside Customize when the caller renders it on the main view. */
  hideFormatInCustomize?: boolean;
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
  /** Secondary controls rendered inside the collapsible Customize panel / mobile drawer. */
  renderCustomize?: (ctx: VideoRenderCtx) => React.ReactNode;
  /** Primary controls rendered flat below the video preview stage. */
  renderControls?: (ctx: VideoRenderCtx) => React.ReactNode;
  /** Optional unboxed summary line rendered below controls. */
  renderSummary?: (ctx: VideoRenderCtx) => React.ReactNode;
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
  customizeModifiedCount = 0,
  customizeTitle = 'Customize export',
  customizeDescription = 'Choose output format and encoding options.',
  hideFormatInCustomize = false,
  validateBeforeProcess,
  onVideoLoaded,
  onResetSettings,
  buildFFmpegArgs,
  executeCustom,
  renderPreviewToolbar,
  renderPreviewOverlay,
  renderCustomize,
  renderControls,
  renderSummary,
}) => {
  const isMobile = useIsMobile();
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const previewUrlMgr = useObjectUrl();
  const [meta, setMeta] = useState<LoadedVideoMeta | null>(null);
  const [outputFormat, setOutputFormat] = useState<VideoOutputFormat>(defaultFormat);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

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
    toast.success('Download started');
  };

  const handleReset = useCallback(() => {
    job.clearResult();
    job.setError('');
    previewUrlMgr.clear();
    setSourceFile(null);
    setMeta(null);
    setOutputFormat(defaultFormat);
    setCustomizeOpen(false);
  }, [defaultFormat, job, previewUrlMgr]);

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

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const outputIsLarger = Boolean(job.snapshot && sourceFile && job.snapshot.size > sourceFile.size * 1.05);
  const modifiedCount = customizeModifiedCount + (outputFormat !== defaultFormat ? 1 : 0);
  const showFormatInCustomize = !hideFormatInCustomize && formats.length > 1;
  const showCustomize = Boolean(renderCustomize || showFormatInCustomize);

  const ctx: VideoRenderCtx | null = meta
    ? { meta, videoRef, outputFormat, setOutputFormat, processing: job.processing }
    : null;

  const customizeFields = ctx ? (
    <div className="space-y-4">
      {showFormatInCustomize && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 ${
            renderCustomize || onResetSettings ? 'pb-3 border-b border-border-subtle' : ''
          }`}
        >
          <span className="text-xs font-semibold text-foreground">Output format</span>
          <div className="flex items-center gap-2">
            <SegmentedControl
              value={outputFormat}
              ariaLabel="Output format"
              size="sm"
              onValueChange={(val) => setOutputFormat(val as VideoOutputFormat)}
              options={formats.map((fmt) => ({
                value: fmt,
                label: VIDEO_FORMAT_META[fmt].label,
                disabled: job.processing,
              }))}
            />
            {onResetSettings && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={job.processing}
                onClick={() => onResetSettings(ctx.meta)}
                className="text-xs text-muted-foreground hover:text-foreground gap-1.5"
              >
                <RotateCcw className="size-3.5" />
                Reset
              </Button>
            )}
          </div>
        </div>
      )}
      {renderCustomize?.(ctx)}
    </div>
  ) : null;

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
            title="Drop a local video file to load it"
            formatsHint="MP4, WebM, MOV, MKV"
            limitHint="Runs locally in your browser"
            onFiles={(files) => {
              if (files[0]) handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {sourceFile && previewUrlMgr.url && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified Single-Row Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p
                  className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground"
                  title={sourceFile.name}
                >
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)}
                  {meta
                    ? ` · ${meta.width}×${meta.height} · ${formatTimeSeconds(meta.duration)} · ${VIDEO_FORMAT_META[outputFormat].label}`
                    : ' · Reading metadata…'}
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

                {meta && showCustomize && (
                  <CustomizeToggle
                    open={customizeOpen}
                    onToggle={() => setCustomizeOpen((v) => !v)}
                    controlsId="video-workspace-customize"
                    modifiedCount={modifiedCount}
                    className="ml-auto sm:ml-0"
                  />
                )}

                {meta &&
                  (hasFreshResult && job.snapshot ? (
                    <Button
                      type="button"
                      onClick={handleDownload}
                      className="w-full sm:w-auto sm:min-w-[148px]"
                    >
                      <CheckCircle2 className="size-4" />
                      Download {job.snapshot.formatLabel}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      loading={job.processing}
                      disabled={job.processing}
                      onClick={handleProcess}
                      className="w-full sm:w-auto sm:min-w-[148px]"
                    >
                      {!job.processing && actionIcon}
                      {actionLabel}
                    </Button>
                  ))}
              </div>
            </div>

            {meta && showCustomize && !isMobile && (
              <CollapsiblePanel open={customizeOpen} id="video-workspace-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {meta && showCustomize && isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title={customizeTitle}
                description={customizeDescription}
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {meta && renderPreviewToolbar?.(meta)}

              <div
                className={`flex justify-center bg-black rounded-lg ${
                  renderPreviewOverlay ? 'p-3' : 'overflow-hidden'
                }`}
              >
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

              {ctx &&
                (() => {
                  const controls = renderControls?.(ctx);
                  return controls ? (
                    <div className="pt-3 border-t border-border-subtle">{controls}</div>
                  ) : null;
                })()}

              {ctx &&
                (() => {
                  const summary = renderSummary?.(ctx);
                  return summary ? (
                    <div className="pt-3 border-t border-border-subtle">{summary}</div>
                  ) : null;
                })()}

              {job.snapshot && job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Settings changed. Process again to update the download.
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
                      {job.snapshot.filename} · {formatBytes(job.snapshot.size)}
                      {job.snapshot.width && job.snapshot.height
                        ? ` · ${job.snapshot.width}×${job.snapshot.height}`
                        : ''}
                      {job.snapshot.durationSec ? ` · ${formatTimeSeconds(job.snapshot.durationSec)}` : ''}
                    </p>
                  </div>
                </div>
                <ActionTooltip label={`Download ${job.snapshot.formatLabel}`}>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label={`Download ${job.snapshot.formatLabel}`}
                    onClick={handleDownload}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              {outputIsLarger && sourceFile && (
                <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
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
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Processing video…'}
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

export default SingleVideoWorkspace;
