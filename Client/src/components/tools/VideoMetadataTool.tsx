import { useEffect, useState } from 'react';
import { Check, Copy, Info, RotateCcw } from 'lucide-react';
import { fetchFile } from '@ffmpeg/util';
import { Button } from '@/components/ui/button';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { getFFmpeg } from '@/lib/ffmpegClient';
import { getVideoExtension, validateVideoFile } from '@/lib/videoUtils';
import {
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
  const [previewUrl, setPreviewUrl] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [meta, setMeta] = useState<VideoMetadataSummary | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileSelected = async (file: File) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setMeta(null);
    setError('');

    const err = validateVideoFile(file);
    if (err) {
      setError(err);
      return;
    }

    const url = URL.createObjectURL(file);
    setSourceFile(file);
    setPreviewUrl(url);
    setInspecting(true);

    try {
      // 1. Read HTML5 video dimensions & duration
      const htmlMeta = await new Promise<{ duration: number; width: number; height: number }>((resolve) => {
        const vid = document.createElement('video');
        vid.preload = 'metadata';
        vid.src = url;
        vid.onloadedmetadata = () =>
          resolve({
            duration: Number.isFinite(vid.duration) ? vid.duration : 0,
            width: vid.videoWidth || 0,
            height: vid.videoHeight || 0,
          });
        vid.onerror = () => resolve({ duration: 0, width: 0, height: 0 });
      });

      // 2. Probe exact streams with FFmpeg.wasm logs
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
      setError(err instanceof Error ? err.message : 'Failed to inspect video metadata.');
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
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setSourceFile(null);
    setMeta(null);
    setError('');
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="video"
          accept="video/*,.mp4,.webm,.mov,.mkv"
          title="Drop a local video file to inspect its metadata"
          formatsLabel="MP4, WebM, MOV, MKV"
          onFileSelected={handleFileSelected}
        />
      )}

      {inspecting && <ProcessingStatusBar status="Inspecting video container & streams..." progress={null} />}
      {error && <ToolErrorBanner message={error} onRetry={handleReset} />}

      {meta && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-lime-700 dark:text-lime-400" />
              <span className="font-display font-bold text-base text-foreground">Stream &amp; File Metadata</span>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={handleCopyJson}>
                {copied ? <Check className="w-3.5 h-3.5 mr-1.5" /> : <Copy className="w-3.5 h-3.5 mr-1.5" />}
                {copied ? 'Copied' : 'Copy JSON'}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={handleReset}>
                <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                Inspect another
              </Button>
            </div>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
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
              <div key={label} className="p-3 rounded border border-border bg-background space-y-1">
                <dt className="font-mono text-muted-foreground">{label}</dt>
                <dd className="font-mono font-semibold text-foreground break-all">{val}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
};

export default VideoMetadataTool;
