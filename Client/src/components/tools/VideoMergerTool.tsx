import React, { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { ArrowDown, ArrowUp, Download, Film, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
import { MAX_MEDIA_FILE_BYTES, formatTimeSeconds } from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useToolJob } from '@/lib/useToolJob';
import {
  getVideoCodecArgs,
  getVideoExtension,
  validateVideoFile,
} from '@/lib/videoUtils';
import {
  EstimatePanel,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  WarningBanner,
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

function readVideoMeta(file: File): Promise<Pick<ClipItem, 'durationSec' | 'width' | 'height' | 'thumbUrl'>> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let finished = false;
    const finish = (meta: Pick<ClipItem, 'durationSec' | 'width' | 'height' | 'thumbUrl'>) => {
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
        durationSec: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined,
        width: video.videoWidth || undefined,
        height: video.videoHeight || undefined,
      });
    }, 4000);

    video.onloadedmetadata = () => {
      const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
      const width = video.videoWidth || undefined;
      const height = video.videoHeight || undefined;
      const targetTime = durationSec ? Math.min(0.25, durationSec * 0.1) : 0;

      video.onseeked = () => {
        window.clearTimeout(timer);
        let thumbUrl: string | undefined;
        try {
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            const c = document.createElement('canvas');
            const scale = Math.min(1, 128 / Math.max(video.videoWidth, video.videoHeight));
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

const TARGET_RESOLUTIONS = [
  { id: '720p', label: '1280×720 (16:9 HD)', w: 1280, h: 720 },
  { id: '480p', label: '854×480 (16:9 SD)', w: 854, h: 480 },
  { id: 'vertical', label: '720×1280 (9:16 Vertical)', w: 720, h: 1280 },
  { id: 'square', label: '720×720 (1:1 Square)', w: 720, h: 720 },
];

const VideoMergerTool = () => {
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [resolutionId, setResolutionId] = useState('720p');
  const [includeAudio, setIncludeAudio] = useState(true);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const job = useToolJob<{ resolutionId: string }>();

  const totalInputBytes = clips.reduce((acc, c) => acc + c.file.size, 0);
  const settingsKey = `${clips.map((c) => `${c.id}:${c.file.size}`).join('|')}::${resolutionId}::${includeAudio}`;

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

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
      next.push({ id: `${Date.now()}_${Math.random().toString(36).slice(2)}`, file });
    }

    const totalSize = [...clips, ...next].reduce((acc, c) => acc + c.file.size, 0);
    if (totalSize > MAX_MEDIA_FILE_BYTES) {
      job.setError('Combined clip size exceeds the 250 MB browser memory limit.');
      return;
    }

    setClips((prev) => [...prev, ...next]);

    next.forEach((item) => {
      void readVideoMeta(item.file).then((meta) => {
        setClips((prev) =>
          prev.map((c) => (c.id === item.id ? { ...c, ...meta } : c))
        );
      });
    });
  };

  const moveClip = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= clips.length) return;
    setClips((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeClip = (id: string) => {
    setClips((prev) => prev.filter((c) => c.id !== id));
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
    const res = TARGET_RESOLUTIONS.find((r) => r.id === resolutionId) ?? TARGET_RESOLUTIONS[0];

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
        .map((_, i) => `[${i}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`)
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
    setClips([]);
  };

  const clipLabel = clips.length === 1 ? 'Clip' : 'Clips';
  const selectedRes = TARGET_RESOLUTIONS.find((r) => r.id === resolutionId) ?? TARGET_RESOLUTIONS[0];
  const totalDurationSec = clips.reduce((acc, c) => acc + (c.durationSec ?? 0), 0);
  const allDurationsKnown = clips.length > 0 && clips.every((c) => Boolean(c.durationSec));
  const willUpscaleCount = clips.filter(
    (c) => (c.width && c.width < selectedRes.w) && (c.height && c.height < selectedRes.h)
  ).length;
  const outputIsLarger = Boolean(job.snapshot && totalInputBytes > 0 && job.snapshot.size > totalInputBytes * 1.15);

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
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <span className="text-sm font-semibold text-foreground">
              Clip order ({clips.length} {clips.length === 1 ? 'clip' : 'clips'} · {formatBytes(totalInputBytes)}
              {totalDurationSec > 0 ? ` · ${allDurationsKnown ? '' : '~'}${formatTimeSeconds(totalDurationSec)}` : ''})
            </span>
            <button
              type="button"
              onClick={handleReset}
              disabled={job.processing}
              className="min-h-[36px] px-2 text-xs text-muted-foreground hover:text-foreground rounded"
            >
              Clear all
            </button>
          </div>

          <ul className="divide-y divide-border border border-border rounded-md bg-background">
            {clips.map((clip, idx) => (
              <li key={clip.id} className="px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-secondary border border-border shrink-0">
                    {idx + 1}
                  </span>
                  {clip.thumbUrl ? (
                    <img
                      src={clip.thumbUrl}
                      alt=""
                      className="w-12 h-8 object-cover rounded border border-border bg-black shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-8 rounded border border-border bg-secondary/70 flex items-center justify-center shrink-0">
                      <Film className="w-3.5 h-3.5 text-muted-foreground" />
                    </div>
                  )}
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
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Move ${clip.file.name} up`}
                    disabled={job.processing || idx === 0}
                    onClick={() => moveClip(idx, -1)}
                    className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${clip.file.name} down`}
                    disabled={job.processing || idx === clips.length - 1}
                    onClick={() => moveClip(idx, 1)}
                    className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${clip.file.name}`}
                    disabled={job.processing}
                    onClick={() => removeClip(clip.id)}
                    className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-destructive/10 text-destructive"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="text-xs font-mono space-y-1">
              <div className="flex items-center gap-1.5">
                <label htmlFor="merger-resolution" className="text-muted-foreground">
                  Output resolution
                </label>
                <HelpTooltip
                  label="About output resolution"
                  text="Clips are resized proportionally to fit this frame with padding if needed. Choosing a higher size like 720p can make the output file larger than the combined inputs."
                />
              </div>
              <select
                id="merger-resolution"
                value={resolutionId}
                disabled={job.processing}
                onChange={(e) => setResolutionId(e.target.value)}
                className="w-full h-11 px-2.5 rounded-md border border-border bg-background text-xs font-mono"
              >
                {TARGET_RESOLUTIONS.map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </div>

            <div className="text-xs font-mono space-y-1">
              <span className="text-muted-foreground block">Audio handling</span>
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
                    className={`min-h-[38px] px-2 text-xs font-mono rounded-sm transition-colors ${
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

          <EstimatePanel
            items={[
              { label: 'Clips', value: `${clips.length}` },
              { label: 'Resolution', value: `${selectedRes.w}×${selectedRes.h}` },
              {
                label: 'Total duration',
                value: allDurationsKnown ? formatTimeSeconds(totalDurationSec) : 'Detecting...',
              },
              { label: 'Audio', value: includeAudio ? 'Audio + video' : 'Video only' },
            ]}
          />

          {willUpscaleCount > 0 && (
            <WarningBanner
              message={`${willUpscaleCount} ${willUpscaleCount === 1 ? 'clip is' : 'clips are'} smaller than ${selectedRes.w}×${selectedRes.h} and will be upscaled, which may soften quality and increase file size.`}
            />
          )}

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              onClick={handleMerge}
              disabled={job.processing || clips.length < 2}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Film className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Merging clips...' : `Merge ${clips.length} ${clipLabel}`}
            </Button>
          </div>
        </div>
      )}

      {job.processing && (
        <ProcessingStatusBar
          status={job.statusText}
          progress={job.progress}
          onCancel={() => job.cancel(resetFFmpeg)}
        />
      )}

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            durationLabel={job.snapshot.durationSec ? formatTimeSeconds(job.snapshot.durationSec) : undefined}
            onReset={handleReset}
          />
          {outputIsLarger && (
            <WarningBanner
              message={`Merged MP4 (${formatBytes(job.snapshot.size)}) is larger than combined inputs (${formatBytes(totalInputBytes)}) due to resolution scaling and re-encoding.`}
            />
          )}
          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <video controls playsInline src={job.snapshot.url} className="w-auto max-w-full max-h-[340px]" />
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
