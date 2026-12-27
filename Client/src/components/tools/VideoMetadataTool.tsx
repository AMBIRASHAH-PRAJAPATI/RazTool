import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { fetchFile } from '@ffmpeg/util';
import { Button } from '@/components/ui/button';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { getFFmpeg } from '@/lib/ffmpegClient';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { formatFriendlyProcessingError } from '@/lib/useToolJob';
import { getVideoExtension, validateVideoFile } from '@/lib/videoUtils';
import {
  ImageFileHeader,
  MediaDropzone,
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
    setTimeout(() => setCopied(false), 1800);
  };

  const handleReset = () => {
    previewUrl.clear();
    setSourceFile(null);
    setMeta(null);
    setError('');
  };

  return (
    <div className="space-y-5">
      {!sourceFile && !inspecting && (
        <MediaDropzone
          kind="video"
          accept="video/*,.mp4,.webm,.mov,.mkv"
          title="Drop a local video file to inspect its metadata"
          formatsLabel="MP4, WebM, MOV, MKV"
          onFileSelected={handleFileSelected}
        />
      )}

      {inspecting && <ProcessingStatusBar status="Inspecting video container & streams..." progress={null} />}
      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && meta && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={meta.fileName}
            metaText={`${meta.fileSize} · ${meta.resolution} · ${meta.duration}`}
            onReset={handleReset}
            accept="video/*,.mp4,.webm,.mov,.mkv"
            onFileSelected={handleFileSelected}
          />

          {previewUrl.url && (
            <div className="flex justify-center bg-black rounded-md overflow-hidden">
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
                className="w-auto max-w-full max-h-[260px]"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono font-semibold text-foreground">
              Stream &amp; File Metadata
            </span>
            <Button type="button" size="sm" variant="outline" onClick={handleCopyJson} className="min-h-[44px]">
              {copied ? <Check className="w-3.5 h-3.5 mr-1.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 mr-1.5 shrink-0" />}
              <span>{copied ? 'Copied JSON' : 'Copy JSON'}</span>
            </Button>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 border-y border-border py-3 text-xs">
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
              <div key={label} className="pb-2 border-b border-border/50 last:border-b-0 space-y-0.5 min-w-0">
                <dt className="font-mono text-muted-foreground text-[11px]">{label}</dt>
                <dd className="font-mono font-semibold text-foreground break-words [overflow-wrap:anywhere]">{val}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
};

export default VideoMetadataTool;
