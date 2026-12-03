import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Film, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MAX_MEDIA_FILE_BYTES } from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import {
  getVideoCodecArgs,
  getVideoExtension,
  validateVideoFile,
} from '@/lib/videoUtils';
import {
  ProcessingStatusBar,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

interface ClipItem {
  id: string;
  file: File;
}

const TARGET_RESOLUTIONS = [
  { id: '720p', label: '1280×720 (16:9 HD)', w: 1280, h: 720 },
  { id: '480p', label: '854×480 (16:9 SD)', w: 854, h: 480 },
  { id: 'vertical', label: '720×1280 (9:16 Reels)', w: 720, h: 1280 },
  { id: 'square', label: '720×720 (1:1 Square)', w: 720, h: 720 },
];

const VideoMergerTool = () => {
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [resolutionId, setResolutionId] = useState('720p');
  const [includeAudio, setIncludeAudio] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const [resultUrl, setResultUrl] = useState('');
  const [resultSize, setResultSize] = useState(0);

  const clearResult = () => {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setResultUrl('');
    setResultSize(0);
  };

  useEffect(() => {
    return () => {
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
  }, [resultUrl]);

  const handleAddFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    clearResult();
    setError('');

    const next: ClipItem[] = [];
    for (const file of Array.from(files)) {
      const err = validateVideoFile(file);
      if (err) {
        setError(`${file.name}: ${err}`);
        return;
      }
      next.push({ id: `${Date.now()}_${Math.random().toString(36).slice(2)}`, file });
    }

    const totalSize = [...clips, ...next].reduce((acc, c) => acc + c.file.size, 0);
    if (totalSize > MAX_MEDIA_FILE_BYTES) {
      setError('Combined clip size exceeds the 250 MB browser memory limit.');
      return;
    }

    setClips((prev) => [...prev, ...next]);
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
    clearResult();
    setClips((prev) => prev.filter((c) => c.id !== id));
  };

  const handleMerge = async () => {
    if (clips.length < 2) {
      setError('Add at least 2 video clips to merge.');
      return;
    }
    clearResult();
    setError('');
    setProcessing(true);
    setProgress(null);
    setStatusText('Loading FFmpeg.wasm engine...');

    try {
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

      const args = [
        ...inputs.flatMap((inp) => ['-i', inp.name]),
        '-filter_complex',
        filterComplex,
        ...mapArgs,
        ...getVideoCodecArgs('mp4', 24),
        outputName,
      ];

      const blob = await runFFmpegJob({
        inputs,
        outputName,
        outputMime: 'video/mp4',
        args,
        onProgress: setProgress,
        onStatus: setStatusText,
      });

      setResultUrl(URL.createObjectURL(blob));
      setResultSize(blob.size);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message}. If a clip has no audio track, switch Audio to "Video only (mute)".`
          : 'Failed to merge video clips.'
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!resultUrl) return;
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = 'merged_video.mp4';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleReset = () => {
    clearResult();
    setClips([]);
    setError('');
  };

  return (
    <div className="space-y-5">
      <label
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e: React.DragEvent<HTMLLabelElement>) => {
          e.preventDefault();
          if (!processing) handleAddFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center border-2 border-dashed border-border rounded-lg p-6 text-center bg-background hover:border-foreground/50 hover:bg-secondary/40 transition-colors ${
          processing ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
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
          type="file"
          multiple
          accept="video/*,.mp4,.webm,.mov,.mkv"
          disabled={processing}
          onChange={(e) => {
            handleAddFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
      </label>

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {clips.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <span className="text-sm font-semibold text-foreground">
              Clip order ({clips.length} {clips.length === 1 ? 'clip' : 'clips'})
            </span>
            <button
              type="button"
              onClick={handleReset}
              disabled={processing}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Clear all
            </button>
          </div>

          <ul className="divide-y divide-border border border-border rounded-md bg-background">
            {clips.map((clip, idx) => (
              <li key={clip.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-secondary border border-border">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-medium text-foreground truncate">{clip.file.name}</p>
                    <p className="text-[11px] text-muted-foreground">{formatBytes(clip.file.size)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Move up"
                    disabled={processing || idx === 0}
                    onClick={() => moveClip(idx, -1)}
                    className="p-1.5 rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move down"
                    disabled={processing || idx === clips.length - 1}
                    onClick={() => moveClip(idx, 1)}
                    className="p-1.5 rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Remove clip"
                    disabled={processing}
                    onClick={() => removeClip(clip.id)}
                    className="p-1.5 rounded hover:bg-destructive/10 text-destructive"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="text-xs font-mono space-y-1">
              <span className="text-muted-foreground block">Output resolution (auto-padded)</span>
              <select
                value={resolutionId}
                disabled={processing}
                onChange={(e) => setResolutionId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-border bg-background text-xs font-mono"
              >
                {TARGET_RESOLUTIONS.map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </label>

            <div className="text-xs font-mono space-y-1">
              <span className="text-muted-foreground block">Audio handling</span>
              <div className="inline-flex w-full rounded-md border border-border bg-background p-0.5">
                {[
                  { id: true, label: 'Merge audio + video' },
                  { id: false, label: 'Video only (mute)' },
                ].map((opt) => (
                  <button
                    key={String(opt.id)}
                    type="button"
                    disabled={processing}
                    onClick={() => setIncludeAudio(opt.id)}
                    className={`flex-1 py-1.5 text-xs font-mono rounded-sm transition-colors ${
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

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              onClick={handleMerge}
              disabled={processing || clips.length < 2}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Film className="w-4 h-4 mr-1.5" />
              {processing ? 'Merging clips...' : `Merge ${clips.length} Clips`}
            </Button>
          </div>
        </div>
      )}

      {processing && (
        <ProcessingStatusBar
          status={statusText}
          progress={progress}
          onCancel={() => {
            resetFFmpeg();
            setProcessing(false);
            setError('Video merge cancelled.');
          }}
        />
      )}

      {resultUrl && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader formatLabel="MP4" sizeBytes={resultSize} onReset={handleReset} />
          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <video controls playsInline src={resultUrl} className="w-auto max-w-full max-h-[340px]" />
          </div>
          <div className="flex justify-end">
            <Button type="button" onClick={handleDownload} className="bg-foreground text-background hover:opacity-90">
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
