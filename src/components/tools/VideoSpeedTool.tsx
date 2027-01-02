import { useState } from 'react';
import { AlertTriangle, Gauge } from 'lucide-react';
import { SegmentedControl } from '@/components/ui/segmented';
import { SliderField } from '@/components/ui/slider';
import { HelpTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { buildVideoSpeedArgs, type VideoSpeedEncodeMode } from '@/lib/videoUtils';
import SingleVideoWorkspace from './SingleVideoWorkspace';

const SPEED_PRESETS = [0.25, 0.5, 0.75, 1.25, 1.5, 2.0, 4.0];

const ENCODE_MODES: { id: VideoSpeedEncodeMode; label: string; detail: string }[] = [
  { id: 'smaller', label: 'Smaller file', detail: 'CRF 28 · Compact' },
  { id: 'quality', label: 'Higher quality', detail: 'CRF 23 · Sharper motion' },
  { id: 'copy', label: 'Fast MP4 copy', detail: 'Keeps original size' },
];

const VideoSpeedTool = () => {
  const [speed, setSpeed] = useState(1.5);
  const [muteAudio, setMuteAudio] = useState(false);
  const [encodeMode, setEncodeMode] = useState<VideoSpeedEncodeMode>('smaller');

  const modifiedCount =
    (Math.abs(speed - 1.5) >= 0.01 ? 1 : 0) + (muteAudio ? 1 : 0) + (encodeMode !== 'smaller' ? 1 : 0);

  return (
    <SingleVideoWorkspace
      actionLabel={`Export ${speed.toFixed(2)}×`}
      actionIcon={<Gauge className="size-4" />}
      outputSuffix={`speed_${speed.toFixed(2)}x`}
      formats={encodeMode === 'copy' ? ['mp4'] : ['mp4', 'webm']}
      settingsKey={`${speed.toFixed(2)}:${muteAudio}:${encodeMode}`}
      previewPlaybackRate={speed}
      customizeModifiedCount={modifiedCount}
      customizeTitle="Customize speed export"
      customizeDescription="Pick speed presets, audio handling, and encoding mode."
      validateBeforeProcess={(meta) => {
        if (encodeMode === 'copy' && /\.webm$/i.test(meta.file.name)) {
          return 'Fast MP4 copy requires an MP4/H.264 clip. Switch to Smaller file (CRF 28) for WebM sources.';
        }
        return null;
      }}
      onResetSettings={() => {
        setSpeed(1.5);
        setMuteAudio(false);
        setEncodeMode('smaller');
      }}
      buildFFmpegArgs={({ inputName, outputName, outputFormat }) =>
        buildVideoSpeedArgs({
          inputName,
          outputName,
          outputFormat,
          speed,
          muteAudio,
          encodeMode,
        })
      }
      renderCustomize={({ videoRef, setOutputFormat, processing }) => {
        const applySpeed = (next: number) => {
          setSpeed(next);
          if (videoRef.current) {
            videoRef.current.playbackRate = Math.max(0.25, Math.min(4, next));
            videoRef.current.preservesPitch = true;
          }
        };

        return (
          <div className="space-y-4">
            <div className="space-y-2">
              <span className="text-xs font-semibold text-foreground block">Speed presets</span>
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                {SPEED_PRESETS.map((preset) => {
                  const active = Math.abs(speed - preset) < 0.01;
                  return (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={active}
                      disabled={processing}
                      onClick={() => applySpeed(preset)}
                      className={`min-h-[40px] px-2 text-xs font-mono font-medium rounded-md border transition-colors cursor-pointer tabular-nums ${
                        active
                          ? 'border-primary bg-primary-soft text-primary-ink'
                          : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {preset}×
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
              <span className="text-xs font-semibold text-foreground">Audio handling</span>
              <SegmentedControl
                value={muteAudio ? 'mute' : 'keep'}
                ariaLabel="Audio handling"
                size="sm"
                onValueChange={(val) => setMuteAudio(val === 'mute')}
                options={[
                  { value: 'keep', label: 'Keep audio', disabled: processing },
                  { value: 'mute', label: 'Mute audio', disabled: processing },
                ]}
              />
            </div>

            <div className="space-y-2 pt-3 border-t border-border-subtle">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-foreground">Encoding &amp; size mode</span>
                <HelpTooltip
                  label="Compare encoding modes"
                  text="Smaller file re-encodes smoothly at compact file sizes. Higher quality keeps sharper motion detail. Fast MP4 copy keeps the original video stream for H.264 MP4 clips up to 2x."
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {ENCODE_MODES.map((opt) => {
                  const active = encodeMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      disabled={processing}
                      onClick={() => {
                        setEncodeMode(opt.id);
                        if (opt.id === 'copy') setOutputFormat('mp4');
                      }}
                      className={`min-h-[44px] text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                        active
                          ? 'border-primary bg-primary-soft text-primary-ink'
                          : 'border-border-control bg-card text-foreground hover:border-foreground/30'
                      }`}
                    >
                      <span className="block text-xs font-semibold">{opt.label}</span>
                      <span className="block text-[11px] text-muted-foreground mt-0.5">{opt.detail}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      }}
      renderControls={({ meta, videoRef, processing }) => {
        const applySpeed = (next: number) => {
          setSpeed(next);
          if (videoRef.current) {
            videoRef.current.playbackRate = Math.max(0.25, Math.min(4, next));
            videoRef.current.preservesPitch = true;
          }
        };

        return (
          <div className="space-y-3">
            <SliderField
              id="video-speed-range"
              label="Playback speed (0.25× slow-mo to 4× timelapse)"
              value={speed}
              min={0.25}
              max={4.0}
              step={0.05}
              disabled={processing}
              formatValue={(val) =>
                `${val.toFixed(2)}× · ${formatTimeSeconds(meta.duration)} → ${formatTimeSeconds(
                  meta.duration > 0 ? meta.duration / val : 0
                )}`
              }
              onValueChange={applySpeed}
            />

            {encodeMode === 'copy' && speed > 2 && (
              <p role="status" aria-live="polite" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                <span>
                  Fast MP4 copy above 2.0× keeps high source frame rates, which can stutter on some players. Switch to Smaller file (CRF 28) for smoother 4× timelapse playback.
                </span>
              </p>
            )}

            {Math.abs(speed - 1) < 0.01 && !muteAudio && (
              <p role="status" aria-live="polite" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                <span>
                  Speed is set to 1.00×. Drag toward 0.25× for slow motion or 2.0× to 4.0× for timelapse.
                </span>
              </p>
            )}
          </div>
        );
      }}
      renderSummary={({ meta, outputFormat }) => {
        const estDuration = meta.duration > 0 ? meta.duration / speed : 0;
        return (
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 font-mono text-xs text-muted-foreground tabular-nums">
            <span>
              Speed: <strong className="text-foreground">{speed.toFixed(2)}×</strong>
            </span>
            <span>
              Duration: <strong className="text-foreground">{formatTimeSeconds(meta.duration)} → {formatTimeSeconds(estDuration)}</strong>
            </span>
            <span>
              Encoding: <strong className="text-foreground">{encodeMode === 'copy' ? 'Stream copy' : encodeMode === 'smaller' ? 'CRF 28' : 'CRF 23'}</strong>
            </span>
            <span>
              Format: <strong className="text-foreground">{outputFormat.toUpperCase()}</strong>
            </span>
          </div>
        );
      }}
    />
  );
};

export default VideoSpeedTool;
