import React, { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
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
  onAudioLoaded?: (meta: LoadedAudioMeta) => void;
  buildFFmpegArgs: (params: {
    inputName: string;
    outputName: string;
    outputFormat: AudioOutputFormat;
    meta: LoadedAudioMeta;
  }) => string[];
  renderControls: (ctx: {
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
  onAudioLoaded,
  buildFFmpegArgs,
  renderControls,
  renderWaveformOverlay,
}) => {
  const [meta, setMeta] = useState<LoadedAudioMeta | null>(null);
  const sourceUrl = useObjectUrl();
  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>(formats[0]);
  const [decoding, setDecoding] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const sourceAudioRef = useRef<HTMLAudioElement | null>(null);
  const waveformBarRef = useRef<HTMLDivElement | null>(null);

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
  };

  const handleReset = () => {
    sourceAudioRef.current?.pause();
    setPlaying(false);
    setPlayheadSec(0);
    job.clearResult();
    job.setError('');
    sourceUrl.clear();
    setMeta(null);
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

  return (
    <div className="space-y-5">
      {!meta && !decoding && (
        <MediaDropzone
          kind="audio"
          accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
          title="Drop an audio file here to load it"
          formatsLabel="MP3, WAV, M4A (AAC), OGG, FLAC"
          onFileSelected={handleFileSelected}
        />
      )}

      {decoding && <ProcessingStatusBar status="Decoding audio file..." progress={null} />}
      {!meta && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {meta && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={meta.file.name}
            metaText={`${formatBytes(meta.file.size)} · ${formatTimeSeconds(meta.duration)} · ${meta.sampleRate} Hz`}
            onReset={handleReset}
            accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
            onFileSelected={handleFileSelected}
          />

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
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-muted-foreground">
                  <div className="flex items-center gap-2 min-w-0">
                    {sourceUrl.url && (
                      <ActionTooltip label={playing ? 'Pause' : 'Play'}>
                        <Button
                          type="button"
                          size="icon"
                          variant={playing ? 'default' : 'outline'}
                          aria-label={playing ? 'Pause preview' : 'Play preview'}
                          onClick={toggleSourcePreview}
                          className="min-h-[44px] min-w-[44px] shrink-0"
                        >
                          {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                        </Button>
                      </ActionTooltip>
                    )}
                    <span>
                      Waveform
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
                  ref={waveformBarRef}
                  role="slider"
                  tabIndex={0}
                  aria-label="Audio preview waveform scrubber"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(meta.duration * 10) / 10}
                  aria-valuenow={Math.round(playheadSec * 10) / 10}
                  onPointerDown={(e) => seekWaveform(e.clientX)}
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
                  className="relative h-14 rounded-md border border-border bg-secondary/40 px-1.5 flex items-center gap-[2px] overflow-hidden cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {visiblePeaks.map((peak, i) => {
                    const barPct = ((i + 0.5) / visiblePeaks.length) * 100;
                    const played = barPct <= pct;
                    return (
                      <span
                        key={i}
                        className={`flex-1 rounded-full min-w-[1px] pointer-events-none ${
                          played ? 'bg-primary' : 'bg-primary/45'
                        }`}
                        style={{ height: `${Math.max(10, Math.round(peak * 100))}%` }}
                      />
                    );
                  })}
                  {pct > 0 && (
                    <span
                      aria-hidden="true"
                      style={{ left: `${pct}%` }}
                      className="pointer-events-none absolute inset-y-0 w-0.5 bg-foreground/80"
                    />
                  )}
                  {renderWaveformOverlay?.(meta)}
                </div>
              </div>
            );
          })()}

          {renderControls({ meta, processing: job.processing })}

          {(() => {
            const outDur = Math.max(0.1, getExpectedDurationSec ? getExpectedDurationSec(meta) : meta.duration);
            const estKbps =
              outputFormat === 'wav'
                ? Math.round((meta.sampleRate * 32) / 1000)
                : outputFormat === 'flac'
                  ? 900
                  : 192;
            const estBytes = Math.round((estKbps * 1000 * outDur) / 8);
            const outLabel = outputFormat === 'aac' ? 'M4A (AAC)' : AUDIO_FORMAT_META[outputFormat].label;
            const encodingLabel =
              outputFormat === 'wav'
                ? 'PCM 16-bit lossless'
                : outputFormat === 'flac'
                  ? 'FLAC lossless'
                  : outputFormat === 'ogg'
                    ? 'Vorbis ~192k'
                    : '192 kbps';
            return (
              <div className="border-y border-border py-2.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                <div>
                  <span className="text-[11px] text-muted-foreground block">Format</span>
                  <span className="font-semibold text-foreground">{outLabel}</span>
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground block">Encoding</span>
                  <span className="font-semibold text-foreground">{encodingLabel}</span>
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground block">Out duration</span>
                  <span className="font-semibold text-foreground">{formatTimeSeconds(outDur)}</span>
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground block">Est. size</span>
                  <span className="font-semibold text-foreground">~{formatBytes(estBytes)}</span>
                </div>
              </div>
            );
          })()}

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Output format</span>
              <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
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
                    {fmt === 'aac' ? 'M4A' : AUDIO_FORMAT_META[fmt].label}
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
          {job.processing && (
            <ProcessingStatusBar
              status={job.statusText || 'Processing audio locally…'}
              progress={job.progress}
              onCancel={() => job.cancel(resetFFmpeg)}
            />
          )}
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            durationLabel={job.snapshot.durationSec ? formatTimeSeconds(job.snapshot.durationSec) : undefined}
            onReset={handleReset}
          />
          <ResultMediaCompare
            kind="audio"
            processedUrl={job.snapshot.url}
            originalUrl={sourceUrl.url || undefined}
            processedMetaText={formatBytes(job.snapshot.size)}
            originalMetaText={meta ? formatBytes(meta.file.size) : undefined}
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

export default SingleAudioFilterWorkspace;
