import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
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
import { SliderField } from '@/components/ui/slider';
import { toast } from '@/components/ui/toast';
import { ActionTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { useIsMobile } from '@/lib/useIsMobile';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { useVideoMetadataTimeout } from '@/lib/useVideoMetadataGuard';
import { triggerDownload } from '@/lib/utils';
import { validateVideoFile } from '@/lib/videoUtils';
import FilmstripTimeline from './FilmstripTimeline';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const VideoThumbnailTool = () => {
  const isMobile = useIsMobile();
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const previewUrl = useObjectUrl();
  const [duration, setDuration] = useState(0);
  const [dimensions, setDimensions] = useState({ w: 0, h: 0 });
  const [seekSec, setSeekSec] = useState(0);
  const [format, setFormat] = useState<'png' | 'jpeg'>('png');
  const [jpgQuality, setJpgQuality] = useState(92);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const job = useToolJob<{ ext: 'png' | 'jpg' }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${seekSec.toFixed(1)}:${format}:${format === 'jpeg' ? jpgQuality : 'lossless'}`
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
    const el = videoRef.current;
    if (!el) return;
    setDuration(Number.isFinite(el.duration) ? el.duration : 0);
    setDimensions({ w: el.videoWidth || 0, h: el.videoHeight || 0 });
    setSeekSec(0);
  };

  const seekTo = (nextSec: number) => {
    const clamped = Math.max(0, Math.min(Math.max(0.1, duration), Number(nextSec.toFixed(1))));
    setSeekSec(clamped);
    if (videoRef.current) videoRef.current.currentTime = clamped;
  };

  const handleCapture = async () => {
    const el = videoRef.current;
    if (!sourceFile || !el || !el.videoWidth || !el.videoHeight) {
      job.setError('Video frame is not ready yet.');
      return;
    }

    const ext = format === 'png' ? 'png' : 'jpg';
    const mime = format === 'png' ? 'image/png' : 'image/jpeg';
    const base = sourceFile.name.replace(/\.[^.]+$/, '');

    await job.runJob({
      settingsKey,
      ext,
      formatLabel: `${ext.toUpperCase()} · ${el.videoWidth}×${el.videoHeight}`,
      filename: `${base}_frame.${ext}`,
      verifyKind: 'image',
      meta: { ext },
      execute: async ({ setStatus }) => {
        setStatus('Capturing video frame...');
        const canvas = document.createElement('canvas');
        canvas.width = el.videoWidth;
        canvas.height = el.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable.');
        ctx.drawImage(el, 0, 0, canvas.width, canvas.height);

        return new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Failed to capture frame.'))),
            mime,
            format === 'jpeg' ? jpgQuality / 100 : undefined
          );
        });
      },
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
    setDimensions({ w: 0, h: 0 });
    setSeekSec(0);
    setFormat('png');
    setJpgQuality(92);
  };

  const failCorruptMetadata = useCallback(
    (msg: string) => {
      previewUrl.clear();
      setSourceFile(null);
      setDuration(0);
      setDimensions({ w: 0, h: 0 });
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
  const modifiedCount = (format !== 'png' ? 1 : 0) + (format === 'jpeg' && jpgQuality !== 92 ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      <SliderField
        label="Frame timestamp"
        value={seekSec}
        min={0}
        max={Math.max(0.1, duration)}
        step={0.1}
        disabled={duration <= 0 || job.processing}
        formatValue={(val) => formatTimeSeconds(val)}
        onValueChange={seekTo}
      />

      <div className="space-y-3 pt-3 border-t border-border-subtle">
        <div className="flex items-center justify-between gap-2">
          <SegmentedControl
            value={format}
            ariaLabel="Image format"
            size="sm"
            onValueChange={(val) => setFormat(val as 'png' | 'jpeg')}
            options={[
              { value: 'png', label: 'PNG' },
              { value: 'jpeg', label: 'JPG' },
            ]}
          />
          {modifiedCount > 0 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setFormat('png');
                setJpgQuality(92);
              }}
              className="text-muted-foreground hover:text-foreground shrink-0"
            >
              <RotateCcw className="size-3.5" />
              Reset
            </Button>
          )}
        </div>
        {format === 'jpeg' && (
          <SliderField
            label="JPG quality"
            value={jpgQuality}
            min={50}
            max={100}
            step={2}
            unit="%"
            onValueChange={setJpgQuality}
          />
        )}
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
            title="Drop a video to capture a frame"
            formatsHint="MP4, WebM, MOV, MKV"
            limitHint="Full source resolution"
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
            {/* Unified Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)}
                  {dimensions.w > 0 ? ` · ${dimensions.w}×${dimensions.h}` : ''}
                  {duration > 0 ? ` · ${formatTimeSeconds(duration)}` : ''} · {format === 'png' ? 'PNG' : `JPG ${jpgQuality}%`}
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
                  controlsId="video-thumb-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult && job.snapshot ? (
                  <Button
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download {job.snapshot.ext.toUpperCase()}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing}
                    onClick={handleCapture}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <Camera className="size-4" />}
                    Capture frame
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="video-thumb-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize capture"
                description="Seek precisely, choose PNG or JPG, and adjust quality."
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
                  preload="auto"
                  src={previewUrl.url}
                  onLoadedMetadata={handleMetadata}
                  onError={() =>
                    failCorruptMetadata(
                      `Could not decode "${sourceFile.name}". The file may be corrupted or use an unsupported codec.`
                    )
                  }
                  onTimeUpdate={() => {
                    if (videoRef.current) setSeekSec(videoRef.current.currentTime);
                  }}
                  className="w-auto max-w-full max-h-[360px]"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 font-mono text-xs text-muted-foreground tabular-nums">
                  <span>
                    Timestamp: <strong className="text-foreground">{formatTimeSeconds(seekSec)}</strong>
                  </span>
                  <span>{format === 'png' ? 'PNG (Lossless)' : `JPG (${jpgQuality}%)`}</span>
                </div>

                {duration > 0 && (
                  <FilmstripTimeline
                    src={previewUrl.url}
                    duration={duration}
                    mode="playhead"
                    currentTime={seekSec}
                    onSeek={seekTo}
                  />
                )}
              </div>

              {job.snapshot && job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Timestamp or format changed. Capture frame again to update the download.
                </p>
              )}

              {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
            </div>
          </div>

          {hasFreshResult && job.snapshot && (
            <div className="px-4 py-4 sm:px-5 space-y-3 bg-card animate-rb-fade-in">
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
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img
                  src={job.snapshot.url}
                  alt="Extracted frame"
                  className="max-h-[300px] w-auto rounded border border-border-subtle object-contain"
                />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title="Capturing video frame…"
            progress={null}
            stage="process"
            detail="Saving full-resolution frame locally"
          />
        </div>
      )}
    </div>
  );
};

export default VideoThumbnailTool;
