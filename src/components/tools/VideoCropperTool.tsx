import React, { useEffect, useState } from 'react';
import { Crop, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { clampVideoCropRect, getVideoCodecArgs, makeEven, type VideoCropRect } from '@/lib/videoUtils';
import CropCanvasOverlay from './CropCanvas';
import SingleVideoWorkspace, { type LoadedVideoMeta } from './SingleVideoWorkspace';
import { PrecisionControlsMenu } from './ToolWorkspaceShell';

const ASPECT_PRESETS: { label: string; ratio: number | null }[] = [
  { label: 'Free', ratio: null },
  { label: '16:9', ratio: 16 / 9 },
  { label: '9:16 Vertical', ratio: 9 / 16 },
  { label: '1:1 Square', ratio: 1 },
  { label: '4:5 Portrait', ratio: 4 / 5 },
];

interface VideoScrubBarProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  duration: number;
  disabled: boolean;
}

const VideoScrubBar: React.FC<VideoScrubBarProps> = ({ videoRef, duration, disabled }) => {
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onTime = () => setCurrentTime(el.currentTime || 0);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onPause);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('seeked', onTime);
    return () => {
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onPause);
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('seeked', onTime);
    };
  }, [videoRef]);

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 pb-3 border-b border-border/70">
      <ActionTooltip label={playing ? 'Pause preview' : 'Play preview'}>
        <Button
          type="button"
          size="icon"
          variant="outline"
          aria-label={playing ? 'Pause video preview' : 'Play video preview'}
          onClick={togglePlay}
          className="min-h-[44px] min-w-[44px] shrink-0"
        >
          {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </Button>
      </ActionTooltip>

      <div className="flex-1 min-w-[160px] flex items-center gap-2.5 text-xs font-mono">
        <input
          type="range"
          min={0}
          max={Math.max(0.1, duration)}
          step={0.05}
          value={Math.min(currentTime, Math.max(0.1, duration))}
          disabled={disabled || duration <= 0}
          aria-label="Seek video frame"
          onChange={(e) => {
            const nextTime = parseFloat(e.target.value);
            setCurrentTime(nextTime);
            const el = videoRef.current;
            if (el) el.currentTime = nextTime;
          }}
          className="w-full accent-lime-600 cursor-pointer"
        />
        <span className="text-muted-foreground whitespace-nowrap shrink-0">
          {formatTimeSeconds(currentTime)} / {duration > 0 ? formatTimeSeconds(duration) : '0:00.0'}
        </span>
      </div>
    </div>
  );
};

const VideoCropperTool = () => {
  const [srcWidth, setSrcWidth] = useState(640);
  const [srcHeight, setSrcHeight] = useState(360);
  const [crop, setCrop] = useState<VideoCropRect>({ x: 0, y: 0, w: 640, h: 360 });
  const [activePreset, setActivePreset] = useState<string>('Free');
  const [smallerFile, setSmallerFile] = useState(true);

  const commitCrop = (next: VideoCropRect, mw = srcWidth, mh = srcHeight) => {
    setCrop(clampVideoCropRect(next, mw, mh, 32));
  };

  const handleLoaded = (meta: LoadedVideoMeta) => {
    const w = makeEven(meta.width);
    const h = makeEven(meta.height);
    setSrcWidth(w);
    setSrcHeight(h);
    setCrop({ x: 0, y: 0, w, h });
    setActivePreset('Free');
  };

  const applyAspectPreset = (label: string, ratio: number | null) => {
    setActivePreset(label);
    if (!ratio) {
      setCrop({ x: 0, y: 0, w: srcWidth, h: srcHeight });
      return;
    }

    let nextW = srcWidth;
    let nextH = makeEven(nextW / ratio);
    if (nextH > srcHeight) {
      nextH = srcHeight;
      nextW = makeEven(nextH * ratio);
    }
    const clampedW = Math.min(srcWidth, nextW);
    const clampedH = Math.min(srcHeight, nextH);
    commitCrop({
      x: (srcWidth - clampedW) / 2,
      y: (srcHeight - clampedH) / 2,
      w: clampedW,
      h: clampedH,
    });
  };

  return (
    <SingleVideoWorkspace
      actionLabel={`Crop (${crop.w}×${crop.h})`}
      actionIcon={<Crop className="w-4 h-4 mr-1.5" />}
      outputSuffix={`crop_${crop.w}x${crop.h}`}
      formats={['mp4', 'webm']}
      settingsKey={`${crop.x}:${crop.y}:${crop.w}:${crop.h}:${smallerFile}`}
      onVideoLoaded={handleLoaded}
      onResetSettings={(meta) => {
        handleLoaded(meta);
        setSmallerFile(true);
      }}
      buildFFmpegArgs={({ inputName, outputName, outputFormat }) => [
        '-i',
        inputName,
        '-vf',
        `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`,
        ...getVideoCodecArgs(outputFormat, smallerFile ? 28 : 23, 'superfast'),
        outputName,
      ]}
      renderPreviewToolbar={(meta) => (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
          <span>
            Selection: <strong className="text-foreground">{crop.w}×{crop.h} px</strong> at ({crop.x}, {crop.y})
          </span>
          <PrecisionControlsMenu
            label="Controls"
            title="Crop Region (px)"
          >
            {([
              { key: 'w', label: 'Width', min: Math.min(32, meta.width || srcWidth), max: meta.width || srcWidth, resetPreset: true },
              { key: 'h', label: 'Height', min: Math.min(32, meta.height || srcHeight), max: meta.height || srcHeight, resetPreset: true },
              { key: 'x', label: 'X offset', min: 0, max: Math.max(0, (meta.width || srcWidth) - crop.w), resetPreset: false },
              { key: 'y', label: 'Y offset', min: 0, max: Math.max(0, (meta.height || srcHeight) - crop.h), resetPreset: false },
            ] as const).map((field) => (
              <label key={field.key} className="block space-y-1 text-xs font-mono">
                <span className="flex justify-between text-muted-foreground">
                  <span>{field.label}</span>
                  <strong className="text-foreground">{crop[field.key]} px</strong>
                </span>
                <input
                  type="range"
                  min={field.min}
                  max={field.max}
                  step={2}
                  value={crop[field.key]}
                  disabled={field.max <= field.min}
                  onChange={(e) => {
                    const nextVal = parseInt(e.target.value, 10);
                    if (field.resetPreset) setActivePreset('Free');
                    commitCrop({ ...crop, [field.key]: nextVal });
                  }}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </label>
            ))}
          </PrecisionControlsMenu>
        </div>
      )}
      renderPreviewOverlay={() => (
        <CropCanvasOverlay
          mediaWidth={srcWidth}
          mediaHeight={srcHeight}
          crop={crop}
          minSize={32}
          evenPixels
          onChange={(next) => {
            setActivePreset('Free');
            commitCrop(next);
          }}
        />
      )}
      renderControls={({ meta, videoRef, processing }) => (
        <div className="space-y-4">
          <VideoScrubBar videoRef={videoRef} duration={meta.duration} disabled={processing} />

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono text-muted-foreground mr-1">Aspect preset</span>
            {ASPECT_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                aria-pressed={activePreset === preset.label}
                disabled={processing}
                onClick={() => applyAspectPreset(preset.label, preset.ratio)}
                className={`min-h-[38px] px-3 text-xs font-mono rounded-md border transition-colors ${
                  activePreset === preset.label
                    ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                    : 'bg-background text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="space-y-2 pt-2 border-t border-border/70">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-mono text-muted-foreground">Encoding quality</span>
              <HelpTooltip
                label="About crop encoding quality"
                text="Cropping video pixels always requires re-encoding. Smaller file keeps MP4 size compact; Higher quality keeps finer texture at a larger size."
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 rounded-md border border-border bg-background p-1">
              {[
                { id: true, label: 'Smaller file (compact)' },
                { id: false, label: 'Higher quality' },
              ].map((opt) => (
                <button
                  key={String(opt.id)}
                  type="button"
                  aria-pressed={smallerFile === opt.id}
                  disabled={processing}
                  onClick={() => setSmallerFile(opt.id)}
                  className={`min-h-[38px] px-3 text-xs font-mono rounded-sm transition-colors ${
                    smallerFile === opt.id
                      ? 'bg-accent text-accent-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Unboxed Inline Summary */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-4 sm:gap-x-5 gap-y-1.5 py-2.5 border-y border-border-subtle text-xs font-mono text-muted-foreground tabular-nums">
            <span>
              Crop: <strong className="text-foreground">{crop.w}×{crop.h}</strong>
            </span>
            <span>
              Offset: <strong className="text-foreground">({crop.x}, {crop.y})</strong>
            </span>
            <span>Source: {srcWidth}×{srcHeight}</span>
            <span>Duration: {meta.duration > 0 ? formatTimeSeconds(meta.duration) : '—'}</span>
          </div>
        </div>
      )}
    />
  );
};

export default VideoCropperTool;
