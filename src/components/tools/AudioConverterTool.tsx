import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { ArrowRightLeft, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import { HelpTooltip } from '@/components/ui/tooltip';
import {
  AUDIO_FORMAT_META,
  type AudioOutputFormat,
  formatTimeSeconds,
  getAudioCodecArgs,
  getFileExtension,
  validateAudioFile,
} from '@/lib/audioUtils';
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
  WarningBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const FORMAT_LIST: AudioOutputFormat[] = ['mp3', 'wav', 'aac', 'ogg', 'flac'];

const AudioConverterTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [audioDuration, setAudioDuration] = useState(0);
  const sourceUrl = useObjectUrl();
  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>('mp3');
  const [bitrate, setBitrate] = useState('192k');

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
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    sourceUrl.clear();
    setAudioDuration(0);
    setSourceFile(null);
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

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="audio"
          accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
          title="Drop an audio file to convert its format"
          formatsLabel="MP3, WAV, M4A (AAC), OGG, FLAC"
          onFileSelected={handleFileSelected}
        />
      )}

      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)}${audioDuration > 0 ? ` · ${formatTimeSeconds(audioDuration)}` : ''}`}
            onReset={handleReset}
            accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac"
            onFileSelected={handleFileSelected}
          />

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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Target format</span>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1 rounded-md border border-border bg-background p-1">
                {FORMAT_LIST.map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    aria-pressed={outputFormat === fmt}
                    disabled={job.processing}
                    onClick={() => setOutputFormat(fmt)}
                    className={`min-h-[40px] px-1.5 text-xs font-mono uppercase rounded-sm transition-colors ${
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

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <label htmlFor="conv-bitrate" className="text-xs font-mono text-muted-foreground">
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
                  { value: '320k', label: outputFormat === 'ogg' ? 'High (q9 VBR · mono/stereo safe)' : '320 kbps (High)' },
                ]}
              />
              {!isLossy && (
                <p className="text-[11px] font-mono text-muted-foreground">
                  {AUDIO_FORMAT_META[outputFormat].label} is lossless, so bitrate control does not apply.
                </p>
              )}
            </div>
          </div>

          <EstimatePanel
            items={[
              { label: 'Format', value: formatMeta.label },
              {
                label: 'Encoding',
                value: !isLossy
                  ? outputFormat === 'wav'
                    ? 'PCM 16-bit lossless'
                    : 'FLAC lossless'
                  : outputFormat === 'ogg'
                    ? `Vorbis ~${bitrateKbps} kbps`
                    : `${bitrateKbps} kbps`,
              },
              {
                label: 'Duration',
                value: audioDuration > 0 ? formatTimeSeconds(audioDuration) : 'Detecting...',
              },
              {
                label: 'Est. size',
                value: estOutputBytes > 0 ? `~${formatBytes(estOutputBytes)}` : '—',
              },
            ]}
          />

          {lossyInputToLossless && (
            <WarningBanner
              message={`Converting lossy ${sourceExt.toUpperCase()} to ${formatMeta.label} will significantly increase file size without restoring lost audio detail.`}
            />
          )}

          <div className="flex justify-end pt-2 border-t border-border-subtle">
            <Button
              type="button"
              loading={job.processing}
              onClick={handleConvert}
              disabled={job.processing}
              className="w-full sm:w-auto min-h-[44px]"
            >
              {!job.processing && <ArrowRightLeft className="w-4 h-4" />}
              {job.processing ? 'Converting…' : `Convert to ${AUDIO_FORMAT_META[outputFormat].label}`}
            </Button>
          </div>
          {job.processing && (
            <ProcessingStatusBar
              status={job.statusText || 'Converting audio locally…'}
              progress={job.progress}
              onCancel={() => job.cancel(resetFFmpeg)}
            />
          )}
        </div>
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

export default AudioConverterTool;
