import { useState } from 'react';
import { Gauge } from 'lucide-react';
import { buildAtempoChain, formatTimeSeconds } from '@/lib/audioUtils';
import { getVideoCodecArgs } from '@/lib/videoUtils';
import SingleVideoWorkspace from './SingleVideoWorkspace';
import { EstimatePanel, WarningBanner } from './ToolWorkspaceShell';

const SPEED_PRESETS = [0.25, 0.5, 0.75, 1.25, 1.5, 2.0, 4.0];

type SpeedEncodeMode = 'smaller' | 'quality' | 'copy';

const ENCODE_MODES: { id: SpeedEncodeMode; label: string }[] = [
  { id: 'smaller', label: 'Smaller file (CRF 28)' },
  { id: 'quality', label: 'Higher quality (CRF 23)' },
  { id: 'copy', label: 'Fast MP4 copy (keeps size)' },
];

const VideoSpeedTool = () => {
  const [speed, setSpeed] = useState(1.5);
  const [muteAudio, setMuteAudio] = useState(false);
  const [encodeMode, setEncodeMode] = useState<SpeedEncodeMode>('smaller');

  return (
    <SingleVideoWorkspace
      actionLabel={`Export ${speed.toFixed(2)}× Video`}
      actionIcon={<Gauge className="w-4 h-4 mr-1.5" />}
      outputSuffix={`speed_${speed.toFixed(2)}x`}
      formats={encodeMode === 'copy' ? ['mp4'] : ['mp4', 'webm']}
      settingsKey={`${speed.toFixed(2)}:${muteAudio}:${encodeMode}`}
      validateBeforeProcess={(meta) => {
        if (encodeMode === 'copy' && /\.webm$/i.test(meta.file.name)) {
          return 'Fast MP4 copy requires an MP4/H.264 clip. Switch to Smaller file (CRF 28) for WebM sources.';
        }
        return null;
      }}
      onResetSettings={() => {
        setSpeed(1.5);
        setMuteAudio(false);
        setEncodeMode('smaller');
      }}
      buildFFmpegArgs={({ inputName, outputName, outputFormat }) => {
        const ptsFactor = (1 / speed).toFixed(4);

        if (encodeMode === 'copy' && outputFormat === 'mp4') {
          if (muteAudio) {
            return [
              '-itsscale',
              ptsFactor,
              '-i',
              inputName,
              '-map',
              '0:v:0',
              '-c:v',
              'copy',
              '-an',
              '-movflags',
              '+faststart',
              outputName,
            ];
          }
          return [
            '-itsscale',
            ptsFactor,
            '-i',
            inputName,
            '-i',
            inputName,
            '-map',
            '0:v:0',
            '-c:v',
            'copy',
            '-map',
            '1:a?',
            '-af',
            buildAtempoChain(speed),
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-shortest',
            '-movflags',
            '+faststart',
            outputName,
          ];
        }

        const crf = encodeMode === 'smaller' ? 28 : 23;
        const vf = `setpts=${ptsFactor}*PTS,scale=trunc(iw/2)*2:trunc(ih/2)*2`;
        const codecArgs = getVideoCodecArgs(outputFormat, crf, 'superfast');
        const audioArgs = muteAudio
          ? ['-an']
          : ['-map', '0:v:0', '-map', '0:a?', '-af', buildAtempoChain(speed)];

        return ['-i', inputName, '-vf', vf, ...codecArgs, ...audioArgs, outputName];
      }}
      renderControls={({ meta, videoRef, outputFormat, setOutputFormat, processing }) => {
        const estDuration = meta.duration > 0 ? meta.duration / speed : 0;

        const applySpeed = (next: number) => {
          setSpeed(next);
          if (videoRef.current) {
            videoRef.current.playbackRate = Math.max(0.25, Math.min(4, next));
          }
        };

        return (
          <div className="space-y-3">
            <div className="p-4 rounded-md bg-background border border-border space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <label htmlFor="video-speed-range" className="text-muted-foreground">
                  Playback speed (0.25× slow-mo to 4.0× timelapse)
                </label>
                <span className="font-bold text-foreground">
                  {speed.toFixed(2)}× · {formatTimeSeconds(meta.duration)} → {formatTimeSeconds(estDuration)}
                </span>
              </div>

              <input
                id="video-speed-range"
                type="range"
                min={0.25}
                max={4.0}
                step={0.05}
                value={speed}
                disabled={processing}
                onChange={(e) => applySpeed(parseFloat(e.target.value))}
                className="w-full accent-lime-600 cursor-pointer"
              />

              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                {SPEED_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={Math.abs(speed - preset) < 0.01}
                    disabled={processing}
                    onClick={() => applySpeed(preset)}
                    className={`min-h-[40px] px-2 text-xs font-mono rounded border transition-colors ${
                      Math.abs(speed - preset) < 0.01
                        ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {preset}×
                  </button>
                ))}
              </div>

              <div className="space-y-1.5 pt-1">
                <span className="text-xs font-mono text-muted-foreground block">
                  Audio handling
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 rounded-md border border-border bg-card p-1">
                  {[
                    { mute: false, label: 'Keep audio (pitch preserved)' },
                    { mute: true, label: 'Mute audio' },
                  ].map((opt) => (
                    <button
                      key={String(opt.mute)}
                      type="button"
                      aria-pressed={muteAudio === opt.mute}
                      disabled={processing}
                      onClick={() => setMuteAudio(opt.mute)}
                      className={`min-h-[40px] px-3 text-xs font-mono rounded-sm transition-colors ${
                        muteAudio === opt.mute
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-border/60">
                <span className="text-xs font-mono text-muted-foreground block">
                  Encoding &amp; size mode
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {ENCODE_MODES.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={encodeMode === opt.id}
                      disabled={processing}
                      onClick={() => {
                        setEncodeMode(opt.id);
                        if (opt.id === 'copy') setOutputFormat('mp4');
                      }}
                      className={`min-h-[40px] px-3 py-1.5 text-xs font-mono rounded border transition-colors ${
                        encodeMode === opt.id
                          ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                          : 'bg-card text-muted-foreground border-border hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] font-mono text-muted-foreground">
                  {encodeMode === 'smaller'
                    ? 'Smaller file (CRF 28 + superfast) re-encodes smoothly while keeping output compact across MP4 and WebM.'
                    : encodeMode === 'quality'
                      ? 'Higher quality (CRF 23 + superfast) produces sharper video detail, which can increase file size on compressed clips.'
                      : 'Fast MP4 copy rescales video timestamps without re-encoding, preserving original video quality and file size (works best with H.264 MP4 up to 2×).'}
                </p>
              </div>
            </div>

            <EstimatePanel
              items={[
                { label: 'Speed', value: `${speed.toFixed(2)}×` },
                { label: 'Duration', value: `${formatTimeSeconds(meta.duration)} → ${formatTimeSeconds(estDuration)}` },
                {
                  label: 'Encoding',
                  value: encodeMode === 'copy' ? 'Stream copy' : encodeMode === 'smaller' ? 'CRF 28' : 'CRF 23',
                },
                { label: 'Container', value: outputFormat.toUpperCase() },
              ]}
            />

            {encodeMode === 'copy' && speed > 2 && (
              <WarningBanner message="Fast MP4 copy above 2.0× keeps high source frame rates, which can stutter on some players. Switch to Smaller file (CRF 28) for smoother 4× timelapse playback." />
            )}

            {Math.abs(speed - 1) < 0.01 && !muteAudio && (
              <WarningBanner message="Speed is set to 1.00× — drag toward 0.25× for slow motion or 2.0×–4.0× for timelapse." />
            )}
          </div>
        );
      }}
    />
  );
};

export default VideoSpeedTool;
