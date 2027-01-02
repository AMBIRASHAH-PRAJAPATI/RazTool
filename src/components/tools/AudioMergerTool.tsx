import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  CopyPlus,
  Download,
  FilePlus2,
  GripVertical,
  ListMusic,
  Play,
  RotateCcw,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { SegmentedControl } from '@/components/ui/segmented';
import { toast } from '@/components/ui/toast';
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
import { useIsMobile } from '@/lib/useIsMobile';
import { useToolJob } from '@/lib/useToolJob';
import { triggerDownload } from '@/lib/utils';
import {
  ToolErrorBanner,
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
  const isMobile = useIsMobile();
  const [board, setBoard] = useState<ReorderHistoryState<TrackItem>>({ items: [], past: [] });
  const tracks = board.items;
  const history = board.past;

  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>('mp3');
  const [gapSec, setGapSec] = useState<number>(0);
  const [customizeOpen, setCustomizeOpen] = useState(false);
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

  const handleAddFiles = (files: File[]) => {
    if (files.length === 0) return;
    job.setError('');

    const next: TrackItem[] = [];
    for (const file of files) {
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
    toast.success('Download started');
  };

  const handleReset = () => {
    stopPreviewAudio();
    job.clearResult();
    job.setError('');
    setBoard({ items: [], past: [] });
    setOutputFormat('mp3');
    setGapSec(0);
  };

  const trackLabel = tracks.length === 1 ? 'track' : 'tracks';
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

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const modifiedCount = (outputFormat !== 'mp3' ? 1 : 0) + (gapSec > 0 ? 1 : 0);
  const outLabel = outputFormat === 'aac' ? 'M4A' : AUDIO_FORMAT_META[outputFormat].label;

  const customizeFields = (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="space-y-1.5">
        <span className="text-xs font-semibold text-foreground block">Output format</span>
        <SegmentedControl
          value={outputFormat}
          ariaLabel="Output format"
          size="sm"
          onValueChange={(val) => setOutputFormat(val as AudioOutputFormat)}
          options={MERGE_FORMATS.map((fmt) => ({
            value: fmt,
            label: fmt === 'aac' ? 'M4A' : AUDIO_FORMAT_META[fmt].label,
            disabled: job.processing,
          }))}
        />
      </div>

      <div className="space-y-1.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          Gap between tracks
          <HelpTooltip
            label="Gap between tracks"
            text="Adds clean silence (0s to 3s) between consecutive tracks so transitions feel spaced."
          />
        </span>
        <SegmentedControl
          value={String(gapSec)}
          ariaLabel="Gap between tracks"
          size="sm"
          onValueChange={(val) => setGapSec(Number(val))}
          options={GAP_PRESETS_SEC.map((sec) => ({
            value: String(sec),
            label: sec === 0 ? 'None' : `${sec}s`,
            disabled: job.processing,
          }))}
        />
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={inputRef}
        type="file"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
        disabled={job.processing}
        onChange={(e) => {
          const picked = e.target.files ? Array.from(e.target.files) : [];
          handleAddFiles(picked);
          e.target.value = '';
        }}
        className="sr-only"
      />

      {tracks.length === 0 ? (
        <div className="space-y-3">
          <FileDropzone
            kind="audio"
            multiple
            accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
            title="Add 2 or more audio files to merge"
            formatsHint="MP3, WAV, M4A (AAC), OGG, FLAC"
            limitHint="Max 250 MB total"
            onFiles={handleAddFiles}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      ) : (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="flex items-center gap-2 min-w-0 flex-1 sm:flex-initial">
                <div className="min-w-0">
                  <p className="font-mono text-xs sm:text-sm font-semibold text-foreground tabular-nums">
                    {tracks.length} {trackLabel}
                  </p>
                  <p className="font-mono text-[11px] text-muted-foreground tabular-nums truncate">
                    {formatBytes(totalInputBytes)} · {allDurationsKnown ? formatTimeSeconds(totalDurationSec) : 'Detecting…'} · {outLabel}
                  </p>
                </div>
                <HelpTooltip
                  label="Ordering and previewing tracks"
                  text="Drag rows to reorder tracks, click play to preview any track, or duplicate an intro or jingle track."
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-0.5 sm:gap-1">
                  <ActionTooltip label="Add tracks">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Add tracks"
                      disabled={job.processing}
                      onClick={() => inputRef.current?.click()}
                    >
                      <FilePlus2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Undo last change">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Undo last change"
                      disabled={job.processing || history.length === 0}
                      onClick={handleUndo}
                    >
                      <Undo2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Reverse track order">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Reverse track order"
                      disabled={job.processing || tracks.length < 2}
                      onClick={handleReverseOrder}
                    >
                      <ArrowUpDown className="size-4" />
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
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((v) => !v)}
                  controlsId="audio-merge-customize"
                  modifiedCount={modifiedCount}
                />

                {hasFreshResult && job.snapshot ? (
                  <Button
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download {job.snapshot.formatLabel}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing || tracks.length < 2}
                    onClick={handleMerge}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    {!job.processing && <ListMusic className="size-4" />}
                    Merge {tracks.length}
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="audio-merge-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize merge"
                description="Output format and optional silence gap between tracks."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {/* Hairline-divided draggable track list */}
              <ul className="divide-y divide-border-subtle border-y border-border-subtle">
                {tracks.map((track, idx) => {
                  const isPlaying = playingTrackId === track.id;
                  const isDragSource = dragIdx === idx;
                  const isDragTarget = dragOverIdx === idx && dragIdx !== idx;

                  return (
                    <li
                      key={track.id}
                      {...getItemDragProps(idx)}
                      className={`relative py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                        isDragTarget ? 'bg-primary-soft/50' : ''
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
                        className="absolute top-2.5 right-0 sm:top-1/2 sm:-translate-y-1/2 size-7 rounded-full text-muted-foreground hover:text-destructive-ink hover:bg-destructive/10 flex items-center justify-center transition-colors disabled:opacity-40"
                      >
                        <X className="size-4" />
                      </button>

                      <div className="min-w-0 flex-1 flex items-center gap-2.5 pr-9 sm:pr-0">
                        <GripVertical
                          className="size-4 text-muted-foreground cursor-grab shrink-0"
                          aria-hidden="true"
                        />
                        <span className="font-mono text-[11px] font-medium text-muted-foreground tabular-nums w-5 text-center shrink-0">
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
                            className="size-9 shrink-0"
                          >
                            {isPlaying ? <Square className="size-3.5 fill-current" /> : <Play className="size-3.5" />}
                          </Button>
                        </ActionTooltip>

                        <div className="min-w-0">
                          <p className="text-xs font-mono font-medium text-foreground truncate" title={track.file.name}>
                            {track.file.name}
                          </p>
                          <p className="text-[11px] font-mono text-muted-foreground tabular-nums">
                            {formatBytes(track.file.size)}
                            {track.durationSec ? ` · ${formatTimeSeconds(track.durationSec)}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-1 border-t border-border-subtle pt-1.5 sm:border-t-0 sm:pt-0 sm:mr-9 shrink-0">
                        <ActionTooltip label="Duplicate track">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Duplicate ${track.file.name}`}
                            disabled={job.processing}
                            onClick={() => duplicateTrack(idx)}
                          >
                            <CopyPlus className="size-4" />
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
                          >
                            <ArrowUp className="size-4" />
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
                          >
                            <ArrowDown className="size-4" />
                          </Button>
                        </ActionTooltip>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 font-mono text-xs text-muted-foreground tabular-nums">
                <span>
                  Tracks: <strong className="text-foreground">{tracks.length}</strong> ({formatBytes(totalInputBytes)})
                </span>
                <span>
                  Format: <strong className="text-foreground">{outLabel}</strong>
                </span>
                <span>
                  Duration:{' '}
                  <strong className="text-foreground">
                    {allDurationsKnown ? formatTimeSeconds(totalDurationSec) : 'Detecting…'}
                  </strong>
                  {totalGapSec > 0 ? ` (+${totalGapSec}s gap)` : ''}
                </span>
                <span>
                  Est. size:{' '}
                  <strong className="text-foreground">
                    {allDurationsKnown && totalDurationSec > 0 ? `~${formatBytes(estBytes)}` : formatBytes(totalInputBytes)}
                  </strong>
                </span>
              </div>

              {job.snapshot && job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Track list or settings changed. Merge again to update the download.
                </p>
              )}

              {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
            </div>
          </div>

          {hasFreshResult && job.snapshot && (
            <div className="px-4 py-4 sm:px-5 space-y-3 bg-card animate-rb-fade-in">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex size-8 items-center justify-center rounded-full bg-success-soft text-success-ink shrink-0">
                    <svg className="size-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M5 13l4 4L19 7"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="rb-check-path"
                      />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">Ready to download</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                      {job.snapshot.filename} · {formatBytes(job.snapshot.size)}
                      {job.snapshot.durationSec ? ` · ${formatTimeSeconds(job.snapshot.durationSec)}` : ''}
                    </p>
                  </div>
                </div>
                <ActionTooltip label={`Download ${job.snapshot.formatLabel}`}>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label={`Download ${job.snapshot.formatLabel}`}
                    onClick={handleDownload}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <audio controls src={job.snapshot.url} className="w-full" />
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Merging tracks…'}
            progress={job.progress}
            stage="process"
            detail="Concatenating audio tracks locally with FFmpeg WASM"
            onCancel={() => job.cancel(resetFFmpeg)}
          />
        </div>
      )}
    </div>
  );
};

export default AudioMergerTool;
