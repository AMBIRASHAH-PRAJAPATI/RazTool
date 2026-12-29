import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { fetchFile } from '@ffmpeg/util';
import { Download, Eraser, Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
import {
  buildAudioMetadataArgs,
  formatTimeSeconds,
  getFileExtension,
  validateAudioFile,
} from '@/lib/audioUtils';
import { getFFmpeg, resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useToolJob } from '@/lib/useToolJob';
import {
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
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
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    setSourceFile(null);
    setStripMode(false);
    setTags({ ...EMPTY_TAGS });
    setInitialTags({ ...EMPTY_TAGS });
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="audio"
          accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
          title="Drop an audio file to view and edit its tags"
          formatsLabel="MP3, WAV, M4A (AAC), OGG, FLAC"
          onFileSelected={handleFileSelected}
        />
      )}

      {reading && <ProcessingStatusBar status="Reading existing audio tags..." progress={null} />}
      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && !reading && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · Stream copy (-c copy)`}
            onReset={handleReset}
            accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
            onFileSelected={handleFileSelected}
          />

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
              <label
                key={field.key}
                className={`text-xs font-mono space-y-1 ${field.key === 'comment' ? 'sm:col-span-2' : ''}`}
              >
                <span className="text-muted-foreground block">{field.label}</span>
                <input
                  type="text"
                  value={tags[field.key]}
                  disabled={job.processing}
                  onChange={(e) => setTags((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  placeholder={`Enter ${field.label.toLowerCase()}...`}
                  className="w-full h-11 px-3 rounded-md border border-border bg-background text-xs font-mono"
                />
              </label>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-border">
            <span className="text-xs font-mono text-muted-foreground">
              {isDirty ? 'Unsaved tag changes ready to write.' : 'Edit any field or strip all existing tags.'}
            </span>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="inline-flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => saveAudioTags(true)}
                  disabled={job.processing}
                  className="w-full sm:w-auto min-h-[44px]"
                >
                  <Eraser className="w-4 h-4 mr-1.5" />
                  Strip All Tags
                </Button>
                <HelpTooltip
                  label="About Strip All Tags"
                  text="Removes ID3/Vorbis/MP4 metadata tags and embedded cover art cleanly using stream copy."
                />
              </div>
              <Button
                type="button"
                onClick={() => saveAudioTags(false)}
                disabled={job.processing || !isDirty}
                className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
              >
                <Tag className="w-4 h-4 mr-1.5" />
                {job.processing ? 'Saving tags...' : 'Save Metadata & Export'}
              </Button>
            </div>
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
              Download Tagged File
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AudioMetadataTool;
