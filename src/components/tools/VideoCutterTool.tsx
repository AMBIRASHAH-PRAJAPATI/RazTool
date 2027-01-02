import { useState } from 'react';
import { Play, Scissors } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NumberField } from '@/components/ui/number-field';
import { SegmentedControl } from '@/components/ui/segmented';
import { ActionTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { getVideoCodecArgs } from '@/lib/videoUtils';
import FilmstripTimeline from './FilmstripTimeline';
import SingleVideoWorkspace, { type LoadedVideoMeta } from './SingleVideoWorkspace';
import { formatBytes } from './ToolWorkspaceShell';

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
      actionLabel="Trim Video"
      actionIcon={<Scissors className="size-4" />}
      outputSuffix="trimmed"
      formats={['mp4', 'webm']}
      settingsKey={`${startSec.toFixed(1)}:${endSec.toFixed(1)}:${accurateMode}`}
      customizeModifiedCount={!accurateMode ? 1 : 0}
      customizeTitle="Customize trim export"
      customizeDescription="Adjust output format, exact timestamps, and cutting mode."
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
      renderCustomize={({ meta, videoRef, processing }) => {
        const safeDur = Math.max(0.5, duration || meta.duration);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-foreground">Start</span>
                  <button
                    type="button"
                    disabled={processing}
                    onClick={() => {
                      const cur = videoRef.current?.currentTime ?? 0;
                      setStartSec(Math.min(Number(cur.toFixed(1)), Math.max(0, endSec - 0.2)));
                    }}
                    className="text-[11px] font-mono text-primary-ink hover:underline cursor-pointer"
                  >
                    Use playhead
                  </button>
                </div>
                <NumberField
                  ariaLabel="Start time in seconds"
                  value={Number(startSec.toFixed(1))}
                  min={0}
                  max={Math.max(0, Number((endSec - 0.2).toFixed(1)))}
                  step={0.1}
                  unit="s"
                  disabled={processing}
                  className="w-full"
                  onValueChange={(val) => {
                    if (!Number.isFinite(val)) return;
                    setStartSec(Number(Math.max(0, Math.min(endSec - 0.2, val)).toFixed(1)));
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-foreground">End</span>
                  <button
                    type="button"
                    disabled={processing}
                    onClick={() => {
                      const cur = videoRef.current?.currentTime ?? safeDur;
                      setEndSec(Math.max(Number(cur.toFixed(1)), Math.min(safeDur, startSec + 0.2)));
                    }}
                    className="text-[11px] font-mono text-primary-ink hover:underline cursor-pointer"
                  >
                    Use playhead
                  </button>
                </div>
                <NumberField
                  ariaLabel="End time in seconds"
                  value={Number(endSec.toFixed(1))}
                  min={Math.min(safeDur, Number((startSec + 0.2).toFixed(1)))}
                  max={safeDur}
                  step={0.1}
                  unit="s"
                  disabled={processing}
                  className="w-full"
                  onValueChange={(val) => {
                    if (!Number.isFinite(val)) return;
                    setEndSec(Number(Math.min(safeDur, Math.max(startSec + 0.2, val)).toFixed(1)));
                  }}
                />
              </div>

              <div className="col-span-2 space-y-1.5">
                <span className="text-xs font-semibold text-foreground block">Cutting mode</span>
                <SegmentedControl
                  value={accurateMode ? 'accurate' : 'copy'}
                  ariaLabel="Cutting mode"
                  size="sm"
                  onValueChange={(val) => setAccurateMode(val === 'accurate')}
                  options={[
                    { value: 'accurate', label: 'Frame-accurate', disabled: processing },
                    { value: 'copy', label: 'Fast MP4 copy', disabled: processing },
                  ]}
                />
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              {accurateMode
                ? 'Frame-accurate re-encoding cuts to the exact timestamp, but takes longer and can change file size.'
                : 'Fast keyframe copy avoids re-encoding to keep original quality and size; cuts snap to the nearest keyframe (MP4 only).'}
            </p>
          </div>
        );
      }}
      renderControls={({ meta, videoRef, processing }) => {
        const safeDur = Math.max(0.5, duration || meta.duration);
        return (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 font-mono text-xs text-muted-foreground tabular-nums">
              <span>
                Selection:{' '}
                <strong className="text-foreground">
                  {formatTimeSeconds(startSec)} → {formatTimeSeconds(endSec)} ({formatTimeSeconds(Math.max(0, endSec - startSec))})
                </strong>
              </span>
              <ActionTooltip label="Play from selection start">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Play from selection start"
                  disabled={processing}
                  onClick={() => {
                    const el = videoRef.current;
                    if (el) {
                      el.currentTime = startSec;
                      el.play().catch(() => {});
                    }
                  }}
                  className="size-9 shrink-0"
                >
                  <Play className="size-3.5" />
                </Button>
              </ActionTooltip>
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
        );
      }}
      renderSummary={({ meta, outputFormat }) => {
        const safeDur = Math.max(0.5, duration || meta.duration);
        const clipDur = Math.max(0.2, endSec - startSec);
        const estCopyBytes =
          !accurateMode && outputFormat === 'mp4' && safeDur > 0
            ? Math.round(meta.file.size * Math.min(1, clipDur / safeDur))
            : null;
        return (
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 font-mono text-xs text-muted-foreground tabular-nums">
            <span>
              Duration: <strong className="text-foreground">{formatTimeSeconds(clipDur)}</strong>
            </span>
            <span>
              Resolution: <strong className="text-foreground">{meta.width ? `${meta.width}×${meta.height}` : 'Source'}</strong>
            </span>
            <span>
              Mode: <strong className="text-foreground">{!accurateMode && outputFormat === 'mp4' ? 'Stream copy' : `${outputFormat.toUpperCase()} re-encode`}</strong>
            </span>
            <span>
              Est. size: <strong className="text-foreground">{estCopyBytes ? `~${formatBytes(estCopyBytes)}` : 'Varies by motion'}</strong>
            </span>
          </div>
        );
      }}
    />
  );
};

export default VideoCutterTool;
