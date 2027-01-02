import { useEffect, useRef, useState } from 'react';
import { fetchFile } from '@ffmpeg/util';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eraser,
  FilePlus2,
  RotateCcw,
  Tag,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FileDropzone } from '@/components/ui/dropzone';
import { Input } from '@/components/ui/input';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { toast } from '@/components/ui/toast';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import {
  buildAudioMetadataArgs,
  formatTimeSeconds,
  getFileExtension,
  validateAudioFile,
} from '@/lib/audioUtils';
import { getFFmpeg, resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useToolJob } from '@/lib/useToolJob';
import { triggerDownload } from '@/lib/utils';
import {
  ProcessingStatusBar,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

interface EditableTags {
  title: string;
  artist: string;
  album: string;
  date: string;
  track: string;
  genre: string;
  comment: string;
}

const EMPTY_TAGS: EditableTags = {
  title: '',
  artist: '',
  album: '',
  date: '',
  track: '',
  genre: '',
  comment: '',
};

function parseFfmetadata(raw: string): EditableTags {
  const tags: EditableTags = { ...EMPTY_TAGS };
  for (const line of raw.split(/\r?\n/)) {
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    const val = line.slice(eq + 1).trim();
    if (key in tags) {
      tags[key as keyof EditableTags] = val;
    }
  }
  return tags;
}

const AudioMetadataTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [tags, setTags] = useState<EditableTags>(EMPTY_TAGS);
  const [initialTags, setInitialTags] = useState<EditableTags>(EMPTY_TAGS);
  const [reading, setReading] = useState(false);
  const [stripMode, setStripMode] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const job = useToolJob<{ ext: string; stripped: boolean }>();

  const serializedTags = JSON.stringify(tags);
  const isDirty = serializedTags !== JSON.stringify(initialTags);
  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${stripMode}:${serializedTags}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = async (file: File) => {
    const err = validateAudioFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    job.clearResult();
    job.setError('');
    setSourceFile(file);
    setStripMode(false);
    setReading(true);
    try {
      const ffmpeg = await getFFmpeg();
      const ts = Date.now();
      const inputName = `tag_in_${ts}.${getFileExtension(file.name)}`;
      const metaName = `meta_${ts}.txt`;
      try {
        await ffmpeg.writeFile(inputName, await fetchFile(file));
        await ffmpeg.exec(['-i', inputName, '-f', 'ffmetadata', metaName]);
        const raw = await ffmpeg.readFile(metaName);
        const parsed = raw instanceof Uint8Array
          ? parseFfmetadata(new TextDecoder().decode(raw))
          : { ...EMPTY_TAGS };
        setTags(parsed);
        setInitialTags(parsed);
      } finally {
        await ffmpeg.deleteFile(inputName).catch(() => {});
        await ffmpeg.deleteFile(metaName).catch(() => {});
      }
    } catch {
      setTags({ ...EMPTY_TAGS });
      setInitialTags({ ...EMPTY_TAGS });
    } finally {
      setReading(false);
    }
  };

  const saveAudioTags = async (stripAll: boolean) => {
    if (!sourceFile) return;
    setStripMode(stripAll);
    const activeTags = stripAll ? EMPTY_TAGS : tags;
    if (stripAll) {
      setTags({ ...EMPTY_TAGS });
      setInitialTags({ ...EMPTY_TAGS });
    }
    const ext = getFileExtension(sourceFile.name);
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const ts = Date.now();
    const inputName = `meta_src_${ts}.${ext}`;
    const outputName = `meta_out_${ts}.${ext}`;
    const activeKey = `${sourceFile.name}:${sourceFile.size}:${stripAll}:${JSON.stringify(activeTags)}`;

    await job.runJob({
      settingsKey: activeKey,
      ext,
      formatLabel: stripAll ? `${ext.toUpperCase()} · Tags stripped` : ext.toUpperCase(),
      filename: `${base}_${stripAll ? 'clean' : 'tagged'}.${ext}`,
      verifyKind: 'audio',
      meta: { ext, stripped: stripAll },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
          inputFile: sourceFile,
          inputName,
          outputName,
          outputMime: sourceFile.type || 'audio/mpeg',
          args: buildAudioMetadataArgs(inputName, outputName, activeTags as unknown as Record<string, string>, stripAll),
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
    job.clearResult();
    job.setError('');
    setSourceFile(null);
    setStripMode(false);
    setTags({ ...EMPTY_TAGS });
    setInitialTags({ ...EMPTY_TAGS });
  };

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile && (
        <div className="space-y-3">
          <FileDropzone
            kind="audio"
            accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
            title="Drop an audio file to view or edit tags"
            formatsHint="MP3, WAV, M4A (AAC), OGG, FLAC"
            limitHint="Lossless stream copy (-c copy)"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {reading && <ProcessingStatusBar status="Reading existing audio tags…" progress={null} />}

      {sourceFile && !reading && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · Stream copy (-c copy)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace audio">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace audio"
                      disabled={job.processing}
                      onClick={() => replaceInputRef.current?.click()}
                    >
                      <FilePlus2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Strip all tags">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Strip all tags"
                      disabled={job.processing}
                      onClick={() => void saveAudioTags(true)}
                    >
                      <Eraser className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Start over">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Start over"
                      disabled={job.processing}
                      onClick={handleReset}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                {hasFreshResult && job.snapshot ? (
                  <Button
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download {job.snapshot.ext.toUpperCase()}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing || !isDirty}
                    onClick={() => void saveAudioTags(false)}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    {!job.processing && <Tag className="size-4" />}
                    Save metadata
                  </Button>
                )}
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {(
                  [
                    { key: 'title', label: 'Title' },
                    { key: 'artist', label: 'Artist' },
                    { key: 'album', label: 'Album' },
                    { key: 'date', label: 'Year / Date' },
                    { key: 'track', label: 'Track' },
                    { key: 'genre', label: 'Genre' },
                    { key: 'comment', label: 'Comment' },
                  ] as const
                ).map((field) => (
                  <div
                    key={field.key}
                    className={`space-y-1.5 ${field.key === 'comment' ? 'sm:col-span-2' : ''}`}
                  >
                    <label htmlFor={`audio-tag-${field.key}`} className="text-xs font-semibold text-foreground block">
                      {field.label}
                    </label>
                    <Input
                      id={`audio-tag-${field.key}`}
                      type="text"
                      value={tags[field.key]}
                      disabled={job.processing}
                      onChange={(e) => setTags((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      placeholder={`Enter ${field.label.toLowerCase()}…`}
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border-subtle text-xs text-muted-foreground">
                <span>
                  {isDirty ? 'Unsaved tag changes ready to write.' : 'Edit any field above or use the eraser icon to strip all tags.'}
                </span>
                <span className="inline-flex items-center gap-1">
                  Stream copy
                  <HelpTooltip
                    label="About Strip All Tags"
                    text="Removes ID3, Vorbis, and MP4 metadata tags plus embedded cover art cleanly without re-encoding the audio."
                  />
                </span>
              </div>

              {job.snapshot && job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Tags changed. Save again to update the download.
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
            title={job.statusText || 'Writing audio tags…'}
            progress={job.progress}
            stage="process"
            detail="Updating metadata via lossless stream copy"
            onCancel={() => job.cancel(resetFFmpeg)}
          />
        </div>
      )}
    </div>
  );
};

export default AudioMetadataTool;
