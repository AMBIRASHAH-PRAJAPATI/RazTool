import { useEffect, useRef, useState } from 'react';
import { VolumeX } from 'lucide-react';
import { formatTimeSeconds } from '@/lib/audioUtils';
import SingleAudioFilterWorkspace, { type LoadedAudioMeta } from './SingleAudioFilterWorkspace';

const MIN_REMAINING_SEC = 0.25;

const SilenceSectionsTool = () => {
  const [loadedMeta, setLoadedMeta] = useState<LoadedAudioMeta | null>(null);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [mode, setMode] = useState<'mute' | 'remove'>('mute');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedMeta || loadedMeta.peaks.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const startRatio = startSec / loadedMeta.duration;
    const endRatio = endSec / loadedMeta.duration;
    const barWidth = width / loadedMeta.peaks.length;

    loadedMeta.peaks.forEach((peak, idx) => {
      const ratio = idx / loadedMeta.peaks.length;
      const inTarget = ratio >= startRatio && ratio <= endRatio;
      const barHeight = Math.max(4, peak * (height - 16));
      const x = idx * barWidth;
      const y = (height - barHeight) / 2;
      ctx.fillStyle = inTarget ? '#dc2626' : '#84cc16';
      ctx.fillRect(x + 1, y, Math.max(1.5, barWidth - 2), barHeight);
    });
  }, [loadedMeta, startSec, endSec]);

  return (
    <SingleAudioFilterWorkspace
      actionLabel={mode === 'mute' ? 'Mute Selected Range' : 'Remove Selected Range'}
      actionIcon={<VolumeX className="w-4 h-4 mr-1.5" />}
      outputSuffix={mode === 'mute' ? 'silenced' : 'cut_range'}
      settingsKey={`${mode}:${startSec.toFixed(2)}:${endSec.toFixed(2)}`}
      validateBeforeProcess={(meta) => {
        if (mode === 'remove') {
          const remaining = meta.duration - Math.max(0, endSec - startSec);
          if (remaining < MIN_REMAINING_SEC) {
            return `Cannot remove the entire track. Leave at least ${MIN_REMAINING_SEC.toFixed(2)}s of audio, or switch to Mute section.`;
          }
        }
        return null;
      }}
      onAudioLoaded={(meta) => {
        setLoadedMeta(meta);
        setStartSec(Number((meta.duration * 0.2).toFixed(1)));
        setEndSec(Number((meta.duration * 0.5).toFixed(1)));
      }}
      buildFFmpegArgs={({ inputName, meta }) => {
        const s = Math.max(0, startSec).toFixed(2);
        const e = Math.min(meta.duration, endSec).toFixed(2);

        if (mode === 'mute') {
          return ['-i', inputName, '-vn', '-af', `volume=enable='between(t,${s},${e})':volume=0`];
        }

        // Remove selected range by keeping [0..start] and [end..duration] and concatenating
        if (startSec <= 0.05) {
          return ['-ss', e, '-i', inputName, '-vn'];
        }
        if (endSec >= meta.duration - 0.05) {
          return ['-t', s, '-i', inputName, '-vn'];
        }
        return [
          '-i',
          inputName,
          '-vn',
          '-filter_complex',
          `[0:a]atrim=0:${s},asetpts=PTS-STARTPTS[a0];[0:a]atrim=${e}:${meta.duration.toFixed(2)},asetpts=PTS-STARTPTS[a1];[a0][a1]concat=n=2:v=0:a=1[outa]`,
          '-map',
          '[outa]',
        ];
      }}
      renderControls={({ meta, processing }) => (
        <div className="space-y-4 p-4 rounded-md bg-background border border-border">
          <div className="bg-card border border-border rounded p-3">
            <canvas ref={canvasRef} width={720} height={96} className="w-full h-24" />
            <p className="text-[11px] font-mono text-muted-foreground mt-2">
              Red region = section to {mode === 'mute' ? 'silence (0 volume)' : 'cut out'} ({formatTimeSeconds(endSec - startSec)})
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-muted-foreground">Range start</span>
                <span className="font-semibold text-foreground">{formatTimeSeconds(startSec)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0, Number((endSec - 0.2).toFixed(1)))}
                step={0.1}
                value={startSec}
                disabled={processing}
                onChange={(e) => setStartSec(parseFloat(e.target.value))}
                className="w-full accent-red-600"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-muted-foreground">Range end</span>
                <span className="font-semibold text-foreground">{formatTimeSeconds(endSec)}</span>
              </div>
              <input
                type="range"
                min={Math.min(meta.duration, Number((startSec + 0.2).toFixed(1)))}
                max={meta.duration}
                step={0.1}
                value={endSec}
                disabled={processing}
                onChange={(e) => setEndSec(parseFloat(e.target.value))}
                className="w-full accent-red-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {([
              { id: 'mute', label: 'Mute section (keep timing)' },
              { id: 'remove', label: 'Remove section (shorten track)' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={mode === opt.id}
                disabled={processing}
                onClick={() => setMode(opt.id)}
                className={`min-h-[44px] px-3 py-2 text-xs font-mono rounded border transition-colors ${
                  mode === opt.id
                    ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                    : 'bg-card text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {mode === 'remove' && meta.duration - Math.max(0, endSec - startSec) < MIN_REMAINING_SEC && (
            <p className="text-xs font-medium text-destructive">
              Selected range removes nearly the entire track (under {MIN_REMAINING_SEC.toFixed(2)}s left). Shorten the range or use Mute section instead.
            </p>
          )}
        </div>
      )}
    />
  );
};

export default SilenceSectionsTool;
