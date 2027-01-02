import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  FilePlus2,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { SegmentedControl } from '@/components/ui/segmented';
import { AppSelect } from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import {
  AUDIO_FORMAT_META,
  type AudioOutputFormat,
  formatTimeSeconds,
  getAudioCodecArgs,
  getFileExtension,
  validateAudioFile,
} from '@/lib/audioUtils';
import { resetFFmpeg, runFFmpegJob } from '@/lib/ffmpegClient';
import { useIsMobile } from '@/lib/useIsMobile';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { triggerDownload } from '@/lib/utils';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const FORMAT_LIST: AudioOutputFormat[] = ['mp3', 'wav', 'aac', 'ogg', 'flac'];

const AudioConverterTool = () => {
  const isMobile = useIsMobile();
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [audioDuration, setAudioDuration] = useState(0);
  const sourceUrl = useObjectUrl();
  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>('mp3');
  const [bitrate, setBitrate] = useState('192k');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const job = useToolJob<{ format: AudioOutputFormat }>();

  const isLossy = AUDIO_FORMAT_META[outputFormat].lossy;
  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${sourceFile.lastModified}:${outputFormat}:${isLossy ? bitrate : 'lossless'}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = (file: File) => {
    const err = validateAudioFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }
    job.clearResult();
    job.setError('');
    setAudioDuration(0);
    setSourceFile(file);
    sourceUrl.setFromBlob(file);
  };

  const handleConvert = async () => {
    if (!sourceFile) return;
    const inputExt = getFileExtension(sourceFile.name);
    const meta = AUDIO_FORMAT_META[outputFormat];
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const inputName = `conv_in_${Date.now()}.${inputExt}`;
    const outputName = `conv_out_${Date.now()}.${meta.ext}`;

    await job.runJob({
      settingsKey,
      ext: meta.ext,
      formatLabel: meta.label,
      filename: `${base}.${meta.ext}`,
      verifyKind: 'audio',
      meta: { format: outputFormat },
      execute: ({ setStatus, setProgress }) =>
        runFFmpegJob({
          inputFile: sourceFile,
          inputName,
          outputName,
          outputMime: meta.mime,
          args: ['-i', inputName, '-vn', ...getAudioCodecArgs(outputFormat, bitrate), outputName],
          onProgress: setProgress,
          onStatus: setStatus,
        }),
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
    toast.success('Download started');
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    sourceUrl.clear();
    setAudioDuration(0);
    setSourceFile(null);
    setOutputFormat('mp3');
    setBitrate('192k');
  };

  const formatMeta = AUDIO_FORMAT_META[outputFormat];
  const sourceExt = sourceFile ? getFileExtension(sourceFile.name) : '';
  const lossyInputToLossless =
    Boolean(sourceFile) && !isLossy && ['mp3', 'aac', 'm4a', 'ogg'].includes(sourceExt);
  const bitrateKbps = parseInt(bitrate, 10) || 192;
  const estOutputBytes =
    audioDuration > 0
      ? isLossy
        ? Math.round((bitrateKbps * 1000 * audioDuration) / 8)
        : outputFormat === 'wav'
          ? Math.round(44100 * 2 * 2 * audioDuration)
          : Math.round(44100 * 2 * 2 * 0.58 * audioDuration)
      : 0;

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const modifiedCount = isLossy && bitrate !== '192k' ? 1 : 0;

  const customizeFields = (
    <div className="space-y-2 max-w-sm">
      <div className="flex items-center gap-1.5">
        <label htmlFor="conv-bitrate" className="text-xs font-semibold text-foreground">
          {outputFormat === 'ogg' ? 'Audio quality (Vorbis VBR)' : 'Audio bitrate'}
        </label>
        <HelpTooltip
          label="About audio bitrate"
          text="Higher bitrates keep finer detail with a larger file size. 192 kbps is plenty for most songs and voice recordings. Lossless WAV and FLAC ignore bitrate."
        />
      </div>
      <AppSelect
        id="conv-bitrate"
        ariaLabel={outputFormat === 'ogg' ? 'Audio quality' : 'Audio bitrate'}
        value={bitrate}
        disabled={job.processing || !isLossy}
        mono
        className="w-full"
        onValueChange={setBitrate}
        options={[
          { value: '128k', label: outputFormat === 'ogg' ? 'Standard (~128 kbps · q4)' : '128 kbps (Standard)' },
          { value: '192k', label: outputFormat === 'ogg' ? 'Recommended (~192 kbps · q6)' : '192 kbps (Recommended)' },
          { value: '320k', label: outputFormat === 'ogg' ? 'High (q9 VBR · stereo safe)' : '320 kbps (High)' },
        ]}
      />
      {!isLossy && (
        <p className="text-xs text-muted-foreground">
          {formatMeta.label} is lossless, so bitrate control does not apply.
        </p>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile && (
        <div className="space-y-3">
          <FileDropzone
            kind="audio"
            accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
            title="Drop an audio file to convert"
            formatsHint="MP3, WAV, M4A (AAC), OGG, FLAC"
            limitHint="Runs locally in your browser"
            onFiles={(files) => {
              if (files[0]) handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {sourceFile && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)}
                  {audioDuration > 0 ? ` · ${formatTimeSeconds(audioDuration)}` : ''} → {formatMeta.label}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace audio">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace audio"
                      disabled={job.processing}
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
                      disabled={job.processing}
                      onClick={handleReset}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((v) => !v)}
                  controlsId="audio-conv-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult && job.snapshot ? (
                  <Button
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download {job.snapshot.formatLabel}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing}
                    onClick={handleConvert}
                    className="w-full sm:w-auto sm:min-w-[148px]"
                  >
                    {!job.processing && <ArrowRightLeft className="size-4" />}
                    Convert to {formatMeta.label}
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="audio-conv-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize bitrate"
                description="Choose encoding quality for lossy audio formats."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {sourceUrl.url && (
                <audio
                  controls
                  src={sourceUrl.url}
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration;
                    setAudioDuration(Number.isFinite(d) && d > 0 ? d : 0);
                  }}
                  className="w-full"
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-semibold text-foreground">Target format</span>
                <SegmentedControl
                  value={outputFormat}
                  ariaLabel="Target format"
                  size="sm"
                  onValueChange={(val) => setOutputFormat(val as AudioOutputFormat)}
                  options={FORMAT_LIST.map((fmt) => ({
                    value: fmt,
                    label: fmt === 'aac' ? 'M4A' : AUDIO_FORMAT_META[fmt].label,
                    disabled: job.processing,
                  }))}
                />
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 pt-3 border-t border-border-subtle font-mono text-xs text-muted-foreground tabular-nums">
                <span>
                  Format: <strong className="text-foreground">{formatMeta.label}</strong>
                </span>
                <span>
                  Encoding:{' '}
                  <strong className="text-foreground">
                    {!isLossy
                      ? outputFormat === 'wav'
                        ? 'PCM 16-bit lossless'
                        : 'FLAC lossless'
                      : outputFormat === 'ogg'
                        ? `Vorbis ~${bitrateKbps} kbps`
                        : `${bitrateKbps} kbps`}
                  </strong>
                </span>
                <span>
                  Duration: <strong className="text-foreground">{audioDuration > 0 ? formatTimeSeconds(audioDuration) : 'Detecting…'}</strong>
                </span>
                <span>
                  Est. size: <strong className="text-foreground">{estOutputBytes > 0 ? `~${formatBytes(estOutputBytes)}` : '—'}</strong>
                </span>
              </div>

              {lossyInputToLossless && (
                <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    Converting lossy {sourceExt.toUpperCase()} to {formatMeta.label} increases file size without restoring lost detail.
                  </span>
                </p>
              )}

              {job.snapshot && job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Format or bitrate changed. Convert again to update the download.
                </p>
              )}

              {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
            </div>
          </div>

          {hasFreshResult && job.snapshot && (
            <div className="px-4 py-4 sm:px-5 space-y-3 bg-card animate-rb-fade-in">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex size-8 items-center justify-center rounded-full bg-success-soft text-success-ink shrink-0">
                    <svg className="size-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M5 13l4 4L19 7"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="rb-check-path"
                      />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">Ready to download</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                      {job.snapshot.filename} · {formatBytes(job.snapshot.size)}
                      {job.snapshot.durationSec ? ` · ${formatTimeSeconds(job.snapshot.durationSec)}` : ''}
                    </p>
                  </div>
                </div>
                <ActionTooltip label={`Download ${job.snapshot.formatLabel}`}>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label={`Download ${job.snapshot.formatLabel}`}
                    onClick={handleDownload}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <audio controls src={job.snapshot.url} className="w-full" />
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Converting audio…'}
            progress={job.progress}
            stage="process"
            detail={`Encoding ${formatMeta.label} locally with FFmpeg WASM`}
            onCancel={() => job.cancel(resetFFmpeg)}
          />
        </div>
      )}
    </div>
  );
};

export default AudioConverterTool;
