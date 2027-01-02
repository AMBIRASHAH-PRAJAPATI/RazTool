import { useRef, useState } from 'react';
import { Check, Copy, FilePlus2, RotateCcw } from 'lucide-react';
import { fetchFile } from '@ffmpeg/util';
import { Button } from '@/components/ui/button';
import { FileDropzone } from '@/components/ui/dropzone';
import { toast } from '@/components/ui/toast';
import { ActionTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { getFFmpeg } from '@/lib/ffmpegClient';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { formatFriendlyProcessingError } from '@/lib/useToolJob';
import { getVideoExtension, validateVideoFile } from '@/lib/videoUtils';
import {
  ProcessingStatusBar,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

interface VideoMetadataSummary {
  fileName: string;
  fileSize: string;
  mimeType: string;
  duration: string;
  resolution: string;
  estimatedBitrate: string;
  videoStream: string;
  audioStream: string;
}

const VideoMetadataTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const previewUrl = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);
  const [meta, setMeta] = useState<VideoMetadataSummary | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileSelected = async (file: File) => {
    const err = validateVideoFile(file);
    if (err) {
      setError(`"${file.name}": ${err}`);
      return;
    }

    setError('');
    setInspecting(true);
    const candidateUrl = URL.createObjectURL(file);

    try {
      const htmlMeta = await new Promise<{ duration: number; width: number; height: number }>((resolve) => {
        const vid = document.createElement('video');
        vid.preload = 'metadata';
        let settled = false;
        const done = (val: { duration: number; width: number; height: number }) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          vid.onloadedmetadata = null;
          vid.onerror = null;
          resolve(val);
        };
        const timer = window.setTimeout(() => done({ duration: 0, width: 0, height: 0 }), 5000);
        vid.onloadedmetadata = () =>
          done({
            duration: Number.isFinite(vid.duration) ? vid.duration : 0,
            width: vid.videoWidth || 0,
            height: vid.videoHeight || 0,
          });
        vid.onerror = () => done({ duration: 0, width: 0, height: 0 });
        vid.src = candidateUrl;
      });

      const ffmpeg = await getFFmpeg();
      const inputName = `probe_${Date.now()}.${getVideoExtension(file.name)}`;
      const logs: string[] = [];
      const logHandler = ({ message }: { message: string }) => logs.push(message);
      ffmpeg.on('log', logHandler);
      try {
        await ffmpeg.writeFile(inputName, await fetchFile(file));
        await ffmpeg.exec(['-i', inputName]);
      } finally {
        ffmpeg.off('log', logHandler);
        await ffmpeg.deleteFile(inputName).catch(() => {});
      }

      const videoLine = logs.find((l) => l.includes('Stream #') && l.includes('Video:')) || 'Not detected';
      const audioLine = logs.find((l) => l.includes('Stream #') && l.includes('Audio:')) || 'None';

      const kbps =
        htmlMeta.duration > 0 ? `${Math.round((file.size * 8) / htmlMeta.duration / 1000)} kbps` : 'Unknown';

      previewUrl.setUrl(candidateUrl);
      setSourceFile(file);
      setCopied(false);
      setMeta({
        fileName: file.name,
        fileSize: formatBytes(file.size),
        mimeType: file.type || 'video/*',
        duration: htmlMeta.duration > 0 ? formatTimeSeconds(htmlMeta.duration) : 'Unknown',
        resolution: htmlMeta.width > 0 ? `${htmlMeta.width} × ${htmlMeta.height}` : 'Unknown',
        estimatedBitrate: kbps,
        videoStream: videoLine.replace(/^.*Video:\s*/, '').trim(),
        audioStream: audioLine === 'None' ? 'None' : audioLine.replace(/^.*Audio:\s*/, '').trim(),
      });
    } catch (err) {
      URL.revokeObjectURL(candidateUrl);
      setError(formatFriendlyProcessingError(err, 'Failed to inspect video metadata.'));
    } finally {
      setInspecting(false);
    }
  };

  const handleCopyJson = async () => {
    if (!meta) return;
    await navigator.clipboard.writeText(JSON.stringify(meta, null, 2));
    setCopied(true);
    toast.success('Copied JSON metadata');
    setTimeout(() => setCopied(false), 1800);
  };

  const handleReset = () => {
    previewUrl.clear();
    setSourceFile(null);
    setMeta(null);
    setError('');
  };

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept="video/*,.mp4,.webm,.mov,.mkv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile && !inspecting && (
        <div className="space-y-3">
          <FileDropzone
            kind="video"
            accept="video/*,.mp4,.webm,.mov,.mkv"
            title="Drop a local video to inspect metadata"
            formatsHint="MP4, WebM, MOV, MKV"
            limitHint="Runs locally in your browser"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      )}

      {inspecting && <ProcessingStatusBar status="Inspecting video container & streams…" progress={null} />}
      {sourceFile && error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && meta && (
        <div className="rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden divide-y divide-border-subtle">
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1 sm:flex-initial">
              <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={meta.fileName}>
                {meta.fileName}
              </p>
              <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {meta.fileSize} · {meta.resolution} · {meta.duration}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
              <div className="flex items-center gap-1">
                <ActionTooltip label="Inspect another video">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Inspect another video"
                    onClick={() => replaceInputRef.current?.click()}
                  >
                    <FilePlus2 className="size-4" />
                  </Button>
                </ActionTooltip>
                <ActionTooltip label="Start over">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Start over"
                    onClick={handleReset}
                    className="text-muted-foreground hover:text-destructive-ink"
                  >
                    <RotateCcw className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={handleCopyJson}
                className="w-full sm:w-auto gap-1.5 ml-auto sm:ml-0"
              >
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied ? 'Copied JSON' : 'Copy JSON'}
              </Button>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {previewUrl.url && (
              <div className="flex justify-center bg-black rounded-lg overflow-hidden">
                <video
                  src={previewUrl.url}
                  controls
                  playsInline
                  preload="metadata"
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    if (v.currentTime === 0 && Number.isFinite(v.duration) && v.duration > 0.1) {
                      try {
                        v.currentTime = Math.min(0.1, v.duration * 0.05);
                      } catch {
                        // Ignore seek restrictions on streams that block initial seek.
                      }
                    }
                  }}
                  className="w-auto max-w-full max-h-[280px]"
                />
              </div>
            )}

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 divide-y sm:divide-y-0 border-t border-border-subtle pt-1 text-xs">
              {[
                ['File Name', meta.fileName],
                ['File Size', meta.fileSize],
                ['MIME Type', meta.mimeType],
                ['Duration', meta.duration],
                ['Resolution', meta.resolution],
                ['Estimated Bitrate', meta.estimatedBitrate],
                ['Video Stream', meta.videoStream],
                ['Audio Stream', meta.audioStream],
              ].map(([label, val]) => (
                <div key={label} className="py-2.5 sm:border-b sm:border-border-subtle space-y-0.5 min-w-0">
                  <dt className="font-mono text-muted-foreground text-[11px]">{label}</dt>
                  <dd className="font-mono font-semibold text-foreground break-words [overflow-wrap:anywhere]">{val}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
};

export default VideoMetadataTool;
