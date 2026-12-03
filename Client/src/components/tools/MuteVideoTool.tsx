import { useEffect, useState } from 'react';
import { Download, RotateCcw, VolumeX } from 'lucide-react';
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

const MuteVideoTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState('');
  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const [resultUrl, setResultUrl] = useState('');
  const [resultSize, setResultSize] = useState(0);
  const [resultExt, setResultExt] = useState('mp4');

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
    setSourcePreviewUrl(URL.createObjectURL(file));
  };

  const handleMute = async () => {
    if (!sourceFile) return;
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setResultUrl('');
    setError('');
    setProcessing(true);
    setProgress(null);
    setStatusText('Loading FFmpeg.wasm engine...');

    try {
      const extMatch = sourceFile.name.match(/\.([a-zA-Z0-9]+)$/);
      const inputExt = extMatch ? extMatch[1].toLowerCase() : 'mp4';
      const outExt = inputExt === 'webm' ? 'webm' : 'mp4';
      const inputName = `src_${Date.now()}.${inputExt}`;
      const outputName = `muted_${Date.now()}.${outExt}`;

      const blob = await runFFmpegJob({
        inputFile: sourceFile,
        inputName,
        outputName,
        outputMime: outExt === 'webm' ? 'video/webm' : 'video/mp4',
        args: ['-i', inputName, '-c:v', 'copy', '-an', outputName],
        onProgress: setProgress,
        onStatus: setStatusText,
      });

      setResultUrl(URL.createObjectURL(blob));
      setResultSize(blob.size);
      setResultExt(outExt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mute video.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!resultUrl || !sourceFile) return;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = `${base}_muted.${resultExt}`;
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
          accept="video/*,.mp4,.webm,.mov,.mkv"
          title="Drop a local video file to remove its audio track"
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
              <p className="text-xs text-muted-foreground">{formatBytes(sourceFile.size)} · Stream copy (-c:v copy -an)</p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleReset} disabled={processing}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Change file
            </Button>
          </div>

          {sourcePreviewUrl && !resultUrl && (
            <div className="flex justify-center bg-black rounded-md overflow-hidden">
              <video controls src={sourcePreviewUrl} className="w-auto max-w-full max-h-[300px]" />
            </div>
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleMute}
              disabled={processing}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <VolumeX className="w-4 h-4 mr-1.5" />
              {processing ? 'Removing audio...' : 'Mute Video'}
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
            setError('Muting cancelled.');
          }}
        />
      )}

      {resultUrl && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`${resultExt.toUpperCase()} · Muted`}
            sizeBytes={resultSize}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <video controls src={resultUrl} className="w-auto max-w-full max-h-[320px]" />
          </div>
          <div className="flex justify-end">
            <Button type="button" onClick={handleDownload} className="bg-foreground text-background hover:opacity-90">
              <Download className="w-4 h-4 mr-1.5" />
              Download Muted Video (.{resultExt})
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default MuteVideoTool;
