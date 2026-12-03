import React, { useEffect, useRef, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import {
  VIDEO_FORMAT_META,
  type VideoOutputFormat,
  getVideoExtension,
  validateVideoFile,
} from '@/lib/videoUtils';
import {
  MediaDropzone,
  ProcessingStatusBar,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

export interface LoadedVideoMeta {
  file: File;
  previewUrl: string;
  duration: number;
  width: number;
  height: number;
}

interface SingleVideoWorkspaceProps {
  actionLabel: string;
  actionIcon: React.ReactNode;
  outputSuffix: string;
  formats?: VideoOutputFormat[];
  defaultFormat?: VideoOutputFormat;
  onVideoLoaded?: (meta: LoadedVideoMeta) => void;
  buildFFmpegArgs: (params: {
    inputName: string;
    outputName: string;
    outputFormat: VideoOutputFormat;
    meta: LoadedVideoMeta;
  }) => string[];
  renderPreviewOverlay?: (meta: LoadedVideoMeta) => React.ReactNode;
  renderControls: (ctx: {
    meta: LoadedVideoMeta;
    videoRef: React.RefObject<HTMLVideoElement | null>;
    outputFormat: VideoOutputFormat;
    setOutputFormat: (fmt: VideoOutputFormat) => void;
    processing: boolean;
  }) => React.ReactNode;
}

const DEFAULT_VIDEO_FORMATS: VideoOutputFormat[] = ['mp4', 'webm'];

const SingleVideoWorkspace: React.FC<SingleVideoWorkspaceProps> = ({
  actionLabel,
  actionIcon,
  outputSuffix,
  formats = DEFAULT_VIDEO_FORMATS,
  defaultFormat = formats[0],
  onVideoLoaded,
  buildFFmpegArgs,
  renderPreviewOverlay,
  renderControls,
}) => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [meta, setMeta] = useState<LoadedVideoMeta | null>(null);
  const [outputFormat, setOutputFormat] = useState<VideoOutputFormat>(defaultFormat);

  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const [resultUrl, setResultUrl] = useState('');
  const [resultSize, setResultSize] = useState(0);
  const [resultFormat, setResultFormat] = useState<VideoOutputFormat>(defaultFormat);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  const clearUrls = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setPreviewUrl('');
    setResultUrl('');
    setResultSize(0);
  };

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
  }, [previewUrl, resultUrl]);

  const handleFileSelected = (file: File) => {
    clearUrls();
    setError('');
    const err = validateVideoFile(file);
    if (err) {
      setError(err);
      return;
    }
    const url = URL.createObjectURL(file);
    setSourceFile(file);
    setPreviewUrl(url);
    setMeta(null);
  };

  const handleMetadata = () => {
    const el = videoRef.current;
    if (!el || !sourceFile || !previewUrl) return;
    const loaded: LoadedVideoMeta = {
      file: sourceFile,
      previewUrl,
      duration: Number.isFinite(el.duration) ? el.duration : 0,
      width: el.videoWidth || 640,
      height: el.videoHeight || 360,
    };
    setMeta(loaded);
    onVideoLoaded?.(loaded);
  };

  const handleProcess = async () => {
    if (!meta) return;
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setResultUrl('');
    setError('');
    setProcessing(true);
    setProgress(null);
    setStatusText('Loading FFmpeg.wasm engine...');

    try {
      const ts = Date.now();
      const inputExt = getVideoExtension(meta.file.name);
      const outMeta = VIDEO_FORMAT_META[outputFormat];
      const inputName = `vid_in_${ts}.${inputExt}`;
      const outputName = `vid_out_${ts}.${outMeta.ext}`;

      const args = buildFFmpegArgs({ inputName, outputName, outputFormat, meta });

      const blob = await runFFmpegJob({
        inputFile: meta.file,
        inputName,
        outputName,
        outputMime: outMeta.mime,
        args,
        onProgress: setProgress,
        onStatus: setStatusText,
      });

      setResultUrl(URL.createObjectURL(blob));
      setResultSize(blob.size);
      setResultFormat(outputFormat);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Video processing failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!resultUrl || !sourceFile) return;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const outMeta = VIDEO_FORMAT_META[resultFormat];
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = `${base}_${outputSuffix}.${outMeta.ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleReset = () => {
    clearUrls();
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
          title="Drop a local video file to load it"
          formatsLabel="MP4, WebM, MOV, MKV"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && previewUrl && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div>
              <p className="text-sm font-mono font-semibold text-foreground">{sourceFile.name}</p>
              <p className="text-xs text-muted-foreground">
                {formatBytes(sourceFile.size)}
                {meta ? ` · ${meta.width}×${meta.height} · ${formatTimeSeconds(meta.duration)}` : ' · Reading metadata...'}
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleReset} disabled={processing}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Change file
            </Button>
          </div>

          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <div className="relative inline-flex max-w-full">
              <video
                ref={videoRef}
                controls={!renderPreviewOverlay}
                playsInline
                preload="metadata"
                src={previewUrl}
                onLoadedMetadata={handleMetadata}
                className="w-auto max-w-full max-h-[360px] block"
              />
              {meta && renderPreviewOverlay?.(meta)}
            </div>
          </div>

          {meta && renderControls({ meta, videoRef, outputFormat, setOutputFormat, processing })}

          {meta && (
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-3 border-t border-border">
              <div className="space-y-1.5">
                <span className="text-xs font-mono text-muted-foreground block">Output format</span>
                <div className="inline-flex rounded-md border border-border bg-background p-0.5">
                  {formats.map((fmt) => (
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
                      {VIDEO_FORMAT_META[fmt].label}
                    </button>
                  ))}
                </div>
              </div>

              <Button
                type="button"
                onClick={handleProcess}
                disabled={processing}
                className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
              >
                {actionIcon}
                {processing ? 'Processing...' : actionLabel}
              </Button>
            </div>
          )}
        </div>
      )}

      {processing && (
        <ProcessingStatusBar
          status={statusText}
          progress={progress}
          onCancel={() => {
            resetFFmpeg();
            setProcessing(false);
            setError('Video processing cancelled.');
          }}
        />
      )}

      {resultUrl && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={VIDEO_FORMAT_META[resultFormat].label}
            sizeBytes={resultSize}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-black rounded-md overflow-hidden">
            <video controls playsInline src={resultUrl} className="w-auto max-w-full max-h-[340px]" />
          </div>
          <div className="flex justify-end">
            <Button type="button" onClick={handleDownload} className="bg-foreground text-background hover:opacity-90">
              <Download className="w-4 h-4 mr-1.5" />
              Download {VIDEO_FORMAT_META[resultFormat].label}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default SingleVideoWorkspace;
