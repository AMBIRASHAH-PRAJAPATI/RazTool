import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { AudioLines, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AUDIO_FORMAT_META,
  type AudioOutputFormat,
  formatTimeSeconds,
  getAudioCodecArgs,
  getFileExtension,
} from '@/lib/audioUtils';
import { validateVideoFile } from '@/lib/videoUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

const EXTRACT_FORMATS: AudioOutputFormat[] = ['mp3', 'wav', 'aac', 'ogg', 'flac'];

const AudioExtractorTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const sourceUrl = useObjectUrl();
  const [videoMeta, setVideoMeta] = useState<{ w: number; h: number; duration: number } | null>(null);
  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>('mp3');
  const job = useToolJob<{ format: AudioOutputFormat }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${sourceFile.lastModified}:${outputFormat}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = (file: File) => {
    const err = validateVideoFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }
    job.clearResult();
    job.setError('');
    setVideoMeta(null);
    sourceUrl.setFromBlob(file);
    setSourceFile(file);
  };

  const handleExtract = async () => {
    if (!sourceFile) return;
    const inputExt = getFileExtension(sourceFile.name, 'mp4');
    const outMeta = AUDIO_FORMAT_META[outputFormat];
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const inputName = `video_${Date.now()}.${inputExt}`;
    const outputName = `audio_${Date.now()}.${outMeta.ext}`;

    await job.runJob({
      settingsKey,
      ext: outMeta.ext,
      formatLabel: outMeta.label,
      filename: `${base}_audio.${outMeta.ext}`,
      verifyKind: 'audio',
      meta: { format: outputFormat },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
          inputFile: sourceFile,
          inputName,
          outputName,
          outputMime: outMeta.mime,
          args: ['-i', inputName, '-vn', ...getAudioCodecArgs(outputFormat, '192k'), outputName],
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
    sourceUrl.clear();
    setVideoMeta(null);
    setSourceFile(null);
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="video"
          accept="video/*,.mp4,.webm,.mov,.mkv"
          title="Drop a local video file to extract its audio"
          formatsLabel="MP4, WebM, MOV, MKV"
          onFileSelected={handleFileSelected}
        />
      )}

      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)}${
              videoMeta ? ` · ${videoMeta.w}×${videoMeta.h} · ${formatTimeSeconds(videoMeta.duration)}` : ''
            }`}
            onReset={handleReset}
            accept="video/*,.mp4,.webm,.mov,.mkv"
            onFileSelected={handleFileSelected}
          />

          {sourceUrl.url && (
            <div className="flex justify-center bg-black rounded-md overflow-hidden">
              <video
                controls
                playsInline
                preload="metadata"
                src={sourceUrl.url}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (v.videoWidth && Number.isFinite(v.duration)) {
                    setVideoMeta({ w: v.videoWidth, h: v.videoHeight, duration: v.duration });
                  }
                }}
                className="w-auto max-w-full max-h-[260px]"
              />
            </div>
          )}

          {(() => {
            const estKbps = outputFormat === 'wav' ? 1411 : outputFormat === 'flac' ? 900 : 192;
            const estBytes = videoMeta ? Math.round((estKbps * 1000 * Math.max(1, videoMeta.duration)) / 8) : 0;
            return (
              <EstimatePanel
                items={[
                  { label: 'Source video', value: videoMeta ? `${videoMeta.w}×${videoMeta.h}` : 'Detecting...' },
                  { label: 'Duration', value: videoMeta ? formatTimeSeconds(videoMeta.duration) : 'Detecting...' },
                  { label: 'Output', value: AUDIO_FORMAT_META[outputFormat].label },
                  { label: 'Est. audio size', value: estBytes > 0 ? `~${formatBytes(estBytes)}` : '—' },
                ]}
              />
            );
          })()}

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Output audio format</span>
              <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
                {EXTRACT_FORMATS.map((fmt) => (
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
              onClick={handleExtract}
              disabled={job.processing}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <AudioLines className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Extracting...' : `Extract ${AUDIO_FORMAT_META[outputFormat].label}`}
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
              Download {job.snapshot.formatLabel}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AudioExtractorTool;
