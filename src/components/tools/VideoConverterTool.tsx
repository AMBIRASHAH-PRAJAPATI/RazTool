import { useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { HelpTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { getVideoCodecArgs } from '@/lib/videoUtils';
import SingleVideoWorkspace from './SingleVideoWorkspace';
import { EstimatePanel } from './ToolWorkspaceShell';

const QUALITY_PRESETS = [
  { label: 'Compact (CRF 28)', crf: 28 },
  { label: 'Balanced (CRF 23)', crf: 23 },
  { label: 'High Quality (CRF 18)', crf: 18 },
];

const VideoConverterTool = () => {
  const [crf, setCrf] = useState(23);

  return (
    <SingleVideoWorkspace
      actionLabel="Convert Video"
      actionIcon={<ArrowRightLeft className="w-4 h-4 mr-1.5" />}
      outputSuffix="converted"
      formats={['mp4', 'webm', 'mov']}
      settingsKey={String(crf)}
      onResetSettings={() => setCrf(23)}
      buildFFmpegArgs={({ inputName, outputName, outputFormat }) => [
        '-i',
        inputName,
        ...getVideoCodecArgs(outputFormat, crf, 'superfast'),
        outputName,
      ]}
      renderControls={({ meta, outputFormat, processing }) => {
        const evenW = Math.max(2, Math.floor(meta.width / 2) * 2);
        const evenH = Math.max(2, Math.floor(meta.height / 2) * 2);
        const codecSummary =
          outputFormat === 'webm' ? 'VP8 + Vorbis (1200k)' : `H.264 + AAC (CRF ${crf})`;
        return (
          <div className="space-y-3">
            <div className="p-4 rounded-md bg-background border border-border space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-mono text-muted-foreground">
                  Encoding preset
                </span>
                <HelpTooltip
                  label="About video encoding presets"
                  text="Lower CRF numbers give sharper MP4 or MOV video at a larger file size. WebM exports at a steady 1200 kbps bitrate."
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {QUALITY_PRESETS.map((preset) => (
                  <button
                    key={preset.crf}
                    type="button"
                    aria-pressed={crf === preset.crf}
                    disabled={processing || outputFormat === 'webm'}
                    onClick={() => setCrf(preset.crf)}
                    className={`min-h-[40px] px-3 py-1.5 text-xs font-mono rounded border transition-colors disabled:opacity-50 ${
                      crf === preset.crf
                        ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <EstimatePanel
              items={[
                { label: 'Container', value: outputFormat.toUpperCase() },
                { label: 'Codec', value: codecSummary },
                {
                  label: 'Dimensions',
                  value: meta.width > 0 ? `${evenW}×${evenH}` : 'Source',
                },
                { label: 'Duration', value: formatTimeSeconds(meta.duration) },
              ]}
            />
          </div>
        );
      }}
    />
  );
};

export default VideoConverterTool;
