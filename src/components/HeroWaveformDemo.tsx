import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, AudioWaveform, Pause, Play, RotateCcw } from 'lucide-react';
import { formatTimeSeconds } from '@/lib/audioUtils';

const SAMPLE_DURATION = 12.0;
const BAR_HEIGHTS = [
  24, 42, 30, 56, 38, 22, 48, 34, 54, 78, 64, 92, 85, 58, 70, 96, 82, 60, 88, 74, 48, 66, 90, 72,
  55, 80, 42, 30, 55, 25, 38, 20, 44, 18, 36, 26,
];

const HeroWaveformDemo = () => {
  const [startSec, setStartSec] = useState(2.2);
  const [endSec, setEndSec] = useState(9.4);
  const [exportFormat, setExportFormat] = useState<'MP3' | 'WAV'>('MP3');
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadRatio, setPlayheadRatio] = useState<number | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const stopTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopAudio = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setIsPlaying(false);
    setPlayheadRatio(null);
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

      const previewLen = Math.min(2.6, Math.max(0.4, endSec - startSec));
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

      const startTime = performance.now();
      const sRatio = startSec / SAMPLE_DURATION;
      const eRatio = endSec / SAMPLE_DURATION;

      const tick = (now: number) => {
        const elapsed = (now - startTime) / 1000;
        const t = Math.min(1, elapsed / previewLen);
        setPlayheadRatio(sRatio + (eRatio - sRatio) * t);
        if (t < 1) {
          rafRef.current = window.requestAnimationFrame(tick);
        }
      };

      setIsPlaying(true);
      setPlayheadRatio(sRatio);
      rafRef.current = window.requestAnimationFrame(tick);
      stopTimerRef.current = window.setTimeout(() => stopAudio(), previewLen * 1000);
    } catch {
      setIsPlaying(false);
    }
  };

  const selectedDuration = Math.max(0.2, endSec - startSec);
  const startRatio = startSec / SAMPLE_DURATION;
  const endRatio = endSec / SAMPLE_DURATION;

  return (
    <div className="bg-card border border-border rounded-xl shadow-[var(--shadow-bench)] overflow-hidden">
      <div className="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-md bg-primary-soft text-primary-ink flex items-center justify-center shrink-0">
            <AudioWaveform className="w-4 h-4" />
          </div>
          <span className="text-sm font-mono font-semibold text-foreground truncate">
            sample_clip.mp3
          </span>
        </div>
        <span className="text-xs font-mono text-muted-foreground tabular-nums shrink-0">
          {selectedDuration.toFixed(1)}s selected
        </span>
      </div>

      <div className="p-5 space-y-4">
        <div className="relative bg-surface-sunken rounded-lg px-4 py-5 shadow-[var(--shadow-recessed)] overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-y-0 bg-primary/10 border-x border-primary/50 pointer-events-none transition-[left,width] duration-75"
            style={{
              left: `${startRatio * 100}%`,
              width: `${Math.max(2, (endRatio - startRatio) * 100)}%`,
            }}
          />

          {playheadRatio !== null && (
            <div
              aria-hidden="true"
              className="absolute inset-y-0 w-[2px] bg-primary pointer-events-none z-10"
              style={{ left: `${playheadRatio * 100}%` }}
            />
          )}

          <div className="relative h-28 flex items-center justify-between gap-[3px] select-none" aria-hidden="true">
            {BAR_HEIGHTS.map((height, idx) => {
              const ratio = idx / (BAR_HEIGHTS.length - 1);
              const inRange = ratio >= startRatio && ratio <= endRatio;
              return (
                <div
                  key={idx}
                  className={`flex-1 rounded-[2px] transition-colors duration-100 ${
                    inRange ? 'bg-primary' : 'bg-muted-foreground/25'
                  }`}
                  style={{ height: `${height}%` }}
                />
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="text-xs font-mono text-muted-foreground space-y-1">
            <span className="flex justify-between tabular-nums">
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
              className="w-full"
            />
          </label>
          <label className="text-xs font-mono text-muted-foreground space-y-1">
            <span className="flex justify-between tabular-nums">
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
              className="w-full"
            />
          </label>
        </div>
      </div>

      <div className="px-5 py-3 border-t border-border-subtle bg-surface-subtle/50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleTogglePreview}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 text-xs font-semibold bg-card text-foreground border border-border rounded-md hover:border-border-strong transition-colors active:scale-[0.98]"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5 text-primary-ink" /> : <Play className="w-3.5 h-3.5 text-primary-ink" />}
            <span>{isPlaying ? 'Stop' : 'Play'}</span>
          </button>
          <button
            type="button"
            aria-label="Reset sample trim"
            onClick={() => {
              stopAudio();
              setStartSec(2.2);
              setEndSec(9.4);
            }}
            className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] text-muted-foreground hover:text-foreground hover:bg-surface-subtle transition-colors rounded-md"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="inline-flex rounded-md bg-surface-sunken p-0.5 shadow-[var(--shadow-recessed)]"
            role="group"
            aria-label="Export format"
          >
            {(['MP3', 'WAV'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                aria-pressed={exportFormat === fmt}
                onClick={() => setExportFormat(fmt)}
                className={`min-h-[34px] px-2.5 text-xs font-mono rounded-[5px] transition-[background-color,color,box-shadow] duration-[var(--duration-fast)] ${
                  exportFormat === fmt
                    ? 'bg-card text-foreground font-semibold shadow-[var(--shadow-bench)]'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>
          <Link
            to="/tools/mp3-cutter"
            className="group inline-flex items-center gap-1.5 min-h-[40px] px-3.5 text-xs font-semibold bg-foreground text-background rounded-md hover:opacity-90 transition-opacity active:scale-[0.98]"
          >
            <span>Try with your file</span>
            <ArrowRight className="w-3.5 h-3.5 transition-transform duration-[var(--duration-fast)] group-hover:translate-x-0.5" />
          </Link>
        </div>
      </div>
    </div>
  );
};

export default HeroWaveformDemo;
