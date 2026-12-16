import { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw, Scissors } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  MAX_MEDIA_FILE_BYTES,
  computeWaveformPeaks,
  encodeAudioBufferToWav,
  formatTimeSeconds,
} from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import {
  MediaDropzone,
  ProcessingStatusBar,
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
  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const [resultUrl, setResultUrl] = useState('');
  const [resultSize, setResultSize] = useState(0);
  const [resultExt, setResultExt] = useState<'mp3' | 'wav'>('mp3');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);

  const stopPreview = () => {
    try {
      sourceNodeRef.current?.stop();
    } catch {
      // Ignore stop() errors when audio source was not started.
    }
    sourceNodeRef.current = null;
    setIsPlaying(false);
  };

  const clearResult = () => {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setResultUrl('');
    setResultSize(0);
  };

  useEffect(() => {
    return () => {
      stopPreview();
      if (resultUrl) URL.revokeObjectURL(resultUrl);
      audioCtxRef.current?.close().catch(() => {});
    };
  }, [resultUrl]);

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
    stopPreview();
    clearResult();
    setError('');

    const allowedExt = /\.(mp3|wav|aac|m4a|ogg|flac)$/i.test(file.name);
    if (!file.type.startsWith('audio/') && !allowedExt) {
      setError('Unsupported file type. Select an MP3, WAV, AAC, M4A, or OGG audio file.');
      return;
    }
    if (file.size === 0) {
      setError('Selected file is empty (0 bytes).');
      return;
    }
    if (file.size > MAX_MEDIA_FILE_BYTES) {
      setError('File exceeds the 250 MB browser limit.');
      return;
    }

    setDecoding(true);
    try {
      const ctx = audioCtxRef.current ?? new AudioContext();
      audioCtxRef.current = ctx;
      const arrayBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      setSourceFile(file);
      setAudioBuffer(decoded);
      setPeaks(computeWaveformPeaks(decoded));
      setStartTime(0);
      setEndTime(Number(decoded.duration.toFixed(1)));
      setFadeInSec(0);
      setFadeOutSec(0);
    } catch {
      setError('Your browser could not decode this audio file. Try MP3, WAV, or AAC.');
      setSourceFile(null);
      setAudioBuffer(null);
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
    clearResult();
    setError('');

    const duration = Math.max(0.2, endTime - startTime);

    // Fast path: WAV with no fade uses lossless PCM slicing directly via Web Audio
    if (outputFormat === 'wav' && fadeInSec === 0 && fadeOutSec === 0) {
      const wavBlob = encodeAudioBufferToWav(audioBuffer, startTime, endTime);
      setResultUrl(URL.createObjectURL(wavBlob));
      setResultSize(wavBlob.size);
      setResultExt('wav');
      return;
    }

    setProcessing(true);
    setProgress(null);
    setStatusText('Initializing FFmpeg.wasm...');

    try {
      const extMatch = sourceFile.name.match(/\.([a-zA-Z0-9]+)$/);
      const inputExt = extMatch ? extMatch[1].toLowerCase() : 'mp3';
      const inputName = `input_${Date.now()}.${inputExt}`;
      const outputName = `trimmed_${Date.now()}.${outputFormat}`;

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

      const blob = await runFFmpegJob({
        inputFile: sourceFile,
        inputName,
        outputName,
        outputMime: outputFormat === 'mp3' ? 'audio/mpeg' : 'audio/wav',
        args,
        onProgress: setProgress,
        onStatus: setStatusText,
      });

      setResultUrl(URL.createObjectURL(blob));
      setResultSize(blob.size);
      setResultExt(outputFormat);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Trimming failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!resultUrl || !sourceFile) return;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = `${base}_trimmed.${resultExt}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleResetAll = () => {
    stopPreview();
    clearResult();
    setSourceFile(null);
    setAudioBuffer(null);
    setPeaks([]);
    setError('');
  };

  return (
    <div className="space-y-5">
      {!audioBuffer && !decoding && (
        <MediaDropzone
          kind="audio"
          accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg"
          title="Drop an audio track here to start trimming"
          formatsLabel="MP3, WAV, AAC, M4A, OGG"
          onFileSelected={handleFileSelected}
        />
      )}

      {decoding && <ProcessingStatusBar status="Decoding audio waveform..." progress={null} />}
      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && audioBuffer && (
        <div className="space-y-5 border border-border rounded-lg bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div>
              <p className="text-sm font-mono font-semibold text-foreground">{sourceFile.name}</p>
              <p className="text-xs text-muted-foreground">
                {formatBytes(sourceFile.size)} · {formatTimeSeconds(audioBuffer.duration)} · {audioBuffer.sampleRate} Hz
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleResetAll} disabled={processing}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Change file
            </Button>
          </div>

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
                disabled={processing}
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
                disabled={processing}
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
              <div className="inline-flex w-full rounded-md border border-border bg-background p-0.5">
                {(['mp3', 'wav'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={processing}
                    onClick={() => setOutputFormat(fmt)}
                    className={`flex-1 py-1.5 text-xs font-mono uppercase rounded-sm transition-colors ${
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
                disabled={processing}
                onChange={(e) => setFadeInSec(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-md border border-border bg-background text-xs font-mono"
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
                disabled={processing}
                onChange={(e) => setFadeOutSec(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-md border border-border bg-background text-xs font-mono"
              >
                <option value={0}>None (0s)</option>
                <option value={0.5}>0.5s</option>
                <option value={1}>1.0s</option>
                <option value={2}>2.0s</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
            <span className="text-xs font-mono text-muted-foreground">
              Selection: <strong className="text-foreground">{formatTimeSeconds(endTime - startTime)}</strong>
            </span>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={togglePreview} disabled={processing}>
                {isPlaying ? <Pause className="w-4 h-4 mr-1.5" /> : <Play className="w-4 h-4 mr-1.5" />}
                {isPlaying ? 'Stop preview' : 'Preview selection'}
              </Button>
              <Button
                type="button"
                onClick={handleExport}
                disabled={processing}
                className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
              >
                <Scissors className="w-4 h-4 mr-1.5" />
                {processing ? 'Exporting...' : `Export ${outputFormat.toUpperCase()}`}
              </Button>
            </div>
          </div>
        </div>
      )}

      {processing && (
        <ProcessingStatusBar
          status={statusText}
          progress={progress}
          onCancel={() => {
            resetFFmpeg();
            setProcessing(false);
            setError('Processing cancelled.');
          }}
        />
      )}

      {resultUrl && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={resultExt.toUpperCase()}
            sizeBytes={resultSize}
            durationLabel={formatTimeSeconds(endTime - startTime)}
            onReset={handleResetAll}
          />
          <audio controls src={resultUrl} className="w-full" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download {resultExt.toUpperCase()}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AudioCutterTool;
