import { useState } from 'react';
import { Crop, Play } from 'lucide-react';
import { getVideoCodecArgs, makeEven } from '@/lib/videoUtils';
import SingleVideoWorkspace, { type LoadedVideoMeta } from './SingleVideoWorkspace';
import CropCanvasOverlay from './CropCanvas';
import { EstimatePanel } from './ToolWorkspaceShell';
import { formatTimeSeconds } from '@/lib/audioUtils';

const ASPECT_PRESETS: { label: string; ratio: number | null }[] = [
  { label: 'Free', ratio: null },
  { label: '16:9', ratio: 16 / 9 },
  { label: '9:16 Vertical', ratio: 9 / 16 },
  { label: '1:1 Square', ratio: 1 },
  { label: '4:5 Portrait', ratio: 4 / 5 },
];

const VideoCropperTool = () => {
  const [srcWidth, setSrcWidth] = useState(640);
  const [srcHeight, setSrcHeight] = useState(360);
  const [cropX, setCropX] = useState(0);
  const [cropY, setCropY] = useState(0);
  const [cropW, setCropW] = useState(640);
  const [cropH, setCropH] = useState(360);
  const [activePreset, setActivePreset] = useState<string>('Free');
  const [smallerFile, setSmallerFile] = useState(true);

  const handleLoaded = (meta: LoadedVideoMeta) => {
    const w = makeEven(meta.width);
    const h = makeEven(meta.height);
    setSrcWidth(w);
    setSrcHeight(h);
    setCropX(0);
    setCropY(0);
    setCropW(w);
    setCropH(h);
    setActivePreset('Free');
  };

  const applyAspectPreset = (label: string, ratio: number | null) => {
    setActivePreset(label);
    if (!ratio) {
      setCropX(0);
      setCropY(0);
      setCropW(srcWidth);
      setCropH(srcHeight);
      return;
    }

    let nextW = srcWidth;
    let nextH = makeEven(nextW / ratio);
    if (nextH > srcHeight) {
      nextH = srcHeight;
      nextW = makeEven(nextH * ratio);
    }
    setCropW(Math.min(srcWidth, nextW));
    setCropH(Math.min(srcHeight, nextH));
    setCropX(makeEven((srcWidth - Math.min(srcWidth, nextW)) / 2));
    setCropY(makeEven((srcHeight - Math.min(srcHeight, nextH)) / 2));
  };

  const safeW = makeEven(Math.min(cropW, srcWidth - cropX));
  const safeH = makeEven(Math.min(cropH, srcHeight - cropY));
  const safeX = Math.max(0, Math.min(cropX, srcWidth - safeW));
  const safeY = Math.max(0, Math.min(cropY, srcHeight - safeH));

  return (
    <SingleVideoWorkspace
      actionLabel={`Crop (${safeW}×${safeH})`}
      actionIcon={<Crop className="w-4 h-4 mr-1.5" />}
      outputSuffix={`crop_${safeW}x${safeH}`}
      formats={['mp4', 'webm']}
      settingsKey={`${safeX}:${safeY}:${safeW}:${safeH}:${smallerFile}`}
      onVideoLoaded={handleLoaded}
      onResetSettings={(meta) => {
        handleLoaded(meta);
        setSmallerFile(true);
      }}
      buildFFmpegArgs={({ inputName, outputName, outputFormat }) => [
        '-i',
        inputName,
        '-vf',
        `crop=${safeW}:${safeH}:${safeX}:${safeY}`,
        ...getVideoCodecArgs(outputFormat, smallerFile ? 28 : 23, 'superfast'),
        outputName,
      ]}
      renderPreviewOverlay={() => (
        <CropCanvasOverlay
          mediaWidth={srcWidth}
          mediaHeight={srcHeight}
          crop={{ x: safeX, y: safeY, w: safeW, h: safeH }}
          minSize={32}
          evenPixels
          onChange={(next) => {
            setActivePreset('Free');
            setCropX(next.x);
            setCropY(next.y);
            setCropW(next.w);
            setCropH(next.h);
          }}
        />
      )}
      renderControls={({ meta, videoRef, processing }) => (
        <div className="p-4 rounded-md bg-background border border-border space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono text-muted-foreground">Aspect:</span>
              {ASPECT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={processing}
                  onClick={() => applyAspectPreset(preset.label, preset.ratio)}
                  className={`px-2.5 py-1 text-xs font-mono rounded border transition-colors ${
                    activePreset === preset.label
                      ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                      : 'bg-card text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                const el = videoRef.current;
                if (!el) return;
                if (el.paused) el.play().catch(() => {});
                else el.pause();
              }}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 text-xs font-mono rounded border border-border bg-card hover:border-foreground/40 transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              Play / Pause preview
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
            <label className="space-y-1">
              <span className="flex justify-between text-muted-foreground">
                <span>Crop Width</span>
                <strong className="text-foreground">{safeW} px</strong>
              </span>
              <input
                type="range"
                min={32}
                max={srcWidth}
                step={2}
                value={cropW}
                disabled={processing}
                onChange={(e) => {
                  const nextW = makeEven(parseInt(e.target.value, 10));
                  setActivePreset('Free');
                  setCropW(nextW);
                  if (cropX + nextW > srcWidth) setCropX(Math.max(0, srcWidth - nextW));
                }}
                className="w-full accent-lime-600"
              />
            </label>

            <label className="space-y-1">
              <span className="flex justify-between text-muted-foreground">
                <span>Crop Height</span>
                <strong className="text-foreground">{safeH} px</strong>
              </span>
              <input
                type="range"
                min={32}
                max={srcHeight}
                step={2}
                value={cropH}
                disabled={processing}
                onChange={(e) => {
                  const nextH = makeEven(parseInt(e.target.value, 10));
                  setActivePreset('Free');
                  setCropH(nextH);
                  if (cropY + nextH > srcHeight) setCropY(Math.max(0, srcHeight - nextH));
                }}
                className="w-full accent-lime-600"
              />
            </label>

            <label className="space-y-1">
              <span className="flex justify-between text-muted-foreground">
                <span>X Offset</span>
                <strong className="text-foreground">{safeX} px</strong>
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, srcWidth - safeW)}
                step={2}
                value={safeX}
                disabled={processing}
                onChange={(e) => setCropX(parseInt(e.target.value, 10))}
                className="w-full accent-lime-600"
              />
            </label>

            <label className="space-y-1">
              <span className="flex justify-between text-muted-foreground">
                <span>Y Offset</span>
                <strong className="text-foreground">{safeY} px</strong>
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, srcHeight - safeH)}
                step={2}
                value={safeY}
                disabled={processing}
                onChange={(e) => setCropY(parseInt(e.target.value, 10))}
                className="w-full accent-lime-600"
              />
            </label>
          </div>

          <div className="space-y-2 pt-2 border-t border-border/60">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                { id: true, label: 'Smaller file (CRF 28)' },
                { id: false, label: 'Higher quality (CRF 23)' },
              ].map((opt) => (
                <button
                  key={String(opt.id)}
                  type="button"
                  aria-pressed={smallerFile === opt.id}
                  disabled={processing}
                  onClick={() => setSmallerFile(opt.id)}
                  className={`min-h-[40px] px-3 py-1.5 text-xs font-mono rounded border transition-colors ${
                    smallerFile === opt.id
                      ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                      : 'bg-card text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] font-mono text-muted-foreground">
              Cropping pixels always requires re-encoding (FFmpeg cannot combine crop with stream copy / Fast keyframe copy). Smaller file (CRF 28 + superfast) keeps MP4 size down; Higher quality (CRF 23) produces sharper output at a larger size.
            </p>

            <EstimatePanel
              items={[
                { label: 'Crop dimensions', value: `${safeW}×${safeH}` },
                { label: 'Source', value: `${srcWidth}×${srcHeight}` },
                { label: 'Duration', value: meta.duration > 0 ? formatTimeSeconds(meta.duration) : '—' },
                { label: 'Encoding', value: smallerFile ? 'CRF 28 (compact)' : 'CRF 23 (high)' },
              ]}
            />
          </div>
        </div>
      )}
    />
  );
};

export default VideoCropperTool;
