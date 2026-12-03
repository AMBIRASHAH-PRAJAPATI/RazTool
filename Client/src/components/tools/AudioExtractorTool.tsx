import { useEffect, useState } from 'react';
import { AudioLines, Download, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MAX_MEDIA_FILE_BYTES } from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import {
  MediaDropzone,
  ProcessingStatusBar,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

type AudioFormat = 'mp3' | 'wav' | 'aac';

const MIME_BY_FORMAT: Record<AudioFormat, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
};

const AudioExtractorTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [outputFormat, setOutputFormat] = useState<AudioFormat>('mp3');
  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const [resultUrl, setResultUrl] = useState('');
  const [resultSize, setResultSize] = useState(0);
  const [resultExt, setResultExt] = useState<AudioFormat>('mp3');

  const clearResult = () => {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setResultUrl('');
    setResultSize(0);
  };

  useEffect(() => {
    return () => {
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
  }, [resultUrl]);

  const handleFileSelected = (file: File) => {
    clearResult();
    setError('');
    const allowedExt = /\.(mp4|webm|mov|mkv|m4v)$/i.test(file.name);
    if (!file.type.startsWith('video/') && !allowedExt) {
      setError('Unsupported file type. Select an MP4, WebM, MOV, or MKV video.');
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
    setSourceFile(file);
  };

  const handleExtract = async () => {
    if (!sourceFile) return;
    clearResult();
    setError('');
    setProcessing(true);
    setProgress(null);
    setStatusText('Loading FFmpeg.wasm engine...');

    try {
      const extMatch = sourceFile.name.match(/\.([a-zA-Z0-9]+)$/);
      const inputExt = extMatch ? extMatch[1].toLowerCase() : 'mp4';
      const inputName = `video_${Date.now()}.${inputExt}`;
      const outputName = `audio_${Date.now()}.${outputFormat}`;

      const codecArgs =
        outputFormat === 'mp3'
          ? ['-c:a', 'libmp3lame', '-b:a', '192k']
          : outputFormat === 'wav'
            ? ['-c:a', 'pcm_s16le']
            : ['-c:a', 'aac', '-b:a', '192k'];

      const blob = await runFFmpegJob({
        inputFile: sourceFile,
        inputName,
        outputName,
        outputMime: MIME_BY_FORMAT[outputFormat],
        args: ['-i', inputName, '-vn', ...codecArgs, outputName],
        onProgress: setProgress,
        onStatus: setStatusText,
      });

      setResultUrl(URL.createObjectURL(blob));
      setResultSize(blob.size);
      setResultExt(outputFormat);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not extract audio. Ensure the video actually contains an audio track.'
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!resultUrl || !sourceFile) return;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = `${base}_audio.${resultExt}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleReset = () => {
    clearResult();
    setSourceFile(null);
    setError('');
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="video"
          accept="video/*,.mp4,.webm,.mov,.mkv"
          title="Drop a local video file to extract its audio"
          formatsLabel="MP4, WebM, MOV, MKV"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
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

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Output audio format</span>
              <div className="inline-flex rounded-md border border-border bg-background p-0.5">
                {(['mp3', 'wav', 'aac'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={processing}
                    onClick={() => setOutputFormat(fmt)}
                    className={`px-4 py-1.5 text-xs font-mono uppercase rounded-sm transition-colors ${
                      outputFormat === fmt
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            <Button
              type="button"
              onClick={handleExtract}
              disabled={processing}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <AudioLines className="w-4 h-4 mr-1.5" />
              {processing ? 'Extracting...' : `Extract ${outputFormat.toUpperCase()}`}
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
            setError('Extraction cancelled.');
          }}
        />
      )}

      {resultUrl && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={resultExt.toUpperCase()}
            sizeBytes={resultSize}
            onReset={handleReset}
          />
          <audio controls src={resultUrl} className="w-full" />
          <div className="flex justify-end">
            <Button type="button" onClick={handleDownload} className="bg-foreground text-background hover:opacity-90">
              <Download className="w-4 h-4 mr-1.5" />
              Download {resultExt.toUpperCase()}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AudioExtractorTool;
