import { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download, Pause, Play, Scissors } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AUDIO_FORMAT_META,
  computeWaveformPeaks,
  encodeAudioBufferToWav,
  formatTimeSeconds,
  getFileExtension,
  validateAudioFile,
} from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useToolJob } from '@/lib/useToolJob';
import {
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

const AudioCutterTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(0);
  const [fadeInSec, setFadeInSec] = useState(0);
  const [fadeOutSec, setFadeOutSec] = useState(0);
  const [outputFormat, setOutputFormat] = useState<'mp3' | 'wav'>('mp3');

  const [isPlaying, setIsPlaying] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const job = useToolJob<{ format: 'mp3' | 'wav' }>();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);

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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !audioBuffer || peaks.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const startRatio = startTime / audioBuffer.duration;
    const endRatio = endTime / audioBuffer.duration;
    const barWidth = width / peaks.length;

    peaks.forEach((peak, idx) => {
      const ratio = idx / peaks.length;
      const inRange = ratio >= startRatio && ratio <= endRatio;
      const barHeight = Math.max(4, peak * (height - 18));
      const x = idx * barWidth;
      const y = (height - barHeight) / 2;
      ctx.fillStyle = inRange ? '#84cc16' : '#94a3b8';
      ctx.fillRect(x + 1, y, Math.max(1.5, barWidth - 2), barHeight);
    });
  }, [peaks, startTime, endTime, audioBuffer]);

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
          setStatus('Slicing lossless WAV...');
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
  };

  const handleResetAll = () => {
    stopPreview();
    job.clearResult();
    job.setError('');
    setSourceFile(null);
    setAudioBuffer(null);
    setPeaks([]);
  };

  return (
    <div className="space-y-5">
      {!audioBuffer && !decoding && (
        <MediaDropzone
          kind="audio"
          accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg"
          title="Drop an audio track here to start trimming"
          formatsLabel="MP3, WAV, M4A (AAC), OGG"
          onFileSelected={handleFileSelected}
        />
      )}

      {decoding && <ProcessingStatusBar status="Decoding audio waveform..." progress={null} />}
      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && audioBuffer && (
        <div className="space-y-5 border border-border rounded-lg bg-card p-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${formatTimeSeconds(audioBuffer.duration)} · ${audioBuffer.sampleRate} Hz`}
            onReset={handleResetAll}
            accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg"
            onFileSelected={handleFileSelected}
          />

          <div className="bg-background border border-border rounded-md p-4">
            <canvas ref={canvasRef} width={760} height={116} className="w-full h-28" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <label htmlFor="cutter-start" className="text-muted-foreground">Start</label>
                <span className="font-semibold text-foreground">{formatTimeSeconds(startTime)}</span>
              </div>
              <input
                id="cutter-start"
                type="range"
                min={0}
                max={Math.max(0, Number((endTime - 0.2).toFixed(1)))}
                step={0.1}
                value={startTime}
                disabled={job.processing}
                onChange={(e) => {
                  stopPreview();
                  setStartTime(parseFloat(e.target.value));
                }}
                className="w-full accent-lime-600"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <label htmlFor="cutter-end" className="text-muted-foreground">End</label>
                <span className="font-semibold text-foreground">{formatTimeSeconds(endTime)}</span>
              </div>
              <input
                id="cutter-end"
                type="range"
                min={Math.min(audioBuffer.duration, Number((startTime + 0.2).toFixed(1)))}
                max={audioBuffer.duration}
                step={0.1}
                value={endTime}
                disabled={job.processing}
                onChange={(e) => {
                  stopPreview();
                  setEndTime(parseFloat(e.target.value));
                }}
                className="w-full accent-lime-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <label className="text-xs space-y-1">
              <span className="font-mono text-muted-foreground block">Output format</span>
              <div className="grid grid-cols-2 gap-1 w-full rounded-md border border-border bg-background p-1">
                {(['mp3', 'wav'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    aria-pressed={outputFormat === fmt}
                    disabled={job.processing}
                    onClick={() => setOutputFormat(fmt)}
                    className={`min-h-[38px] text-xs font-mono uppercase rounded-sm transition-colors ${
                      outputFormat === fmt
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </label>

            <label className="text-xs space-y-1">
              <span className="font-mono text-muted-foreground block">Fade in (sec)</span>
              <select
                value={fadeInSec}
                disabled={job.processing}
                onChange={(e) => setFadeInSec(Number(e.target.value))}
                className="w-full h-11 px-2.5 rounded-md border border-border bg-background text-xs font-mono"
              >
                <option value={0}>None (0s)</option>
                <option value={0.5}>0.5s</option>
                <option value={1}>1.0s</option>
                <option value={2}>2.0s</option>
              </select>
            </label>

            <label className="text-xs space-y-1">
              <span className="font-mono text-muted-foreground block">Fade out (sec)</span>
              <select
                value={fadeOutSec}
                disabled={job.processing}
                onChange={(e) => setFadeOutSec(Number(e.target.value))}
                className="w-full h-11 px-2.5 rounded-md border border-border bg-background text-xs font-mono"
              >
                <option value={0}>None (0s)</option>
                <option value={0.5}>0.5s</option>
                <option value={1}>1.0s</option>
                <option value={2}>2.0s</option>
              </select>
            </label>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-border">
            <span className="text-xs font-mono text-muted-foreground">
              Selection: <strong className="text-foreground">{formatTimeSeconds(endTime - startTime)}</strong>
            </span>
            <div className="grid grid-cols-2 sm:flex gap-2">
              <Button type="button" variant="outline" onClick={togglePreview} disabled={job.processing} className="min-h-[44px]">
                {isPlaying ? <Pause className="w-4 h-4 mr-1.5 shrink-0" /> : <Play className="w-4 h-4 mr-1.5 shrink-0" />}
                <span>{isPlaying ? 'Stop' : 'Preview'}</span>
              </Button>
              <Button
                type="button"
                onClick={handleExport}
                disabled={job.processing}
                className="min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
              >
                <Scissors className="w-4 h-4 mr-1.5 shrink-0" />
                <span>{job.processing ? 'Exporting...' : `Export ${outputFormat.toUpperCase()}`}</span>
              </Button>
            </div>
          </div>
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
            onReset={handleResetAll}
          />
          <audio controls src={job.snapshot.url} className="w-full" />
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

export default AudioCutterTool;
