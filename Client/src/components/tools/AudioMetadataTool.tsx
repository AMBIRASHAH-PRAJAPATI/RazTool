import { useEffect, useState } from 'react';
import { fetchFile } from '@ffmpeg/util';
import { Download, RotateCcw, Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getFileExtension, validateAudioFile } from '@/lib/audioUtils';
import { getFFmpeg, resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import {
  MediaDropzone,
  ProcessingStatusBar,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

interface EditableTags {
  title: string;
  artist: string;
  album: string;
  date: string;
  genre: string;
}

const EMPTY_TAGS: EditableTags = {
  title: '',
  artist: '',
  album: '',
  date: '',
  genre: '',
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
  const [reading, setReading] = useState(false);
  const [writing, setWriting] = useState(false);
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

  const handleFileSelected = async (file: File) => {
    clearResult();
    setError('');
    const err = validateAudioFile(file);
    if (err) {
      setError(err);
      return;
    }

    setSourceFile(file);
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
        if (raw instanceof Uint8Array) {
          const text = new TextDecoder().decode(raw);
          setTags(parseFfmetadata(text));
        } else {
          setTags(EMPTY_TAGS);
        }
      } finally {
        await ffmpeg.deleteFile(inputName).catch(() => {});
        await ffmpeg.deleteFile(metaName).catch(() => {});
      }
    } catch {
      setTags(EMPTY_TAGS);
    } finally {
      setReading(false);
    }
  };

  const handleSaveTags = async () => {
    if (!sourceFile) return;
    clearResult();
    setError('');
    setWriting(true);
    setProgress(null);
    setStatusText('Writing metadata tags...');

    try {
      const ext = getFileExtension(sourceFile.name);
      const ts = Date.now();
      const inputName = `meta_src_${ts}.${ext}`;
      const outputName = `meta_out_${ts}.${ext}`;

      const metadataArgs = (Object.entries(tags) as [keyof EditableTags, string][]).flatMap(([k, v]) => [
        '-metadata',
        `${k}=${v}`,
      ]);

      const blob = await runFFmpegJob({
        inputFile: sourceFile,
        inputName,
        outputName,
        outputMime: sourceFile.type || 'audio/mpeg',
        args: ['-i', inputName, '-c', 'copy', ...metadataArgs, outputName],
        onProgress: setProgress,
        onStatus: setStatusText,
      });

      setResultUrl(URL.createObjectURL(blob));
      setResultSize(blob.size);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to write metadata tags.');
    } finally {
      setWriting(false);
    }
  };

  const handleDownload = () => {
    if (!resultUrl || !sourceFile) return;
    const ext = getFileExtension(sourceFile.name);
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = `${base}_tagged.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleReset = () => {
    clearResult();
    setSourceFile(null);
    setTags(EMPTY_TAGS);
    setError('');
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="audio"
          accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
          title="Drop an audio file to view and edit its tags"
          formatsLabel="MP3, WAV, AAC, M4A, OGG, FLAC"
          onFileSelected={handleFileSelected}
        />
      )}

      {reading && <ProcessingStatusBar status="Reading existing audio tags..." progress={null} />}
      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && !reading && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div>
              <p className="text-sm font-mono font-semibold text-foreground">{sourceFile.name}</p>
              <p className="text-xs text-muted-foreground">{formatBytes(sourceFile.size)} · Stream copy (-c copy)</p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleReset} disabled={writing}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Change file
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {(
              [
                { key: 'title', label: 'Title' },
                { key: 'artist', label: 'Artist' },
                { key: 'album', label: 'Album' },
                { key: 'date', label: 'Year / Date' },
                { key: 'genre', label: 'Genre' },
              ] as const
            ).map((field) => (
              <label key={field.key} className="text-xs font-mono space-y-1">
                <span className="text-muted-foreground block">{field.label}</span>
                <input
                  type="text"
                  value={tags[field.key]}
                  disabled={writing}
                  onChange={(e) => setTags((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  placeholder={`Enter ${field.label.toLowerCase()}...`}
                  className="w-full h-9 px-3 rounded-md border border-border bg-background text-xs font-mono"
                />
              </label>
            ))}
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleSaveTags}
              disabled={writing}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Tag className="w-4 h-4 mr-1.5" />
              {writing ? 'Saving tags...' : 'Save Metadata & Export'}
            </Button>
          </div>
        </div>
      )}

      {writing && (
        <ProcessingStatusBar
          status={statusText}
          progress={progress}
          onCancel={() => {
            resetFFmpeg();
            setWriting(false);
            setError('Tagging cancelled.');
          }}
        />
      )}

      {resultUrl && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={getFileExtension(sourceFile.name).toUpperCase()}
            sizeBytes={resultSize}
            onReset={handleReset}
          />
          <audio controls src={resultUrl} className="w-full" />
          <div className="flex justify-end">
            <Button type="button" onClick={handleDownload} className="bg-foreground text-background hover:opacity-90">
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
