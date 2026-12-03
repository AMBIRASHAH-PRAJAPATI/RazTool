import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, AudioWaveform, Pause, Play, RotateCcw } from 'lucide-react';
import { formatTimeSeconds } from '@/lib/audioUtils';

const SAMPLE_DURATION = 12.0;
const BAR_HEIGHTS = [
  24, 42, 30, 56, 38, 22, 48, 34, 54, 78, 64, 92, 85, 58, 70, 96, 82, 60, 88, 74, 48, 66, 90, 72,
  55, 80, 42, 30, 55, 25, 38, 20, 44, 18,
];

const HeroWaveformDemo = () => {
  const [startSec, setStartSec] = useState(2.2);
  const [endSec, setEndSec] = useState(9.4);
  const [exportFormat, setExportFormat] = useState<'MP3' | 'WAV'>('MP3');
  const [isPlaying, setIsPlaying] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const stopTimerRef = useRef<number | null>(null);

  const stopAudio = () => {
    if (stopTimerRef.current) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setIsPlaying(false);
  };

  useEffect(() => {
    return () => stopAudio();
  }, []);

  const handleTogglePreview = async () => {
    if (isPlaying) {
      stopAudio();
      return;
    }
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') await ctx.resume();

      // Play a brief real Web Audio harmonic chord preview for the selected span (capped at 2.5s for preview comfort)
      const previewLen = Math.min(2.5, Math.max(0.4, endSec - startSec));
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + previewLen);
      gain.connect(ctx.destination);

      [220, 277.18, 329.63].forEach((freq) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime);
        osc.connect(gain);
        osc.start();
        osc.stop(ctx.currentTime + previewLen);
      });

      setIsPlaying(true);
      stopTimerRef.current = window.setTimeout(() => {
        stopAudio();
      }, previewLen * 1000);
    } catch {
      setIsPlaying(false);
    }
  };

  const selectedDuration = Math.max(0.2, endSec - startSec);

  return (
    <div className="bg-card border border-foreground/20 rounded-lg p-5 sm:p-6 shadow-[4px_4px_0px_0px_rgba(20,20,19,0.08)]">
      {/* Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-md bg-accent text-accent-foreground border border-foreground/15 flex items-center justify-center shrink-0">
            <AudioWaveform className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-mono font-semibold text-foreground truncate">
              interactive_demo_track.mp3
            </div>
            <div className="text-xs text-muted-foreground">
              44.1 kHz · Stereo · {SAMPLE_DURATION.toFixed(1)}s interactive preview
            </div>
          </div>
        </div>
        <span className="px-2.5 py-1 text-[11px] font-mono font-medium bg-accent text-accent-foreground border border-foreground/15 rounded">
          Processed in browser
        </span>
      </div>

      {/* Waveform Canvas */}
      <div className="mt-4 bg-background border border-border rounded-md p-4">
        <div className="h-28 flex items-center justify-between gap-[3px] select-none" aria-hidden="true">
          {BAR_HEIGHTS.map((height, idx) => {
            const ratio = idx / BAR_HEIGHTS.length;
            const startRatio = startSec / SAMPLE_DURATION;
            const endRatio = endSec / SAMPLE_DURATION;
            const inRange = ratio >= startRatio && ratio <= endRatio;
            return (
              <div
                key={idx}
                className={`flex-1 rounded-[2px] transition-colors ${
                  inRange ? 'bg-primary' : 'bg-muted-foreground/30'
                }`}
                style={{ height: `${height}%` }}
              />
            );
          })}
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-xs font-mono text-muted-foreground space-y-1">
            <span className="flex justify-between">
              <span>Start</span>
              <span className="text-foreground font-semibold">{formatTimeSeconds(startSec)}</span>
            </span>
            <input
              type="range"
              min={0}
              max={Number((endSec - 0.5).toFixed(1))}
              step={0.1}
              value={startSec}
              onChange={(e) => {
                stopAudio();
                setStartSec(parseFloat(e.target.value));
              }}
              className="w-full accent-lime-600"
            />
          </label>
          <label className="text-xs font-mono text-muted-foreground space-y-1">
            <span className="flex justify-between">
              <span>End</span>
              <span className="text-foreground font-semibold">{formatTimeSeconds(endSec)}</span>
            </span>
            <input
              type="range"
              min={Number((startSec + 0.5).toFixed(1))}
              max={SAMPLE_DURATION}
              step={0.1}
              value={endSec}
              onChange={(e) => {
                stopAudio();
                setEndSec(parseFloat(e.target.value));
              }}
              className="w-full accent-lime-600"
            />
          </label>
        </div>

        <div className="mt-3 pt-3 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
          <span>
            Selection: <strong className="text-foreground">{selectedDuration.toFixed(1)}s</strong>
          </span>
          <span>Engine: Web Audio + FFmpeg.wasm</span>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleTogglePreview}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-secondary text-secondary-foreground border border-border rounded-md hover:border-foreground/30 transition-colors"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Stop tone' : 'Test Web Audio'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopAudio();
              setStartSec(2.2);
              setEndSec(9.4);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-2 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-border bg-background p-0.5" role="group" aria-label="Export format">
            {(['MP3', 'WAV'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setExportFormat(fmt)}
                className={`px-2.5 py-1 text-xs font-mono rounded-sm transition-colors ${
                  exportFormat === fmt
                    ? 'bg-primary text-primary-foreground font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>
          <Link
            to="/tools/mp3-cutter"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-foreground text-background rounded-md hover:opacity-90 transition-opacity"
          >
            <span>Open with your file</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
};

export default HeroWaveformDemo;
