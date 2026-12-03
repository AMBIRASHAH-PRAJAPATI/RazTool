import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Download, ListMusic, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AUDIO_FORMAT_META,
  type AudioOutputFormat,
  MAX_MEDIA_FILE_BYTES,
  getAudioCodecArgs,
  getFileExtension,
  validateAudioFile,
} from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import {
  ProcessingStatusBar,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

interface TrackItem {
  id: string;
  file: File;
}

const MERGE_FORMATS: AudioOutputFormat[] = ['mp3', 'wav', 'aac', 'ogg'];

const AudioMergerTool = () => {
  const [tracks, setTracks] = useState<TrackItem[]>([]);
  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>('mp3');
  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const [resultUrl, setResultUrl] = useState('');
  const [resultSize, setResultSize] = useState(0);
  const [resultFormat, setResultFormat] = useState<AudioOutputFormat>('mp3');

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

    const next: TrackItem[] = [];
    for (const file of Array.from(files)) {
      const err = validateAudioFile(file);
      if (err) {
        setError(`${file.name}: ${err}`);
        return;
      }
      next.push({ id: `${Date.now()}_${Math.random().toString(36).slice(2)}`, file });
    }

    const totalSize = [...tracks, ...next].reduce((acc, t) => acc + t.file.size, 0);
    if (totalSize > MAX_MEDIA_FILE_BYTES) {
      setError('Combined track size exceeds the 250 MB browser memory limit.');
      return;
    }

    setTracks((prev) => [...prev, ...next]);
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
    clearResult();
    setTracks((prev) => prev.filter((t) => t.id !== id));
  };

  const handleMerge = async () => {
    if (tracks.length < 2) {
      setError('Add at least 2 audio files to merge.');
      return;
    }
    clearResult();
    setError('');
    setProcessing(true);
    setProgress(null);
    setStatusText('Loading FFmpeg.wasm engine...');

    try {
      const ts = Date.now();
      const inputs = tracks.map((t, idx) => ({
        file: t.file,
        name: `merge_${ts}_${idx}.${getFileExtension(t.file.name)}`,
      }));

      const meta = AUDIO_FORMAT_META[outputFormat];
      const outputName = `merged_${ts}.${meta.ext}`;

      // Normalize sample rates and channel layouts before concatenating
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

      const blob = await runFFmpegJob({
        inputs,
        outputName,
        outputMime: meta.mime,
        args,
        onProgress: setProgress,
        onStatus: setStatusText,
      });

      setResultUrl(URL.createObjectURL(blob));
      setResultSize(blob.size);
      setResultFormat(outputFormat);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to merge audio tracks.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!resultUrl) return;
    const meta = AUDIO_FORMAT_META[resultFormat];
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = `merged_audio.${meta.ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleReset = () => {
    clearResult();
    setTracks([]);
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
          {tracks.length === 0 ? 'Add 2 or more audio files to merge' : 'Add more audio tracks'}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          Drag &amp; drop or choose multiple MP3, WAV, AAC, M4A, OGG files (max 250 MB total)
        </p>
        <input
          type="file"
          multiple
          accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
          disabled={processing}
          onChange={(e) => {
            handleAddFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
      </label>

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {tracks.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <span className="text-sm font-semibold text-foreground">
              Track order ({tracks.length} {tracks.length === 1 ? 'file' : 'files'})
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
            {tracks.map((track, idx) => (
              <li key={track.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-secondary border border-border">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-medium text-foreground truncate">{track.file.name}</p>
                    <p className="text-[11px] text-muted-foreground">{formatBytes(track.file.size)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Move up"
                    disabled={processing || idx === 0}
                    onClick={() => moveTrack(idx, -1)}
                    className="p-1.5 rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move down"
                    disabled={processing || idx === tracks.length - 1}
                    onClick={() => moveTrack(idx, 1)}
                    className="p-1.5 rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Remove track"
                    disabled={processing}
                    onClick={() => removeTrack(track.id)}
                    className="p-1.5 rounded hover:bg-destructive/10 text-destructive"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Output format</span>
              <div className="inline-flex rounded-md border border-border bg-background p-0.5">
                {MERGE_FORMATS.map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={processing}
                    onClick={() => setOutputFormat(fmt)}
                    className={`px-3.5 py-1.5 text-xs font-mono uppercase rounded-sm transition-colors ${
                      outputFormat === fmt
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {AUDIO_FORMAT_META[fmt].label}
                  </button>
                ))}
              </div>
            </div>

            <Button
              type="button"
              onClick={handleMerge}
              disabled={processing || tracks.length < 2}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <ListMusic className="w-4 h-4 mr-1.5" />
              {processing ? 'Merging...' : `Merge ${tracks.length} Tracks`}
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
            setError('Merge cancelled.');
          }}
        />
      )}

      {resultUrl && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={AUDIO_FORMAT_META[resultFormat].label}
            sizeBytes={resultSize}
            onReset={handleReset}
          />
          <audio controls src={resultUrl} className="w-full" />
          <div className="flex justify-end">
            <Button type="button" onClick={handleDownload} className="bg-foreground text-background hover:opacity-90">
              <Download className="w-4 h-4 mr-1.5" />
              Download Merged {AUDIO_FORMAT_META[resultFormat].label}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AudioMergerTool;
