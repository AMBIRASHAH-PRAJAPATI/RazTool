import { useState } from 'react';
import { ArrowRightLeft, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented';
import { HelpTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { VIDEO_FORMAT_META, type VideoOutputFormat, getVideoCodecArgs } from '@/lib/videoUtils';
import SingleVideoWorkspace from './SingleVideoWorkspace';

const QUALITY_PRESETS = [
  { label: 'Compact', detail: 'CRF 28 · Smaller file', crf: 28 },
  { label: 'Balanced', detail: 'CRF 23 · Recommended', crf: 23 },
  { label: 'High Quality', detail: 'CRF 18 · Sharper detail', crf: 18 },
];

const FORMATS: VideoOutputFormat[] = ['mp4', 'webm', 'mov'];

const VideoConverterTool = () => {
  const [crf, setCrf] = useState(23);

  return (
    <SingleVideoWorkspace
      actionLabel="Convert Video"
      actionIcon={<ArrowRightLeft className="size-4" />}
      outputSuffix="converted"
      formats={FORMATS}
      hideFormatInCustomize
      settingsKey={String(crf)}
      customizeModifiedCount={crf !== 23 ? 1 : 0}
      customizeTitle="Customize encoding"
      customizeDescription="Choose encoding quality preset for MP4 and MOV exports."
      onResetSettings={() => setCrf(23)}
      buildFFmpegArgs={({ inputName, outputName, outputFormat }) => [
        '-i',
        inputName,
        ...getVideoCodecArgs(outputFormat, crf, 'superfast'),
        outputName,
      ]}
      renderControls={({ outputFormat, setOutputFormat, processing }) => (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold text-foreground">Target format</span>
          <SegmentedControl
            value={outputFormat}
            ariaLabel="Target format"
            size="sm"
            onValueChange={(val) => setOutputFormat(val as VideoOutputFormat)}
            options={FORMATS.map((fmt) => ({
              value: fmt,
              label: VIDEO_FORMAT_META[fmt].label,
              disabled: processing,
            }))}
          />
        </div>
      )}
      renderCustomize={({ outputFormat, processing }) => (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-foreground">Encoding preset</span>
              <HelpTooltip
                label="About video encoding presets"
                text="Lower CRF numbers give sharper MP4 or MOV video at a larger file size. WebM exports at a steady 1200 kbps bitrate."
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={processing || crf === 23}
              onClick={() => setCrf(23)}
              className="text-xs text-muted-foreground hover:text-foreground gap-1.5"
            >
              <RotateCcw className="size-3.5" />
              Reset
            </Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {QUALITY_PRESETS.map((preset) => {
              const active = crf === preset.crf;
              return (
                <button
                  key={preset.crf}
                  type="button"
                  aria-pressed={active}
                  disabled={processing || outputFormat === 'webm'}
                  onClick={() => setCrf(preset.crf)}
                  className={`min-h-[44px] text-left px-3 py-2 rounded-md border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    active
                      ? 'border-primary bg-primary-soft text-primary-ink'
                      : 'border-border-control bg-card text-foreground hover:border-foreground/30'
                  }`}
                >
                  <span className="block text-xs font-semibold">{preset.label}</span>
                  <span className="block text-[11px] text-muted-foreground mt-0.5">{preset.detail}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      renderSummary={({ meta, outputFormat }) => {
        const evenW = Math.max(2, Math.floor(meta.width / 2) * 2);
        const evenH = Math.max(2, Math.floor(meta.height / 2) * 2);
        const codecSummary =
          outputFormat === 'webm' ? 'VP8 + Vorbis (1200k)' : `H.264 + AAC (CRF ${crf})`;
        return (
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 font-mono text-xs text-muted-foreground tabular-nums">
            <span>
              Container: <strong className="text-foreground">{outputFormat.toUpperCase()}</strong>
            </span>
            <span>
              Codec: <strong className="text-foreground">{codecSummary}</strong>
            </span>
            <span>
              Dimensions: <strong className="text-foreground">{meta.width > 0 ? `${evenW}×${evenH}` : 'Source'}</strong>
            </span>
            <span>
              Duration: <strong className="text-foreground">{formatTimeSeconds(meta.duration)}</strong>
            </span>
          </div>
        );
      }}
    />
  );
};

export default VideoConverterTool;
