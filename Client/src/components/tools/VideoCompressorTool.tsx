import { useState } from 'react';
import { Minimize2 } from 'lucide-react';
import SingleVideoWorkspace, { type LoadedVideoMeta } from './SingleVideoWorkspace';
import { formatBytes } from './ToolWorkspaceShell';

interface CompressionPreset {
  id: string;
  label: string;
  ratio: number;
  audioKbps: number;
  fpsCap?: number;
  maxShortSide?: number;
}

const COMPRESSION_PRESETS: CompressionPreset[] = [
  { id: 'light', label: 'Light (~70% size · High Quality)', ratio: 0.68, audioKbps: 128 },
  { id: 'balanced', label: 'Balanced (~50% size · Recommended)', ratio: 0.48, audioKbps: 96 },
  { id: 'strong', label: 'Strong (~30% size · Compact)', ratio: 0.28, audioKbps: 64, fpsCap: 30 },
  { id: 'web-480', label: 'Web 480p (~25% size · Smallest)', ratio: 0.24, audioKbps: 64, fpsCap: 30, maxShortSide: 480 },
];

function computeTargetVideoKbps(meta: LoadedVideoMeta, preset: CompressionPreset): number {
  const dur = Math.max(1, meta.duration);
  const sourceTotalKbps = (meta.file.size * 8) / dur / 1000;
  const targetTotalKbps = sourceTotalKbps * preset.ratio;
  return Math.max(120, Math.round(targetTotalKbps - preset.audioKbps));
}

const VideoCompressorTool = () => {
  const [presetId, setPresetId] = useState('balanced');
  const activePreset = COMPRESSION_PRESETS.find((p) => p.id === presetId) ?? COMPRESSION_PRESETS[1];

  return (
    <SingleVideoWorkspace
      actionLabel="Compress Video"
      actionIcon={<Minimize2 className="w-4 h-4 mr-1.5" />}
      outputSuffix="compressed"
      formats={['mp4', 'webm']}
      settingsKey={presetId}
      onResetSettings={() => setPresetId('balanced')}
      buildFFmpegArgs={({ inputName, outputName, outputFormat, meta }) => {
        const videoKbps = computeTargetVideoKbps(meta, activePreset);
        const maxRate = Math.round(videoKbps * 1.25);
        const bufSize = Math.round(videoKbps * 2);

        const vfParts: string[] = [];
        if (activePreset.maxShortSide) {
          const s = activePreset.maxShortSide;
          vfParts.push(
            `scale=if(gt(iw\\,ih)\\,-2\\,min(${s}\\,iw)):if(gt(iw\\,ih)\\,min(${s}\\,ih)\\,-2)`
          );
        } else {
          vfParts.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
        }

        const fpsArgs = activePreset.fpsCap ? ['-r', String(activePreset.fpsCap)] : [];

        if (outputFormat === 'webm') {
          return [
            '-i',
            inputName,
            '-vf',
            vfParts.join(','),
            ...fpsArgs,
            '-c:v',
            'libvpx',
            '-b:v',
            `${videoKbps}k`,
            '-deadline',
            'realtime',
            '-cpu-used',
            '4',
            '-c:a',
            'libvorbis',
            '-b:a',
            `${activePreset.audioKbps}k`,
            outputName,
          ];
        }

        return [
          '-i',
          inputName,
          '-vf',
          vfParts.join(','),
          ...fpsArgs,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-b:v',
          `${videoKbps}k`,
          '-maxrate',
          `${maxRate}k`,
          '-bufsize',
          `${bufSize}k`,
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          `${activePreset.audioKbps}k`,
          '-movflags',
          '+faststart',
          outputName,
        ];
      }}
      renderControls={({ meta, processing }) => {
        const videoKbps = computeTargetVideoKbps(meta, activePreset);
        const estBytes = Math.round(((videoKbps + activePreset.audioKbps) * 1000 * Math.max(1, meta.duration)) / 8);

        return (
          <div className="p-4 rounded-md bg-background border border-border space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
              <span>Compression preset (source-aware bitrate)</span>
              <span>
                Target: <strong className="text-foreground">{videoKbps} kbps</strong> (~{formatBytes(estBytes)} vs {formatBytes(meta.file.size)})
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {COMPRESSION_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={presetId === preset.id}
                  disabled={processing}
                  onClick={() => setPresetId(preset.id)}
                  className={`min-h-[44px] text-left px-3 py-2 text-xs font-mono rounded border transition-colors ${
                    presetId === preset.id
                      ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                      : 'bg-card text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        );
      }}
    />
  );
};

export default VideoCompressorTool;
