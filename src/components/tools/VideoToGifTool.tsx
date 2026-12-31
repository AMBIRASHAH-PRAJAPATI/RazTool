import { useCallback, useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { AlertTriangle, Download, Film } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { useVideoMetadataTimeout } from '@/lib/useVideoMetadataGuard';
import { getVideoExtension, validateVideoFile } from '@/lib/videoUtils';
import FilmstripTimeline from './FilmstripTimeline';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  PrecisionControlsMenu,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  WarningBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const VideoToGifTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const previewUrl = useObjectUrl();
  const [duration, setDuration] = useState(0);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [startSec, setStartSec] = useState(0);
  const [clipLength, setClipLength] = useState(5);
  const [fps, setFps] = useState(12);
  const [width, setWidth] = useState(480);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const job = useToolJob<{ fps: number; width: number }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${startSec.toFixed(1)}:${clipLength.toFixed(1)}:${fps}:${width}`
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
    const v = videoRef.current;
    const dur = v?.duration;
    if (dur && Number.isFinite(dur)) {
      setDuration(dur);
      setStartSec(0);
      setClipLength(Math.min(5, Math.max(1, Number(dur.toFixed(1)))));
    }
    if (v?.videoWidth && v?.videoHeight) {
      setVideoDims({ w: v.videoWidth, h: v.videoHeight });
    }
  };

  const handleConvert = async () => {
    if (!sourceFile) return;
    const ts = Date.now();
    const inputName = `gif_src_${ts}.${getVideoExtension(sourceFile.name)}`;
    const outputName = `out_${ts}.gif`;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const safeDur = Math.max(0.5, Math.min(15, clipLength));
    const filter = `fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`;

    await job.runJob({
      settingsKey,
      ext: 'gif',
      formatLabel: `GIF · ${fps} FPS · ${width}px`,
      filename: `${base}.gif`,
      verifyKind: 'gif',
      meta: { fps, width },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
          inputFile: sourceFile,
          inputName,
          outputName,
          outputMime: 'image/gif',
          args: ['-ss', startSec.toFixed(2), '-t', safeDur.toFixed(2), '-i', inputName, '-vf', filter, outputName],
          onProgress: setProgress,
          onStatus: setStatus,
        }),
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
    setVideoDims({ w: 0, h: 0 });
  };

  const failCorruptMetadata = useCallback(
    (msg: string) => {
      previewUrl.clear();
      setSourceFile(null);
      setDuration(0);
      setVideoDims({ w: 0, h: 0 });
      job.setError(msg);
    },
    [job, previewUrl]
  );

  useVideoMetadataTimeout(
    Boolean(sourceFile && previewUrl.url && duration === 0),
    sourceFile?.name,
    failCorruptMetadata
  );

  const estHeight = videoDims.w > 0 ? Math.max(1, Math.round((videoDims.h * width) / videoDims.w)) : 0;
  const estFrames = Math.round(Math.max(0.5, clipLength) * fps);

  const outputIsLarger = Boolean(job.snapshot && sourceFile && job.snapshot.size > sourceFile.size * 1.05);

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

      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && previewUrl.url && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)}${duration > 0 ? ` · ${formatTimeSeconds(duration)}` : ''}`}
            onReset={handleReset}
            accept="video/*,.mp4,.webm,.mov,.mkv"
            onFileSelected={handleFileSelected}
          />

          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <video
              ref={videoRef}
              controls
              playsInline
              preload="metadata"
              src={previewUrl.url}
              onLoadedMetadata={handleMetadata}
              onError={() =>
                failCorruptMetadata(
                  `Could not decode "${sourceFile.name}". The file may be corrupted or use an unsupported codec.`
                )
              }
              className="w-auto max-w-full max-h-[300px]"
            />
          </div>

          {duration > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                <span>
                  GIF range:{' '}
                  <strong className="text-foreground">
                    {formatTimeSeconds(startSec)} → {formatTimeSeconds(Math.min(duration, startSec + clipLength))} ({clipLength.toFixed(1)}s)
                  </strong>
                </span>
                <PrecisionControlsMenu
                  label="Controls"
                  title="GIF Range (s)"
                  disabled={job.processing}
                >
                  <label className="block space-y-1 text-xs font-mono">
                    <span className="flex justify-between text-muted-foreground">
                      <span>Start</span>
                      <strong className="text-foreground">{startSec.toFixed(1)}s</strong>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, Number((duration - 0.5).toFixed(1)))}
                      step={0.1}
                      value={startSec}
                      disabled={job.processing}
                      onChange={(e) => setStartSec(parseFloat(e.target.value))}
                      className="w-full accent-lime-600"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-mono">
                    <span className="flex justify-between text-muted-foreground">
                      <span>Max Length</span>
                      <strong className="text-foreground">{clipLength.toFixed(1)}s</strong>
                    </span>
                    <input
                      type="range"
                      min={0.5}
                      max={Math.min(15, Math.max(1, Number((duration - startSec).toFixed(1))))}
                      step={0.5}
                      value={clipLength}
                      disabled={job.processing}
                      onChange={(e) => setClipLength(parseFloat(e.target.value))}
                      className="w-full accent-lime-600"
                    />
                  </label>
                </PrecisionControlsMenu>
              </div>
              <FilmstripTimeline
                src={previewUrl.url}
                duration={duration}
                mode="range"
                startSec={startSec}
                endSec={Math.min(duration, startSec + clipLength)}
                minSpanSec={0.5}
                maxSpanSec={15}
                disabled={job.processing}
                onRangeChange={(s, e) => {
                  setStartSec(s);
                  setClipLength(Math.max(0.5, Number((e - s).toFixed(1))));
                }}
                onSeek={(t) => {
                  if (videoRef.current) videoRef.current.currentTime = t;
                }}
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
            <div className="space-y-1">
              <span className="text-muted-foreground block">Frame rate (FPS)</span>
              <AppSelect
                ariaLabel="Frame rate"
                value={String(fps)}
                disabled={job.processing}
                mono
                className="w-full"
                onValueChange={(v) => setFps(Number(v))}
                options={[
                  { value: '8', label: '8 FPS (Smallest)' },
                  { value: '10', label: '10 FPS' },
                  { value: '12', label: '12 FPS (Balanced)' },
                  { value: '15', label: '15 FPS (Smooth)' },
                ]}
              />
            </div>

            <div className="space-y-1">
              <span className="text-muted-foreground block">Width</span>
              <AppSelect
                ariaLabel="GIF width"
                value={String(width)}
                disabled={job.processing}
                mono
                className="w-full"
                onValueChange={(v) => setWidth(Number(v))}
                options={[
                  { value: '320', label: '320 px' },
                  { value: '480', label: '480 px (Recommended)' },
                  { value: '640', label: '640 px' },
                ]}
              />
            </div>
          </div>

          <EstimatePanel
            items={[
              { label: 'Dimensions', value: estHeight > 0 ? `${width}×${estHeight} px` : `${width}px wide` },
              { label: 'Clip length', value: `${clipLength.toFixed(1)}s` },
              { label: 'Frame rate', value: `${fps} FPS` },
              { label: 'Total frames', value: `~${estFrames}` },
            ]}
          />

          {width >= 640 && fps >= 12 && (
            <WarningBanner message="640px GIFs at 12+ FPS often exceed the original MP4 file size. Lower width to 480px or FPS to 10 for smaller shares." />
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              loading={job.processing}
              onClick={handleConvert}
              disabled={job.processing}
              className="w-full sm:w-auto min-h-[44px]"
            >
              {!job.processing && <Film className="w-4 h-4" />}
              {job.processing ? 'Generating GIF…' : 'Convert to GIF'}
            </Button>
          </div>
          {job.processing && (
            <ProcessingStatusBar
              status={job.statusText || 'Generating GIF locally…'}
              progress={job.progress}
              onCancel={() => job.cancel(resetFFmpeg)}
            />
          )}
        </div>
      )}

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader formatLabel={job.snapshot.formatLabel} sizeBytes={job.snapshot.size} onReset={handleReset} />
          {outputIsLarger && sourceFile && (
            <div className="p-3 rounded-md border border-amber-500/40 bg-amber-500/10 flex items-center gap-2 text-xs font-medium text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                GIF ({formatBytes(job.snapshot.size)}) is larger than the source video ({formatBytes(sourceFile.size)}). Lower FPS, width, or clip length to shrink it.
              </span>
            </div>
          )}
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={job.snapshot.url} alt="Generated GIF" className="max-h-[320px] w-auto rounded" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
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
