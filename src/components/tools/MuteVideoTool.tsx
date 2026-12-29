import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { validateVideoFile } from '@/lib/videoUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

const MuteVideoTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [videoMeta, setVideoMeta] = useState<{ w: number; h: number; duration: number } | null>(null);
  const sourceUrl = useObjectUrl();
  const job = useToolJob<{ ext: string }>();

  const settingsKey = sourceFile ? `${sourceFile.name}:${sourceFile.size}:${sourceFile.lastModified}` : '';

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
    setSourceFile(file);
    sourceUrl.setFromBlob(file);
  };

  const handleMute = async () => {
    if (!sourceFile) return;
    const extMatch = sourceFile.name.match(/\.([a-zA-Z0-9]+)$/);
    const inputExt = extMatch ? extMatch[1].toLowerCase() : 'mp4';
    const outExt = inputExt === 'webm' ? 'webm' : 'mp4';
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const inputName = `src_${Date.now()}.${inputExt}`;
    const outputName = `muted_${Date.now()}.${outExt}`;

    await job.runJob({
      settingsKey,
      ext: outExt,
      formatLabel: `${outExt.toUpperCase()} · Muted`,
      filename: `${base}_muted.${outExt}`,
      verifyKind: 'video',
      meta: { ext: outExt },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
          inputFile: sourceFile,
          inputName,
          outputName,
          outputMime: outExt === 'webm' ? 'video/webm' : 'video/mp4',
          args: ['-i', inputName, '-c:v', 'copy', '-an', outputName],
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
          title="Drop a local video file to remove its audio track"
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
            } · Stream copy (-c:v copy -an)`}
            onReset={handleReset}
            accept="video/*,.mp4,.webm,.mov,.mkv"
            onFileSelected={handleFileSelected}
          />

          {sourceUrl.url && !job.snapshot && (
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
                className="w-auto max-w-full max-h-[300px]"
              />
            </div>
          )}

          {(() => {
            const outExt = sourceFile.name.toLowerCase().endsWith('.webm') ? 'WEBM' : 'MP4';
            return (
              <EstimatePanel
                items={[
                  { label: 'Resolution', value: videoMeta ? `${videoMeta.w}×${videoMeta.h}` : 'Detecting...' },
                  { label: 'Duration', value: videoMeta ? formatTimeSeconds(videoMeta.duration) : 'Detecting...' },
                  { label: 'Video track', value: `${outExt} stream copy` },
                  { label: 'Audio track', value: 'Removed (-an)' },
                ]}
              />
            );
          })()}

          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleMute}
              disabled={job.processing}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <VolumeX className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Removing audio...' : 'Mute Video'}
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

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            durationLabel={job.snapshot.durationSec ? formatTimeSeconds(job.snapshot.durationSec) : undefined}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <video controls src={job.snapshot.url} className="w-auto max-w-full max-h-[320px]" />
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Muted Video (.{job.snapshot.ext})
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default MuteVideoTool;
