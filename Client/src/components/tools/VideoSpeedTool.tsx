import { useState } from 'react';
import { AlertTriangle, Gauge } from 'lucide-react';
import { HelpTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { buildVideoSpeedArgs, type VideoSpeedEncodeMode } from '@/lib/videoUtils';
import SingleVideoWorkspace from './SingleVideoWorkspace';

const SPEED_PRESETS = [0.25, 0.5, 0.75, 1.25, 1.5, 2.0, 4.0];

const ENCODE_MODES: { id: VideoSpeedEncodeMode; label: string }[] = [
  { id: 'smaller', label: 'Smaller file (CRF 28)' },
  { id: 'quality', label: 'Higher quality (CRF 23)' },
  { id: 'copy', label: 'Fast MP4 copy (keeps size)' },
];

const VideoSpeedTool = () => {
  const [speed, setSpeed] = useState(1.5);
  const [muteAudio, setMuteAudio] = useState(false);
  const [encodeMode, setEncodeMode] = useState<VideoSpeedEncodeMode>('smaller');

  return (
    <SingleVideoWorkspace
      actionLabel={`Export ${speed.toFixed(2)}× Video`}
      actionIcon={<Gauge className="w-4 h-4 mr-1.5" />}
      outputSuffix={`speed_${speed.toFixed(2)}x`}
      formats={encodeMode === 'copy' ? ['mp4'] : ['mp4', 'webm']}
      settingsKey={`${speed.toFixed(2)}:${muteAudio}:${encodeMode}`}
      previewPlaybackRate={speed}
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
      renderControls={({ meta, videoRef, outputFormat, setOutputFormat, processing }) => {
        const estDuration = meta.duration > 0 ? meta.duration / speed : 0;

        const applySpeed = (next: number) => {
          setSpeed(next);
          if (videoRef.current) {
            videoRef.current.playbackRate = Math.max(0.25, Math.min(4, next));
            videoRef.current.preservesPitch = true;
          }
        };

        return (
          <div className="space-y-4">
            <div className="space-y-3.5 pt-3 border-t border-border">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <label htmlFor="video-speed-range" className="text-muted-foreground">
                  Playback speed (0.25× slow-mo to 4.0× timelapse)
                </label>
                <span className="font-bold text-foreground">
                  {speed.toFixed(2)}× · {formatTimeSeconds(meta.duration)} → {formatTimeSeconds(estDuration)}
                </span>
              </div>

              <input
                id="video-speed-range"
                type="range"
                min={0.25}
                max={4.0}
                step={0.05}
                value={speed}
                disabled={processing}
                onChange={(e) => applySpeed(parseFloat(e.target.value))}
                className="w-full accent-lime-600 cursor-pointer"
              />

              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                {SPEED_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={Math.abs(speed - preset) < 0.01}
                    disabled={processing}
                    onClick={() => applySpeed(preset)}
                    className={`min-h-[44px] px-2 text-xs font-mono rounded border transition-colors ${
                      Math.abs(speed - preset) < 0.01
                        ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                        : 'bg-background text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {preset}×
                  </button>
                ))}
              </div>

              <div className="space-y-1.5 pt-2 border-t border-border/60">
                <span className="text-xs font-mono text-muted-foreground block">
                  Audio handling
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 rounded-md border border-border bg-background p-1">
                  {[
                    { mute: false, label: 'Keep audio (pitch preserved)' },
                    { mute: true, label: 'Mute audio' },
                  ].map((opt) => (
                    <button
                      key={String(opt.mute)}
                      type="button"
                      aria-pressed={muteAudio === opt.mute}
                      disabled={processing}
                      onClick={() => setMuteAudio(opt.mute)}
                      className={`min-h-[44px] px-3 text-xs font-mono rounded-sm transition-colors ${
                        muteAudio === opt.mute
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-border/60">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono text-muted-foreground">
                    Encoding &amp; size mode
                  </span>
                  <HelpTooltip
                    label="Compare encoding modes"
                    text="Smaller file re-encodes smoothly at compact file sizes. Higher quality keeps sharper motion detail. Fast MP4 copy keeps the original video stream for H.264 MP4 clips up to 2x."
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {ENCODE_MODES.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={encodeMode === opt.id}
                      disabled={processing}
                      onClick={() => {
                        setEncodeMode(opt.id);
                        if (opt.id === 'copy') setOutputFormat('mp4');
                      }}
                      className={`min-h-[44px] px-3 py-1.5 text-xs font-mono rounded border transition-colors ${
                        encodeMode === opt.id
                          ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                          : 'bg-background text-muted-foreground border-border hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="border-y border-border py-2.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
              <div>
                <span className="text-[11px] text-muted-foreground block">Speed</span>
                <span className="font-semibold text-foreground">{speed.toFixed(2)}×</span>
              </div>
              <div>
                <span className="text-[11px] text-muted-foreground block">Duration</span>
                <span className="font-semibold text-foreground">
                  {formatTimeSeconds(meta.duration)} → {formatTimeSeconds(estDuration)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-muted-foreground block">Encoding</span>
                <span className="font-semibold text-foreground">
                  {encodeMode === 'copy' ? 'Stream copy' : encodeMode === 'smaller' ? 'CRF 28' : 'CRF 23'}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-muted-foreground block">Container</span>
                <span className="font-semibold text-foreground">{outputFormat.toUpperCase()}</span>
              </div>
            </div>

            {encodeMode === 'copy' && speed > 2 && (
              <p
                role="status"
                aria-live="polite"
                className="flex items-start gap-2 text-xs font-medium text-amber-700 dark:text-amber-300"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Fast MP4 copy above 2.0× keeps high source frame rates, which can stutter on some players. Switch to Smaller file (CRF 28) for smoother 4× timelapse playback.
                </span>
              </p>
            )}

            {Math.abs(speed - 1) < 0.01 && !muteAudio && (
              <p
                role="status"
                aria-live="polite"
                className="flex items-start gap-2 text-xs font-medium text-amber-700 dark:text-amber-300"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Speed is set to 1.00×. Drag toward 0.25× for slow motion or 2.0× to 4.0× for timelapse.
                </span>
              </p>
            )}
          </div>
        );
      }}
    />
  );
};

export default VideoSpeedTool;
