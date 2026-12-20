import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download, Film } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MAX_MEDIA_FILE_BYTES, formatTimeSeconds } from '@/lib/audioUtils';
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
  WarningBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const GifToMp4Tool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [gifDims, setGifDims] = useState<{ w: number; h: number } | null>(null);
  const previewUrl = useObjectUrl();
  const job = useToolJob<{ ext: string }>();

  const settingsKey = sourceFile ? `${sourceFile.name}:${sourceFile.size}:${sourceFile.lastModified}` : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = (file: File) => {
    if (file.type !== 'image/gif' && !/\.gif$/i.test(file.name)) {
      job.setError(`"${file.name}": Please select a valid animated GIF (.gif) file.`);
      return;
    }
    if (file.size === 0) {
      job.setError(`"${file.name}": Selected file is empty (0 bytes).`);
      return;
    }
    if (file.size > MAX_MEDIA_FILE_BYTES) {
      job.setError(`"${file.name}": File exceeds the 250 MB browser limit.`);
      return;
    }
    job.clearResult();
    job.setError('');
    setGifDims(null);
    setSourceFile(file);
    previewUrl.setFromBlob(file);
  };

  const handleConvert = async () => {
    if (!sourceFile) return;
    const ts = Date.now();
    const inputName = `in_${ts}.gif`;
    const outputName = `out_${ts}.mp4`;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');

    await job.runJob({
      settingsKey,
      ext: 'mp4',
      formatLabel: 'MP4',
      filename: `${base}.mp4`,
      verifyKind: 'video',
      meta: { ext: 'mp4' },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
          inputFile: sourceFile,
          inputName,
          outputName,
          outputMime: 'video/mp4',
          args: [
            '-i',
            inputName,
            '-movflags',
            '+faststart',
            '-c:v',
            'libx264',
            '-preset',
            'superfast',
            '-crf',
            '24',
            '-pix_fmt',
            'yuv420p',
            '-vf',
            'scale=trunc(iw/2)*2:trunc(ih/2)*2',
            outputName,
          ],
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
    previewUrl.clear();
    setGifDims(null);
    setSourceFile(null);
  };

  const outputIsLarger = Boolean(job.snapshot && sourceFile && job.snapshot.size > sourceFile.size * 1.05);

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="video"
          accept="image/gif,.gif"
          title="Drop an animated GIF to convert it to MP4"
          formatsLabel="GIF"
          onFileSelected={handleFileSelected}
        />
      )}

      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && previewUrl.url && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)}${gifDims ? ` · ${gifDims.w}×${gifDims.h}` : ''}`}
            onReset={handleReset}
            accept="image/gif,.gif"
            onFileSelected={handleFileSelected}
          />

          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img
              src={previewUrl.url}
              alt="Source GIF"
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth && img.naturalHeight) {
                  setGifDims({ w: img.naturalWidth, h: img.naturalHeight });
                }
              }}
              className="max-h-[280px] w-auto rounded"
            />
          </div>

          <EstimatePanel
            items={[
              { label: 'Container', value: 'MP4 (faststart)' },
              { label: 'Codec', value: 'H.264 (CRF 24)' },
              {
                label: 'Dimensions',
                value: gifDims
                  ? `${Math.max(2, Math.floor(gifDims.w / 2) * 2)}×${Math.max(2, Math.floor(gifDims.h / 2) * 2)}`
                  : '—',
              },
              { label: 'Source GIF', value: formatBytes(sourceFile.size) },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleConvert}
              disabled={job.processing}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Film className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Converting...' : 'Convert to MP4'}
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
          {outputIsLarger && sourceFile && (
            <WarningBanner
              message={`MP4 output (${formatBytes(job.snapshot.size)}) is larger than the original GIF (${formatBytes(sourceFile.size)}) due to source frame rate and H.264 encoding.`}
            />
          )}
          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <video controls loop autoPlay muted playsInline src={job.snapshot.url} className="w-auto max-w-full max-h-[320px]" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download MP4
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default GifToMp4Tool;
