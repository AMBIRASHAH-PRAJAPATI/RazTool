import { useState } from 'react';
import { AlertTriangle, Minimize2 } from 'lucide-react';
import { HelpTooltip } from '@/components/ui/tooltip';
import SingleVideoWorkspace, { type LoadedVideoMeta } from './SingleVideoWorkspace';
import { formatBytes } from './ToolWorkspaceShell';

interface CompressionPreset {
  id: string;
  label: string;
  detail: string;
  ratio: number;
  audioKbps: number;
  fpsCap?: number;
  maxShortSide?: number;
}

const COMPRESSION_PRESETS: CompressionPreset[] = [
  { id: 'light', label: 'Light', detail: '~70% size · High quality', ratio: 0.68, audioKbps: 128 },
  { id: 'balanced', label: 'Balanced', detail: '~50% size · Recommended', ratio: 0.48, audioKbps: 96 },
  { id: 'strong', label: 'Strong', detail: '~30% size · Compact', ratio: 0.28, audioKbps: 64, fpsCap: 30 },
  { id: 'web-480', label: 'Web 480p', detail: '~25% size · Smallest', ratio: 0.24, audioKbps: 64, fpsCap: 30, maxShortSide: 480 },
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
      actionIcon={<Minimize2 className="size-4" />}
      outputSuffix="compressed"
      formats={['mp4', 'webm']}
      settingsKey={presetId}
      customizeModifiedCount={presetId !== 'balanced' ? 1 : 0}
      customizeTitle="Customize compression"
      customizeDescription="Choose container format and target size preset."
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
      renderCustomize={({ processing }) => (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-foreground">Compression preset</span>
            <HelpTooltip
              label="How compression presets work"
              text="Adjusts target bitrate relative to your original clip. Web 480p also caps short-side height at 480 px to save extra space."
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {COMPRESSION_PRESETS.map((preset) => {
              const active = presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  disabled={processing}
                  onClick={() => setPresetId(preset.id)}
                  className={`min-h-[44px] text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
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
        const videoKbps = computeTargetVideoKbps(meta, activePreset);
        const estBytes = Math.round(((videoKbps + activePreset.audioKbps) * 1000 * Math.max(1, meta.duration)) / 8);
        const deltaPct = meta.file.size > 0 ? Math.round(((meta.file.size - estBytes) / meta.file.size) * 100) : 0;

        let outDims = meta.width > 0 ? `${Math.floor(meta.width / 2) * 2}×${Math.floor(meta.height / 2) * 2}` : 'Source';
        if (activePreset.maxShortSide && meta.width > 0 && meta.height > 0) {
          const short = Math.min(meta.width, meta.height);
          if (short > activePreset.maxShortSide) {
            const scale = activePreset.maxShortSide / short;
            const sw = Math.max(2, Math.round((meta.width * scale) / 2) * 2);
            const sh = Math.max(2, Math.round((meta.height * scale) / 2) * 2);
            outDims = `${sw}×${sh}`;
          }
        }

        return (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 font-mono text-xs text-muted-foreground tabular-nums">
              <span>
                Preset: <strong className="text-foreground">{activePreset.label}</strong>
              </span>
              <span>
                Bitrate: <strong className="text-foreground">{videoKbps} + {activePreset.audioKbps} kbps</strong>
              </span>
              <span>
                Est. size: <strong className="text-foreground">~{formatBytes(estBytes)} ({outputFormat.toUpperCase()})</strong>
              </span>
              <span>
                Savings: <strong className="text-foreground">{deltaPct > 0 ? `~${deltaPct}%` : 'Near floor'}</strong>
              </span>
              <span>
                Dims: <strong className="text-foreground">{outDims}</strong>
              </span>
            </div>
            {estBytes >= meta.file.size * 0.95 && (
              <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                <span>
                  This clip is already tightly compressed near the 120 kbps floor. Choose Web 480p for additional file size savings.
                </span>
              </p>
            )}
          </div>
        );
      }}
    />
  );
};

export default VideoCompressorTool;
