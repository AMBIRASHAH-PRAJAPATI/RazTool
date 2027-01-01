import React, { useEffect, useMemo, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CopyPlus,
  Download,
  GripVertical,
  ListMusic,
  Play,
  Plus,
  RotateCcw,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import {
  AUDIO_FORMAT_META,
  type AudioOutputFormat,
  MAX_MEDIA_FILE_BYTES,
  buildAudioConcatFilter,
  formatTimeSeconds,
  getAudioCodecArgs,
  getFileExtension,
  validateAudioFile,
} from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import {
  commitReorderStep,
  moveArrayItem,
  undoReorderStep,
  type ReorderHistoryState,
} from '@/lib/pdfPageRanges';
import { useDragReorder } from '@/lib/useDragReorder';
import { useToolJob } from '@/lib/useToolJob';
import {
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

interface TrackItem {
  id: string;
  file: File;
  durationSec?: number;
}

function makeTrackId(prefix = 'track'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function readAudioDuration(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    const done = (val?: number) => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      URL.revokeObjectURL(url);
      resolve(val && Number.isFinite(val) && val > 0 ? val : undefined);
    };
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done(undefined);
    audio.src = url;
  });
}

const MERGE_FORMATS: AudioOutputFormat[] = ['mp3', 'wav', 'aac', 'ogg', 'flac'];
const GAP_PRESETS_SEC = [0, 0.5, 1, 2, 3];

const AudioMergerTool = () => {
  const [board, setBoard] = useState<ReorderHistoryState<TrackItem>>({ items: [], past: [] });
  const tracks = board.items;
  const history = board.past;

  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>('mp3');
  const [gapSec, setGapSec] = useState<number>(0);
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const job = useToolJob<{ format: AudioOutputFormat }>();
  const { syncSettingsKey } = job;

  const stopPreviewAudio = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.src = '';
      previewAudioRef.current.onended = null;
      previewAudioRef.current.onerror = null;
      previewAudioRef.current = null;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPlayingTrackId(null);
  };

  useEffect(() => {
    return () => {
      stopPreviewAudio();
    };
  }, []);

  const totalInputBytes = useMemo(
    () => tracks.reduce((acc, t) => acc + t.file.size, 0),
    [tracks]
  );

  const settingsKey = `${tracks.map((t) => `${t.id}:${t.file.size}`).join('|')}::${outputFormat}::gap:${gapSec}`;

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const commitTracks = (updater: (prev: TrackItem[]) => TrackItem[]) => {
    setBoard((prev) => commitReorderStep(prev, updater));
  };

  const { dragIdx, dragOverIdx, getItemDragProps } = useDragReorder(
    job.processing,
    (from, to) => {
      job.setError('');
      commitTracks((prev) => moveArrayItem(prev, from, to));
    }
  );

  const handleTogglePlay = (track: TrackItem) => {
    if (playingTrackId === track.id) {
      stopPreviewAudio();
      return;
    }
    stopPreviewAudio();
    const url = URL.createObjectURL(track.file);
    const audio = new Audio(url);
    previewUrlRef.current = url;
    previewAudioRef.current = audio;
    setPlayingTrackId(track.id);
    audio.onended = () => stopPreviewAudio();
    audio.onerror = () => {
      stopPreviewAudio();
      job.setError(`Could not preview "${track.file.name}" in browser playback.`);
    };
    void audio.play().catch(() => {
      stopPreviewAudio();
    });
  };

  const handleAddFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    job.setError('');

    const next: TrackItem[] = [];
    for (const file of Array.from(files)) {
      const err = validateAudioFile(file);
      if (err) {
        job.setError(`"${file.name}": ${err}`);
        return;
      }
      next.push({ id: makeTrackId(), file });
    }

    const addedBytes = next.reduce((acc, t) => acc + t.file.size, 0);
    if (totalInputBytes + addedBytes > MAX_MEDIA_FILE_BYTES) {
      job.setError('Combined track size exceeds the 250 MB browser memory limit.');
      return;
    }

    commitTracks((prev) => [...prev, ...next]);

    next.forEach((item) => {
      void readAudioDuration(item.file).then((durationSec) => {
        if (!durationSec) return;
        setBoard((prev) => ({
          items: prev.items.map((t) => (t.id === item.id ? { ...t, durationSec } : t)),
          past: prev.past.map((snap) =>
            snap.map((t) => (t.id === item.id ? { ...t, durationSec } : t))
          ),
        }));
      });
    });
  };

  const moveTrack = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= tracks.length) return;
    commitTracks((prev) => moveArrayItem(prev, index, target));
  };

  const duplicateTrack = (index: number) => {
    const src = tracks[index];
    if (!src) return;
    if (totalInputBytes + src.file.size > MAX_MEDIA_FILE_BYTES) {
      job.setError('Adding a duplicate exceeds the 250 MB browser memory limit.');
      return;
    }
    job.setError('');
    commitTracks((prev) => {
      const copy = [...prev];
      copy.splice(index + 1, 0, { ...src, id: makeTrackId('dup') });
      return copy;
    });
  };

  const removeTrack = (id: string) => {
    if (playingTrackId === id) stopPreviewAudio();
    commitTracks((prev) => prev.filter((t) => t.id !== id));
  };

  const handleUndo = () => {
    if (history.length === 0 || job.processing) return;
    job.setError('');
    stopPreviewAudio();
    setBoard((prev) => undoReorderStep(prev));
  };

  const handleReverseOrder = () => {
    if (tracks.length < 2 || job.processing) return;
    commitTracks((prev) => [...prev].reverse());
  };

  const handleMerge = async () => {
    if (tracks.length < 2) {
      job.setError('Add at least 2 audio files to merge.');
      return;
    }

    stopPreviewAudio();
    const ts = Date.now();
    const inputs = tracks.map((t, idx) => ({
      file: t.file,
      name: `merge_${ts}_${idx}.${getFileExtension(t.file.name)}`,
    }));
    const meta = AUDIO_FORMAT_META[outputFormat];
    const outputName = `merged_${ts}.${meta.ext}`;
    const filterComplex = buildAudioConcatFilter(inputs.length, gapSec);

    const args = [
      ...inputs.flatMap((inp) => ['-i', inp.name]),
      '-filter_complex',
      filterComplex,
      '-map',
      '[outa]',
      ...getAudioCodecArgs(outputFormat, '192k'),
      outputName,
    ];

    await job.runJob({
      settingsKey,
      ext: meta.ext,
      formatLabel: meta.label,
      filename: `merged_audio.${meta.ext}`,
      verifyKind: 'audio',
      meta: { format: outputFormat },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
          inputs,
          outputName,
          outputMime: meta.mime,
          args,
          onProgress: setProgress,
          onStatus: setStatus,
        }),
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
  };

  const handleReset = () => {
    stopPreviewAudio();
    job.clearResult();
    job.setError('');
    setBoard({ items: [], past: [] });
  };

  const trackLabel = tracks.length === 1 ? 'Track' : 'Tracks';
  const rawTracksSec = tracks.reduce((acc, t) => acc + (t.durationSec ?? 0), 0);
  const totalGapSec = tracks.length > 1 ? (tracks.length - 1) * gapSec : 0;
  const totalDurationSec = rawTracksSec + totalGapSec;
  const allDurationsKnown = tracks.length > 0 && tracks.every((t) => Boolean(t.durationSec));
  const estBytes =
    allDurationsKnown && totalDurationSec > 0
      ? outputFormat === 'wav'
        ? Math.round(44100 * 2 * 2 * totalDurationSec)
        : outputFormat === 'flac'
          ? Math.round(44100 * 2 * 2 * 0.58 * totalDurationSec)
          : Math.round((192 * 1000 * totalDurationSec) / 8)
      : totalInputBytes;

  return (
    <div className="space-y-5">
      <div
        role="button"
        tabIndex={job.processing ? -1 : 0}
        aria-disabled={job.processing}
        onClick={() => !job.processing && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!job.processing && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e: React.DragEvent<HTMLDivElement>) => {
          e.preventDefault();
          if (!job.processing) handleAddFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center border-2 border-dashed border-border rounded-lg p-6 text-center bg-background hover:border-foreground/50 hover:bg-secondary/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          job.processing ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <div className="w-10 h-10 rounded-md bg-accent text-accent-foreground border border-foreground/15 flex items-center justify-center mb-2">
          <Plus className="w-5 h-5" />
        </div>
        <p className="text-sm font-semibold text-foreground">
          {tracks.length === 0 ? 'Add 2 or more audio files to merge' : 'Add more audio tracks'}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          Drag &amp; drop or choose multiple MP3, WAV, M4A, OGG files (max 250 MB total)
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
          disabled={job.processing}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            handleAddFiles(e.target.files);
            e.target.value = '';
          }}
          className="sr-only"
        />
      </div>

      {tracks.length === 0 && job.error && (
        <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />
      )}

      {tracks.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-4 sm:p-5 space-y-4">
          {/* Header Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-semibold text-foreground font-mono">
                Track order ({tracks.length} {tracks.length === 1 ? 'track' : 'tracks'})
              </span>
              <HelpTooltip
                label="Ordering and previewing tracks"
                text="Drag rows to reorder tracks, click play to preview any track, or duplicate an intro or jingle track."
              />
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <ActionTooltip label="Undo last change">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Undo last change"
                  disabled={job.processing || history.length === 0}
                  onClick={handleUndo}
                  className="min-h-[44px] min-w-[44px]"
                >
                  <Undo2 className="w-4 h-4" />
                </Button>
              </ActionTooltip>
              <ActionTooltip label="Reverse track order">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Reverse track order"
                  disabled={job.processing || tracks.length < 2}
                  onClick={handleReverseOrder}
                  className="min-h-[44px] min-w-[44px]"
                >
                  <ArrowUpDown className="w-4 h-4" />
                </Button>
              </ActionTooltip>
              <ActionTooltip label="Clear all tracks">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Clear all tracks"
                  disabled={job.processing}
                  onClick={handleReset}
                  className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-destructive"
                >
                  <RotateCcw className="w-4 h-4" />
                </Button>
              </ActionTooltip>
            </div>
          </div>

          {/* Draggable Track Cards */}
          <ul className="space-y-3 pt-1 pr-2">
            {tracks.map((track, idx) => {
              const isPlaying = playingTrackId === track.id;
              const isDragSource = dragIdx === idx;
              const isDragTarget = dragOverIdx === idx && dragIdx !== idx;

              return (
                <li
                  key={track.id}
                  {...getItemDragProps(idx)}
                  className={`relative rounded-md border px-3 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 bg-background transition-all ${
                    isDragTarget
                      ? 'border-primary ring-2 ring-primary/40'
                      : isPlaying
                        ? 'border-foreground/50'
                        : 'border-border'
                  } ${isDragSource ? 'opacity-50' : ''}`}
                >
                  <button
                    type="button"
                    disabled={job.processing}
                    aria-label={`Remove ${track.file.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeTrack(track.id);
                    }}
                    className="absolute top-0 right-0 translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-destructive text-destructive-foreground border-2 border-card shadow flex items-center justify-center cursor-pointer hover:brightness-95 disabled:opacity-40 z-10 after:absolute after:-inset-2.5 after:content-['']"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>

                  <div className="min-w-0 flex-1 flex items-center gap-2.5">
                    <GripVertical
                      className="w-4 h-4 text-muted-foreground cursor-grab shrink-0"
                      aria-hidden="true"
                    />
                    <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-secondary border border-border shrink-0">
                      {idx + 1}
                    </span>

                    <ActionTooltip label={isPlaying ? 'Stop preview' : 'Play preview'}>
                      <Button
                        type="button"
                        size="icon"
                        variant={isPlaying ? 'default' : 'outline'}
                        aria-label={isPlaying ? `Stop ${track.file.name}` : `Play ${track.file.name}`}
                        aria-pressed={isPlaying}
                        onClick={() => handleTogglePlay(track)}
                        className="min-h-[44px] min-w-[44px] shrink-0"
                      >
                        {isPlaying ? <Square className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4" />}
                      </Button>
                    </ActionTooltip>

                    <div className="min-w-0">
                      <p className="text-xs font-mono font-medium text-foreground truncate" title={track.file.name}>
                        {track.file.name}
                      </p>
                      <p className="text-[11px] font-mono text-muted-foreground">
                        {formatBytes(track.file.size)}
                        {track.durationSec ? ` · ${formatTimeSeconds(track.durationSec)}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 ml-auto">
                    <ActionTooltip label="Duplicate track">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Duplicate ${track.file.name}`}
                        disabled={job.processing}
                        onClick={() => duplicateTrack(idx)}
                        className="min-h-[44px] min-w-[44px]"
                      >
                        <CopyPlus className="w-4 h-4" />
                      </Button>
                    </ActionTooltip>
                    <ActionTooltip label="Move up">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Move ${track.file.name} up`}
                        disabled={job.processing || idx === 0}
                        onClick={() => moveTrack(idx, -1)}
                        className="min-h-[44px] min-w-[44px]"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </Button>
                    </ActionTooltip>
                    <ActionTooltip label="Move down">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Move ${track.file.name} down`}
                        disabled={job.processing || idx === tracks.length - 1}
                        onClick={() => moveTrack(idx, 1)}
                        className="min-h-[44px] min-w-[44px]"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </Button>
                    </ActionTooltip>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Flat Format & Silence Gap Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-border/70">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Output format</span>
              <div className="grid grid-cols-5 gap-1 rounded-md border border-border bg-background p-1">
                {MERGE_FORMATS.map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    aria-pressed={outputFormat === fmt}
                    disabled={job.processing}
                    onClick={() => setOutputFormat(fmt)}
                    className={`min-h-[44px] px-2 text-xs font-mono uppercase rounded-sm transition-colors ${
                      outputFormat === fmt
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {fmt === 'aac' ? 'M4A' : AUDIO_FORMAT_META[fmt].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-mono text-muted-foreground">Gap between tracks</span>
                <HelpTooltip
                  label="Gap between tracks"
                  text="Adds clean silence (0s to 3s) between consecutive tracks so transitions feel spaced."
                />
              </div>
              <div className="grid grid-cols-5 gap-1 rounded-md border border-border bg-background p-1">
                {GAP_PRESETS_SEC.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    aria-pressed={gapSec === sec}
                    disabled={job.processing}
                    onClick={() => setGapSec(sec)}
                    className={`min-h-[44px] px-2 text-xs font-mono rounded-sm transition-colors ${
                      gapSec === sec
                        ? 'bg-accent text-accent-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {sec === 0 ? 'None' : `${sec}s`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Unboxed Inline Summary */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-4 sm:gap-x-5 gap-y-1.5 py-2.5 border-y border-border-subtle text-xs font-mono text-muted-foreground tabular-nums">
            <span>
              <strong className="text-foreground">{tracks.length}</strong>{' '}
              {tracks.length === 1 ? 'track' : 'tracks'} ({formatBytes(totalInputBytes)})
            </span>
            <span>
              Output:{' '}
              <strong className="text-foreground">
                {outputFormat === 'aac' ? 'M4A' : AUDIO_FORMAT_META[outputFormat].label}
              </strong>
            </span>
            <span>
              Duration:{' '}
              <strong className="text-foreground">
                {allDurationsKnown ? formatTimeSeconds(totalDurationSec) : 'Detecting...'}
              </strong>
              {totalGapSec > 0 ? ` (incl. ${totalGapSec}s gaps)` : ''}
            </span>
            <span>Est. {allDurationsKnown && totalDurationSec > 0 ? `~${formatBytes(estBytes)}` : formatBytes(totalInputBytes)}</span>
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              loading={job.processing}
              onClick={handleMerge}
              disabled={job.processing || tracks.length < 2}
              className="w-full sm:w-auto min-h-[44px]"
            >
              {!job.processing && <ListMusic className="w-4 h-4" />}
              {job.processing ? 'Merging…' : `Merge ${tracks.length} ${trackLabel}`}
            </Button>
          </div>
          {job.processing && (
            <ProcessingStatusBar
              status={job.statusText || 'Merging audio locally…'}
              progress={job.progress}
              onCancel={() => job.cancel(resetFFmpeg)}
            />
          )}
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {tracks.length > 0 && job.snapshot && job.isStale && <StaleResultNotice />}

      {tracks.length > 0 && job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            durationLabel={
              job.snapshot.durationSec ? formatTimeSeconds(job.snapshot.durationSec) : undefined
            }
            onReset={handleReset}
          />
          <audio controls src={job.snapshot.url} className="w-full" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Merged {job.snapshot.formatLabel}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AudioMergerTool;
