import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Download, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
import {
  MAX_PREVIEW_SIDE,
  renderEnhancedImage,
  type EnhanceSettings,
} from '@/lib/imageEnhance';
import {
  downloadBlob,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { ImageCompareStage } from './ImageCompareStage';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

type EnhancePreset = 'original' | 'auto' | 'portrait' | 'sharp' | 'vivid' | 'lowlight' | 'custom';

const DEFAULT_SETTINGS: EnhanceSettings = {
  smoothness: 0,
  smoothSkinOnly: true,
  clarity: 14,
  sharpen: 28,
  autoContrast: 0,
  exposure: 0,
  vibrance: 0,
  denoise: 0,
  upscale: 1,
};

const PRESETS: {
  id: Exclude<EnhancePreset, 'custom'>;
  label: string;
  hint: string;
  values: Omit<EnhanceSettings, 'upscale' | 'smoothSkinOnly'>;
}[] = [
  {
    id: 'original',
    label: 'Original Color',
    hint: 'Natural crispness, true hues',
    values: { smoothness: 0, clarity: 14, sharpen: 28, autoContrast: 0, exposure: 0, vibrance: 0, denoise: 0 },
  },
  {
    id: 'portrait',
    label: 'Portrait Smooth',
    hint: 'Smooth skin, sharp eyes',
    values: { smoothness: 55, clarity: 8, sharpen: 22, autoContrast: 8, exposure: 2, vibrance: 5, denoise: 12 },
  },
  {
    id: 'auto',
    label: 'Auto Enhance',
    hint: 'Balanced tone & clarity',
    values: { smoothness: 0, clarity: 16, sharpen: 26, autoContrast: 22, exposure: 3, vibrance: 10, denoise: 0 },
  },
  {
    id: 'sharp',
    label: 'Crisp & Sharp',
    hint: 'Stronger edge detail',
    values: { smoothness: 0, clarity: 24, sharpen: 48, autoContrast: 0, exposure: 0, vibrance: 0, denoise: 0 },
  },
  {
    id: 'vivid',
    label: 'Bright & Vivid',
    hint: 'Lift light & color',
    values: { smoothness: 0, clarity: 14, sharpen: 24, autoContrast: 28, exposure: 9, vibrance: 30, denoise: 0 },
  },
  {
    id: 'lowlight',
    label: 'Low-Light Clean',
    hint: 'Reduce grain & lift',
    values: { smoothness: 18, clarity: 10, sharpen: 20, autoContrast: 35, exposure: 12, vibrance: 8, denoise: 55 },
  },
];

const ImageEnhancerTool = () => {
  const {
    sourceFile,
    previewUrl,
    dims,
    error,
    setError,
    isProcessing,
    resultBlob,
    resultUrl,
    resultSnapshot,
    isResultStale,
    syncSettingsKey,
    selectFile,
    exportImage,
    reset,
  } = useImageWorkspace();

  const [preset, setPreset] = useState<EnhancePreset>('original');
  const [settings, setSettings] = useState<EnhanceSettings>(DEFAULT_SETTINGS);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [quality, setQuality] = useState(0.92);
  const [comparePct, setComparePct] = useState(50);
  const [controlsOpen, setControlsOpen] = useState(true);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${settings.smoothness}:${settings.smoothSkinOnly}:${settings.clarity}:${settings.sharpen}:${settings.autoContrast}:${settings.exposure}:${settings.vibrance}:${settings.denoise}:${outputMime}:${outputMime === 'image/png' ? 'lossless' : quality.toFixed(2)}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !previewUrl) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        const scale = Math.min(1, MAX_PREVIEW_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        const pw = Math.max(1, Math.round(img.naturalWidth * scale));
        const ph = Math.max(1, Math.round(img.naturalHeight * scale));
        const enhanced = renderEnhancedImage(img, settings, pw, ph, outputMime === 'image/jpeg');
        canvas.width = pw;
        canvas.height = ph;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(enhanced, 0, 0);
      };
      img.src = previewUrl;
    }, 35);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [previewUrl, settings, outputMime]);

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded }) => {
      setOutputMime(loaded.type === 'image/jpeg' ? 'image/jpeg' : loaded.type === 'image/webp' ? 'image/webp' : 'image/png');
      setComparePct(50);
    });

  const handlePreset = (next: Exclude<EnhancePreset, 'custom'>) => {
    const found = PRESETS.find((p) => p.id === next);
    if (!found) return;
    setPreset(next);
    setSettings((prev) => ({ ...prev, ...found.values, upscale: 1 }));
  };

  const updateSlider = <K extends keyof Omit<EnhanceSettings, 'upscale' | 'smoothSkinOnly'>>(
    key: K,
    value: number
  ) => {
    setPreset('custom');
    setSettings((prev) => ({ ...prev, [key]: value, upscale: 1 }));
  };

  const handleResetSettings = () => {
    setPreset('original');
    setSettings(DEFAULT_SETTINGS);
    setQuality(0.92);
    setComparePct(50);
  };

  const handleReset = () => reset(handleResetSettings);

  const handleEnhance = () =>
    exportImage(
      outputMime,
      quality,
      (img) => renderEnhancedImage(img, settings, img.naturalWidth, img.naturalHeight, outputMime === 'image/jpeg'),
      'Enhancement failed.',
      settingsKey
    );

  const activePresetLabel =
    preset === 'custom' ? 'Custom' : (PRESETS.find((p) => p.id === preset)?.label ?? 'Original Color');
  const outputLabel = outputMime === 'image/png' ? 'PNG' : outputMime === 'image/webp' ? 'WEBP' : 'JPG';

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
          title="Drop a photo to smooth skin, boost clarity, or balance tone"
          formatsLabel="PNG, JPG, WebP, GIF, BMP"
          maxSizeLabel="Recommended max: 50 MB"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && previewUrl && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}`}
            onReset={handleReset}
            onResetSettings={handleResetSettings}
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
            onFileSelected={handleFileSelected}
          />

          <ImageCompareStage
            beforeUrl={previewUrl}
            canvasRef={previewCanvasRef}
            beforeLabel="Original"
            afterLabel="Enhanced"
            caption="Drag divider to compare Original vs Enhanced (use 2× Inspect for fine detail)"
            comparePct={comparePct}
            onComparePctChange={setComparePct}
          />

          {/* Presets & Sliders Accordion */}
          <div className="rounded-md border border-border bg-background/60 overflow-hidden">
            <button
              type="button"
              aria-expanded={controlsOpen}
              onClick={() => setControlsOpen((o) => !o)}
              className="w-full min-h-[42px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-secondary/40 transition-colors cursor-pointer"
            >
              <span className="flex flex-wrap items-center gap-2 text-xs font-mono min-w-0">
                <span className="text-muted-foreground">Preset</span>
                <span className="px-2 py-0.5 rounded bg-accent text-accent-foreground border border-foreground/15 font-semibold shrink-0">
                  {activePresetLabel}
                </span>
                <span className="text-[11px] text-muted-foreground truncate">
                  Skin {settings.smoothness}% · Clarity {settings.clarity}% · Sharpen {settings.sharpen}%
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${
                  controlsOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {controlsOpen && (
              <div className="p-3 space-y-3 border-t border-border">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                  {PRESETS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={preset === item.id}
                      onClick={() => handlePreset(item.id)}
                      className={`min-h-[48px] px-3 py-2 text-left rounded-md border transition-colors ${
                        preset === item.id
                          ? 'bg-primary text-primary-foreground border-foreground/20'
                          : 'bg-background text-foreground border-border hover:border-foreground/40'
                      }`}
                    >
                      <div className="text-xs font-mono font-semibold">{item.label}</div>
                      <div
                        className={`text-[11px] ${
                          preset === item.id ? 'text-primary-foreground/80' : 'text-muted-foreground'
                        }`}
                      >
                        {item.hint}
                      </div>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div className="p-3 rounded-md bg-background border border-border space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className="text-muted-foreground inline-flex items-center gap-1">
                        <span>Skin Smoothness</span>
                        <HelpTooltip
                          label="Skin vs Full smoothing"
                          text="Skin mode softens spots on skin tones while keeping hair, eyes, and clothes sharp. Switch to Full to smooth the entire photo."
                        />
                      </span>
                      <div className="flex items-center gap-1.5">
                        <div className="inline-flex rounded border border-border bg-card p-0.5">
                          {[
                            { id: true, label: 'Skin' },
                            { id: false, label: 'Full' },
                          ].map((opt) => (
                            <button
                              key={String(opt.id)}
                              type="button"
                              aria-pressed={settings.smoothSkinOnly === opt.id}
                              onClick={() => setSettings((prev) => ({ ...prev, smoothSkinOnly: opt.id }))}
                              className={`px-1.5 py-0.5 text-[10px] font-mono rounded-sm transition-colors ${
                                settings.smoothSkinOnly === opt.id
                                  ? 'bg-accent text-accent-foreground font-semibold'
                                  : 'text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        <span className="font-semibold text-foreground">{settings.smoothness}%</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={settings.smoothness}
                      aria-label="Skin Smoothness"
                      onChange={(e) => updateSlider('smoothness', parseInt(e.target.value, 10))}
                      className="w-full accent-lime-600 cursor-pointer"
                    />
                  </div>

                  {[
                    { key: 'clarity' as const, label: 'HD Clarity', min: 0, max: 100, unit: '%', val: settings.clarity },
                    { key: 'sharpen' as const, label: 'Sharpen', min: 0, max: 100, unit: '%', val: settings.sharpen },
                    { key: 'autoContrast' as const, label: 'Auto Contrast', min: 0, max: 100, unit: '%', val: settings.autoContrast },
                    { key: 'exposure' as const, label: 'Exposure', min: -30, max: 30, unit: '%', val: settings.exposure },
                    { key: 'vibrance' as const, label: 'Vibrance', min: -40, max: 60, unit: '%', val: settings.vibrance },
                    { key: 'denoise' as const, label: 'Noise Reduction', min: 0, max: 100, unit: '%', val: settings.denoise },
                  ].map((item) => (
                    <div key={item.key} className="p-3 rounded-md bg-background border border-border space-y-1.5">
                      <div className="flex justify-between text-xs font-mono">
                        <span className="text-muted-foreground">{item.label}</span>
                        <span className="font-semibold text-foreground">
                          {item.val > 0 && (item.key === 'exposure' || item.key === 'vibrance') ? '+' : ''}
                          {item.val}
                          {item.unit}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={item.min}
                        max={item.max}
                        value={item.val}
                        aria-label={item.label}
                        onChange={(e) => updateSlider(item.key, parseInt(e.target.value, 10))}
                        className="w-full accent-lime-600 cursor-pointer"
                      />
                    </div>
                  ))}
                </div>

                <EstimatePanel
                  items={[
                    { label: 'Format', value: outputLabel },
                    { label: 'Dimensions', value: dims.w > 0 ? `${dims.w}×${dims.h}` : '-' },
                    { label: 'Clarity / Sharp', value: `${settings.clarity}% / ${settings.sharpen}%` },
                    {
                      label: 'Skin Smooth',
                      value: `${settings.smoothness}% (${settings.smoothSkinOnly ? 'Skin only' : 'Full'})`,
                    },
                  ]}
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] font-mono text-muted-foreground">
            <Link
              to="/tools/image-upscaler"
              className="inline-flex items-center gap-1 text-foreground font-semibold hover:underline"
            >
              <span>Need 1.5×–4× resolution upscale? Image Upscaler</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2 border-t border-border">
            <div className="flex flex-wrap items-end gap-4">
              <div className="space-y-1.5">
                <span className="text-xs font-mono text-muted-foreground block">Output format</span>
                <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
                  {([
                    { id: 'image/png', label: 'PNG' },
                    { id: 'image/jpeg', label: 'JPG' },
                    { id: 'image/webp', label: 'WEBP' },
                  ] as const).map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      aria-pressed={outputMime === fmt.id}
                      onClick={() => setOutputMime(fmt.id)}
                      className={`min-h-[40px] px-3 text-xs font-mono rounded-sm transition-colors ${
                        outputMime === fmt.id
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>

              {outputMime !== 'image/png' && (
                <div className="space-y-1 min-w-[140px]">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Quality</span>
                    <span className="font-semibold text-foreground">{Math.round(quality * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1}
                    step={0.02}
                    value={quality}
                    aria-label="Export quality"
                    onChange={(e) => setQuality(parseFloat(e.target.value))}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              )}
            </div>

            <Button
              type="button"
              disabled={isProcessing}
              onClick={handleEnhance}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Sparkles className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Enhancing...' : 'Enhance & Export'}
            </Button>
          </div>
        </div>
      )}

      {isResultStale && <StaleResultNotice />}

      {resultBlob && resultUrl && resultSnapshot && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`${resultSnapshot.ext.toUpperCase()} · ${resultSnapshot.width}×${resultSnapshot.height}`}
            sizeBytes={resultSnapshot.size}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Enhanced output preview" className="max-h-[320px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_enhanced.${resultSnapshot.ext}`)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download {resultSnapshot.ext.toUpperCase()}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImageEnhancerTool;
