import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  Pause,
  Play,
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
  computeWaveformPeaks,
  formatTimeSeconds,
  getAudioCodecArgs,
  getFileExtension,
  validateAudioFile,
} from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useIsMobile } from '@/lib/useIsMobile';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { triggerDownload } from '@/lib/utils';
import {
  ProcessingStatusBar,
  ResultMediaCompare,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

export interface LoadedAudioMeta {
  file: File;
  duration: number;
  sampleRate: number;
  peaks: number[];
}

interface SingleAudioFilterWorkspaceProps {
  actionLabel: string;
  actionIcon: React.ReactNode;
  outputSuffix: string;
  formats?: AudioOutputFormat[];
  /** Extra serialized settings from child tool so changing any control invalidates old results. */
  settingsKey?: string;
  /** Live playback speed synced to the source preview player (default 1). */
  previewPlaybackRate?: number;
  /** Optional predicted output duration override (used by speed/silence cut tools). */
  getExpectedDurationSec?: (meta: LoadedAudioMeta) => number;
  /** Return an error string to block processing before starting FFmpeg. */
  validateBeforeProcess?: (meta: LoadedAudioMeta) => string | null;
  /** Optional count of customized child options to display on CustomizeToggle badge. */
  customizeModifiedCount?: number;
  onAudioLoaded?: (meta: LoadedAudioMeta) => void;
  buildFFmpegArgs: (params: {
    inputName: string;
    outputName: string;
    outputFormat: AudioOutputFormat;
    meta: LoadedAudioMeta;
  }) => string[];
  renderControls?: (ctx: {
    meta: LoadedAudioMeta;
    processing: boolean;
  }) => React.ReactNode;
  /** Optional secondary controls rendered inside the collapsible Customize panel/drawer. */
  renderCustomize?: (ctx: {
    meta: LoadedAudioMeta;
    processing: boolean;
  }) => React.ReactNode;
  /** Optional SVG/HTML overlay rendered on top of the waveform strip (e.g., fade ramps). */
  renderWaveformOverlay?: (meta: LoadedAudioMeta) => React.ReactNode;
}

const DEFAULT_FORMATS: AudioOutputFormat[] = ['mp3', 'wav', 'aac', 'ogg', 'flac'];

const SingleAudioFilterWorkspace: React.FC<SingleAudioFilterWorkspaceProps> = ({
  actionLabel,
  actionIcon,
  outputSuffix,
  formats = DEFAULT_FORMATS,
  settingsKey: childSettingsKey = '',
  previewPlaybackRate = 1,
  getExpectedDurationSec,
  validateBeforeProcess,
  customizeModifiedCount = 0,
  onAudioLoaded,
  buildFFmpegArgs,
  renderControls,
  renderCustomize,
  renderWaveformOverlay,
}) => {
  const isMobile = useIsMobile();
  const [meta, setMeta] = useState<LoadedAudioMeta | null>(null);
  const sourceUrl = useObjectUrl();
  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>(formats[0]);
  const [decoding, setDecoding] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const sourceAudioRef = useRef<HTMLAudioElement | null>(null);
  const waveformBarRef = useRef<HTMLDivElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const job = useToolJob<{ format: AudioOutputFormat }>();

  const fullSettingsKey = meta
    ? `${meta.file.name}:${meta.file.size}:${meta.file.lastModified}:${outputFormat}:${childSettingsKey}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(fullSettingsKey);
  }, [fullSettingsKey, job.syncSettingsKey]);

  useEffect(() => {
    const el = sourceAudioRef.current;
    if (!el) return;
    el.playbackRate = Math.max(0.25, Math.min(4, previewPlaybackRate));
    el.preservesPitch = true;
  }, [previewPlaybackRate, sourceUrl.url]);

  const handleFileSelected = async (file: File) => {
    const err = validateAudioFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    setDecoding(true);
    job.setError('');
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
      const buf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(buf);
      const loaded: LoadedAudioMeta = {
        file,
        duration: decoded.duration,
        sampleRate: decoded.sampleRate,
        peaks: computeWaveformPeaks(decoded),
      };
      job.clearResult();
      setPlaying(false);
      setPlayheadSec(0);
      setMeta(loaded);
      sourceUrl.setFromBlob(file);
      onAudioLoaded?.(loaded);
    } catch {
      job.setError(`"${file.name}" could not be decoded in your browser. Try MP3, WAV, M4A, or OGG.`);
    } finally {
      ctx?.close().catch(() => {});
      setDecoding(false);
    }
  };

  const handleProcess = async () => {
    if (!meta) return;
    const guardErr = validateBeforeProcess?.(meta);
    if (guardErr) {
      job.setError(guardErr);
      return;
    }

    const ts = Date.now();
    const inputExt = getFileExtension(meta.file.name);
    const outMeta = AUDIO_FORMAT_META[outputFormat];
    const base = meta.file.name.replace(/\.[^.]+$/, '');
    const inputName = `in_${ts}.${inputExt}`;
    const outputName = `out_${ts}.${outMeta.ext}`;

    const args = [
      ...buildFFmpegArgs({ inputName, outputName, outputFormat, meta }),
      ...getAudioCodecArgs(outputFormat, '192k'),
      outputName,
    ];

    await job.runJob({
      settingsKey: fullSettingsKey,
      ext: outMeta.ext,
      formatLabel: outMeta.label,
      filename: `${base}_${outputSuffix}.${outMeta.ext}`,
      verifyKind: 'audio',
      meta: { format: outputFormat },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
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

  const handleReset = () => {
    sourceAudioRef.current?.pause();
    setPlaying(false);
    setPlayheadSec(0);
    job.clearResult();
    job.setError('');
    sourceUrl.clear();
    setMeta(null);
    setOutputFormat(formats[0]);
  };

  const toggleSourcePreview = () => {
    const el = sourceAudioRef.current;
    if (!el || !sourceUrl.url) return;
    if (el.paused) {
      el.playbackRate = Math.max(0.25, Math.min(4, previewPlaybackRate));
      el.preservesPitch = true;
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const seekWaveform = (clientX: number) => {
    const bar = waveformBarRef.current;
    const el = sourceAudioRef.current;
    if (!bar || !meta || meta.duration <= 0) return;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const nextSec = ratio * meta.duration;
    setPlayheadSec(nextSec);
    if (el) el.currentTime = nextSec;
  };

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const modifiedCount = customizeModifiedCount + (outputFormat !== formats[0] ? 1 : 0);
  const outLabel = outputFormat === 'aac' ? 'M4A' : AUDIO_FORMAT_META[outputFormat].label;

  const customizeFields = meta ? (
    <div className="space-y-4">
      {renderCustomize && (
        <div className="pb-3 border-b border-border-subtle">
          {renderCustomize({ meta, processing: job.processing })}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-semibold text-foreground">Output format</span>
        <SegmentedControl
          value={outputFormat}
          ariaLabel="Output format"
          size="sm"
          onValueChange={(val) => setOutputFormat(val as AudioOutputFormat)}
          options={formats.map((fmt) => ({
            value: fmt,
            label: fmt === 'aac' ? 'M4A' : AUDIO_FORMAT_META[fmt].label,
            disabled: job.processing,
          }))}
        />
      </div>
    </div>
  ) : null;

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!meta && !decoding && (
        <div className="space-y-3">
          <FileDropzone
            kind="audio"
            accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
            title="Drop an audio file to load it"
            formatsHint="MP3, WAV, M4A (AAC), OGG, FLAC"
            limitHint="Runs locally in your browser"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {decoding && <ProcessingStatusBar status="Decoding audio file…" progress={null} />}

      {meta && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={meta.file.name}>
                  {meta.file.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(meta.file.size)} · {formatTimeSeconds(meta.duration)} · {meta.sampleRate} Hz · {outLabel}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace audio">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace audio"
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
                  controlsId="audio-filter-customize"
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
                    onClick={handleProcess}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    {!job.processing && actionIcon}
                    {actionLabel}
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="audio-filter-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize audio"
                description="Choose output format and additional options."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {sourceUrl.url && (
                <audio
                  ref={sourceAudioRef}
                  src={sourceUrl.url}
                  preload="metadata"
                  onLoadedMetadata={(e) => {
                    e.currentTarget.playbackRate = Math.max(0.25, Math.min(4, previewPlaybackRate));
                    e.currentTarget.preservesPitch = true;
                  }}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onTimeUpdate={(e) => setPlayheadSec(e.currentTarget.currentTime)}
                  onEnded={() => {
                    setPlaying(false);
                    setPlayheadSec(0);
                  }}
                  className="hidden"
                />
              )}

              {meta.peaks.length > 0 && (() => {
                const pct = meta.duration > 0 ? Math.max(0, Math.min(100, (playheadSec / meta.duration) * 100)) : 0;
                const visiblePeaks = meta.peaks.slice(0, 120);
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                      <div className="flex items-center gap-2 min-w-0">
                        {sourceUrl.url && (
                          <ActionTooltip label={playing ? 'Pause' : 'Play'}>
                            <Button
                              type="button"
                              size="icon"
                              variant={playing ? 'default' : 'outline'}
                              aria-label={playing ? 'Pause preview' : 'Play preview'}
                              onClick={toggleSourcePreview}
                              className="size-9 shrink-0"
                            >
                              {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                            </Button>
                          </ActionTooltip>
                        )}
                        <span>
                          Preview
                          {Math.abs(previewPlaybackRate - 1) >= 0.01
                            ? ` (${previewPlaybackRate.toFixed(2)}×)`
                            : ''}
                        </span>
                      </div>
                      <span>
                        {formatTimeSeconds(playheadSec)} / {formatTimeSeconds(meta.duration)}
                      </span>
                    </div>
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label="Audio preview waveform scrubber"
                      aria-valuemin={0}
                      aria-valuemax={Math.round(meta.duration * 10) / 10}
                      aria-valuenow={Math.round(playheadSec * 10) / 10}
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        setIsScrubbing(true);
                        seekWaveform(e.clientX);
                      }}
                      onPointerMove={(e) => {
                        if (!isScrubbing) return;
                        seekWaveform(e.clientX);
                      }}
                      onPointerUp={(e) => {
                        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                          e.currentTarget.releasePointerCapture(e.pointerId);
                        }
                        setIsScrubbing(false);
                      }}
                      onPointerCancel={(e) => {
                        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                          e.currentTarget.releasePointerCapture(e.pointerId);
                        }
                        setIsScrubbing(false);
                      }}
                      onKeyDown={(e) => {
                        const el = sourceAudioRef.current;
                        if (!meta.duration) return;
                        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                          e.preventDefault();
                          const delta = e.key === 'ArrowRight' ? 1 : -1;
                          const next = Math.max(0, Math.min(meta.duration, playheadSec + delta));
                          setPlayheadSec(next);
                          if (el) el.currentTime = next;
                        } else if (e.key === ' ') {
                          e.preventDefault();
                          toggleSourcePreview();
                        }
                      }}
                      className={`relative h-14 rounded-lg bg-surface-sunken px-3 flex items-center select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        isScrubbing ? 'cursor-grabbing' : 'cursor-pointer'
                      }`}
                    >
                      <div ref={waveformBarRef} className="relative h-full w-full flex items-center gap-[2px]">
                        {visiblePeaks.map((peak, i) => {
                          const barPct = ((i + 0.5) / visiblePeaks.length) * 100;
                          const played = barPct <= pct;
                          return (
                            <span
                              key={i}
                              className={`flex-1 rounded-full min-w-[1px] pointer-events-none ${
                                played ? 'bg-primary' : 'bg-primary/40'
                              }`}
                              style={{ height: `${Math.max(10, Math.round(peak * 100))}%` }}
                            />
                          );
                        })}
                        <span
                          aria-hidden="true"
                          style={{ left: `${pct}%` }}
                          className="pointer-events-none absolute inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground/85 z-10"
                        >
                          <span className="absolute -top-0.5 left-1/2 -translate-x-1/2 size-2.5 rounded-full bg-primary border-2 border-card shadow-sm" />
                        </span>
                      </div>
                      {renderWaveformOverlay?.(meta)}
                    </div>
                  </div>
                );
              })()}

              {/* Tool Controls placed flat with hairline divider */}
              {(() => {
                const body = renderControls?.({ meta, processing: job.processing });
                return body ? (
                  <div className="pt-3 border-t border-border-subtle">{body}</div>
                ) : null;
              })()}

              {/* Unboxed Summary Row */}
              {(() => {
                const outDur = Math.max(0.1, getExpectedDurationSec ? getExpectedDurationSec(meta) : meta.duration);
                const estKbps =
                  outputFormat === 'wav'
                    ? Math.round((meta.sampleRate * 32) / 1000)
                    : outputFormat === 'flac'
                      ? 900
                      : 192;
                const estBytes = Math.round((estKbps * 1000 * outDur) / 8);
                const fullLabel = outputFormat === 'aac' ? 'M4A (AAC)' : AUDIO_FORMAT_META[outputFormat].label;
                const encodingLabel =
                  outputFormat === 'wav'
                    ? 'PCM 16-bit lossless'
                    : outputFormat === 'flac'
                      ? 'FLAC lossless'
                      : outputFormat === 'ogg'
                        ? 'Vorbis ~192k'
                        : '192 kbps';
                return (
                  <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 pt-3 border-t border-border-subtle font-mono text-xs text-muted-foreground tabular-nums">
                    <span>
                      Format: <strong className="text-foreground">{fullLabel}</strong>
                    </span>
                    <span>
                      Encoding: <strong className="text-foreground">{encodingLabel}</strong>
                    </span>
                    <span>
                      Duration: <strong className="text-foreground">{formatTimeSeconds(outDur)}</strong>
                    </span>
                    <span>
                      Est. size: <strong className="text-foreground">~{formatBytes(estBytes)}</strong>
                    </span>
                  </div>
                );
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
              <ResultMediaCompare
                kind="audio"
                processedUrl={job.snapshot.url}
                originalUrl={sourceUrl.url || undefined}
                processedMetaText={formatBytes(job.snapshot.size)}
                originalMetaText={formatBytes(meta.file.size)}
              />
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Processing audio…'}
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

export default SingleAudioFilterWorkspace;
