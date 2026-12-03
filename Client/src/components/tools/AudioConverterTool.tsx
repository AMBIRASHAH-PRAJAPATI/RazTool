import { useEffect, useState } from 'react';
import { ArrowRightLeft, Download, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AUDIO_FORMAT_META,
  type AudioOutputFormat,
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

const FORMAT_LIST: AudioOutputFormat[] = ['mp3', 'wav', 'aac', 'ogg', 'flac'];

const AudioConverterTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState('');
  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>('mp3');
  const [bitrate, setBitrate] = useState('192k');

  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const [resultUrl, setResultUrl] = useState('');
  const [resultSize, setResultSize] = useState(0);
  const [resultFormat, setResultFormat] = useState<AudioOutputFormat>('mp3');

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

  const handleFileSelected = (file: File) => {
    clearUrls();
    setError('');
    const err = validateAudioFile(file);
    if (err) {
      setError(err);
      return;
    }
    setSourceFile(file);
    setSourcePreviewUrl(URL.createObjectURL(file));
  };

  const handleConvert = async () => {
    if (!sourceFile) return;
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setResultUrl('');
    setError('');
    setProcessing(true);
    setProgress(null);
    setStatusText('Loading FFmpeg.wasm engine...');

    try {
      const inputExt = getFileExtension(sourceFile.name);
      const meta = AUDIO_FORMAT_META[outputFormat];
      const inputName = `conv_in_${Date.now()}.${inputExt}`;
      const outputName = `conv_out_${Date.now()}.${meta.ext}`;

      const blob = await runFFmpegJob({
        inputFile: sourceFile,
        inputName,
        outputName,
        outputMime: meta.mime,
        args: ['-i', inputName, '-vn', ...getAudioCodecArgs(outputFormat, bitrate), outputName],
        onProgress: setProgress,
        onStatus: setStatusText,
      });

      setResultUrl(URL.createObjectURL(blob));
      setResultSize(blob.size);
      setResultFormat(outputFormat);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Audio conversion failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!resultUrl || !sourceFile) return;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const meta = AUDIO_FORMAT_META[resultFormat];
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = `${base}.${meta.ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleReset = () => {
    clearUrls();
    setSourceFile(null);
    setError('');
  };

  const isLossy = AUDIO_FORMAT_META[outputFormat].lossy;

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="audio"
          accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
          title="Drop an audio file to convert its format"
          formatsLabel="MP3, WAV, AAC, M4A, OGG, FLAC"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div>
              <p className="text-sm font-mono font-semibold text-foreground">{sourceFile.name}</p>
              <p className="text-xs text-muted-foreground">{formatBytes(sourceFile.size)}</p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleReset} disabled={processing}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Change file
            </Button>
          </div>

          {sourcePreviewUrl && (
            <audio controls src={sourcePreviewUrl} className="w-full" />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Target format</span>
              <div className="inline-flex w-full rounded-md border border-border bg-background p-0.5">
                {FORMAT_LIST.map((fmt) => (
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
                    {AUDIO_FORMAT_META[fmt].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="conv-bitrate" className="text-xs font-mono text-muted-foreground block">
                Audio bitrate
              </label>
              <select
                id="conv-bitrate"
                value={bitrate}
                disabled={processing || !isLossy}
                onChange={(e) => setBitrate(e.target.value)}
                className="w-full h-9 px-3 rounded-md border border-border bg-background text-xs font-mono disabled:opacity-50"
              >
                <option value="128k">128 kbps (Standard)</option>
                <option value="192k">192 kbps (Recommended)</option>
                <option value="320k">320 kbps (High)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-border">
            <Button
              type="button"
              onClick={handleConvert}
              disabled={processing}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <ArrowRightLeft className="w-4 h-4 mr-1.5" />
              {processing ? 'Converting...' : `Convert to ${AUDIO_FORMAT_META[outputFormat].label}`}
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
            setError('Conversion cancelled.');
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

export default AudioConverterTool;
