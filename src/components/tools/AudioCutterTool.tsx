import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  Pause,
  Play,
  RotateCcw,
  Scissors,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { NumberField } from '@/components/ui/number-field';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { SegmentedControl } from '@/components/ui/segmented';
import { AppSelect } from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import { ActionTooltip } from '@/components/ui/tooltip';
import {
  AUDIO_FORMAT_META,
  computeWaveformPeaks,
  encodeAudioBufferToWav,
  formatTimeSeconds,
  getFileExtension,
  validateAudioFile,
} from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useIsMobile } from '@/lib/useIsMobile';
import { useToolJob } from '@/lib/useToolJob';
import { triggerDownload } from '@/lib/utils';
import {
  ProcessingStatusBar,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';
import WaveformEditor from './WaveformEditor';

const AudioCutterTool = () => {
  const isMobile = useIsMobile();
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(0);
  const [fadeInSec, setFadeInSec] = useState(0);
  const [fadeOutSec, setFadeOutSec] = useState(0);
  const [outputFormat, setOutputFormat] = useState<'mp3' | 'wav'>('mp3');
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const job = useToolJob<{ format: 'mp3' | 'wav' }>();

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${startTime.toFixed(1)}:${endTime.toFixed(1)}:${fadeInSec}:${fadeOutSec}:${outputFormat}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const stopPreview = () => {
    try {
      sourceNodeRef.current?.stop();
    } catch {
      // Ignore stop() errors when audio source was not started.
    }
    sourceNodeRef.current = null;
    setIsPlaying(false);
  };

  useEffect(() => {
    return () => {
      stopPreview();
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  const handleFileSelected = async (file: File) => {
    const err = validateAudioFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    stopPreview();
    setDecoding(true);
    job.setError('');
    try {
      const ctx = audioCtxRef.current ?? new AudioContext();
      audioCtxRef.current = ctx;
      const arrayBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      job.clearResult();
      setSourceFile(file);
      setAudioBuffer(decoded);
      setPeaks(computeWaveformPeaks(decoded));
      setStartTime(0);
      setEndTime(Number(decoded.duration.toFixed(1)));
      setFadeInSec(0);
      setFadeOutSec(0);
    } catch {
      job.setError(`"${file.name}" could not be decoded in your browser. Try MP3, WAV, M4A, or OGG.`);
    } finally {
      setDecoding(false);
    }
  };

  const togglePreview = async () => {
    if (!audioBuffer) return;
    if (isPlaying) {
      stopPreview();
      return;
    }
    const ctx = audioCtxRef.current ?? new AudioContext();
    audioCtxRef.current = ctx;
    if (ctx.state === 'suspended') await ctx.resume();

    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(ctx.destination);
    const clipDuration = Math.max(0.2, endTime - startTime);
    src.onended = () => setIsPlaying(false);
    src.start(0, startTime, clipDuration);
    sourceNodeRef.current = src;
    setIsPlaying(true);
  };

  const handleExport = async () => {
    if (!sourceFile || !audioBuffer) return;
    stopPreview();

    const duration = Math.max(0.2, endTime - startTime);
    const outMeta = AUDIO_FORMAT_META[outputFormat];
    const base = sourceFile.name.replace(/\.[^.]+$/, '');

    await job.runJob({
      settingsKey,
      ext: outMeta.ext,
      formatLabel: outMeta.label,
      filename: `${base}_trimmed.${outMeta.ext}`,
      verifyKind: 'audio',
      meta: { format: outputFormat },
      execute: async ({ setStatus, setProgress }) => {
        if (outputFormat === 'wav' && fadeInSec === 0 && fadeOutSec === 0) {
          setStatus('Slicing lossless WAV…');
          return encodeAudioBufferToWav(audioBuffer, startTime, endTime);
        }

        const inputExt = getFileExtension(sourceFile.name);
        const inputName = `input_${Date.now()}.${inputExt}`;
        const outputName = `trimmed_${Date.now()}.${outMeta.ext}`;

        const filters: string[] = [];
        if (fadeInSec > 0 && fadeInSec < duration) {
          filters.push(`afade=t=in:st=0:d=${fadeInSec}`);
        }
        if (fadeOutSec > 0 && fadeOutSec < duration) {
          const fadeOutStart = Math.max(0, duration - fadeOutSec).toFixed(2);
          filters.push(`afade=t=out:st=${fadeOutStart}:d=${fadeOutSec}`);
        }

        const args = [
          '-ss', startTime.toFixed(2),
          '-t', duration.toFixed(2),
          '-i', inputName,
          ...(filters.length > 0 ? ['-af', filters.join(',')] : []),
          ...(outputFormat === 'mp3'
            ? ['-c:a', 'libmp3lame', '-b:a', '192k']
            : ['-c:a', 'pcm_s16le']),
          outputName,
        ];

        return runFFmpegJob({
          inputFile: sourceFile,
          inputName,
          outputName,
          outputMime: outMeta.mime,
          args,
          onProgress: setProgress,
          onStatus: setStatus,
        });
      },
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
    toast.success('Download started');
  };

  const handleResetAll = () => {
    stopPreview();
    job.clearResult();
    job.setError('');
    setSourceFile(null);
    setAudioBuffer(null);
    setPeaks([]);
    setFadeInSec(0);
    setFadeOutSec(0);
    setOutputFormat('mp3');
  };

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const modifiedCount = (outputFormat !== 'mp3' ? 1 : 0) + (fadeInSec > 0 ? 1 : 0) + (fadeOutSec > 0 ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
        <span className="text-xs font-semibold text-foreground">Output format</span>
        <SegmentedControl
          value={outputFormat}
          ariaLabel="Output format"
          size="sm"
          onValueChange={(val) => setOutputFormat(val as 'mp3' | 'wav')}
          options={[
            { value: 'mp3', label: 'MP3', disabled: job.processing },
            { value: 'wav', label: 'WAV', disabled: job.processing },
          ]}
        />
      </div>

      <div className={`grid grid-cols-2 ${audioBuffer ? 'lg:grid-cols-4' : 'sm:grid-cols-2'} gap-3 items-end`}>
        {audioBuffer && (
          <>
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-foreground block">Start</span>
              <NumberField
                ariaLabel="Start time in seconds"
                value={Number(startTime.toFixed(1))}
                min={0}
                max={Number(Math.max(0, endTime - 0.2).toFixed(1))}
                step={0.1}
                unit="s"
                disabled={job.processing}
                className="w-full"
                onValueChange={(val) => {
                  if (!Number.isFinite(val)) return;
                  stopPreview();
                  setStartTime(Number(Math.max(0, Math.min(endTime - 0.2, val)).toFixed(1)));
                }}
              />
            </div>
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-foreground block">End</span>
              <NumberField
                ariaLabel="End time in seconds"
                value={Number(endTime.toFixed(1))}
                min={Number(Math.min(audioBuffer.duration, startTime + 0.2).toFixed(1))}
                max={Number(audioBuffer.duration.toFixed(1))}
                step={0.1}
                unit="s"
                disabled={job.processing}
                className="w-full"
                onValueChange={(val) => {
                  if (!Number.isFinite(val)) return;
                  stopPreview();
                  setEndTime(Number(Math.min(audioBuffer.duration, Math.max(startTime + 0.2, val)).toFixed(1)));
                }}
              />
            </div>
          </>
        )}

        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-foreground block">Fade in</span>
          <AppSelect
            ariaLabel="Fade in duration"
            value={String(fadeInSec)}
            disabled={job.processing}
            mono
            className="w-full"
            onValueChange={(v) => setFadeInSec(Number(v))}
            options={[
              { value: '0', label: 'None (0s)' },
              { value: '0.5', label: '0.5s' },
              { value: '1', label: '1.0s' },
              { value: '2', label: '2.0s' },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-foreground block">Fade out</span>
          <AppSelect
            ariaLabel="Fade out duration"
            value={String(fadeOutSec)}
            disabled={job.processing}
            mono
            className="w-full"
            onValueChange={(v) => setFadeOutSec(Number(v))}
            options={[
              { value: '0', label: 'None (0s)' },
              { value: '0.5', label: '0.5s' },
              { value: '1', label: '1.0s' },
              { value: '2', label: '2.0s' },
            ]}
          />
        </div>
      </div>
    </div>
  );

  const clipDur = audioBuffer ? Math.max(0.2, endTime - startTime) : 0;
  const estBytes = audioBuffer
    ? outputFormat === 'wav'
      ? Math.round(clipDur * audioBuffer.sampleRate * Math.min(2, audioBuffer.numberOfChannels) * 2)
      : Math.round((192000 * clipDur) / 8)
    : 0;

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!audioBuffer && !decoding && (
        <div className="space-y-3">
          <FileDropzone
            kind="audio"
            accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg"
            title="Drop an audio track to trim"
            formatsHint="MP3, WAV, M4A (AAC), OGG"
            limitHint="Runs locally in your browser"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {decoding && <ProcessingStatusBar status="Decoding audio waveform…" progress={null} />}

      {sourceFile && audioBuffer && (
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
                  {formatBytes(sourceFile.size)} · {formatTimeSeconds(audioBuffer.duration)} · {audioBuffer.sampleRate} Hz · {outputFormat.toUpperCase()}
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
                      onClick={handleResetAll}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((v) => !v)}
                  controlsId="audio-cutter-customize"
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
                    Download {job.snapshot.formatLabel}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing}
                    onClick={handleExport}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <Scissors className="size-4" />}
                    Export {outputFormat.toUpperCase()}
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="audio-cutter-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize trim export"
                description="Choose format and optional fade-in / fade-out ramps."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              <WaveformEditor
                peaks={peaks}
                duration={audioBuffer.duration}
                startSec={startTime}
                endSec={endTime}
                minGapSec={0.2}
                disabled={job.processing}
                tone="primary"
                selectionLabel="Selection"
                trailingToolbar={
                  <ActionTooltip label={isPlaying ? 'Stop preview' : 'Play selection'}>
                    <Button
                      type="button"
                      size="icon"
                      variant={isPlaying ? 'default' : 'outline'}
                      aria-label={isPlaying ? 'Stop selection preview' : 'Play selection'}
                      disabled={job.processing}
                      onClick={togglePreview}
                    >
                      {isPlaying ? <Pause className="size-4" /> : <Play className="size-4" />}
                    </Button>
                  </ActionTooltip>
                }
                onScrubStart={stopPreview}
                onChange={(nextStart, nextEnd) => {
                  setStartTime(nextStart);
                  setEndTime(nextEnd);
                }}
              />

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 pt-3 border-t border-border-subtle font-mono text-xs text-muted-foreground tabular-nums">
                <span>
                  Range:{' '}
                  <strong className="text-foreground">
                    {formatTimeSeconds(startTime)} → {formatTimeSeconds(endTime)}
                  </strong>
                </span>
                <span>
                  Duration: <strong className="text-foreground">{formatTimeSeconds(clipDur)}</strong>
                </span>
                <span>
                  Format: <strong className="text-foreground">{outputFormat === 'wav' ? 'WAV (PCM)' : 'MP3 (192k)'}</strong>
                </span>
                <span>
                  Est. size: <strong className="text-foreground">~{formatBytes(estBytes)}</strong>
                </span>
              </div>

              {job.snapshot && job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Trim settings changed. Export again to update the download.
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
            title={job.statusText || 'Trimming audio…'}
            progress={job.progress}
            stage="process"
            detail="Exporting trimmed clip locally"
            onCancel={() => job.cancel(resetFFmpeg)}
          />
        </div>
      )}
    </div>
  );
};

export default AudioCutterTool;
