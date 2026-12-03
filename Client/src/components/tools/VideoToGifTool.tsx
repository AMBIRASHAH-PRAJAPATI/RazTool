import { useEffect, useRef, useState } from 'react';
import { Download, Film, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { getVideoExtension, validateVideoFile } from '@/lib/videoUtils';
import {
  MediaDropzone,
  ProcessingStatusBar,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

const VideoToGifTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [duration, setDuration] = useState(0);
  const [startSec, setStartSec] = useState(0);
  const [clipLength, setClipLength] = useState(5);
  const [fps, setFps] = useState(12);
  const [width, setWidth] = useState(480);

  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const [resultUrl, setResultUrl] = useState('');
  const [resultSize, setResultSize] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);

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
    const err = validateVideoFile(file);
    if (err) {
      setError(err);
      return;
    }
    setSourceFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleMetadata = () => {
    const dur = videoRef.current?.duration;
    if (dur && Number.isFinite(dur)) {
      setDuration(dur);
      setStartSec(0);
      setClipLength(Math.min(5, Math.max(1, Number(dur.toFixed(1)))));
    }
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
      const inputName = `gif_src_${ts}.${getVideoExtension(sourceFile.name)}`;
      const outputName = `out_${ts}.gif`;

      const safeDur = Math.max(0.5, Math.min(15, clipLength));
      const filter = `fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`;

      const blob = await runFFmpegJob({
        inputFile: sourceFile,
        inputName,
        outputName,
        outputMime: 'image/gif',
        args: ['-ss', startSec.toFixed(2), '-t', safeDur.toFixed(2), '-i', inputName, '-vf', filter, outputName],
        onProgress: setProgress,
        onStatus: setStatusText,
      });

      setResultUrl(URL.createObjectURL(blob));
      setResultSize(blob.size);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GIF creation failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!resultUrl || !sourceFile) return;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = `${base}.gif`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleReset = () => {
    clearUrls();
    setSourceFile(null);
    setDuration(0);
    setError('');
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="video"
          accept="video/*,.mp4,.webm,.mov,.mkv"
          title="Drop a video clip to convert into an animated GIF"
          formatsLabel="MP4, WebM, MOV, MKV"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && previewUrl && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div>
              <p className="text-sm font-mono font-semibold text-foreground">{sourceFile.name}</p>
              <p className="text-xs text-muted-foreground">
                {formatBytes(sourceFile.size)}
                {duration > 0 ? ` · ${formatTimeSeconds(duration)}` : ''}
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleReset} disabled={processing}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Change file
            </Button>
          </div>

          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <video
              ref={videoRef}
              controls
              playsInline
              preload="metadata"
              src={previewUrl}
              onLoadedMetadata={handleMetadata}
              className="w-auto max-w-full max-h-[300px]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 rounded-md bg-background border border-border text-xs font-mono">
            <label className="space-y-1">
              <span className="flex justify-between text-muted-foreground">
                <span>Start (s)</span>
                <strong className="text-foreground">{startSec.toFixed(1)}s</strong>
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, Number((duration - 0.5).toFixed(1)))}
                step={0.1}
                value={startSec}
                disabled={processing}
                onChange={(e) => setStartSec(parseFloat(e.target.value))}
                className="w-full accent-lime-600"
              />
            </label>

            <label className="space-y-1">
              <span className="flex justify-between text-muted-foreground">
                <span>Max Length (s)</span>
                <strong className="text-foreground">{clipLength.toFixed(1)}s</strong>
              </span>
              <input
                type="range"
                min={0.5}
                max={Math.min(15, Math.max(1, Number((duration - startSec).toFixed(1))))}
                step={0.5}
                value={clipLength}
                disabled={processing}
                onChange={(e) => setClipLength(parseFloat(e.target.value))}
                className="w-full accent-lime-600"
              />
            </label>

            <label className="space-y-1">
              <span className="text-muted-foreground block">Frame rate (FPS)</span>
              <select
                value={fps}
                disabled={processing}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-md border border-border bg-card text-xs font-mono"
              >
                <option value={8}>8 FPS (Smallest)</option>
                <option value={10}>10 FPS</option>
                <option value={12}>12 FPS (Balanced)</option>
                <option value={15}>15 FPS (Smooth)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-muted-foreground block">Width</span>
              <select
                value={width}
                disabled={processing}
                onChange={(e) => setWidth(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-md border border-border bg-card text-xs font-mono"
              >
                <option value={320}>320 px</option>
                <option value={480}>480 px (Recommended)</option>
                <option value={640}>640 px</option>
              </select>
            </label>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleConvert}
              disabled={processing}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Film className="w-4 h-4 mr-1.5" />
              {processing ? 'Generating GIF...' : 'Convert to GIF'}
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
            setError('GIF generation cancelled.');
          }}
        />
      )}

      {resultUrl && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader formatLabel="GIF" sizeBytes={resultSize} onReset={handleReset} />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Generated GIF" className="max-h-[320px] w-auto rounded" />
          </div>
          <div className="flex justify-end">
            <Button type="button" onClick={handleDownload} className="bg-foreground text-background hover:opacity-90">
              <Download className="w-4 h-4 mr-1.5" />
              Download GIF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default VideoToGifTool;
