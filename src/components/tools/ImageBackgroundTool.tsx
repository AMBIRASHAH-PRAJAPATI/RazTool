import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eraser,
  FilePlus2,
  ImagePlus,
  Loader2,
  Pipette,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { ColorPicker } from '@/components/ui/color-picker';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { SegmentedControl } from '@/components/ui/segmented';
import { SliderField } from '@/components/ui/slider';
import { toast } from '@/components/ui/toast';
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
import { useIsMobile } from '@/lib/useIsMobile';
import { ImageCompareStage } from './ImageCompareStage';
import {
  ToolErrorBanner,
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

  const isMobile = useIsMobile();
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
  const [customizeOpen, setCustomizeOpen] = useState(false);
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
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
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
              : 'Could not initialize AI segmentation. Switch to Color Key for offline solid backgrounds.'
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

  const hasFreshResult = Boolean(resultBlob && resultUrl && resultSnapshot && !isResultStale);
  const modifiedCount =
    (removalMode === 'ai-portrait'
      ? (aiThreshold !== 50 ? 1 : 0) + (aiSoftness !== 14 ? 1 : 0)
      : (keyTolerance !== 22 ? 1 : 0) + (keyFeather !== 14 ? 1 : 0) + (!edgeConnectedOnly ? 1 : 0)) +
    (backdropMode === 'blur' && backdropBlur !== 16 ? 1 : 0) +
    (outputMime !== 'image/png' ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      {removalMode === 'ai-portrait' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div
            onPointerDown={beginGestureCapture}
            onPointerUp={endGestureCapture}
            onPointerCancel={endGestureCapture}
            onKeyDown={beginGestureCapture}
          >
            <SliderField
              label={
                <span className="inline-flex items-center gap-1">
                  Subject threshold
                  <HelpTooltip
                    label="About subject threshold"
                    text="Sets how strict the cutout is around edges. Raise it to keep faint hair, or lower it to trim leftover halo."
                  />
                </span>
              }
              value={aiThreshold}
              min={15}
              max={85}
              step={1}
              unit="%"
              onValueChange={(val) => {
                commitGestureOnce();
                setAiThreshold(val);
              }}
            />
          </div>
          <div
            onPointerDown={beginGestureCapture}
            onPointerUp={endGestureCapture}
            onPointerCancel={endGestureCapture}
            onKeyDown={beginGestureCapture}
          >
            <SliderField
              label="Edge softness"
              value={aiSoftness}
              min={2}
              max={40}
              step={1}
              unit="%"
              onValueChange={(val) => {
                commitGestureOnce();
                setAiSoftness(val);
              }}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div
              onPointerDown={beginGestureCapture}
              onPointerUp={endGestureCapture}
              onPointerCancel={endGestureCapture}
              onKeyDown={beginGestureCapture}
            >
              <SliderField
                label={
                  <span className="inline-flex items-center gap-1">
                    Tolerance
                    <HelpTooltip
                      label="About color tolerance"
                      text="How close a pixel must be to the picked color to be removed. Raise it for uneven lighting or light shadows."
                    />
                  </span>
                }
                value={keyTolerance}
                min={5}
                max={65}
                step={1}
                onValueChange={(val) => {
                  commitGestureOnce();
                  setKeyTolerance(val);
                }}
              />
            </div>
            <div
              onPointerDown={beginGestureCapture}
              onPointerUp={endGestureCapture}
              onPointerCancel={endGestureCapture}
              onKeyDown={beginGestureCapture}
            >
              <SliderField
                label="Feather"
                value={keyFeather}
                min={2}
                max={40}
                step={1}
                onValueChange={(val) => {
                  commitGestureOnce();
                  setKeyFeather(val);
                }}
              />
            </div>
          </div>
          <label className="inline-flex items-center gap-2.5 min-h-[40px] text-xs font-medium text-foreground cursor-pointer">
            <Checkbox
              checked={edgeConnectedOnly}
              onCheckedChange={(checked) => {
                pushUndo(snapshotNow());
                setEdgeConnectedOnly(checked === true);
              }}
            />
            <span>Edge-connected only (protects matching colors inside subject)</span>
          </label>
        </div>
      )}

      {backdropMode === 'blur' && (
        <div
          className="pt-3 border-t border-border-subtle"
          onPointerDown={beginGestureCapture}
          onPointerUp={endGestureCapture}
          onPointerCancel={endGestureCapture}
          onKeyDown={beginGestureCapture}
        >
          <SliderField
            label="Backdrop blur intensity"
            value={backdropBlur}
            min={4}
            max={36}
            step={1}
            unit="px"
            onValueChange={(val) => {
              commitGestureOnce();
              setBackdropBlur(val);
            }}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
        <SegmentedControl
          value={effectiveMime}
          ariaLabel="Output format"
          size="sm"
          onValueChange={(val) => {
            if (outputMime !== val) {
              pushUndo(snapshotNow());
              setOutputMime(val as ImageOutputMime);
            }
          }}
          options={[
            { value: 'image/png', label: 'PNG' },
            { value: 'image/jpeg', label: 'JPG', disabled: backdropMode === 'transparent' },
            { value: 'image/webp', label: 'WEBP' },
          ]}
        />
        {modifiedCount > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={handleResetSettings}>
            Reset defaults
          </Button>
        )}
      </div>

      {backdropMode === 'transparent' && (
        <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
          <AlertTriangle className="size-3.5 shrink-0" />
          Transparent cutouts export as PNG or WebP so transparency is kept.
        </p>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.bmp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />
      <input
        ref={bgInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void handleBgImageSelected(file);
        }}
      />

      {!sourceFile && (
        <div className="space-y-3">
          <FileDropzone
            kind="image"
            accept="image/*,.png,.jpg,.jpeg,.webp,.bmp"
            title="Drop a portrait, passport photo, or product image"
            formatsHint="PNG, JPG, WebP, BMP"
            limitHint="Max 50 MB"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      )}

      {sourceFile && previewUrl && dims.w > 0 && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={isProcessing || undefined}
            aria-hidden={isProcessing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {dims.w}×{dims.h} · {removalMode === 'ai-portrait' ? 'AI Portrait' : 'Color Key'} · {effectiveMime.split('/')[1]?.toUpperCase() || 'PNG'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Undo">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Undo"
                      disabled={undoStack.length === 0 || isProcessing}
                      onClick={handleUndo}
                    >
                      <Undo2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Replace image">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace image"
                      disabled={isProcessing}
                      onClick={() => replaceInputRef.current?.click()}
                    >
                      <FilePlus2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Start over">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Start over"
                      disabled={isProcessing}
                      onClick={handleReset}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((v) => !v)}
                  controlsId="img-bg-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult && resultBlob && resultSnapshot ? (
                  <Button
                    type="button"
                    onClick={() => {
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_bg.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download {resultSnapshot.ext.toUpperCase()}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={isProcessing}
                    disabled={isProcessing || aiLoading}
                    onClick={handleExport}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!isProcessing && <Eraser className="size-4" />}
                    Apply &amp; Export
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="img-bg-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize cutout"
                description="Threshold, feather, blur intensity, and output format."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {aiLoading && (
                <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
                  <Loader2 className="size-4 animate-spin text-primary shrink-0" />
                  <span>Loading portrait model (~250 KB) and segmenting subject locally…</span>
                </div>
              )}

              {/* Cutout & Backdrop Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SegmentedControl
                  value={removalMode}
                  ariaLabel="Cutout method"
                  size="sm"
                  onValueChange={(m) => {
                    if (removalMode !== m) {
                      pushUndo(snapshotNow());
                      setRemovalMode(m as RemovalMode);
                    }
                  }}
                  options={[
                    { value: 'ai-portrait', label: 'AI Portrait' },
                    { value: 'color-key', label: 'Color Key' },
                  ]}
                />

                <SegmentedControl
                  value={backdropMode}
                  ariaLabel="Replace background"
                  size="sm"
                  onValueChange={(opt) => {
                    if (opt === 'image' && !bgPhotoUrl) {
                      bgInputRef.current?.click();
                    } else if (backdropMode !== opt) {
                      pushUndo(snapshotNow());
                      setBackdropMode(opt as BackdropMode);
                    }
                  }}
                  options={[
                    { value: 'transparent', label: 'Transparent' },
                    { value: 'solid', label: 'Solid' },
                    { value: 'blur', label: 'Blur' },
                    { value: 'image', label: 'Photo' },
                  ]}
                />
              </div>

              {(removalMode === 'color-key' || backdropMode === 'solid' || backdropMode === 'image') && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {removalMode === 'color-key' && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-foreground">Key color</span>
                      <ColorPicker
                        value={keyHex}
                        ariaLabel="Target backdrop color to remove"
                        onValueChange={(hex) => {
                          pushUndo(snapshotNow());
                          setKeyHex(hex);
                        }}
                      />
                    </div>
                  )}

                  {backdropMode === 'solid' && (
                    <div className="flex flex-wrap items-center gap-1.5">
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
                          className={`min-h-[36px] inline-flex items-center gap-1.5 px-2.5 rounded-md border text-xs font-medium transition-colors ${
                            backdropHex.toLowerCase() === sw.hex
                              ? 'border-primary bg-primary-soft text-primary-ink'
                              : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <span
                            className="size-3 rounded-full border border-border-strong shrink-0"
                            style={{ backgroundColor: sw.hex }}
                          />
                          <span>{sw.label}</span>
                        </button>
                      ))}
                      <ColorPicker
                        value={backdropHex}
                        ariaLabel="Custom background color"
                        onValueChange={(hex) => {
                          pushUndo(snapshotNow());
                          setBackdropHex(hex);
                        }}
                      />
                    </div>
                  )}

                  {backdropMode === 'image' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => bgInputRef.current?.click()}
                      >
                        <ImagePlus className="size-3.5" />
                        {bgPhotoName ? 'Change photo' : 'Choose photo'}
                      </Button>
                      {bgPhotoName && (
                        <span className="font-mono text-xs text-muted-foreground truncate max-w-[200px]">
                          {bgPhotoName}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              <ImageCompareStage
                beforeUrl={previewUrl}
                canvasRef={previewCanvasRef}
                beforeLabel="Original"
                afterLabel={backdropMode === 'transparent' ? 'Cutout' : 'Replaced'}
                caption={
                  eyedropperActive
                    ? 'Click photo to pick color (Esc cancels)'
                    : 'Drag divider to compare'
                }
                comparePct={comparePct}
                onComparePctChange={setComparePct}
                pickMode={eyedropperActive}
                onPickPoint={handleEyedropperPick}
                toolbarLeft={
                  <ActionTooltip
                    label={
                      eyedropperActive
                        ? 'Cancel eyedropper'
                        : 'Pick backdrop color from photo'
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
                    >
                      <Pipette className="size-4" />
                    </Button>
                  </ActionTooltip>
                }
              />

              {transparentPct > 98 && (
                <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    {Math.min(100, Math.round(transparentPct))}% of the photo became transparent.{' '}
                    {removalMode === 'ai-portrait'
                      ? 'Open Customize to lower Subject threshold, or switch to Color Key.'
                      : 'Use the eyedropper, lower Tolerance, or enable Edge-connected only.'}
                  </span>
                </p>
              )}

              {isResultStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Cutout settings changed. Apply again to update the download.
                </p>
              )}

              {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
            </div>
          </div>

          {hasFreshResult && resultBlob && resultUrl && resultSnapshot && (
            <div className="px-4 py-4 sm:px-5 space-y-3 bg-card animate-rb-fade-in">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex size-8 items-center justify-center rounded-full bg-success-soft text-success-ink shrink-0">
                    <svg className="size-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M5 13l4 4L19 7"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="rb-check-path"
                      />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">Ready to download</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                      {stripExtension(sourceFile.name)}_bg.{resultSnapshot.ext} · {formatBytes(resultSnapshot.size)} · {resultSnapshot.width}×{resultSnapshot.height}
                    </p>
                  </div>
                </div>
                <ActionTooltip label={`Download ${resultSnapshot.ext.toUpperCase()}`}>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label={`Download ${resultSnapshot.ext.toUpperCase()}`}
                    onClick={() => {
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_bg.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img
                  src={resultUrl}
                  alt="Background edited output"
                  className="max-h-[260px] w-auto rounded border border-border-subtle object-contain"
                />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={isProcessing}
            title="Rendering cutout…"
            progress={null}
            stage="process"
            detail="Compositing subject mask and background locally"
          />
        </div>
      )}
    </div>
  );
};

export default ImageBackgroundTool;
