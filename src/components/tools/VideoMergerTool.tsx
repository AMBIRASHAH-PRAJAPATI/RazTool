import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  CopyPlus,
  Download,
  Film,
  GripVertical,
  LayoutGrid,
  List,
  MoreVertical,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDialog } from '@/components/ui/dialog';
import { AppDrawer } from '@/components/ui/drawer';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { SegmentedControl } from '@/components/ui/segmented';
import { AppSelect } from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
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
import { useIsMobile } from '@/lib/useIsMobile';
import { useToolJob } from '@/lib/useToolJob';
import { triggerDownload } from '@/lib/utils';
import {
  VIDEO_MERGE_RESOLUTIONS,
  getVideoCodecArgs,
  getVideoExtension,
  suggestMergeResolutionId,
  validateVideoFile,
  type VideoMergeResolutionPreset,
} from '@/lib/videoUtils';
import {
  ToolErrorBanner,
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
  const isMobile = useIsMobile();
  const [board, setBoard] = useState<ReorderHistoryState<ClipItem>>({ items: [], past: [] });
  const clips = board.items;
  const history = board.past;

  const [resolutionId, setResolutionId] = useState<VideoMergeResolutionPreset['id']>('720p');
  const [userPickedResolution, setUserPickedResolution] = useState(false);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [previewClipId, setPreviewClipId] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'timeline'>('list');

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

  const handleAddFiles = (files: FileList | File[] | null) => {
    if (!files) return;
    const list = Array.from(files);
    if (list.length === 0) return;
    job.setError('');

    const next: ClipItem[] = [];
    for (const file of list) {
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
    toast.success('Download started');
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    setPreviewClipId(null);
    setBoard({ items: [], past: [] });
    setUserPickedResolution(false);
    setResolutionId('720p');
    setCustomizeOpen(false);
  };

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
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
  const modifiedCount = (userPickedResolution ? 1 : 0) + (!includeAudio ? 1 : 0);

  const customizeFields = (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold text-foreground">Output resolution</span>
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

      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold text-foreground">Audio handling</span>
          <HelpTooltip
            label="Audio handling"
            text="Keep Audio + video when every clip has sound. Choose Video only if merging silent clips or muting audio."
          />
        </div>
        <SegmentedControl
          value={includeAudio ? 'audio' : 'silent'}
          ariaLabel="Audio handling"
          size="sm"
          onValueChange={(val) => setIncludeAudio(val === 'audio')}
          options={[
            { value: 'audio', label: 'Audio + video', disabled: job.processing },
            { value: 'silent', label: 'Video only', disabled: job.processing },
          ]}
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
        accept="video/*,.mp4,.webm,.mov,.mkv"
        disabled={job.processing}
        className="hidden"
        onChange={(e) => {
          handleAddFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {clips.length === 0 && (
        <div className="space-y-3">
          <FileDropzone
            kind="video"
            multiple
            accept="video/*,.mp4,.webm,.mov,.mkv"
            title="Drop 2 or more video clips to merge"
            formatsHint="MP4, WebM, MOV, MKV"
            limitHint="Max 250 MB total · Runs locally in your browser"
            onFiles={(files) => handleAddFiles(files)}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {clips.length > 0 && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="flex items-center gap-3 w-full sm:w-auto min-w-0">
                <div
                  role="group"
                  aria-label="Clip layout view"
                  className="inline-flex items-center rounded-md border border-border-control bg-surface-subtle p-0.5 shrink-0"
                >
                  <ActionTooltip label="List view">
                    <button
                      type="button"
                      aria-label="List view"
                      aria-pressed={viewMode === 'list'}
                      onClick={() => setViewMode('list')}
                      className={`inline-flex size-8 items-center justify-center rounded-sm transition-colors cursor-pointer ${
                        viewMode === 'list'
                          ? 'bg-card text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <List className="size-3.5" />
                    </button>
                  </ActionTooltip>
                  <ActionTooltip label="Timeline view">
                    <button
                      type="button"
                      aria-label="Timeline view"
                      aria-pressed={viewMode === 'timeline'}
                      onClick={() => setViewMode('timeline')}
                      className={`inline-flex size-8 items-center justify-center rounded-sm transition-colors cursor-pointer ${
                        viewMode === 'timeline'
                          ? 'bg-card text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <LayoutGrid className="size-3.5" />
                    </button>
                  </ActionTooltip>
                </div>

                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-semibold text-foreground shrink-0">
                    {clips.length} {clips.length === 1 ? 'clip' : 'clips'}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums truncate">
                    {formatBytes(totalInputBytes)} · {selectedRes.w}×{selectedRes.h}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Add more clips">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Add more clips"
                      disabled={job.processing}
                      onClick={() => inputRef.current?.click()}
                    >
                      <Plus className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Undo">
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
                  <ActionTooltip label="Reverse order">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Reverse clip order"
                      disabled={job.processing || clips.length < 2}
                      onClick={handleReverseOrder}
                    >
                      <ArrowUpDown className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Clear all">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Clear all clips"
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
                  controlsId="video-merger-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult && job.snapshot ? (
                  <Button
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download MP4
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing || clips.length < 2}
                    onClick={handleMerge}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    {!job.processing && <Film className="size-4" />}
                    Merge {clips.length} {clipLabel}
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="video-merger-customize">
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
                description="Choose output resolution and audio track handling."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {/* Clip list / Side-by-side timeline views */}
              {viewMode === 'list' ? (
                <ul className="divide-y divide-border-subtle -mx-4 sm:-mx-5 px-4 sm:px-5">
                  {clips.map((clip, idx) => {
                    const isPreviewing = previewClipId === clip.id;
                    const isDragSource = dragIdx === idx;
                    const isDragTarget = dragOverIdx === idx && dragIdx !== idx;

                    return (
                      <li
                        key={clip.id}
                        {...getItemDragProps(idx)}
                        className={`py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-opacity ${
                          isDragTarget ? 'bg-primary-soft/50 rounded-md px-2 -mx-2' : ''
                        } ${isDragSource ? 'opacity-50' : ''}`}
                      >
                        <div className="min-w-0 flex-1 flex items-center gap-2.5">
                          <GripVertical
                            className="size-4 text-muted-foreground cursor-grab shrink-0"
                            aria-hidden="true"
                          />
                          <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums w-5 text-center shrink-0">
                            {idx + 1}
                          </span>

                          <ActionTooltip label={isPreviewing ? 'Close preview' : 'Preview clip'}>
                            <button
                              type="button"
                              aria-label={isPreviewing ? `Stop previewing ${clip.file.name}` : `Preview ${clip.file.name}`}
                              aria-pressed={isPreviewing}
                              onClick={() => setPreviewClipId((cur) => (cur === clip.id ? null : clip.id))}
                              className={`relative w-16 h-10 rounded-md overflow-hidden shrink-0 flex items-center justify-center bg-black group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                isPreviewing ? 'ring-2 ring-primary' : ''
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
                                <Film className="size-4 text-white/70" />
                              )}
                              <span className="absolute inset-0 bg-black/35 group-hover:bg-black/50 flex items-center justify-center transition-colors">
                                <Play className="size-3.5 text-white fill-white" />
                              </span>
                            </button>
                          </ActionTooltip>

                          <div className="min-w-0">
                            <p className="font-mono text-xs font-medium text-foreground truncate" title={clip.file.name}>
                              {clip.file.name}
                            </p>
                            <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                              {formatBytes(clip.file.size)}
                              {clip.durationSec ? ` · ${formatTimeSeconds(clip.durationSec)}` : ''}
                              {clip.width && clip.height ? ` · ${clip.width}×${clip.height}` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-0.5 shrink-0">
                          <ActionTooltip label="Duplicate clip">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Duplicate ${clip.file.name}`}
                              disabled={job.processing}
                              onClick={() => duplicateClip(idx)}
                              className="size-9"
                            >
                              <CopyPlus className="size-3.5" />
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
                              className="size-9"
                            >
                              <ArrowUp className="size-3.5" />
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
                              className="size-9"
                            >
                              <ArrowDown className="size-3.5" />
                            </Button>
                          </ActionTooltip>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Remove ${clip.file.name}`}
                            disabled={job.processing}
                            onClick={() => removeClip(clip.id)}
                            className="size-9 text-muted-foreground hover:text-destructive-ink"
                          >
                            <X className="size-3.5" />
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="flex items-stretch gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:gap-y-3">
                  {clips.map((clip, idx) => {
                    const isPreviewing = previewClipId === clip.id;
                    const isDragSource = dragIdx === idx;
                    const isDragTarget = dragOverIdx === idx && dragIdx !== idx;

                    return (
                      <div key={clip.id} className="flex items-center gap-1.5 shrink-0">
                        <div
                          {...getItemDragProps(idx)}
                          className={`group relative w-[164px] sm:w-[178px] rounded-lg bg-surface-sunken overflow-hidden transition-all cursor-grab active:cursor-grabbing ${
                            isDragTarget
                              ? 'ring-2 ring-primary'
                              : isPreviewing
                                ? 'ring-2 ring-primary'
                                : 'ring-1 ring-border-subtle'
                          } ${isDragSource ? 'opacity-50' : ''}`}
                        >
                          {/* Video Frame Thumbnail */}
                          <button
                            type="button"
                            aria-label={isPreviewing ? `Stop previewing ${clip.file.name}` : `Preview ${clip.file.name}`}
                            onClick={() => setPreviewClipId((cur) => (cur === clip.id ? null : clip.id))}
                            className="relative w-full aspect-video bg-black flex items-center justify-center overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {clip.thumbUrl ? (
                              <img
                                src={clip.thumbUrl}
                                alt=""
                                draggable={false}
                                className="w-full h-full object-cover pointer-events-none"
                              />
                            ) : (
                              <Film className="size-5 text-white/60" />
                            )}
                            <span className="absolute inset-0 bg-black/25 group-hover:bg-black/45 flex items-center justify-center transition-colors">
                              <span className="inline-flex size-8 items-center justify-center rounded-full bg-black/55 backdrop-blur-sm text-white">
                                <Play className="size-3.5 fill-white ml-0.5" />
                              </span>
                            </span>
                            <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/65 backdrop-blur-sm font-mono text-[10px] font-semibold text-white tabular-nums">
                              {idx + 1}
                            </span>
                            {clip.durationSec && (
                              <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/65 backdrop-blur-sm font-mono text-[10px] text-white tabular-nums">
                                {formatTimeSeconds(clip.durationSec)}
                              </span>
                            )}
                          </button>

                          {/* Compact Info Footer + 3-dot Menu */}
                          <div className="flex items-center justify-between gap-1 px-2.5 py-2 bg-card">
                            <div className="min-w-0">
                              <p className="font-mono text-[11px] font-medium text-foreground truncate" title={clip.file.name}>
                                {clip.file.name}
                              </p>
                              <p className="font-mono text-[10px] text-muted-foreground tabular-nums truncate">
                                {formatBytes(clip.file.size)}
                                {clip.width && clip.height ? ` · ${clip.width}×${clip.height}` : ''}
                              </p>
                            </div>

                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  aria-label={`Options for ${clip.file.name}`}
                                  disabled={job.processing}
                                  className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                                >
                                  <MoreVertical className="size-3.5" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                  onSelect={() => setPreviewClipId((cur) => (cur === clip.id ? null : clip.id))}
                                >
                                  <Play className="size-3.5" />
                                  {isPreviewing ? 'Close preview' : 'Preview clip'}
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => duplicateClip(idx)}>
                                  <CopyPlus className="size-3.5" />
                                  Duplicate
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={idx === 0} onSelect={() => moveClip(idx, -1)}>
                                  <ArrowLeft className="size-3.5" />
                                  Move left
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  disabled={idx === clips.length - 1}
                                  onSelect={() => moveClip(idx, 1)}
                                >
                                  <ArrowRight className="size-3.5" />
                                  Move right
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" onSelect={() => removeClip(clip.id)}>
                                  <Trash2 className="size-3.5" />
                                  Remove
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>

                        {idx < clips.length - 1 && (
                          <span
                            aria-hidden="true"
                            className="inline-flex size-5 items-center justify-center rounded-full bg-surface-subtle text-muted-foreground shrink-0"
                          >
                            <Plus className="size-3" />
                          </span>
                        )}
                      </div>
                    );
                  })}

                  {/* Quick Add Card at End of Strip */}
                  <button
                    type="button"
                    disabled={job.processing}
                    onClick={() => inputRef.current?.click()}
                    className="w-[104px] sm:w-[116px] min-h-[120px] shrink-0 rounded-lg border border-dashed border-border-control hover:border-primary hover:bg-primary-soft/40 flex flex-col items-center justify-center gap-1.5 text-muted-foreground hover:text-primary-ink transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="size-4" />
                    <span className="text-[11px] font-medium">Add clip</span>
                  </button>
                </div>
              )}

              {/* Unboxed Summary Row */}
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 pt-3 border-t border-border-subtle font-mono text-xs text-muted-foreground tabular-nums">
                <span>
                  Clips: <strong className="text-foreground">{clips.length}</strong> ({formatBytes(totalInputBytes)})
                </span>
                <span>
                  Output: <strong className="text-foreground">{selectedRes.w}×{selectedRes.h}</strong>
                </span>
                <span>
                  Duration: <strong className="text-foreground">{allDurationsKnown ? formatTimeSeconds(totalDurationSec) : 'Detecting…'}</strong>
                </span>
                <span>
                  Audio: <strong className="text-foreground">{includeAudio ? 'Included' : 'Muted'}</strong>
                </span>
              </div>

              {willUpscaleCount > 0 && (
                <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    {willUpscaleCount} {willUpscaleCount === 1 ? 'clip is' : 'clips are'} smaller than{' '}
                    {selectedRes.w}×{selectedRes.h} and will be upscaled, which may soften detail and increase file size.
                  </span>
                </p>
              )}

              {job.snapshot && job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Clips or settings changed. Merge again to update the output.
                </p>
              )}

              {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
            </div>
          </div>

          {hasFreshResult && job.snapshot && (
            <div className="px-4 py-4 sm:px-5 space-y-3 bg-card animate-rb-fade-in border-t border-border-subtle">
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
                <ActionTooltip label="Download MP4">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download merged MP4"
                    onClick={handleDownload}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              {outputIsLarger && (
                <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    Merged MP4 ({formatBytes(job.snapshot.size)}) is larger than combined inputs (
                    {formatBytes(totalInputBytes)}) due to resolution scaling and re-encoding.
                  </span>
                </p>
              )}
              <div className="flex justify-center bg-black rounded-lg overflow-hidden">
                <video
                  controls
                  playsInline
                  src={job.snapshot.url}
                  className="w-auto max-w-full max-h-[340px]"
                />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Merging video clips…'}
            progress={job.progress}
            stage="process"
            detail="Concatenating clips locally with FFmpeg WASM"
            onCancel={() => job.cancel(resetFFmpeg)}
          />
        </div>
      )}

      <AppDialog
        open={Boolean(previewClip && previewUrl)}
        onClose={() => setPreviewClipId(null)}
        ariaLabel={previewClip ? `Preview ${previewClip.file.name}` : 'Preview clip'}
        maxWidthClassName="max-w-3xl"
      >
        {previewClip && previewUrl && (
          <>
            <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5 border-b border-border-subtle">
              <div className="min-w-0">
                <p className="font-mono text-xs sm:text-sm font-semibold text-foreground truncate" title={previewClip.file.name}>
                  {previewClip.file.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(previewClip.file.size)}
                  {previewClip.durationSec ? ` · ${formatTimeSeconds(previewClip.durationSec)}` : ''}
                  {previewClip.width && previewClip.height ? ` · ${previewClip.width}×${previewClip.height}` : ''}
                </p>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Close preview"
                onClick={() => setPreviewClipId(null)}
                className="shrink-0 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </Button>
            </div>
            <div className="flex items-center justify-center bg-black p-2 sm:p-4">
              <video
                key={previewClip.id}
                controls
                autoPlay
                playsInline
                src={previewUrl}
                className="w-auto max-w-full max-h-[68dvh] rounded"
              />
            </div>
          </>
        )}
      </AppDialog>
    </div>
  );
};

export default VideoMergerTool;
