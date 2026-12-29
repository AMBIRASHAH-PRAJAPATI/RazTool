import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eraser,
  ImagePlus,
  Loader2,
  Pipette,
  RotateCcw,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import {
  createOutputCanvas,
  downloadBlob,
  loadImageElement,
  stripExtension,
  validateImageFile,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import {
  buildColorKeyAlphaMask,
  computeTransparentRatio,
  parseHexRgb,
  refineProbabilityMask,
  sampleCornerBackdropColor,
  samplePixelHexAtRatio,
  type RgbColor,
} from '@/lib/backgroundMatte';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { ImageCompareStage } from './ImageCompareStage';
import {
  ImageFileHeader,
  MediaDropzone,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

type RemovalMode = 'ai-portrait' | 'color-key';
type BackdropMode = 'transparent' | 'solid' | 'blur' | 'image';

interface BgSettingsSnapshot {
  removalMode: RemovalMode;
  aiThreshold: number;
  aiSoftness: number;
  keyHex: string;
  keyTolerance: number;
  keyFeather: number;
  edgeConnectedOnly: boolean;
  backdropMode: BackdropMode;
  backdropHex: string;
  backdropBlur: number;
  outputMime: ImageOutputMime;
}

function snapshotsEqual(a: BgSettingsSnapshot, b: BgSettingsSnapshot): boolean {
  return (
    a.removalMode === b.removalMode &&
    a.aiThreshold === b.aiThreshold &&
    a.aiSoftness === b.aiSoftness &&
    a.keyHex === b.keyHex &&
    a.keyTolerance === b.keyTolerance &&
    a.keyFeather === b.keyFeather &&
    a.edgeConnectedOnly === b.edgeConnectedOnly &&
    a.backdropMode === b.backdropMode &&
    a.backdropHex === b.backdropHex &&
    a.backdropBlur === b.backdropBlur &&
    a.outputMime === b.outputMime
  );
}

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const SELFIE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

const BACKDROP_SWATCHES = [
  { label: 'White', hex: '#ffffff' },
  { label: 'Passport Blue', hex: '#2563eb' },
  { label: 'Soft Sky', hex: '#dbeafe' },
  { label: 'Studio Gray', hex: '#e5e7eb' },
  { label: 'Warm Cream', hex: '#f5f0e6' },
  { label: 'Matte Black', hex: '#141413' },
];

// Lazy singleton so switching images reuses the initialized WASM segmenter.
let segmenterPromise: Promise<{
  segment: (img: HTMLImageElement) => {
    probs: Float32Array;
    width: number;
    height: number;
  };
}> | null = null;

async function getPortraitSegmenter() {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const { FilesetResolver, ImageSegmenter } = await import(
        '@mediapipe/tasks-vision'
      );
      let vision;
      try {
        vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      } catch {
        vision = await FilesetResolver.forVisionTasks();
      }

      let segmenter: Awaited<ReturnType<typeof ImageSegmenter.createFromOptions>>;
      try {
        segmenter = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: { modelAssetPath: SELFIE_MODEL_URL, delegate: 'GPU' },
          runningMode: 'IMAGE',
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        });
      } catch {
        segmenter = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: { modelAssetPath: SELFIE_MODEL_URL, delegate: 'CPU' },
          runningMode: 'IMAGE',
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        });
      }

      return {
        segment: (img: HTMLImageElement) => {
          const result = segmenter.segment(img);
          try {
            const masks = result.confidenceMasks;
            if (!masks || masks.length === 0) {
              throw new Error('Model returned no segmentation mask.');
            }
            const mask = masks[masks.length >= 2 ? 1 : 0];
            const copy = new Float32Array(mask.getAsFloat32Array());
            return {
              probs: copy,
              width: mask.width,
              height: mask.height,
            };
          } finally {
            result.close();
          }
        },
      };
    })().catch((err) => {
      segmenterPromise = null;
      throw err;
    });
  }
  return segmenterPromise;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number
) {
  const scale = Math.max(w / Math.max(1, img.naturalWidth), h / Math.max(1, img.naturalHeight));
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

function paintSubjectCutout(
  srcCanvas: HTMLCanvasElement,
  alphaMask: Uint8Array,
  w: number,
  h: number,
  backdropMode: BackdropMode,
  bgHex: string,
  blurPx: number,
  bgImage: HTMLImageElement | null
): HTMLCanvasElement {
  const { canvas: fgCanvas, ctx: fgCtx } = createOutputCanvas(w, h, false);
  fgCtx.drawImage(srcCanvas, 0, 0, w, h);
  const fgData = fgCtx.getImageData(0, 0, w, h);
  const d = fgData.data;
  const len = w * h;
  for (let i = 0; i < len; i++) {
    d[i * 4 + 3] = Math.min(d[i * 4 + 3], alphaMask[i]);
  }
  fgCtx.putImageData(fgData, 0, 0);

  if (backdropMode === 'transparent') {
    return fgCanvas;
  }

  const { canvas: outCanvas, ctx: outCtx } = createOutputCanvas(w, h, false);
  if (backdropMode === 'solid') {
    outCtx.fillStyle = bgHex;
    outCtx.fillRect(0, 0, w, h);
  } else if (backdropMode === 'blur') {
    outCtx.save();
    outCtx.filter = `blur(${Math.max(2, blurPx)}px)`;
    outCtx.drawImage(srcCanvas, -blurPx, -blurPx, w + blurPx * 2, h + blurPx * 2);
    outCtx.restore();
  } else if (backdropMode === 'image' && bgImage) {
    drawCoverImage(outCtx, bgImage, w, h);
  } else {
    outCtx.fillStyle = '#ffffff';
    outCtx.fillRect(0, 0, w, h);
  }
  outCtx.drawImage(fgCanvas, 0, 0, w, h);
  return outCanvas;
}

const ImageBackgroundTool = () => {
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

  const [removalMode, setRemovalMode] = useState<RemovalMode>('ai-portrait');
  const [aiThreshold, setAiThreshold] = useState(50);
  const [aiSoftness, setAiSoftness] = useState(14);
  const [aiLoading, setAiLoading] = useState(false);

  const [keyHex, setKeyHex] = useState('#ffffff');
  const [keyTolerance, setKeyTolerance] = useState(22);
  const [keyFeather, setKeyFeather] = useState(14);
  const [edgeConnectedOnly, setEdgeConnectedOnly] = useState(true);

  const [backdropMode, setBackdropMode] = useState<BackdropMode>('transparent');
  const [backdropHex, setBackdropHex] = useState('#2563eb');
  const [backdropBlur, setBackdropBlur] = useState(16);
  const [bgPhotoUrl, setBgPhotoUrl] = useState('');
  const [bgPhotoName, setBgPhotoName] = useState('');

  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [comparePct, setComparePct] = useState(55);
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [transparentPct, setTransparentPct] = useState(0);
  const [undoStack, setUndoStack] = useState<BgSettingsSnapshot[]>([]);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewSourceRef = useRef<{
    fileKey: string;
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
  } | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const bgInputRef = useRef<HTMLInputElement | null>(null);
  const aiMaskRef = useRef<{ fileKey: string; probs: Float32Array; width: number; height: number } | null>(null);
  const gestureSnapshotRef = useRef<BgSettingsSnapshot | null>(null);
  const gestureCommittedRef = useRef(false);

  const snapshotNow = (): BgSettingsSnapshot => ({
    removalMode,
    aiThreshold,
    aiSoftness,
    keyHex,
    keyTolerance,
    keyFeather,
    edgeConnectedOnly,
    backdropMode,
    backdropHex,
    backdropBlur,
    outputMime,
  });

  const pushUndo = (snap: BgSettingsSnapshot) => {
    setUndoStack((prev) => {
      if (prev.length > 0 && snapshotsEqual(prev[prev.length - 1], snap)) {
        return prev;
      }
      return [...prev.slice(-29), snap];
    });
  };

  const applySnapshot = (snap: BgSettingsSnapshot) => {
    setRemovalMode(snap.removalMode);
    setAiThreshold(snap.aiThreshold);
    setAiSoftness(snap.aiSoftness);
    setKeyHex(snap.keyHex);
    setKeyTolerance(snap.keyTolerance);
    setKeyFeather(snap.keyFeather);
    setEdgeConnectedOnly(snap.edgeConnectedOnly);
    setBackdropMode(snap.backdropMode);
    setBackdropHex(snap.backdropHex);
    setBackdropBlur(snap.backdropBlur);
    setOutputMime(snap.outputMime);
  };

  const handleUndo = () => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      applySnapshot(last);
      return prev.slice(0, -1);
    });
  };

  const beginGestureCapture = () => {
    gestureSnapshotRef.current = snapshotNow();
    gestureCommittedRef.current = false;
  };

  const commitGestureOnce = () => {
    if (gestureSnapshotRef.current && !gestureCommittedRef.current) {
      pushUndo(gestureSnapshotRef.current);
      gestureCommittedRef.current = true;
    }
  };

  const endGestureCapture = () => {
    gestureSnapshotRef.current = null;
    gestureCommittedRef.current = false;
  };

  const fileKey = sourceFile ? `${sourceFile.name}:${sourceFile.size}:${sourceFile.lastModified}` : '';
  const effectiveMime: ImageOutputMime =
    backdropMode === 'transparent' && outputMime === 'image/jpeg' ? 'image/png' : outputMime;

  const settingsKey = sourceFile
    ? `${fileKey}:${removalMode}:${aiThreshold}:${aiSoftness}:${keyHex}:${keyTolerance}:${keyFeather}:${edgeConnectedOnly}:${backdropMode}:${backdropHex}:${backdropBlur}:${bgPhotoName}:${effectiveMime}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  useEffect(() => {
    if (!eyedropperActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEyedropperActive(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [eyedropperActive]);

  useEffect(() => {
    return () => {
      if (bgPhotoUrl) URL.revokeObjectURL(bgPhotoUrl);
    };
  }, [bgPhotoUrl]);

  const computeMaskForCanvas = async (
    img: HTMLImageElement,
    canvas: HTMLCanvasElement
  ): Promise<Uint8Array> => {
    const w = canvas.width;
    const h = canvas.height;
    if (removalMode === 'ai-portrait') {
      let cached = aiMaskRef.current;
      if (!cached || cached.fileKey !== fileKey) {
        setAiLoading(true);
        try {
          const segmenter = await getPortraitSegmenter();
          const seg = segmenter.segment(img);
          cached = { fileKey, ...seg };
          aiMaskRef.current = cached;
        } finally {
          setAiLoading(false);
        }
      }

      // If preview resolution differs from segmentation mask, scale mask cleanly via offscreen canvas
      const probs = cached.probs;
      const mw = cached.width;
      const mh = cached.height;
      const maskAlpha = refineProbabilityMask(probs, aiThreshold / 100, aiSoftness / 100);
      if (mw === w && mh === h) {
        return maskAlpha;
      }
      const { canvas: mCan, ctx: mCtx } = createOutputCanvas(mw, mh, false);
      const mImg = mCtx.createImageData(mw, mh);
      for (let i = 0; i < mw * mh; i++) {
        mImg.data[i * 4 + 3] = maskAlpha[i];
      }
      mCtx.putImageData(mImg, 0, 0);
      const { ctx: sCtx } = createOutputCanvas(w, h, false);
      sCtx.drawImage(mCan, 0, 0, w, h);
      const scaledData = sCtx.getImageData(0, 0, w, h).data;
      const out = new Uint8Array(w * h);
      for (let i = 0; i < out.length; i++) out[i] = scaledData[i * 4 + 3];
      return out;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return new Uint8Array(w * h).fill(255);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const keyRgb: RgbColor = parseHexRgb(keyHex);
    return buildColorKeyAlphaMask(rgba, w, h, keyRgb, keyTolerance, keyFeather, edgeConnectedOnly);
  };

  // Update live preview canvas whenever mode, mask controls, or backdrop settings change
  useEffect(() => {
    const outCanvas = previewCanvasRef.current;
    if (!outCanvas || !previewUrl || !sourceFile) return;
    let cancelled = false;

    loadImageElement(sourceFile)
      .then(async ({ img, url }) => {
        URL.revokeObjectURL(url);
        if (cancelled) return;
        const maxEdge = 640;
        const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
        const pw = Math.max(1, Math.round(img.naturalWidth * scale));
        const ph = Math.max(1, Math.round(img.naturalHeight * scale));

        const { canvas: srcCan, ctx: srcCtx } = createOutputCanvas(pw, ph, false);
        srcCtx.drawImage(img, 0, 0, pw, ph);
        previewSourceRef.current = {
          fileKey,
          rgba: srcCtx.getImageData(0, 0, pw, ph).data,
          width: pw,
          height: ph,
        };

        const alphaMask = await computeMaskForCanvas(img, srcCan);
        if (cancelled) return;
        setTransparentPct(computeTransparentRatio(alphaMask) * 100);

        const composited = paintSubjectCutout(
          srcCan,
          alphaMask,
          pw,
          ph,
          backdropMode,
          backdropHex,
          backdropBlur,
          bgImgRef.current
        );

        outCanvas.width = pw;
        outCanvas.height = ph;
        const outCtx = outCanvas.getContext('2d');
        if (!outCtx) return;
        outCtx.clearRect(0, 0, pw, ph);
        if (backdropMode === 'transparent') {
          // Subtle checkerboard backdrop inside transparent preview only (not baked into export)
          const cell = 12;
          for (let y = 0; y < ph; y += cell) {
            for (let x = 0; x < pw; x += cell) {
              outCtx.fillStyle = ((x / cell + y / cell) & 1) === 0 ? '#e5e7eb' : '#ffffff';
              outCtx.fillRect(x, y, cell, cell);
            }
          }
        }
        outCtx.drawImage(composited, 0, 0, pw, ph);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not initialize AI segmentation. Switch to Backdrop Color Key for offline solid backgrounds.'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    previewUrl,
    sourceFile,
    removalMode,
    aiThreshold,
    aiSoftness,
    keyHex,
    keyTolerance,
    keyFeather,
    edgeConnectedOnly,
    backdropMode,
    backdropHex,
    backdropBlur,
    bgPhotoUrl,
  ]);

  const handleFileSelected = (file: File) =>
    selectFile(file, async ({ width, height }) => {
      aiMaskRef.current = null;
      previewSourceRef.current = null;
      setUndoStack([]);
      setEyedropperActive(false);
      setTransparentPct(0);
      // Auto-detect corner backdrop hex so Color Key mode starts ready to go
      try {
        const { img, url } = await loadImageElement(file);
        URL.revokeObjectURL(url);
        const maxEdge = 160;
        const scale = Math.min(1, maxEdge / Math.max(width, height));
        const { canvas, ctx } = createOutputCanvas(
          Math.max(1, Math.round(width * scale)),
          Math.max(1, Math.round(height * scale)),
          false
        );
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const rgb = sampleCornerBackdropColor(
          ctx.getImageData(0, 0, canvas.width, canvas.height).data,
          canvas.width,
          canvas.height
        );
        const toHex = (n: number) => n.toString(16).padStart(2, '0');
        setKeyHex(`#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`);
      } catch {
        // Keep existing fallback color if corner sampling fails.
      }
    });

  const handleBgImageSelected = async (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      setError(`Background image: ${err}`);
      return;
    }
    try {
      const { img, url } = await loadImageElement(file);
      if (bgPhotoUrl) URL.revokeObjectURL(bgPhotoUrl);
      pushUndo(snapshotNow());
      bgImgRef.current = img;
      setBgPhotoUrl(url);
      setBgPhotoName(file.name);
      setBackdropMode('image');
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load background photo.');
    }
  };

  const handleEyedropperPick = (xRatio: number, yRatio: number) => {
    const src = previewSourceRef.current;
    if (!src || src.fileKey !== fileKey) return;
    const picked = samplePixelHexAtRatio(src.rgba, src.width, src.height, xRatio, yRatio);
    if (!picked) {
      setError('Selected pixel is already transparent. Click on a solid background area.');
      return;
    }
    pushUndo(snapshotNow());
    setRemovalMode('color-key');
    setKeyHex(picked);
    setEyedropperActive(false);
    setError('');
  };

  const handleExport = () =>
    exportImage(
      effectiveMime,
      0.92,
      async (img, { createCanvas }) => {
        const { canvas: srcCan, ctx: srcCtx } = createCanvas(img.naturalWidth, img.naturalHeight);
        srcCtx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight);
        const alphaMask = await computeMaskForCanvas(img, srcCan);
        return paintSubjectCutout(
          srcCan,
          alphaMask,
          img.naturalWidth,
          img.naturalHeight,
          backdropMode,
          backdropHex,
          backdropBlur,
          bgImgRef.current
        );
      },
      'Background export failed.',
      settingsKey
    );

  const handleReset = () =>
    reset(() => {
      aiMaskRef.current = null;
      previewSourceRef.current = null;
      if (bgPhotoUrl) URL.revokeObjectURL(bgPhotoUrl);
      bgImgRef.current = null;
      setBgPhotoUrl('');
      setBgPhotoName('');
      setUndoStack([]);
      setEyedropperActive(false);
      setTransparentPct(0);
    });

  const handleResetSettings = () => {
    const defaults: BgSettingsSnapshot = {
      removalMode: 'ai-portrait',
      aiThreshold: 50,
      aiSoftness: 14,
      keyHex,
      keyTolerance: 22,
      keyFeather: 14,
      edgeConnectedOnly: true,
      backdropMode: 'transparent',
      backdropHex: '#2563eb',
      backdropBlur: 16,
      outputMime: 'image/png',
    };
    const current = snapshotNow();
    if (!snapshotsEqual(current, defaults)) {
      pushUndo(current);
      applySnapshot(defaults);
    }
    setEyedropperActive(false);
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.bmp"
          title="Drop a portrait, passport photo, or product image"
          formatsLabel="PNG, JPG, WebP, BMP"
          maxSizeLabel="Recommended max: 50 MB · Runs locally in-browser"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && previewUrl && dims.w > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}`}
            onReset={handleReset}
            accept="image/*,.png,.jpg,.jpeg,.webp,.bmp"
            onFileSelected={handleFileSelected}
          />

          {aiLoading && (
            <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin text-primary shrink-0" />
              <span>Loading MediaPipe portrait model (~250 KB) and segmenting subject locally...</span>
            </div>
          )}

          <ImageCompareStage
            beforeUrl={previewUrl}
            canvasRef={previewCanvasRef}
            beforeLabel="Original"
            afterLabel={backdropMode === 'transparent' ? 'Cutout' : 'Replaced'}
            caption={
              eyedropperActive
                ? 'Click on the photo to pick the backdrop color (Esc to cancel)'
                : 'Drag divider to compare Original vs New Background'
            }
            comparePct={comparePct}
            onComparePctChange={setComparePct}
            pickMode={eyedropperActive}
            onPickPoint={handleEyedropperPick}
            toolbarLeft={
              <>
                <ActionTooltip label="Undo">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Undo"
                    disabled={undoStack.length === 0 || isProcessing}
                    onClick={handleUndo}
                    className="min-h-[44px] min-w-[44px]"
                  >
                    <Undo2 className="w-4 h-4" />
                  </Button>
                </ActionTooltip>
                <ActionTooltip label="Reset settings">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Reset settings"
                    disabled={isProcessing}
                    onClick={handleResetSettings}
                    className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </Button>
                </ActionTooltip>
                <ActionTooltip
                  label={
                    eyedropperActive
                      ? 'Cancel eyedropper'
                      : 'Pick backdrop color straight from photo'
                  }
                >
                  <Button
                    type="button"
                    size="icon"
                    variant={eyedropperActive ? 'default' : 'outline'}
                    aria-label="Pick backdrop color from photo"
                    aria-pressed={eyedropperActive}
                    disabled={isProcessing}
                    onClick={() => setEyedropperActive((v) => !v)}
                    className="min-h-[44px] min-w-[44px]"
                  >
                    <Pipette className="w-4 h-4" />
                  </Button>
                </ActionTooltip>
              </>
            }
          />

          {transparentPct > 98 && (
            <p
              role="status"
              aria-live="polite"
              className="flex items-start gap-2 text-xs font-medium text-amber-700 dark:text-amber-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {Math.min(100, Math.round(transparentPct))}% of the photo became transparent.{' '}
                {removalMode === 'ai-portrait'
                  ? 'Lower Subject threshold or switch to Backdrop / Color Key.'
                  : 'Use the eyedropper to pick a closer backdrop color, lower Tolerance, or enable Edge-connected only.'}
              </span>
            </p>
          )}

          {/* Removal Mode */}
          <div className="space-y-3 pt-4 border-t border-border">
            <span className="text-xs font-mono text-muted-foreground block">
              1. Cutout method
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={removalMode === 'ai-portrait'}
                onClick={() => {
                  if (removalMode !== 'ai-portrait') {
                    pushUndo(snapshotNow());
                    setRemovalMode('ai-portrait');
                  }
                }}
                className={`min-h-[44px] text-left px-3 py-2 text-xs font-mono rounded border transition-colors ${
                  removalMode === 'ai-portrait'
                    ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                    : 'bg-background text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>AI Portrait &amp; People</span>
                </span>
                <span className="block text-[11px] font-normal text-muted-foreground mt-0.5">
                  Cuts complex backgrounds behind selfies &amp; passport photos
                </span>
              </button>

              <button
                type="button"
                aria-pressed={removalMode === 'color-key'}
                onClick={() => {
                  if (removalMode !== 'color-key') {
                    pushUndo(snapshotNow());
                    setRemovalMode('color-key');
                  }
                }}
                className={`min-h-[44px] text-left px-3 py-2 text-xs font-mono rounded border transition-colors ${
                  removalMode === 'color-key'
                    ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                    : 'bg-background text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <Pipette className="w-3.5 h-3.5" />
                  <span>Backdrop / Color Key</span>
                </span>
                <span className="block text-[11px] font-normal text-muted-foreground mt-0.5">
                  Instant removal for plain walls, studio white, logos &amp; screens
                </span>
              </button>
            </div>

            {removalMode === 'ai-portrait' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-xs font-mono">
                    <span className="text-muted-foreground inline-flex items-center gap-1">
                      <span>Subject threshold</span>
                      <HelpTooltip
                        label="About subject threshold"
                        text="Sets how strict the cutout is around the edges of a person. Raise it to keep faint hair or edges, or lower it to remove leftover background halo."
                      />
                    </span>
                    <span className="font-semibold">{aiThreshold}%</span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={85}
                    value={aiThreshold}
                    onPointerDown={beginGestureCapture}
                    onPointerUp={endGestureCapture}
                    onPointerCancel={endGestureCapture}
                    onBlur={endGestureCapture}
                    onKeyDown={beginGestureCapture}
                    onChange={(e) => {
                      commitGestureOnce();
                      setAiThreshold(parseInt(e.target.value, 10));
                    }}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Edge softness</span>
                    <span className="font-semibold">{aiSoftness}%</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={40}
                    value={aiSoftness}
                    onPointerDown={beginGestureCapture}
                    onPointerUp={endGestureCapture}
                    onPointerCancel={endGestureCapture}
                    onBlur={endGestureCapture}
                    onKeyDown={beginGestureCapture}
                    onChange={(e) => {
                      commitGestureOnce();
                      setAiSoftness(parseInt(e.target.value, 10));
                    }}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <input
                      type="color"
                      aria-label="Target backdrop color to remove"
                      value={keyHex}
                      onClick={beginGestureCapture}
                      onBlur={endGestureCapture}
                      onChange={(e) => {
                        commitGestureOnce();
                        setKeyHex(e.target.value);
                      }}
                      className="h-11 w-11 p-0.5 bg-background border border-border rounded cursor-pointer shrink-0"
                    />
                    <div className="min-w-0">
                      <span className="text-muted-foreground block">Key color</span>
                      <span className="font-semibold">{keyHex.toUpperCase()}</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between items-center text-xs font-mono">
                      <span className="text-muted-foreground inline-flex items-center gap-1">
                        <span>Tolerance</span>
                        <HelpTooltip
                          label="About color tolerance"
                          text="Controls how close a pixel must be to the picked color to be removed. Raise it for uneven lighting or light shadows."
                        />
                      </span>
                      <span className="font-semibold">{keyTolerance}</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={65}
                      value={keyTolerance}
                      onPointerDown={beginGestureCapture}
                      onPointerUp={endGestureCapture}
                      onPointerCancel={endGestureCapture}
                      onBlur={endGestureCapture}
                      onKeyDown={beginGestureCapture}
                      onChange={(e) => {
                        commitGestureOnce();
                        setKeyTolerance(parseInt(e.target.value, 10));
                      }}
                      className="w-full accent-lime-600 cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-muted-foreground">Feather</span>
                      <span className="font-semibold">{keyFeather}</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={40}
                      value={keyFeather}
                      onPointerDown={beginGestureCapture}
                      onPointerUp={endGestureCapture}
                      onPointerCancel={endGestureCapture}
                      onBlur={endGestureCapture}
                      onKeyDown={beginGestureCapture}
                      onChange={(e) => {
                        commitGestureOnce();
                        setKeyFeather(parseInt(e.target.value, 10));
                      }}
                      className="w-full accent-lime-600 cursor-pointer"
                    />
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 min-h-[44px] text-xs font-mono text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={edgeConnectedOnly}
                    onChange={(e) => {
                      pushUndo(snapshotNow());
                      setEdgeConnectedOnly(e.target.checked);
                    }}
                    className="w-4 h-4 accent-lime-600"
                  />
                  <span>Edge-connected only (protects matching colors inside subject)</span>
                </label>
              </div>
            )}
          </div>

          {/* Background Changer */}
          <div className="space-y-3 pt-4 border-t border-border">
            <span className="text-xs font-mono text-muted-foreground block">
              2. Replace background
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {([
                { id: 'transparent', label: 'Transparent' },
                { id: 'solid', label: 'Solid Color' },
                { id: 'blur', label: 'Blur Backdrop' },
                { id: 'image', label: 'Custom Photo' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={backdropMode === opt.id}
                  onClick={() => {
                    if (opt.id === 'image' && !bgPhotoUrl) {
                      bgInputRef.current?.click();
                    } else if (backdropMode !== opt.id) {
                      pushUndo(snapshotNow());
                      setBackdropMode(opt.id);
                    }
                  }}
                  className={`min-h-[44px] px-3 py-1.5 text-xs font-mono rounded border transition-colors ${
                    backdropMode === opt.id
                      ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                      : 'bg-background text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <input
              ref={bgInputRef}
              type="file"
              accept="image/*,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) handleBgImageSelected(file);
              }}
            />

            {backdropMode === 'solid' && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {BACKDROP_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    aria-label={sw.label}
                    aria-pressed={backdropHex.toLowerCase() === sw.hex}
                    onClick={() => {
                      if (backdropHex.toLowerCase() !== sw.hex) {
                        pushUndo(snapshotNow());
                        setBackdropHex(sw.hex);
                      }
                    }}
                    className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded border text-xs font-mono transition-colors ${
                      backdropHex.toLowerCase() === sw.hex
                        ? 'border-foreground bg-accent font-semibold'
                        : 'border-border bg-background hover:border-foreground/40'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-foreground/25 shrink-0"
                      style={{ backgroundColor: sw.hex }}
                    />
                    <span>{sw.label}</span>
                  </button>
                ))}
                <input
                  type="color"
                  aria-label="Custom background color"
                  value={backdropHex}
                  onClick={beginGestureCapture}
                  onBlur={endGestureCapture}
                  onChange={(e) => {
                    commitGestureOnce();
                    setBackdropHex(e.target.value);
                  }}
                  className="h-11 w-11 p-0.5 bg-background border border-border rounded cursor-pointer"
                />
              </div>
            )}

            {backdropMode === 'blur' && (
              <div className="space-y-1 pt-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Backdrop blur intensity</span>
                  <span className="font-semibold">{backdropBlur}px</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={36}
                  value={backdropBlur}
                  onPointerDown={beginGestureCapture}
                  onPointerUp={endGestureCapture}
                  onPointerCancel={endGestureCapture}
                  onBlur={endGestureCapture}
                  onKeyDown={beginGestureCapture}
                  onChange={(e) => {
                    commitGestureOnce();
                    setBackdropBlur(parseInt(e.target.value, 10));
                  }}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
            )}

            {backdropMode === 'image' && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs font-mono">
                <span className="text-muted-foreground truncate">
                  {bgPhotoName ? `Backdrop: ${bgPhotoName}` : 'No custom background image selected'}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => bgInputRef.current?.click()}
                  className="min-h-[44px]"
                >
                  <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
                  {bgPhotoName ? 'Change Photo' : 'Choose Photo'}
                </Button>
              </div>
            )}
          </div>

          <div className="border-y border-border py-2.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div>
              <span className="text-[11px] text-muted-foreground block">Dimensions</span>
              <span className="font-semibold text-foreground">{dims.w}×{dims.h}</span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Detection</span>
              <span className="font-semibold text-foreground">
                {removalMode === 'ai-portrait' ? 'AI Portrait' : 'Color Key'}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Background</span>
              <span className="font-semibold text-foreground truncate block">
                {backdropMode === 'transparent'
                  ? 'Transparent'
                  : backdropMode === 'solid'
                    ? `Color ${backdropHex.toUpperCase()}`
                    : backdropMode === 'blur'
                      ? `Blur ${backdropBlur}px`
                      : bgPhotoName || 'Custom Photo'}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Format</span>
              <span className="font-semibold text-foreground">
                {effectiveMime.split('/')[1]?.toUpperCase() || 'PNG'}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
                {([
                  { id: 'image/png', label: 'PNG' },
                  { id: 'image/jpeg', label: 'JPG' },
                  { id: 'image/webp', label: 'WEBP' },
                ] as const).map((fmt) => {
                  const locked = backdropMode === 'transparent' && fmt.id === 'image/jpeg';
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      disabled={locked}
                      aria-pressed={effectiveMime === fmt.id}
                      onClick={() => {
                        if (outputMime !== fmt.id) {
                          pushUndo(snapshotNow());
                          setOutputMime(fmt.id);
                        }
                      }}
                      className={`min-h-[44px] px-3 text-xs font-mono rounded-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        effectiveMime === fmt.id
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  );
                })}
              </div>
              {backdropMode === 'transparent' && (
                <p className="inline-flex items-center gap-1.5 text-[11px] font-mono text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Transparent cutouts export as PNG or WebP so transparency is kept.</span>
                </p>
              )}
            </div>

            <Button
              type="button"
              disabled={isProcessing || aiLoading}
              onClick={handleExport}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Eraser className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Rendering...' : 'Apply & Export'}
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
            <img
              src={resultUrl}
              alt="Background edited output"
              className="max-h-[300px] w-auto rounded border border-border"
            />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() =>
                downloadBlob(
                  resultBlob,
                  `${stripExtension(sourceFile.name)}_bg.${resultSnapshot.ext}`
                )
              }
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

export default ImageBackgroundTool;
