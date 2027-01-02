import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioLines,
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
import {
  AUDIO_FORMAT_META,
  type AudioOutputFormat,
  formatTimeSeconds,
  getAudioCodecArgs,
  getFileExtension,
} from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useIsMobile } from '@/lib/useIsMobile';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { triggerDownload } from '@/lib/utils';
import { validateVideoFile } from '@/lib/videoUtils';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const EXTRACT_FORMATS: AudioOutputFormat[] = ['mp3', 'wav', 'aac', 'ogg', 'flac'];

const AudioExtractorTool = () => {
  const isMobile = useIsMobile();
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const sourceUrl = useObjectUrl();
  const [videoMeta, setVideoMeta] = useState<{ w: number; h: number; duration: number } | null>(null);
  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>('mp3');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const job = useToolJob<{ format: AudioOutputFormat }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${sourceFile.lastModified}:${outputFormat}`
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
    setVideoMeta(null);
    sourceUrl.setFromBlob(file);
    setSourceFile(file);
  };

  const handleExtract = async () => {
    if (!sourceFile) return;
    const inputExt = getFileExtension(sourceFile.name, 'mp4');
    const outMeta = AUDIO_FORMAT_META[outputFormat];
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const inputName = `video_${Date.now()}.${inputExt}`;
    const outputName = `audio_${Date.now()}.${outMeta.ext}`;

    await job.runJob({
      settingsKey,
      ext: outMeta.ext,
      formatLabel: outMeta.label,
      filename: `${base}_audio.${outMeta.ext}`,
      verifyKind: 'audio',
      meta: { format: outputFormat },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
          inputFile: sourceFile,
          inputName,
          outputName,
          outputMime: outMeta.mime,
          args: ['-i', inputName, '-vn', ...getAudioCodecArgs(outputFormat, '192k'), outputName],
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
    setOutputFormat('mp3');
  };

  const estKbps = outputFormat === 'wav' ? 1411 : outputFormat === 'flac' ? 900 : 192;
  const estBytes = videoMeta ? Math.round((estKbps * 1000 * Math.max(1, videoMeta.duration)) / 8) : 0;
  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const modifiedCount = outputFormat !== 'mp3' ? 1 : 0;
  const outLabel = outputFormat === 'aac' ? 'M4A' : AUDIO_FORMAT_META[outputFormat].label;

  const customizeFields = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-xs font-semibold text-foreground">Output format</span>
      <SegmentedControl
        value={outputFormat}
        ariaLabel="Output audio format"
        size="sm"
        onValueChange={(val) => setOutputFormat(val as AudioOutputFormat)}
        options={EXTRACT_FORMATS.map((fmt) => ({
          value: fmt,
          label: fmt === 'aac' ? 'M4A' : AUDIO_FORMAT_META[fmt].label,
          disabled: job.processing,
        }))}
      />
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
            title="Drop a video to extract its audio"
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
                  {videoMeta ? ` · ${videoMeta.w}×${videoMeta.h} · ${formatTimeSeconds(videoMeta.duration)}` : ''} · {outLabel}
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
                  controlsId="audio-extract-customize"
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
                    Download {job.snapshot.formatLabel}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing}
                    onClick={handleExtract}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    {!job.processing && <AudioLines className="size-4" />}
                    Extract {outLabel}
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="audio-extract-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize output"
                description="Choose the extracted audio format."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {sourceUrl.url && (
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
                    className="w-auto max-w-full max-h-[280px]"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 pt-3 border-t border-border-subtle font-mono text-xs text-muted-foreground tabular-nums">
                <span>
                  Source: <strong className="text-foreground">{videoMeta ? `${videoMeta.w}×${videoMeta.h}` : 'Detecting…'}</strong>
                </span>
                <span>
                  Duration: <strong className="text-foreground">{videoMeta ? formatTimeSeconds(videoMeta.duration) : 'Detecting…'}</strong>
                </span>
                <span>
                  Output: <strong className="text-foreground">{AUDIO_FORMAT_META[outputFormat].label}</strong>
                </span>
                <span>
                  Est. size: <strong className="text-foreground">{estBytes > 0 ? `~${formatBytes(estBytes)}` : '—'}</strong>
                </span>
              </div>

              {job.snapshot && job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Format changed. Extract again to update the download.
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
                      {job.snapshot.filename} · {formatBytes(job.snapshot.size)}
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
              <audio controls src={job.snapshot.url} className="w-full" />
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Extracting audio…'}
            progress={job.progress}
            stage="process"
            detail="Separating audio track locally with FFmpeg WASM"
            onCancel={() => job.cancel(resetFFmpeg)}
          />
        </div>
      )}
    </div>
  );
};

export default AudioExtractorTool;
