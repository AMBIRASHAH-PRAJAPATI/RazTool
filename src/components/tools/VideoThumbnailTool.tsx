import { useCallback, useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Camera, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { useVideoMetadataTimeout } from '@/lib/useVideoMetadataGuard';
import { validateVideoFile } from '@/lib/videoUtils';
import FilmstripTimeline from './FilmstripTimeline';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  PrecisionControlsMenu,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

const VideoThumbnailTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const previewUrl = useObjectUrl();
  const [duration, setDuration] = useState(0);
  const [dimensions, setDimensions] = useState({ w: 0, h: 0 });
  const [seekSec, setSeekSec] = useState(0);
  const [format, setFormat] = useState<'png' | 'jpeg'>('png');
  const [jpgQuality, setJpgQuality] = useState(92);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const job = useToolJob<{ ext: 'png' | 'jpg' }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${seekSec.toFixed(1)}:${format}:${format === 'jpeg' ? jpgQuality : 'lossless'}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = (file: File) => {
    const err = validateVideoFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }
    job.clearResult();
    job.setError('');
    setSourceFile(file);
    previewUrl.setFromBlob(file);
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
    if (!sourceFile || !el || !el.videoWidth || !el.videoHeight) {
      job.setError('Video frame is not ready yet.');
      return;
    }

    const ext = format === 'png' ? 'png' : 'jpg';
    const mime = format === 'png' ? 'image/png' : 'image/jpeg';
    const base = sourceFile.name.replace(/\.[^.]+$/, '');

    await job.runJob({
      settingsKey,
      ext,
      formatLabel: `${ext.toUpperCase()} · ${el.videoWidth}×${el.videoHeight}`,
      filename: `${base}_frame.${ext}`,
      verifyKind: 'image',
      meta: { ext },
      execute: async ({ setStatus }) => {
        setStatus('Capturing video frame...');
        const canvas = document.createElement('canvas');
        canvas.width = el.videoWidth;
        canvas.height = el.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable.');
        ctx.drawImage(el, 0, 0, canvas.width, canvas.height);

        return new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Failed to capture frame.'))),
            mime,
            format === 'jpeg' ? jpgQuality / 100 : undefined
          );
        });
      },
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    previewUrl.clear();
    setSourceFile(null);
    setDuration(0);
    setDimensions({ w: 0, h: 0 });
  };

  const failCorruptMetadata = useCallback(
    (msg: string) => {
      previewUrl.clear();
      setSourceFile(null);
      setDuration(0);
      setDimensions({ w: 0, h: 0 });
      job.setError(msg);
    },
    [job, previewUrl]
  );

  useVideoMetadataTimeout(
    Boolean(sourceFile && previewUrl.url && duration === 0),
    sourceFile?.name,
    failCorruptMetadata
  );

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

      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && previewUrl.url && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)}${
              dimensions.w > 0 ? ` · ${dimensions.w}×${dimensions.h} · ${formatTimeSeconds(duration)}` : ''
            }`}
            onReset={handleReset}
            accept="video/*,.mp4,.webm,.mov,.mkv"
            onFileSelected={handleFileSelected}
          />

          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <video
              ref={videoRef}
              controls
              playsInline
              preload="auto"
              src={previewUrl.url}
              onLoadedMetadata={handleMetadata}
              onError={() =>
                failCorruptMetadata(
                  `Could not decode "${sourceFile.name}". The file may be corrupted or use an unsupported codec.`
                )
              }
              onTimeUpdate={() => {
                if (videoRef.current) setSeekSec(videoRef.current.currentTime);
              }}
              className="w-auto max-w-full max-h-[340px]"
            />
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
              <span>
                Frame timestamp: <strong className="text-foreground">{formatTimeSeconds(seekSec)}</strong>
              </span>
              <PrecisionControlsMenu
                label="Controls"
                title="Seek Frame"
                disabled={job.processing}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-mono">
                  <button
                    type="button"
                    aria-label="Step back 0.1 seconds"
                    onClick={() => {
                      const t = Math.max(0, Number((seekSec - 0.1).toFixed(1)));
                      setSeekSec(t);
                      if (videoRef.current) videoRef.current.currentTime = t;
                    }}
                    className="min-w-[44px] min-h-[44px] px-2 rounded border border-border bg-background hover:border-foreground/40 text-foreground"
                  >
                    -0.1s
                  </button>
                  <span className="font-semibold text-foreground">{formatTimeSeconds(seekSec)}</span>
                  <button
                    type="button"
                    aria-label="Step forward 0.1 seconds"
                    onClick={() => {
                      const t = Math.min(Math.max(0.1, duration), Number((seekSec + 0.1).toFixed(1)));
                      setSeekSec(t);
                      if (videoRef.current) videoRef.current.currentTime = t;
                    }}
                    className="min-w-[44px] min-h-[44px] px-2 rounded border border-border bg-background hover:border-foreground/40 text-foreground"
                  >
                    +0.1s
                  </button>
                </div>
                <input
                  id="thumb-seek"
                  type="range"
                  aria-label="Frame seek slider"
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
              </PrecisionControlsMenu>
            </div>
            {duration > 0 && (
              <FilmstripTimeline
                src={previewUrl.url}
                duration={duration}
                mode="playhead"
                currentTime={seekSec}
                onSeek={(t) => {
                  setSeekSec(t);
                  if (videoRef.current) videoRef.current.currentTime = t;
                }}
              />
            )}
            {format === 'jpeg' && (
              <div className="pt-2 border-t border-border/60 space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <label htmlFor="thumb-quality" className="text-muted-foreground">JPG quality</label>
                  <span className="font-semibold text-foreground">{jpgQuality}%</span>
                </div>
                <input
                  id="thumb-quality"
                  type="range"
                  min={50}
                  max={100}
                  step={2}
                  value={jpgQuality}
                  onChange={(e) => setJpgQuality(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600"
                />
              </div>
            )}
          </div>

          <EstimatePanel
            items={[
              { label: 'Frame dimensions', value: dimensions.w > 0 ? `${dimensions.w}×${dimensions.h}` : 'Detecting...' },
              { label: 'Timestamp', value: formatTimeSeconds(seekSec) },
              { label: 'Format', value: format === 'png' ? 'PNG (Lossless)' : `JPG (${jpgQuality}%)` },
              { label: 'Target', value: 'Full source frame' },
            ]}
          />

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Image format</span>
              <div className="grid grid-cols-2 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
                {([
                  { id: 'png', label: 'PNG (Lossless)' },
                  { id: 'jpeg', label: 'JPG (Compact)' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={format === opt.id}
                    onClick={() => setFormat(opt.id)}
                    className={`min-h-[40px] px-3.5 text-xs font-mono rounded-sm transition-colors ${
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
              disabled={job.processing}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Camera className="w-4 h-4 mr-1.5" />
              Capture Current Frame
            </Button>
          </div>
        </div>
      )}

      {job.snapshot && job.isStale && <StaleResultNotice message="Timestamp or format changed. Capture frame again." />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={job.snapshot.url} alt="Extracted frame" className="max-h-[340px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download {job.snapshot.ext.toUpperCase()}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default VideoThumbnailTool;
