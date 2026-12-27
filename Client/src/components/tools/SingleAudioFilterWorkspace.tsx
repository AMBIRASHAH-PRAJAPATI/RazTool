import React, { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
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

  const job = useToolJob<{ format: AudioOutputFormat }>();

  const fullSettingsKey = meta
    ? `${meta.file.name}:${meta.file.size}:${meta.file.lastModified}:${outputFormat}:${childSettingsKey}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(fullSettingsKey);
  }, [fullSettingsKey, job.syncSettingsKey]);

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
    job.clearResult();
    job.setError('');
    sourceUrl.clear();
    setMeta(null);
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

          {meta.peaks.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground">
                <span>Waveform overview</span>
                <span>{formatTimeSeconds(meta.duration)}</span>
              </div>
              <div className="relative h-14 rounded-md border border-border bg-secondary/40 px-1.5 flex items-center gap-[2px] overflow-hidden">
                {meta.peaks.slice(0, 120).map((peak, i) => (
                  <span
                    key={i}
                    className="flex-1 rounded-full bg-primary/75 min-w-[1px]"
                    style={{ height: `${Math.max(10, Math.round(peak * 100))}%` }}
                  />
                ))}
                {renderWaveformOverlay?.(meta)}
              </div>
            </div>
          )}

          {sourceUrl.url && (
            <div className="space-y-1">
              <span className="text-[11px] font-mono text-muted-foreground">Source preview</span>
              <audio controls src={sourceUrl.url} className="w-full" />
            </div>
          )}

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
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              {actionIcon}
              {job.processing ? 'Processing...' : actionLabel}
            </Button>
          </div>
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {job.processing && (
        <ProcessingStatusBar
          status={job.statusText}
          progress={job.progress}
          onCancel={() => job.cancel(resetFFmpeg)}
        />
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
