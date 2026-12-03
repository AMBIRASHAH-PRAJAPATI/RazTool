import { useEffect, useState } from 'react';
import { Download, Film, RotateCcw } from 'lucide-react';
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

const GifToMp4Tool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const [resultUrl, setResultUrl] = useState('');
  const [resultSize, setResultSize] = useState(0);

  const clearUrls = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setPreviewUrl('');
    setResultUrl('');
    setResultSize(0);
  };

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
  }, [previewUrl, resultUrl]);

  const handleFileSelected = (file: File) => {
    clearUrls();
    setError('');
    if (file.type !== 'image/gif' && !/\.gif$/i.test(file.name)) {
      setError('Please select a valid animated GIF (.gif) file.');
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
    setPreviewUrl(URL.createObjectURL(file));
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
      const ts = Date.now();
      const inputName = `in_${ts}.gif`;
      const outputName = `out_${ts}.mp4`;

      const blob = await runFFmpegJob({
        inputFile: sourceFile,
        inputName,
        outputName,
        outputMime: 'video/mp4',
        args: [
          '-i',
          inputName,
          '-movflags',
          '+faststart',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-pix_fmt',
          'yuv420p',
          '-vf',
          'scale=trunc(iw/2)*2:trunc(ih/2)*2',
          outputName,
        ],
        onProgress: setProgress,
        onStatus: setStatusText,
      });

      setResultUrl(URL.createObjectURL(blob));
      setResultSize(blob.size);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GIF to MP4 conversion failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!resultUrl || !sourceFile) return;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = `${base}.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleReset = () => {
    clearUrls();
    setSourceFile(null);
    setError('');
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="video"
          accept="image/gif,.gif"
          title="Drop an animated GIF to convert it to MP4"
          formatsLabel="GIF"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && previewUrl && (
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

          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={previewUrl} alt="Source GIF" className="max-h-[280px] w-auto rounded" />
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleConvert}
              disabled={processing}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Film className="w-4 h-4 mr-1.5" />
              {processing ? 'Converting...' : 'Convert to MP4'}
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
          <ToolResultHeader formatLabel="MP4" sizeBytes={resultSize} onReset={handleReset} />
          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <video controls loop autoPlay muted playsInline src={resultUrl} className="w-auto max-w-full max-h-[320px]" />
          </div>
          <div className="flex justify-end">
            <Button type="button" onClick={handleDownload} className="bg-foreground text-background hover:opacity-90">
              <Download className="w-4 h-4 mr-1.5" />
              Download MP4
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default GifToMp4Tool;
