import React, { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { ArrowDown, ArrowUp, Download, ListMusic, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AUDIO_FORMAT_META,
  type AudioOutputFormat,
  MAX_MEDIA_FILE_BYTES,
  formatTimeSeconds,
  getAudioCodecArgs,
  getFileExtension,
  validateAudioFile,
} from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useToolJob } from '@/lib/useToolJob';
import {
  EstimatePanel,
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

const AudioMergerTool = () => {
  const [tracks, setTracks] = useState<TrackItem[]>([]);
  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>('mp3');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const job = useToolJob<{ format: AudioOutputFormat }>();

  const settingsKey = `${tracks.map((t) => `${t.id}:${t.file.size}`).join('|')}::${outputFormat}`;

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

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
      next.push({ id: `${Date.now()}_${Math.random().toString(36).slice(2)}`, file });
    }

    const totalSize = [...tracks, ...next].reduce((acc, t) => acc + t.file.size, 0);
    if (totalSize > MAX_MEDIA_FILE_BYTES) {
      job.setError('Combined track size exceeds the 250 MB browser memory limit.');
      return;
    }

    setTracks((prev) => [...prev, ...next]);

    next.forEach((item) => {
      void readAudioDuration(item.file).then((durationSec) => {
        if (!durationSec) return;
        setTracks((prev) =>
          prev.map((t) => (t.id === item.id ? { ...t, durationSec } : t))
        );
      });
    });
  };

  const moveTrack = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= tracks.length) return;
    setTracks((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeTrack = (id: string) => {
    setTracks((prev) => prev.filter((t) => t.id !== id));
  };

  const handleMerge = async () => {
    if (tracks.length < 2) {
      job.setError('Add at least 2 audio files to merge.');
      return;
    }

    const ts = Date.now();
    const inputs = tracks.map((t, idx) => ({
      file: t.file,
      name: `merge_${ts}_${idx}.${getFileExtension(t.file.name)}`,
    }));
    const meta = AUDIO_FORMAT_META[outputFormat];
    const outputName = `merged_${ts}.${meta.ext}`;

    const filterInputs = inputs
      .map((_, idx) => `[${idx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[a${idx}]`)
      .join(';');
    const concatRefs = inputs.map((_, idx) => `[a${idx}]`).join('');
    const filterComplex = `${filterInputs};${concatRefs}concat=n=${inputs.length}:v=0:a=1[outa]`;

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
    job.clearResult();
    job.setError('');
    setTracks([]);
  };

  const trackLabel = tracks.length === 1 ? 'Track' : 'Tracks';
  const totalInputBytes = tracks.reduce((acc, t) => acc + t.file.size, 0);
  const totalDurationSec = tracks.reduce((acc, t) => acc + (t.durationSec ?? 0), 0);
  const allDurationsKnown = tracks.length > 0 && tracks.every((t) => Boolean(t.durationSec));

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

      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {tracks.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <span className="text-sm font-semibold text-foreground">
              Track order ({tracks.length} {tracks.length === 1 ? 'file' : 'files'} · {formatBytes(totalInputBytes)}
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
            {tracks.map((track, idx) => (
              <li key={track.id} className="px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-secondary border border-border shrink-0">
                    {idx + 1}
                  </span>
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
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Move ${track.file.name} up`}
                    disabled={job.processing || idx === 0}
                    onClick={() => moveTrack(idx, -1)}
                    className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${track.file.name} down`}
                    disabled={job.processing || idx === tracks.length - 1}
                    onClick={() => moveTrack(idx, 1)}
                    className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${track.file.name}`}
                    disabled={job.processing}
                    onClick={() => removeTrack(track.id)}
                    className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-destructive/10 text-destructive"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <EstimatePanel
            items={[
              { label: 'Tracks', value: `${tracks.length}` },
              {
                label: 'Output format',
                value: outputFormat === 'aac' ? 'M4A' : AUDIO_FORMAT_META[outputFormat].label,
              },
              {
                label: 'Total duration',
                value: allDurationsKnown ? formatTimeSeconds(totalDurationSec) : 'Detecting...',
              },
              {
                label: 'Est. size',
                value:
                  allDurationsKnown && totalDurationSec > 0
                    ? `~${formatBytes(
                        outputFormat === 'wav'
                          ? Math.round(44100 * 2 * 2 * totalDurationSec)
                          : outputFormat === 'flac'
                            ? Math.round(44100 * 2 * 2 * 0.58 * totalDurationSec)
                            : Math.round((192 * 1000 * totalDurationSec) / 8)
                      )}`
                    : formatBytes(totalInputBytes),
              },
            ]}
          />

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Output format</span>
              <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
                {MERGE_FORMATS.map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    aria-pressed={outputFormat === fmt}
                    disabled={job.processing}
                    onClick={() => setOutputFormat(fmt)}
                    className={`min-h-[40px] px-3.5 text-xs font-mono uppercase rounded-sm transition-colors ${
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

            <Button
              type="button"
              onClick={handleMerge}
              disabled={job.processing || tracks.length < 2}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <ListMusic className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Merging...' : `Merge ${tracks.length} ${trackLabel}`}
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
