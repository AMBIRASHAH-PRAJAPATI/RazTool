import { useState } from 'react';
import { Repeat } from 'lucide-react';
import { getVideoCodecArgs } from '@/lib/videoUtils';
import SingleVideoWorkspace from './SingleVideoWorkspace';
import { EstimatePanel, WarningBanner } from './ToolWorkspaceShell';
import { formatTimeSeconds } from '@/lib/audioUtils';

type ClipEffectMode = 'loop' | 'boomerang' | 'reverse';

const VideoLoopReverseTool = () => {
  const [mode, setMode] = useState<ClipEffectMode>('loop');
  const [loopCount, setLoopCount] = useState(2);
  const [includeAudio, setIncludeAudio] = useState(true);

  return (
    <SingleVideoWorkspace
      actionLabel={
        mode === 'loop'
          ? `Loop ${loopCount}× & Export`
          : mode === 'boomerang'
            ? 'Create Boomerang & Export'
            : 'Reverse Video & Export'
      }
      actionIcon={<Repeat className="w-4 h-4 mr-1.5" />}
      outputSuffix={mode === 'loop' ? `loop_${loopCount}x` : mode}
      formats={['mp4', 'webm']}
      settingsKey={`${mode}:${loopCount}:${includeAudio}`}
      onResetSettings={() => {
        setMode('loop');
        setLoopCount(2);
        setIncludeAudio(true);
      }}
      buildFFmpegArgs={({ inputName, outputName, outputFormat }) => {
        const videoCodec = getVideoCodecArgs(outputFormat, 24, 'superfast');
        if (mode === 'reverse') {
          if (!includeAudio) {
            return ['-i', inputName, '-vf', 'reverse', '-an', ...videoCodec, outputName];
          }
          return [
            '-i',
            inputName,
            '-vf',
            'reverse',
            '-af',
            'areverse',
            ...videoCodec,
            outputName,
          ];
        }

        if (mode === 'boomerang') {
          // Forward + Reverse seamless clip (muted cleanly for reliable multi-clip audio sync)
          return [
            '-i',
            inputName,
            '-filter_complex',
            '[0:v]split[v0][v1];[v1]reverse[vr];[v0][vr]concat=n=2:v=1:a=0[vout]',
            '-map',
            '[vout]',
            '-an',
            ...videoCodec,
            outputName,
          ];
        }

        // Seamless repeat loop (`-stream_loop N-1`)
        const extraLoops = Math.max(1, loopCount - 1);
        if (!includeAudio) {
          return ['-stream_loop', String(extraLoops), '-i', inputName, '-an', ...videoCodec, outputName];
        }
        return ['-stream_loop', String(extraLoops), '-i', inputName, ...videoCodec, outputName];
      }}
      renderControls={({ meta, outputFormat, processing }) => {
        const expectedDur =
          mode === 'loop'
            ? meta.duration * loopCount
            : mode === 'boomerang'
              ? meta.duration * 2
              : meta.duration;
        const needsFrameBuffer = mode === 'reverse' || mode === 'boomerang';

        return (
          <div className="space-y-4 p-4 rounded-md bg-background border border-border">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Effect mode</span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {([
                  { id: 'loop', label: 'Loop Repeat', hint: 'Play clip 2×–6× in a row' },
                  { id: 'boomerang', label: 'Boomerang', hint: 'Forward + Reverse bounce' },
                  { id: 'reverse', label: 'Reverse Playback', hint: 'Play backwards end-to-start' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={processing}
                    aria-pressed={mode === opt.id}
                    onClick={() => setMode(opt.id)}
                    className={`min-h-[44px] text-left px-3 py-2 text-xs font-mono rounded border transition-colors ${
                      mode === opt.id
                        ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    <span className="block font-semibold text-foreground">{opt.label}</span>
                    <span className="block text-[11px] text-muted-foreground mt-0.5">{opt.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            {mode === 'loop' && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Repeat count</span>
                  <span className="font-semibold text-foreground">{loopCount}× ({formatTimeSeconds(expectedDur)})</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[2, 3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={processing}
                      aria-pressed={loopCount === n}
                      onClick={() => setLoopCount(n)}
                      className={`min-h-[38px] text-xs font-mono rounded border transition-colors ${
                        loopCount === n
                          ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                          : 'bg-card text-muted-foreground border-border hover:text-foreground'
                      }`}
                    >
                      {n}×
                    </button>
                  ))}
                </div>
              </div>
            )}

            {mode !== 'boomerang' && (
              <label className="inline-flex items-center gap-2 text-xs font-mono text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAudio}
                  disabled={processing}
                  onChange={(e) => setIncludeAudio(e.target.checked)}
                  className="w-4 h-4 accent-lime-600"
                />
                <span>
                  {mode === 'reverse'
                    ? 'Reverse audio track too (uncheck if video has no audio)'
                    : 'Keep audio track (uncheck for silent loop / missing audio)'}
                </span>
              </label>
            )}

            {needsFrameBuffer && meta.duration > 20 && (
              <WarningBanner message="Reversing video frames holds uncompressed frames in browser memory. For clips over 20s, trim first with Video Cutter to avoid memory limits." />
            )}

            <EstimatePanel
              items={[
                { label: 'Mode', value: mode === 'loop' ? `Loop ${loopCount}×` : mode },
                { label: 'Out duration', value: formatTimeSeconds(expectedDur) },
                { label: 'Resolution', value: meta.width ? `${meta.width}×${meta.height}` : 'Source' },
                { label: 'Format', value: outputFormat.toUpperCase() },
              ]}
            />
          </div>
        );
      }}
    />
  );
};

export default VideoLoopReverseTool;
