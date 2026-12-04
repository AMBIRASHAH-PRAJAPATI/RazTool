import { useEffect, useRef, useState } from 'react';
import { Camera, Download, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { validateVideoFile } from '@/lib/videoUtils';
import {
  MediaDropzone,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

const VideoThumbnailTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [duration, setDuration] = useState(0);
  const [dimensions, setDimensions] = useState({ w: 0, h: 0 });
  const [seekSec, setSeekSec] = useState(0);
  const [format, setFormat] = useState<'png' | 'jpeg'>('png');
  const [error, setError] = useState('');

  const [captureUrl, setCaptureUrl] = useState('');
  const [captureSize, setCaptureSize] = useState(0);
  const [captureExt, setCaptureExt] = useState<'png' | 'jpg'>('png');

  const videoRef = useRef<HTMLVideoElement | null>(null);

  const clearUrls = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (captureUrl) URL.revokeObjectURL(captureUrl);
    setPreviewUrl('');
    setCaptureUrl('');
    setCaptureSize(0);
  };

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (captureUrl) URL.revokeObjectURL(captureUrl);
    };
  }, [previewUrl, captureUrl]);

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
    const el = videoRef.current;
    if (!el) return;
    setDuration(Number.isFinite(el.duration) ? el.duration : 0);
    setDimensions({ w: el.videoWidth || 0, h: el.videoHeight || 0 });
    setSeekSec(0);
  };

  const handleCapture = async () => {
    const el = videoRef.current;
    if (!el || !el.videoWidth || !el.videoHeight) {
      setError('Video frame is not ready yet.');
      return;
    }
    setError('');
    if (captureUrl) URL.revokeObjectURL(captureUrl);

    try {
      const canvas = document.createElement('canvas');
      canvas.width = el.videoWidth;
      canvas.height = el.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.drawImage(el, 0, 0, canvas.width, canvas.height);

      const mime = format === 'png' ? 'image/png' : 'image/jpeg';
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to capture frame.'))),
          mime,
          0.92
        );
      });

      setCaptureUrl(URL.createObjectURL(blob));
      setCaptureSize(blob.size);
      setCaptureExt(format === 'png' ? 'png' : 'jpg');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Frame capture failed.');
    }
  };

  const handleDownload = () => {
    if (!captureUrl || !sourceFile) return;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const a = document.createElement('a');
    a.href = captureUrl;
    a.download = `${base}_frame.${captureExt}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleReset = () => {
    clearUrls();
    setSourceFile(null);
    setDuration(0);
    setDimensions({ w: 0, h: 0 });
    setError('');
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="video"
          accept="video/*,.mp4,.webm,.mov,.mkv"
          title="Drop a local video to capture full-resolution frames"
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
                {dimensions.w > 0 ? ` · ${dimensions.w}×${dimensions.h} · ${formatTimeSeconds(duration)}` : ''}
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleReset}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Change file
            </Button>
          </div>

          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <video
              ref={videoRef}
              controls
              playsInline
              preload="auto"
              src={previewUrl}
              onLoadedMetadata={handleMetadata}
              onTimeUpdate={() => {
                if (videoRef.current) setSeekSec(videoRef.current.currentTime);
              }}
              className="w-auto max-w-full max-h-[340px]"
            />
          </div>

          <div className="p-4 rounded-md bg-background border border-border space-y-3">
            <div className="flex justify-between text-xs font-mono">
              <label htmlFor="thumb-seek" className="text-muted-foreground">Frame timestamp</label>
              <span className="font-semibold text-foreground">{formatTimeSeconds(seekSec)}</span>
            </div>
            <input
              id="thumb-seek"
              type="range"
              min={0}
              max={Math.max(0.1, duration)}
              step={0.1}
              value={seekSec}
              onChange={(e) => {
                const t = parseFloat(e.target.value);
                setSeekSec(t);
                if (videoRef.current) videoRef.current.currentTime = t;
              }}
              className="w-full accent-lime-600"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Image format</span>
              <div className="inline-flex rounded-md border border-border bg-background p-0.5">
                {([
                  { id: 'png', label: 'PNG (Lossless)' },
                  { id: 'jpeg', label: 'JPG (Compact)' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormat(opt.id)}
                    className={`px-3.5 py-1.5 text-xs font-mono rounded-sm transition-colors ${
                      format === opt.id
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <Button
              type="button"
              onClick={handleCapture}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Camera className="w-4 h-4 mr-1.5" />
              Capture Current Frame
            </Button>
          </div>
        </div>
      )}

      {captureUrl && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={captureExt.toUpperCase()}
            sizeBytes={captureSize}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={captureUrl} alt="Extracted frame" className="max-h-[340px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button type="button" onClick={handleDownload} className="bg-foreground text-background hover:opacity-90">
              <Download className="w-4 h-4 mr-1.5" />
              Download {captureExt.toUpperCase()}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default VideoThumbnailTool;
