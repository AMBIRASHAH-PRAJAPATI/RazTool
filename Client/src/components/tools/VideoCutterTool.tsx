import { useState } from 'react';
import { Play, Scissors } from 'lucide-react';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { getVideoCodecArgs } from '@/lib/videoUtils';
import SingleVideoWorkspace, { type LoadedVideoMeta } from './SingleVideoWorkspace';
import FilmstripTimeline from './FilmstripTimeline';
import { EstimatePanel, formatBytes } from './ToolWorkspaceShell';

const VideoCutterTool = () => {
  const [duration, setDuration] = useState(0);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [accurateMode, setAccurateMode] = useState(true);

  const handleLoaded = (meta: LoadedVideoMeta) => {
    const dur = Math.max(0.5, Number(meta.duration.toFixed(1)));
    setDuration(dur);
    setStartSec(0);
    setEndSec(dur);
  };

  return (
    <SingleVideoWorkspace
      actionLabel="Trim & Export Video"
      actionIcon={<Scissors className="w-4 h-4 mr-1.5" />}
      outputSuffix="trimmed"
      formats={['mp4', 'webm']}
      settingsKey={`${startSec.toFixed(1)}:${endSec.toFixed(1)}:${accurateMode}`}
      onVideoLoaded={handleLoaded}
      onResetSettings={(meta) => {
        handleLoaded(meta);
        setAccurateMode(true);
      }}
      buildFFmpegArgs={({ inputName, outputName, outputFormat }) => {
        const clipDuration = Math.max(0.2, endSec - startSec);
        if (!accurateMode && outputFormat === 'mp4') {
          return [
            '-ss',
            startSec.toFixed(2),
            '-i',
            inputName,
            '-t',
            clipDuration.toFixed(2),
            '-c',
            'copy',
            '-movflags',
            '+faststart',
            outputName,
          ];
        }
        return [
          '-ss',
          startSec.toFixed(2),
          '-i',
          inputName,
          '-t',
          clipDuration.toFixed(2),
          ...getVideoCodecArgs(outputFormat, 23),
          outputName,
        ];
      }}
      renderControls={({ meta, videoRef, outputFormat, processing }) => {
        const safeDur = Math.max(0.5, duration || meta.duration);
        const clipDur = Math.max(0.2, endSec - startSec);
        const estCopyBytes =
          !accurateMode && outputFormat === 'mp4' && safeDur > 0
            ? Math.round(meta.file.size * Math.min(1, clipDur / safeDur))
            : null;

        return (
          <div className="space-y-4 p-4 rounded-md bg-background border border-border">
            {/* Timeline Visual Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
                <span>Timeline selection</span>
                <span className="font-semibold text-foreground">
                  {formatTimeSeconds(startSec)} → {formatTimeSeconds(endSec)} ({formatTimeSeconds(endSec - startSec)})
                </span>
              </div>
              <FilmstripTimeline
                src={meta.previewUrl}
                duration={safeDur}
                mode="range"
                startSec={startSec}
                endSec={endSec}
                minSpanSec={0.2}
                disabled={processing}
                onRangeChange={(s, e) => {
                  setStartSec(s);
                  setEndSec(e);
                }}
                onSeek={(t) => {
                  if (videoRef.current) videoRef.current.currentTime = t;
                }}
              />
            </div>

            {/* Sliders */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs font-mono">
                  <label htmlFor="vid-start" className="text-muted-foreground">
                    Start: <strong className="text-foreground">{formatTimeSeconds(startSec)}</strong>
                  </label>
                  <button
                    type="button"
                    disabled={processing}
                    onClick={() => {
                      const cur = videoRef.current?.currentTime ?? 0;
                      setStartSec(Math.min(Number(cur.toFixed(1)), Math.max(0, endSec - 0.2)));
                    }}
                    className="min-h-[36px] px-2.5 text-[11px] rounded border border-border bg-card text-foreground hover:border-foreground/40 transition-colors"
                  >
                    Set to playhead
                  </button>
                </div>
                <input
                  id="vid-start"
                  type="range"
                  min={0}
                  max={Math.max(0, Number((endSec - 0.2).toFixed(1)))}
                  step={0.1}
                  value={startSec}
                  disabled={processing}
                  onChange={(e) => setStartSec(parseFloat(e.target.value))}
                  className="w-full accent-lime-600"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs font-mono">
                  <label htmlFor="vid-end" className="text-muted-foreground">
                    End: <strong className="text-foreground">{formatTimeSeconds(endSec)}</strong>
                  </label>
                  <button
                    type="button"
                    disabled={processing}
                    onClick={() => {
                      const cur = videoRef.current?.currentTime ?? safeDur;
                      setEndSec(Math.max(Number(cur.toFixed(1)), Math.min(safeDur, startSec + 0.2)));
                    }}
                    className="min-h-[36px] px-2.5 text-[11px] rounded border border-border bg-card text-foreground hover:border-foreground/40 transition-colors"
                  >
                    Set to playhead
                  </button>
                </div>
                <input
                  id="vid-end"
                  type="range"
                  min={Math.min(safeDur, Number((startSec + 0.2).toFixed(1)))}
                  max={safeDur}
                  step={0.1}
                  value={endSec}
                  disabled={processing}
                  onChange={(e) => setEndSec(parseFloat(e.target.value))}
                  className="w-full accent-lime-600"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  { id: true, label: 'Frame-accurate (re-encode)' },
                  { id: false, label: 'Fast keyframe copy (MP4)' },
                ].map((opt) => (
                  <button
                    key={String(opt.id)}
                    type="button"
                    aria-pressed={accurateMode === opt.id}
                    disabled={processing}
                    onClick={() => setAccurateMode(opt.id)}
                    className={`min-h-[40px] px-3 py-1.5 text-xs font-mono rounded border transition-colors ${
                      accurateMode === opt.id
                        ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={processing}
                onClick={() => {
                  const el = videoRef.current;
                  if (el) {
                    el.currentTime = startSec;
                    el.play().catch(() => {});
                  }
                }}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-1.5 text-xs font-mono rounded border border-border bg-card hover:border-foreground/40 shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                Play from start
              </button>
            </div>

            <p className="text-[11px] font-mono text-muted-foreground pt-1 border-t border-border/60">
              {accurateMode
                ? 'Frame-accurate re-encoding cuts to the exact timestamp, but takes longer and can increase file size. Try Fast keyframe copy (MP4) to keep original size.'
                : 'Fast keyframe copy (MP4) avoids re-encoding so original quality and file size are preserved; cut points snap to the nearest keyframe.'}
            </p>

            <EstimatePanel
              items={[
                { label: 'Clip duration', value: formatTimeSeconds(clipDur) },
                { label: 'Resolution', value: meta.width ? `${meta.width}×${meta.height}` : 'Source' },
                { label: 'Mode', value: !accurateMode && outputFormat === 'mp4' ? 'Stream copy' : `${outputFormat.toUpperCase()} re-encode` },
                { label: 'Est. size', value: estCopyBytes ? `~${formatBytes(estCopyBytes)}` : 'Varies by motion' },
              ]}
            />
          </div>
        );
      }}
    />
  );
};

export default VideoCutterTool;
