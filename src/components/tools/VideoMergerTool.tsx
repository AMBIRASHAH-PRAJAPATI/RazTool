import React, { useEffect, useMemo, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CopyPlus,
  Download,
  Film,
  GripVertical,
  Play,
  Plus,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { MAX_MEDIA_FILE_BYTES, formatTimeSeconds } from '@/lib/audioUtils';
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
  VIDEO_MERGE_RESOLUTIONS,
  getVideoCodecArgs,
  getVideoExtension,
  suggestMergeResolutionId,
  validateVideoFile,
  type VideoMergeResolutionPreset,
} from '@/lib/videoUtils';
import {
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

interface ClipItem {
  id: string;
  file: File;
  durationSec?: number;
  width?: number;
  height?: number;
  thumbUrl?: string;
}

function makeClipId(prefix = 'clip'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function readVideoMeta(
  file: File
): Promise<Pick<ClipItem, 'durationSec' | 'width' | 'height' | 'thumbUrl'>> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let finished = false;
    const finish = (
      meta: Pick<ClipItem, 'durationSec' | 'width' | 'height' | 'thumbUrl'>
    ) => {
      if (finished) return;
      finished = true;
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      URL.revokeObjectURL(url);
      resolve(meta);
    };

    const timer = window.setTimeout(() => {
      finish({
        durationSec:
          Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined,
        width: video.videoWidth || undefined,
        height: video.videoHeight || undefined,
      });
    }, 4000);

    video.onloadedmetadata = () => {
      const durationSec =
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
      const width = video.videoWidth || undefined;
      const height = video.videoHeight || undefined;
      const targetTime = durationSec ? Math.min(0.25, durationSec * 0.1) : 0;

      video.onseeked = () => {
        window.clearTimeout(timer);
        let thumbUrl: string | undefined;
        try {
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            const c = document.createElement('canvas');
            const scale = Math.min(1, 160 / Math.max(video.videoWidth, video.videoHeight));
            c.width = Math.max(1, Math.round(video.videoWidth * scale));
            c.height = Math.max(1, Math.round(video.videoHeight * scale));
            const ctx = c.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, c.width, c.height);
              thumbUrl = c.toDataURL('image/jpeg', 0.72);
            }
          }
        } catch {
          thumbUrl = undefined;
        }
        finish({ durationSec, width, height, thumbUrl });
      };

      try {
        video.currentTime = targetTime;
      } catch {
        window.clearTimeout(timer);
        finish({ durationSec, width, height });
      }
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      finish({});
    };

    video.src = url;
  });
}

const VideoMergerTool = () => {
  const [board, setBoard] = useState<ReorderHistoryState<ClipItem>>({ items: [], past: [] });
  const clips = board.items;
  const history = board.past;

  const [resolutionId, setResolutionId] = useState<VideoMergeResolutionPreset['id']>('720p');
  const [userPickedResolution, setUserPickedResolution] = useState(false);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [previewClipId, setPreviewClipId] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const job = useToolJob<{ resolutionId: string }>();
  const { syncSettingsKey } = job;

  const totalInputBytes = useMemo(
    () => clips.reduce((acc, c) => acc + c.file.size, 0),
    [clips]
  );

  const settingsKey = `${clips.map((c) => `${c.id}:${c.file.size}`).join('|')}::${resolutionId}::${includeAudio}`;

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  // Match default output resolution to the largest input clip (capped at 720p) until user overrides.
  useEffect(() => {
    if (clips.length === 0) {
      setUserPickedResolution(false);
      setResolutionId('720p');
      return;
    }
    if (!userPickedResolution) {
      setResolutionId(suggestMergeResolutionId(clips));
    }
  }, [clips, userPickedResolution]);

  const previewClip = useMemo(
    () => clips.find((c) => c.id === previewClipId) ?? null,
    [clips, previewClipId]
  );

  useEffect(() => {
    if (!previewClip) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(previewClip.file);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [previewClip]);

  const commitClips = (updater: (prev: ClipItem[]) => ClipItem[]) => {
    setBoard((prev) => commitReorderStep(prev, updater));
  };

  const { dragIdx, dragOverIdx, getItemDragProps } = useDragReorder(
    job.processing,
    (from, to) => {
      job.setError('');
      commitClips((prev) => moveArrayItem(prev, from, to));
    }
  );

  const handleAddFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    job.setError('');

    const next: ClipItem[] = [];
    for (const file of Array.from(files)) {
      const err = validateVideoFile(file);
      if (err) {
        job.setError(`"${file.name}": ${err}`);
        return;
      }
      next.push({ id: makeClipId(), file });
    }

    const addedBytes = next.reduce((acc, c) => acc + c.file.size, 0);
    if (totalInputBytes + addedBytes > MAX_MEDIA_FILE_BYTES) {
      job.setError('Combined clip size exceeds the 250 MB browser memory limit.');
      return;
    }

    commitClips((prev) => [...prev, ...next]);

    next.forEach((item) => {
      void readVideoMeta(item.file).then((meta) => {
        setBoard((prev) => ({
          items: prev.items.map((c) => (c.id === item.id ? { ...c, ...meta } : c)),
          past: prev.past.map((snapshot) =>
            snapshot.map((c) => (c.id === item.id ? { ...c, ...meta } : c))
          ),
        }));
      });
    });
  };

  const moveClip = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= clips.length) return;
    commitClips((prev) => moveArrayItem(prev, index, target));
  };

  const duplicateClip = (index: number) => {
    const src = clips[index];
    if (!src) return;
    if (totalInputBytes + src.file.size > MAX_MEDIA_FILE_BYTES) {
      job.setError('Adding a duplicate exceeds the 250 MB browser memory limit.');
      return;
    }
    job.setError('');
    commitClips((prev) => {
      const copy = [...prev];
      copy.splice(index + 1, 0, { ...src, id: makeClipId('dup') });
      return copy;
    });
  };

  const removeClip = (id: string) => {
    if (previewClipId === id) setPreviewClipId(null);
    commitClips((prev) => prev.filter((c) => c.id !== id));
  };

  const handleReverseOrder = () => {
    if (clips.length < 2) return;
    commitClips((prev) => [...prev].reverse());
  };

  const handleUndo = () => {
    if (history.length === 0 || job.processing) return;
    job.setError('');
    setBoard((prev) => undoReorderStep(prev));
  };

  const handleMerge = async () => {
    if (clips.length < 2) {
      job.setError('Add at least 2 video clips to merge.');
      return;
    }

    const ts = Date.now();
    const inputs = clips.map((c, idx) => ({
      file: c.file,
      name: `vmerge_${ts}_${idx}.${getVideoExtension(c.file.name)}`,
    }));
    const outputName = `vmerged_${ts}.mp4`;
    const res =
      VIDEO_MERGE_RESOLUTIONS.find((r) => r.id === resolutionId) ?? VIDEO_MERGE_RESOLUTIONS[0];

    const videoChains = inputs
      .map(
        (_, i) =>
          `[${i}:v]scale=${res.w}:${res.h}:force_original_aspect_ratio=decrease,pad=${res.w}:${res.h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v${i}]`
      )
      .join(';');

    let filterComplex = '';
    let mapArgs: string[] = [];

    if (includeAudio) {
      const audioChains = inputs
        .map(
          (_, i) =>
            `[${i}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`
        )
        .join(';');
      const pairRefs = inputs.map((_, i) => `[v${i}][a${i}]`).join('');
      filterComplex = `${videoChains};${audioChains};${pairRefs}concat=n=${inputs.length}:v=1:a=1[outv][outa]`;
      mapArgs = ['-map', '[outv]', '-map', '[outa]'];
    } else {
      const vRefs = inputs.map((_, i) => `[v${i}]`).join('');
      filterComplex = `${videoChains};${vRefs}concat=n=${inputs.length}:v=1:a=0[outv]`;
      mapArgs = ['-map', '[outv]', '-an'];
    }

    const videoCodecArgs = includeAudio
      ? getVideoCodecArgs('mp4', 24)
      : getVideoCodecArgs('mp4', 24).filter(
          (arg, i, arr) =>
            arg !== '-c:a' &&
            arg !== '-b:a' &&
            arr[i - 1] !== '-c:a' &&
            arr[i - 1] !== '-b:a'
        );

    const args = [
      ...inputs.flatMap((inp) => ['-i', inp.name]),
      '-filter_complex',
      filterComplex,
      ...mapArgs,
      ...videoCodecArgs,
      outputName,
    ];

    await job.runJob({
      settingsKey,
      ext: 'mp4',
      formatLabel: `MP4 · ${res.w}×${res.h}`,
      filename: 'merged_video.mp4',
      verifyKind: 'video',
      meta: { resolutionId },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
          inputs,
          outputName,
          outputMime: 'video/mp4',
          args,
          onProgress: setProgress,
          onStatus: setStatus,
        }).catch((err) => {
          const raw = err instanceof Error ? err.message : 'Failed to merge video clips.';
          if (/matches no streams|does not contain any stream|stream specifier.*a/i.test(raw)) {
            throw new Error(
              'A selected clip has no audio track. Switch Audio handling to "Video only" and try again.'
            );
          }
          throw err;
        }),
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    setPreviewClipId(null);
    setBoard({ items: [], past: [] });
    setUserPickedResolution(false);
    setResolutionId('720p');
  };

  const clipLabel = clips.length === 1 ? 'Clip' : 'Clips';
  const selectedRes =
    VIDEO_MERGE_RESOLUTIONS.find((r) => r.id === resolutionId) ?? VIDEO_MERGE_RESOLUTIONS[0];
  const totalDurationSec = clips.reduce((acc, c) => acc + (c.durationSec ?? 0), 0);
  const allDurationsKnown = clips.length > 0 && clips.every((c) => Boolean(c.durationSec));
  const willUpscaleCount = clips.filter(
    (c) => c.width && c.width < selectedRes.w && c.height && c.height < selectedRes.h
  ).length;
  const outputIsLarger = Boolean(
    job.snapshot && totalInputBytes > 0 && job.snapshot.size > totalInputBytes * 1.15
  );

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
          {clips.length === 0 ? 'Add 2 or more video clips to merge' : 'Add more video clips'}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          Drag &amp; drop or choose multiple MP4, WebM, MOV files (max 250 MB total)
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          accept="video/*,.mp4,.webm,.mov,.mkv"
          disabled={job.processing}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            handleAddFiles(e.target.files);
            e.target.value = '';
          }}
          className="sr-only"
        />
      </div>

      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {clips.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-4 sm:p-5 space-y-4">
          {/* Sequence Header Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-semibold text-foreground">
                Clip order ({clips.length} {clips.length === 1 ? 'clip' : 'clips'})
              </span>
              <HelpTooltip
                label="Reordering clips"
                text="Drag any clip card to reorder, click a thumbnail to preview playback, or duplicate a clip as an intro or bumper."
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
              <ActionTooltip label="Reverse clip order">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Reverse clip order"
                  disabled={job.processing || clips.length < 2}
                  onClick={handleReverseOrder}
                  className="min-h-[44px] min-w-[44px]"
                >
                  <ArrowUpDown className="w-4 h-4" />
                </Button>
              </ActionTooltip>
              <ActionTooltip label="Clear all clips">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Clear all clips"
                  disabled={job.processing}
                  onClick={handleReset}
                  className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-destructive"
                >
                  <RotateCcw className="w-4 h-4" />
                </Button>
              </ActionTooltip>
            </div>
          </div>

          {/* Click-to-preview Inline Player (flat on workspace when active) */}
          {previewClip && previewUrl && (
            <div className="pb-3 border-b border-border space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-mono">
                <span className="text-foreground font-semibold truncate" title={previewClip.file.name}>
                  Previewing: {previewClip.file.name}
                </span>
                <ActionTooltip label="Close preview">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Close preview"
                    onClick={() => setPreviewClipId(null)}
                    className="h-9 w-9 text-muted-foreground hover:text-foreground shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <div className="flex justify-center bg-black rounded-md overflow-hidden">
                <video
                  key={previewClip.id}
                  controls
                  autoPlay
                  playsInline
                  src={previewUrl}
                  className="w-auto max-w-full max-h-[260px]"
                />
              </div>
            </div>
          )}

          {/* Draggable Clip List with Top-Right Corner Delete */}
          <ul className="space-y-3 pt-1 pr-2">
            {clips.map((clip, idx) => {
              const isPreviewing = previewClipId === clip.id;
              const isDragSource = dragIdx === idx;
              const isDragTarget = dragOverIdx === idx && dragIdx !== idx;

              return (
                <li
                  key={clip.id}
                  {...getItemDragProps(idx)}
                  className={`relative rounded-md border px-3 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 bg-background transition-all ${
                    isDragTarget
                      ? 'border-primary ring-2 ring-primary/40'
                      : isPreviewing
                        ? 'border-foreground/50'
                        : 'border-border'
                  } ${isDragSource ? 'opacity-50' : ''}`}
                >
                  <button
                    type="button"
                    disabled={job.processing}
                    aria-label={`Remove ${clip.file.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeClip(clip.id);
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

                    <ActionTooltip label={isPreviewing ? 'Close preview' : 'Preview clip'}>
                      <button
                        type="button"
                        aria-label={isPreviewing ? `Stop previewing ${clip.file.name}` : `Preview ${clip.file.name}`}
                        aria-pressed={isPreviewing}
                        onClick={() => setPreviewClipId((cur) => (cur === clip.id ? null : clip.id))}
                        className={`relative w-16 h-11 rounded border overflow-hidden shrink-0 flex items-center justify-center bg-black group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          isPreviewing ? 'border-primary ring-1 ring-primary' : 'border-border'
                        }`}
                      >
                        {clip.thumbUrl ? (
                          <img
                            src={clip.thumbUrl}
                            alt=""
                            draggable={false}
                            className="w-full h-full object-cover pointer-events-none"
                          />
                        ) : (
                          <Film className="w-4 h-4 text-white/70" />
                        )}
                        <span className="absolute inset-0 bg-black/35 group-hover:bg-black/50 flex items-center justify-center transition-colors">
                          <Play className="w-3.5 h-3.5 text-white fill-white" />
                        </span>
                      </button>
                    </ActionTooltip>

                    <div className="min-w-0">
                      <p className="text-xs font-mono font-medium text-foreground truncate" title={clip.file.name}>
                        {clip.file.name}
                      </p>
                      <p className="text-[11px] font-mono text-muted-foreground">
                        {formatBytes(clip.file.size)}
                        {clip.durationSec ? ` · ${formatTimeSeconds(clip.durationSec)}` : ''}
                        {clip.width && clip.height ? ` · ${clip.width}×${clip.height}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 ml-auto">
                    <ActionTooltip label="Duplicate clip">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Duplicate ${clip.file.name}`}
                        disabled={job.processing}
                        onClick={() => duplicateClip(idx)}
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
                        aria-label={`Move ${clip.file.name} up`}
                        disabled={job.processing || idx === 0}
                        onClick={() => moveClip(idx, -1)}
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
                        aria-label={`Move ${clip.file.name} down`}
                        disabled={job.processing || idx === clips.length - 1}
                        onClick={() => moveClip(idx, 1)}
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

          {/* Flat Resolution & Audio Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-border/70">
            <div className="text-xs font-mono space-y-1">
              <div className="flex items-center gap-1.5">
                <label htmlFor="merger-resolution" className="text-muted-foreground">
                  Output resolution
                </label>
                <HelpTooltip
                  label="About output resolution"
                  text="Automatically matches your largest added clip (capped at 720p). Clips with a different aspect ratio are padded cleanly without stretching."
                />
              </div>
              <AppSelect
                id="merger-resolution"
                ariaLabel="Output resolution"
                value={resolutionId}
                disabled={job.processing}
                mono
                className="w-full"
                onValueChange={(val) => {
                  setUserPickedResolution(true);
                  setResolutionId(val as VideoMergeResolutionPreset['id']);
                }}
                options={VIDEO_MERGE_RESOLUTIONS.map((r) => ({
                  value: r.id,
                  label: r.label,
                }))}
              />
            </div>

            <div className="text-xs font-mono space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="text-muted-foreground">Audio handling</span>
                <HelpTooltip
                  label="Audio handling"
                  text="Keep Audio + video when every clip has sound. Choose Video only if merging silent clips or muting audio."
                />
              </div>
              <div className="grid grid-cols-2 gap-1 w-full rounded-md border border-border bg-background p-1">
                {[
                  { id: true, label: 'Audio + video' },
                  { id: false, label: 'Video only' },
                ].map((opt) => (
                  <button
                    key={String(opt.id)}
                    type="button"
                    aria-pressed={includeAudio === opt.id}
                    disabled={job.processing}
                    onClick={() => setIncludeAudio(opt.id)}
                    className={`min-h-[44px] px-2 text-xs font-mono rounded-sm transition-colors ${
                      includeAudio === opt.id
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Unboxed Inline Summary & Colored Upscale Notice */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-2.5 border-y border-border/70 text-xs font-mono text-muted-foreground">
            <span>
              <strong className="text-foreground">{clips.length}</strong>{' '}
              {clips.length === 1 ? 'clip' : 'clips'} ({formatBytes(totalInputBytes)})
            </span>
            <span>
              Output: <strong className="text-foreground">{selectedRes.w}×{selectedRes.h}</strong>
            </span>
            <span>
              Duration:{' '}
              <strong className="text-foreground">
                {allDurationsKnown ? formatTimeSeconds(totalDurationSec) : 'Detecting...'}
              </strong>
            </span>
            <span>{includeAudio ? 'Audio + video' : 'Video only'}</span>
          </div>

          {willUpscaleCount > 0 && (
            <p className="inline-flex items-start gap-2 text-xs font-mono font-medium text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {willUpscaleCount} {willUpscaleCount === 1 ? 'clip is' : 'clips are'} smaller than{' '}
                {selectedRes.w}×{selectedRes.h} and will be upscaled, which may soften detail and
                increase file size.
              </span>
            </p>
          )}

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              loading={job.processing}
              onClick={handleMerge}
              disabled={job.processing || clips.length < 2}
              className="w-full sm:w-auto min-h-[44px]"
            >
              {!job.processing && <Film className="w-4 h-4" />}
              {job.processing ? 'Merging clips…' : `Merge ${clips.length} ${clipLabel}`}
            </Button>
          </div>
          {job.processing && (
            <ProcessingStatusBar
              status={job.statusText || 'Merging videos locally…'}
              progress={job.progress}
              onCancel={() => job.cancel(resetFFmpeg)}
            />
          )}
        </div>
      )}

      {clips.length > 0 && job.snapshot && job.isStale && <StaleResultNotice />}

      {clips.length > 0 && job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            durationLabel={
              job.snapshot.durationSec ? formatTimeSeconds(job.snapshot.durationSec) : undefined
            }
            onReset={handleReset}
          />
          {outputIsLarger && (
            <p className="inline-flex items-start gap-2 text-xs font-mono font-medium text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Merged MP4 ({formatBytes(job.snapshot.size)}) is larger than combined inputs (
                {formatBytes(totalInputBytes)}) due to resolution scaling and re-encoding.
              </span>
            </p>
          )}
          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <video
              controls
              playsInline
              src={job.snapshot.url}
              className="w-auto max-w-full max-h-[340px]"
            />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Merged MP4
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default VideoMergerTool;
