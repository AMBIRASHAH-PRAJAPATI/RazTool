import React, { useEffect, useState } from 'react';
import { Crop, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NumberField } from '@/components/ui/number-field';
import { SegmentedControl } from '@/components/ui/segmented';
import { SliderField } from '@/components/ui/slider';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { clampVideoCropRect, getVideoCodecArgs, makeEven, type VideoCropRect } from '@/lib/videoUtils';
import CropCanvasOverlay from './CropCanvas';
import SingleVideoWorkspace, { type LoadedVideoMeta } from './SingleVideoWorkspace';

const ASPECT_PRESETS: { label: string; ratio: number | null }[] = [
  { label: 'Free', ratio: null },
  { label: '16:9', ratio: 16 / 9 },
  { label: '9:16', ratio: 9 / 16 },
  { label: '1:1', ratio: 1 },
  { label: '4:5', ratio: 4 / 5 },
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

  const safeDur = Math.max(0.1, duration);

  return (
    <div className="flex items-center gap-3">
      <ActionTooltip label={playing ? 'Pause preview' : 'Play preview'}>
        <Button
          type="button"
          size="icon"
          variant={playing ? 'default' : 'outline'}
          aria-label={playing ? 'Pause video preview' : 'Play video preview'}
          onClick={togglePlay}
          className="shrink-0"
        >
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        </Button>
      </ActionTooltip>

      <div className="flex-1 min-w-0">
        <SliderField
          id="crop-seek-slider"
          label="Preview frame"
          value={Math.min(currentTime, safeDur)}
          min={0}
          max={safeDur}
          step={0.05}
          disabled={disabled || duration <= 0}
          formatValue={(val) => `${formatTimeSeconds(val)} / ${duration > 0 ? formatTimeSeconds(duration) : '0:00.0'}`}
          onValueChange={(nextTime) => {
            setCurrentTime(nextTime);
            const el = videoRef.current;
            if (el) el.currentTime = nextTime;
          }}
        />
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

  const modifiedCount = (activePreset !== 'Free' ? 1 : 0) + (!smallerFile ? 1 : 0);

  return (
    <SingleVideoWorkspace
      actionLabel={`Crop ${crop.w}×${crop.h}`}
      actionIcon={<Crop className="size-4" />}
      outputSuffix={`crop_${crop.w}x${crop.h}`}
      formats={['mp4', 'webm']}
      settingsKey={`${crop.x}:${crop.y}:${crop.w}:${crop.h}:${smallerFile}`}
      customizeModifiedCount={modifiedCount}
      customizeTitle="Customize crop export"
      customizeDescription="Adjust aspect presets, exact pixel bounds, and encoding quality."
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
      renderPreviewToolbar={() => (
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-muted-foreground tabular-nums">
          <span>
            Selection: <strong className="text-foreground">{crop.w}×{crop.h} px</strong> at ({crop.x}, {crop.y})
          </span>
          {activePreset !== 'Free' && (
            <span className="text-primary-ink font-semibold">{activePreset}</span>
          )}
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
      renderCustomize={({ meta, processing }) => {
        const maxW = meta.width || srcWidth;
        const maxH = meta.height || srcHeight;
        return (
          <div className="space-y-4">
            <div className="space-y-2">
              <span className="text-xs font-semibold text-foreground block">Aspect preset</span>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                {ASPECT_PRESETS.map((preset) => {
                  const active = activePreset === preset.label;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      aria-pressed={active}
                      disabled={processing}
                      onClick={() => applyAspectPreset(preset.label, preset.ratio)}
                      className={`min-h-[40px] px-2.5 text-xs font-mono font-medium rounded-md border transition-colors cursor-pointer ${
                        active
                          ? 'border-primary bg-primary-soft text-primary-ink'
                          : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-border-subtle">
              <span className="text-xs font-semibold text-foreground block">Crop region (px)</span>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {([
                  { key: 'w', label: 'Width', min: Math.min(32, maxW), max: maxW, resetPreset: true },
                  { key: 'h', label: 'Height', min: Math.min(32, maxH), max: maxH, resetPreset: true },
                  { key: 'x', label: 'X offset', min: 0, max: Math.max(0, maxW - crop.w), resetPreset: false },
                  { key: 'y', label: 'Y offset', min: 0, max: Math.max(0, maxH - crop.h), resetPreset: false },
                ] as const).map((field) => (
                  <div key={field.key} className="space-y-1.5">
                    <span className="text-xs text-muted-foreground block">{field.label}</span>
                    <NumberField
                      ariaLabel={`Crop ${field.label}`}
                      value={crop[field.key]}
                      min={field.min}
                      max={field.max}
                      step={2}
                      unit="px"
                      disabled={processing || field.max <= field.min}
                      className="w-full"
                      onValueChange={(nextVal) => {
                        if (!Number.isFinite(nextVal)) return;
                        if (field.resetPreset) setActivePreset('Free');
                        commitCrop({ ...crop, [field.key]: nextVal });
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-foreground">Encoding quality</span>
                <HelpTooltip
                  label="About crop encoding quality"
                  text="Cropping video pixels always requires re-encoding. Smaller file keeps MP4 size compact; Higher quality keeps finer texture at a larger size."
                />
              </div>
              <SegmentedControl
                value={smallerFile ? 'smaller' : 'quality'}
                ariaLabel="Encoding quality"
                size="sm"
                onValueChange={(val) => setSmallerFile(val === 'smaller')}
                options={[
                  { value: 'smaller', label: 'Smaller file', disabled: processing },
                  { value: 'quality', label: 'Higher quality', disabled: processing },
                ]}
              />
            </div>
          </div>
        );
      }}
      renderControls={({ meta, videoRef, processing }) => (
        <VideoScrubBar videoRef={videoRef} duration={meta.duration} disabled={processing} />
      )}
      renderSummary={({ meta }) => (
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 font-mono text-xs text-muted-foreground tabular-nums">
          <span>
            Crop: <strong className="text-foreground">{crop.w}×{crop.h}</strong>
          </span>
          <span>
            Offset: <strong className="text-foreground">({crop.x}, {crop.y})</strong>
          </span>
          <span>
            Source: <strong className="text-foreground">{srcWidth}×{srcHeight}</strong>
          </span>
          <span>
            Duration: <strong className="text-foreground">{meta.duration > 0 ? formatTimeSeconds(meta.duration) : '—'}</strong>
          </span>
        </div>
      )}
    />
  );
};

export default VideoCropperTool;
