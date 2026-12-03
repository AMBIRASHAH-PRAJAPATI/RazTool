import { useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { getVideoCodecArgs } from '@/lib/videoUtils';
import SingleVideoWorkspace from './SingleVideoWorkspace';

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
      buildFFmpegArgs={({ inputName, outputName, outputFormat }) => [
        '-i',
        inputName,
        ...getVideoCodecArgs(outputFormat, crf),
        outputName,
      ]}
      renderControls={({ outputFormat, processing }) => (
        <div className="p-4 rounded-md bg-background border border-border space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-mono text-muted-foreground">
              Encoding preset ({outputFormat === 'webm' ? 'VP8 + Vorbis' : 'H.264 + AAC'})
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {QUALITY_PRESETS.map((preset) => (
              <button
                key={preset.crf}
                type="button"
                disabled={processing || outputFormat === 'webm'}
                onClick={() => setCrf(preset.crf)}
                className={`px-3 py-1.5 text-xs font-mono rounded border transition-colors disabled:opacity-50 ${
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
      )}
    />
  );
};

export default VideoConverterTool;
