import React, { useEffect, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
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
import {
  MediaDropzone,
  ProcessingStatusBar,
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
}

const DEFAULT_FORMATS: AudioOutputFormat[] = ['mp3', 'wav', 'aac', 'ogg'];

const SingleAudioFilterWorkspace: React.FC<SingleAudioFilterWorkspaceProps> = ({
  actionLabel,
  actionIcon,
  outputSuffix,
  formats = DEFAULT_FORMATS,
  onAudioLoaded,
  buildFFmpegArgs,
  renderControls,
}) => {
  const [meta, setMeta] = useState<LoadedAudioMeta | null>(null);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState('');
  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>(formats[0]);

  const [decoding, setDecoding] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const [resultUrl, setResultUrl] = useState('');
  const [resultSize, setResultSize] = useState(0);
  const [resultFormat, setResultFormat] = useState<AudioOutputFormat>(formats[0]);

  const clearUrls = () => {
    if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setSourcePreviewUrl('');
    setResultUrl('');
    setResultSize(0);
  };

  useEffect(() => {
    return () => {
      if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
  }, [sourcePreviewUrl, resultUrl]);

  const handleFileSelected = async (file: File) => {
    clearUrls();
    setError('');
    const err = validateAudioFile(file);
    if (err) {
      setError(err);
      return;
    }

    setDecoding(true);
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
      setMeta(loaded);
      setSourcePreviewUrl(URL.createObjectURL(file));
      onAudioLoaded?.(loaded);
    } catch {
      setError('Could not decode this audio file in your browser. Try MP3, WAV, AAC, or OGG.');
      setMeta(null);
    } finally {
      ctx?.close().catch(() => {});
      setDecoding(false);
    }
  };

  const handleProcess = async () => {
    if (!meta) return;
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setResultUrl('');
    setError('');
    setProcessing(true);
    setProgress(null);
    setStatusText('Loading FFmpeg.wasm engine...');

    try {
      const ts = Date.now();
      const inputExt = getFileExtension(meta.file.name);
      const outMeta = AUDIO_FORMAT_META[outputFormat];
      const inputName = `in_${ts}.${inputExt}`;
      const outputName = `out_${ts}.${outMeta.ext}`;

      const args = [
        ...buildFFmpegArgs({ inputName, outputName, outputFormat, meta }),
        ...getAudioCodecArgs(outputFormat, '192k'),
        outputName,
      ];

      const blob = await runFFmpegJob({
        inputFile: meta.file,
        inputName,
        outputName,
        outputMime: outMeta.mime,
        args,
        onProgress: setProgress,
        onStatus: setStatusText,
      });

      setResultUrl(URL.createObjectURL(blob));
      setResultSize(blob.size);
      setResultFormat(outputFormat);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Audio processing failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!resultUrl || !meta) return;
    const base = meta.file.name.replace(/\.[^.]+$/, '');
    const outMeta = AUDIO_FORMAT_META[resultFormat];
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = `${base}_${outputSuffix}.${outMeta.ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleReset = () => {
    clearUrls();
    setMeta(null);
    setError('');
  };

  return (
    <div className="space-y-5">
      {!meta && !decoding && (
        <MediaDropzone
          kind="audio"
          accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
          title="Drop an audio file here to load it"
          formatsLabel="MP3, WAV, AAC, M4A, OGG, FLAC"
          onFileSelected={handleFileSelected}
        />
      )}

      {decoding && <ProcessingStatusBar status="Decoding audio file..." progress={null} />}
      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {meta && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div>
              <p className="text-sm font-mono font-semibold text-foreground">{meta.file.name}</p>
              <p className="text-xs text-muted-foreground">
                {formatBytes(meta.file.size)} · {formatTimeSeconds(meta.duration)} · {meta.sampleRate} Hz
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleReset} disabled={processing}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Change file
            </Button>
          </div>

          {sourcePreviewUrl && (
            <div className="space-y-1">
              <span className="text-[11px] font-mono text-muted-foreground">Source preview</span>
              <audio controls src={sourcePreviewUrl} className="w-full" />
            </div>
          )}

          {renderControls({ meta, processing })}

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-3 border-t border-border">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Output format</span>
              <div className="inline-flex rounded-md border border-border bg-background p-0.5">
                {formats.map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={processing}
                    onClick={() => setOutputFormat(fmt)}
                    className={`px-3.5 py-1.5 text-xs font-mono uppercase rounded-sm transition-colors ${
                      outputFormat === fmt
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {AUDIO_FORMAT_META[fmt].label}
                  </button>
                ))}
              </div>
            </div>

            <Button
              type="button"
              onClick={handleProcess}
              disabled={processing}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              {actionIcon}
              {processing ? 'Processing...' : actionLabel}
            </Button>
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
            formatLabel={AUDIO_FORMAT_META[resultFormat].label}
            sizeBytes={resultSize}
            onReset={handleReset}
          />
          <audio controls src={resultUrl} className="w-full" />
          <div className="flex justify-end">
            <Button type="button" onClick={handleDownload} className="bg-foreground text-background hover:opacity-90">
              <Download className="w-4 h-4 mr-1.5" />
              Download {AUDIO_FORMAT_META[resultFormat].label}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default SingleAudioFilterWorkspace;
