import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  FileText,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { stripExtension } from '@/lib/imageUtils';
import { loadPdfJs, renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import {
  createInitialPdfPageScope,
  resolvePdfPageScope,
  type PdfPageScopeState,
} from '@/lib/pdfPageRanges';
import {
  buildDocxBlobFromPages,
  buildPdfWordBlocksFromItems,
  extractPdfLibFontDescriptors,
  extractPdfOpListGraphics,
  inspectSfntFontStyle,
  normalizePdfFontKey,
  stripBulletPrefixFromSpans,
  stripNumberPrefixFromSpans,
  type ExtractedPdfWordPage,
  type PdfEmbeddedImageBlock,
  type PdfLinkAnnotation,
  type PdfOpListGraphics,
  type PdfTextStyleMap,
  type RawPdfTextItem,
  type WordFontKind,
  type WordTextSpan,
} from '@/lib/pdfToWordUtils';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useIsMobile } from '@/lib/useIsMobile';
import { useToolJob } from '@/lib/useToolJob';
import { PdfPageScopeSelector } from './PdfPreviewBar';
import {
  ProcessingStatusBar,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const MAX_WORD_CONVERT_PAGES = 200;

function fontFamilyCss(kind?: WordFontKind): string | undefined {
  if (kind === 'serif') return '"Times New Roman", "Liberation Serif", Times, Georgia, serif';
  if (kind === 'mono') return 'ui-monospace, SFMono-Regular, Menlo, monospace';
  if (kind === 'sans') return 'Inter, system-ui, -apple-system, sans-serif';
  return undefined;
}

function isDarkHexColor(hex?: string): boolean {
  if (!hex) return false;
  const clean = hex.replace(/^#/, '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 145;
}

function isLightHexColor(hex?: string): boolean {
  if (!hex) return false;
  const clean = hex.replace(/^#/, '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 230;
}

function renderWordSpans(
  spans: WordTextSpan[],
  prefixMode: 'none' | 'bullet' | 'numbered' = 'none',
  fontScale = 1,
  onDarkSurface = false
) {
  const effectiveSpans =
    prefixMode === 'bullet'
      ? stripBulletPrefixFromSpans(spans)
      : prefixMode === 'numbered'
        ? stripNumberPrefixFromSpans(spans)
        : spans;
  return effectiveSpans.map((s, si) => {
    const style: React.CSSProperties = {};
    if (typeof s.fontSize === 'number') {
      style.fontSize = `${Number((s.fontSize * fontScale).toFixed(2))}px`;
    }
    const family = fontFamilyCss(s.fontFamily);
    if (family) {
      style.fontFamily = family;
    }
    if (s.color && (onDarkSurface || !isLightHexColor(s.color))) {
      style.color = s.color;
    }
    if (s.highlight) {
      style.backgroundColor = s.highlight;
    }
    const cls = `${s.bold ? 'font-bold' : ''} ${s.italic ? 'italic' : ''} ${
      s.underline ? 'underline underline-offset-2' : ''
    } ${s.strike ? 'line-through' : ''}`;
    if (s.linkUrl) {
      return (
        <a
          key={si}
          href={s.linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          style={style}
          className={`${cls} hover:underline underline-offset-2 ${s.bold && !style.color ? 'text-neutral-950' : ''}`}
        >
          {s.text}
        </a>
      );
    }
    return (
      <span
        key={si}
        style={style}
        className={`${cls} ${s.bold && !style.color ? 'text-neutral-950' : ''}`}
      >
        {s.text}
      </span>
    );
  });
}

function pdfImageObjToPngDataUrl(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || typeof document === 'undefined') return null;
  const img = raw as {
    width?: number;
    height?: number;
    bitmap?: ImageBitmap | null;
    data?: Uint8ClampedArray | Uint8Array | null;
  };
  if (img.bitmap && img.bitmap.width > 0 && img.bitmap.height > 0) {
    const canvas = document.createElement('canvas');
    canvas.width = img.bitmap.width;
    canvas.height = img.bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img.bitmap, 0, 0);
    return canvas.toDataURL('image/png');
  }
  const w = Number(img.width);
  const h = Number(img.height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 || !img.data) return null;
  const src = img.data;
  const pixels = w * h;
  const rgba = new Uint8ClampedArray(pixels * 4);
  const packedBytes = Math.ceil(w / 8) * h;
  if (src.length === pixels * 4) {
    rgba.set(src);
  } else if (src.length === pixels * 3) {
    for (let p = 0; p < pixels; p++) {
      rgba[p * 4] = src[p * 3];
      rgba[p * 4 + 1] = src[p * 3 + 1];
      rgba[p * 4 + 2] = src[p * 3 + 2];
      rgba[p * 4 + 3] = 255;
    }
  } else if (src.length === pixels) {
    for (let p = 0; p < pixels; p++) {
      const g = src[p];
      rgba[p * 4] = g;
      rgba[p * 4 + 1] = g;
      rgba[p * 4 + 2] = g;
      rgba[p * 4 + 3] = 255;
    }
  } else if (src.length === packedBytes) {
    const stride = Math.ceil(w / 8);
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const bit = (src[row * stride + (col >> 3)] >> (7 - (col & 7))) & 1;
        const idx = (row * w + col) * 4;
        const v = bit ? 255 : 0;
        rgba[idx] = v;
        rgba[idx + 1] = v;
        rgba[idx + 2] = v;
        rgba[idx + 3] = bit ? 0 : 255;
      }
    }
  } else {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
  return canvas.toDataURL('image/png');
}

const PdfToWordTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pages, setPages] = useState<ExtractedPdfWordPage[]>([]);
  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() =>
    createInitialPdfPageScope(1)
  );
  const [inspecting, setInspecting] = useState(false);
  const [inspectProgress, setInspectProgress] = useState<number | null>(null);

  const [detectHeadings, setDetectHeadings] = useState(true);
  const [includePageBreaks, setIncludePageBreaks] = useState(true);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [previewTab, setPreviewTab] = useState<'word' | 'pdf'>('word');
  const [wordFitPage, setWordFitPage] = useState(true);
  const [pdfThumbLoading, setPdfThumbLoading] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();

  const pdfThumb = useObjectUrl();
  const sheetWrapRef = useRef<HTMLDivElement | null>(null);
  const sheetInnerRef = useRef<HTMLDivElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [fitScale, setFitScale] = useState(0.62);
  const [sheetHeight, setSheetHeight] = useState(842);
  const thumbSeqRef = useRef(0);
  const seqRef = useRef(0);
  const job = useToolJob<{ exportedPages: number }>();

  const scopeResult = useMemo(
    () => resolvePdfPageScope(pageScope, Math.max(1, pages.length)),
    [pageScope, pages.length]
  );

  const selectedPages = useMemo(() => {
    if (pages.length === 0 || scopeResult.error) return [];
    const allowed = new Set(scopeResult.pages);
    return pages.filter((p) => allowed.has(p.pageNum));
  }, [pages, scopeResult]);

  const safePreviewIdx = Math.min(previewIdx, Math.max(0, selectedPages.length - 1));
  const activePreviewPage = selectedPages[safePreviewIdx] ?? pages[0] ?? null;
  const pageWidthPt = activePreviewPage?.widthPt || 595;
  const pageHeightPt = activePreviewPage?.heightPt || 842;

  const totalWords = useMemo(
    () => selectedPages.reduce((sum, p) => sum + p.wordCount, 0),
    [selectedPages]
  );
  const hasZeroText = pages.length > 0 && pages.every((p) => p.wordCount === 0);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${scopeResult.pages.join(',')}:${detectHeadings}:${includePageBreaks}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [settingsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Measure preview wrapper width so the Word sheet scales at the same page width & aspect as Original PDF.
  useEffect(() => {
    if (!sourceFile || previewTab !== 'word' || !wordFitPage) return;
    const updateMetrics = () => {
      const wrap = sheetWrapRef.current;
      const inner = sheetInnerRef.current;
      const measuredH = inner ? Math.max(pageHeightPt, inner.scrollHeight) : pageHeightPt;
      if (inner) setSheetHeight(measuredH);
      if (wrap) {
        const availW = Math.max(240, wrap.clientWidth - 24);
        const byWidth = availW / pageWidthPt;
        const byPageHeight = 500 / pageHeightPt;
        setFitScale(Math.max(0.45, Math.min(0.84, byWidth, byPageHeight)));
      }
    };
    updateMetrics();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateMetrics);
    if (sheetWrapRef.current) ro.observe(sheetWrapRef.current);
    if (sheetInnerRef.current) ro.observe(sheetInnerRef.current);
    return () => ro.disconnect();
  }, [sourceFile, previewTab, wordFitPage, activePreviewPage, detectHeadings, pageWidthPt, pageHeightPt]);

  // Render the matching source PDF page image on demand when viewing Original PDF tab or switching pages.
  useEffect(() => {
    if (!sourceFile || !activePreviewPage || previewTab !== 'pdf') return;
    const seq = ++thumbSeqRef.current;
    setPdfThumbLoading(true);
    void renderSinglePdfPagePreview(sourceFile, activePreviewPage.pageNum, 640)
      .then((res) => {
        if (thumbSeqRef.current !== seq) {
          if (res.thumbUrl) URL.revokeObjectURL(res.thumbUrl);
          return;
        }
        pdfThumb.setUrl(res.thumbUrl);
      })
      .catch(() => {
        // Keep previous preview if transient render fails.
      })
      .finally(() => {
        if (thumbSeqRef.current === seq) setPdfThumbLoading(false);
      });
  }, [sourceFile, activePreviewPage, previewTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    const mySeq = ++seqRef.current;
    job.setError('');
    setInspecting(true);
    setInspectProgress(10);

    type CommonFontObj = {
      bold?: boolean;
      black?: boolean;
      italic?: boolean;
      isSerifFont?: boolean;
      isMonospace?: boolean;
      name?: string;
      data?: Uint8Array | null;
      cssFontInfo?: { fontFamily?: string; fontWeight?: string; italicAngle?: string } | null;
      systemFontInfo?: { baseFontName?: string; style?: { style?: string; weight?: string } } | null;
    };
    type PdfWordLoadingTask = {
      promise: Promise<{
        numPages: number;
        getPage: (n: number) => Promise<{
          getViewport: (params: { scale: number }) => { width: number; height: number };
          getOperatorList: () => Promise<unknown>;
          getAnnotations?: () => Promise<
            Array<{ subtype?: string; url?: string; unsafeUrl?: string; rect?: number[] }>
          >;
          objs?: {
            has: (id: string) => boolean;
            get: (id: string, cb?: (val: unknown) => void, errCb?: () => void) => unknown;
          };
          commonObjs: {
            has: (id: string) => boolean;
            get: (id: string, cb?: (val: unknown) => void, errCb?: () => void) => unknown;
          };
          getTextContent: () => Promise<{ items: unknown[]; styles?: PdfTextStyleMap }>;
          cleanup: () => void;
        }>;
      }>;
      destroy: () => Promise<void>;
    };
    let loadingTask: PdfWordLoadingTask | null = null;
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const [pdfjs, pdfLibDescriptors] = await Promise.all([
        loadPdfJs(),
        extractPdfLibFontDescriptors(data),
      ]);
      loadingTask = pdfjs.getDocument({ data, fontExtraProperties: true } as Parameters<
        typeof pdfjs.getDocument
      >[0]) as unknown as PdfWordLoadingTask;
      const doc = await loadingTask.promise;
      if (seqRef.current !== mySeq) return;

      if (doc.numPages > MAX_WORD_CONVERT_PAGES) {
        job.setError(
          `This PDF has ${doc.numPages} pages. Browser PDF to Word handles up to ${MAX_WORD_CONVERT_PAGES} pages at once.`
        );
        return;
      }

      const extracted: ExtractedPdfWordPage[] = [];
      for (let p = 1; p <= doc.numPages; p++) {
        if (seqRef.current !== mySeq) return;
        const page = await doc.getPage(p);
        const viewport = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const items = (content.items || []) as RawPdfTextItem[];

        // Resolve PDF.js commonObjs + SFNT binary OS/2 + pdf-lib FontDescriptor metadata, colors, links, images & vectors.
        const resolvedStyles: PdfTextStyleMap = { ...(content.styles || {}) };
        let opGraphics: PdfOpListGraphics | undefined;
        const pageLinks: PdfLinkAnnotation[] = [];
        const pageImages: PdfEmbeddedImageBlock[] = [];
        try {
          const [opListRaw, rawAnns] = await Promise.all([
            page.getOperatorList(),
            page.getAnnotations ? page.getAnnotations().catch(() => []) : Promise.resolve([]),
          ]);
          const opList = opListRaw as {
            fnArray?: number[] | ArrayLike<number>;
            argsArray?: unknown[];
          };
          opGraphics = extractPdfOpListGraphics(opList, pdfjs.OPS);

          for (const ann of rawAnns || []) {
            const href = ann.url || ann.unsafeUrl;
            if (
              ann.subtype === 'Link' &&
              href &&
              /^(?:https?:|mailto:|tel:)/i.test(href) &&
              Array.isArray(ann.rect) &&
              ann.rect.length >= 4
            ) {
              pageLinks.push({
                url: href,
                rect: [ann.rect[0], ann.rect[1], ann.rect[2], ann.rect[3]],
              });
            }
          }

          if (opGraphics.imagePlacements.length > 0) {
            for (const placement of opGraphics.imagePlacements.slice(0, 12)) {
              let imgObj: unknown = placement.inlineData ?? null;
              if (!imgObj && placement.name && page.objs) {
                imgObj = await new Promise<unknown>((resolve) => {
                  if (page.objs?.has(placement.name!)) {
                    resolve(page.objs.get(placement.name!));
                    return;
                  }
                  const timer = window.setTimeout(() => resolve(null), 500);
                  page.objs?.get(
                    placement.name!,
                    (val) => {
                      window.clearTimeout(timer);
                      resolve(val);
                    },
                    () => {
                      window.clearTimeout(timer);
                      resolve(null);
                    }
                  );
                });
              }
              const dataUrl = pdfImageObjToPngDataUrl(imgObj);
              if (dataUrl) {
                pageImages.push({
                  x: placement.x,
                  y: placement.y,
                  widthPt: placement.width,
                  heightPt: placement.height,
                  dataUrl,
                });
              }
            }
          }

          const uniqueFonts = Array.from(
            new Set(items.map((it) => it.fontName).filter((f): f is string => Boolean(f)))
          );
          await Promise.all(
            uniqueFonts.map(
              (fn) =>
                new Promise<void>((resolve) => {
                  const applyFontObj = (rawObj: unknown) => {
                    const fObj = rawObj as CommonFontObj | null;
                    if (fObj) {
                      const prev = resolvedStyles[fn] || {};
                      const sfnt = inspectSfntFontStyle(fObj.data);
                      const normName = normalizePdfFontKey(fObj.name);
                      const pdfLibMeta =
                        (fObj.name && pdfLibDescriptors.get(fObj.name.toLowerCase())) ||
                        (normName && pdfLibDescriptors.get(normName)) ||
                        undefined;

                      const weightVal =
                        fObj.cssFontInfo?.fontWeight || fObj.systemFontInfo?.style?.weight || '';
                      const weightNum = Number(weightVal);
                      const nameStr = [
                        fObj.name,
                        pdfLibMeta?.rawName,
                        fObj.cssFontInfo?.fontFamily,
                        fObj.systemFontInfo?.baseFontName,
                        weightVal,
                      ]
                        .filter(Boolean)
                        .join(' ');
                      const isBold =
                        Boolean(fObj.bold || fObj.black || sfnt.bold || pdfLibMeta?.bold) ||
                        (Number.isFinite(weightNum) && weightNum >= 600) ||
                        /(bold|black|heavy|semibold|demi|600|700|800|900|[-_]bd\b|cmbx|bx\d+|ob\b|obi\b|oz\b)/i.test(
                          nameStr
                        );
                      const isItalic =
                        Boolean(fObj.italic || sfnt.italic || pdfLibMeta?.italic) ||
                        (Boolean(fObj.cssFontInfo?.italicAngle) &&
                          fObj.cssFontInfo?.italicAngle !== '0') ||
                        /(italic|oblique|slant|[-_]it\b|cmti|cmsl|oi\b|obi\b)/i.test(
                          `${nameStr} ${fObj.systemFontInfo?.style?.style || ''}`
                        );
                      let fontKind: WordFontKind | undefined = prev.fontKind;
                      if (!fontKind) {
                        if (fObj.isMonospace || pdfLibMeta?.fontFamily === 'mono') {
                          fontKind = 'mono';
                        } else if (
                          fObj.isSerifFont ||
                          pdfLibMeta?.fontFamily === 'serif' ||
                          /\bserif\b/i.test(prev.fontFamily || '')
                        ) {
                          fontKind = 'serif';
                        } else if (prev.fontFamily || fObj.name) {
                          fontKind = 'sans';
                        }
                      }
                      resolvedStyles[fn] = {
                        ...prev,
                        fontFamily: [prev.fontFamily, nameStr].filter(Boolean).join(' '),
                        fontKind,
                        bold: Boolean(prev.bold || isBold),
                        italic: Boolean(prev.italic || isItalic),
                      };
                    }
                    resolve();
                  };

                  if (page.commonObjs.has(fn)) {
                    applyFontObj(page.commonObjs.get(fn));
                    return;
                  }
                  const timer = window.setTimeout(() => resolve(), 150);
                  page.commonObjs.get(
                    fn,
                    (val) => {
                      window.clearTimeout(timer);
                      applyFontObj(val);
                    },
                    () => {
                      window.clearTimeout(timer);
                      resolve();
                    }
                  );
                })
            )
          );
        } catch {
          // Best-effort font weight extraction; fallback to content.styles.
        }

        const blocks = buildPdfWordBlocksFromItems(items, resolvedStyles, undefined, {
          graphics: opGraphics,
          links: pageLinks,
          images: pageImages,
        });
        const fontCounts: Record<WordFontKind, number> = { serif: 0, sans: 0, mono: 0 };
        for (const b of blocks) {
          const blockSpans =
            b.type === 'split-row'
              ? [...b.left, ...b.right]
              : b.type === 'heading'
                ? b.spans || []
                : 'spans' in b
                  ? b.spans
                  : [];
          for (const sp of blockSpans) {
            if (sp.fontFamily) fontCounts[sp.fontFamily] += sp.text.length;
          }
        }
        const dominantFont: WordFontKind =
          fontCounts.serif >= fontCounts.sans && fontCounts.serif >= fontCounts.mono && fontCounts.serif > 0
            ? 'serif'
            : fontCounts.mono > fontCounts.sans
              ? 'mono'
              : 'sans';
        const rawText = blocks
          .map((b) => (b.type === 'table' ? b.rows.map((r) => r.join(' ')).join('\n') : b.text))
          .join('\n');
        const wordCount = rawText ? rawText.split(/\s+/).filter(Boolean).length : 0;
        extracted.push({
          pageNum: p,
          widthPt: Math.round(viewport.width),
          heightPt: Math.round(viewport.height),
          dominantFont,
          blocks,
          rawText,
          wordCount,
        });
        page.cleanup();
        setInspectProgress(Math.round((p / doc.numPages) * 95));
      }

      pdfThumb.clear();
      job.clearResult();
      setSourceFile(file);
      setPages(extracted);
      setPageScope(createInitialPdfPageScope(extracted.length));
      setPreviewIdx(0);
    } catch (e) {
      if (seqRef.current === mySeq) {
        job.setError(
          e instanceof Error
            ? `"${file.name}": Could not read PDF (${e.message}). Encrypted PDFs must be unlocked first.`
            : `"${file.name}": Failed to inspect PDF.`
        );
      }
    } finally {
      await loadingTask?.destroy();
      if (seqRef.current === mySeq) {
        setInspecting(false);
        setInspectProgress(null);
      }
    }
  };

  const handleReset = () => {
    seqRef.current += 1;
    thumbSeqRef.current += 1;
    pdfThumb.clear();
    job.clearResult();
    job.setError('');
    setSourceFile(null);
    setPages([]);
    setPageScope(createInitialPdfPageScope(1));
    setPreviewIdx(0);
    setPreviewTab('word');
  };

  const handleExportDocx = async () => {
    if (!sourceFile || selectedPages.length === 0 || scopeResult.error) return;
    const base = stripExtension(sourceFile.name);

    await job.runJob({
      settingsKey,
      ext: 'docx',
      formatLabel: 'WORD (.DOCX)',
      filename: `${base}.docx`,
      verifyKind: 'any',
      meta: { exportedPages: selectedPages.length },
      execute: async ({ isCancelled, setStatus, setProgress }) => {
        setStatus('Building Word (.docx) document locally...');
        setProgress(45);
        const blob = await buildDocxBlobFromPages(selectedPages, {
          title: base,
          detectHeadings,
          includePageBreaks,
        });
        if (isCancelled()) throw new Error('Processing cancelled.');
        setProgress(100);
        return blob;
      },
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
    toast.success('Download started');
  };

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const modifiedCount =
    (detectHeadings ? 0 : 1) +
    (includePageBreaks ? 0 : 1) +
    (pageScope.mode !== 'all' ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      <div className="divide-y divide-border-subtle">
        <div className="flex items-center justify-between gap-2 py-2.5">
          <label
            htmlFor="pdf-word-headings"
            className="flex items-center gap-2.5 min-h-[36px] text-sm text-foreground cursor-pointer flex-1 min-w-0"
          >
            <Checkbox
              id="pdf-word-headings"
              checked={detectHeadings}
              disabled={job.processing}
              onCheckedChange={(checked) => setDetectHeadings(checked === true)}
            />
            <span>Detect headings</span>
          </label>
          <HelpTooltip
            label="About heading detection"
            text="Promotes larger PDF lines into Word Heading 1 and Heading 2 styles automatically."
          />
        </div>
        <div className="flex items-center justify-between gap-2 py-2.5">
          <label
            htmlFor="pdf-word-page-breaks"
            className="flex items-center gap-2.5 min-h-[36px] text-sm text-foreground cursor-pointer flex-1 min-w-0"
          >
            <Checkbox
              id="pdf-word-page-breaks"
              checked={includePageBreaks}
              disabled={job.processing}
              onCheckedChange={(checked) => setIncludePageBreaks(checked === true)}
            />
            <span>Page breaks between pages</span>
          </label>
          <HelpTooltip
            label="About Word page breaks"
            text="Inserts a Word page break after each PDF page so sections stay on separate pages."
          />
        </div>
      </div>

      <PdfPageScopeSelector
        pageCount={pages.length}
        scope={pageScope}
        onChange={setPageScope}
        onClearError={() => job.setError('')}
      />

      {modifiedCount > 0 && (
        <div className="flex justify-end pt-2 border-t border-border-subtle">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setDetectHeadings(true);
              setIncludePageBreaks(true);
              setPageScope(createInitialPdfPageScope(pages.length));
            }}
          >
            Reset defaults
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile && !inspecting && (
        <div className="space-y-3">
          <FileDropzone
            kind="pdf"
            accept=".pdf,application/pdf"
            title="Drop a PDF to convert to Word (.docx)"
            formatsHint="PDF · headings, tables, lists, and images"
            limitHint={`Max 50 MB · ${MAX_WORD_CONVERT_PAGES} pages`}
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {inspecting && (
        <ProcessingStatusBar
          status="Reading PDF text layers locally..."
          progress={inspectProgress}
        />
      )}

      {sourceFile && pages.length > 0 && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified flat single-row toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {selectedPages.length}/{pages.length}p · {totalWords.toLocaleString()} words
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace PDF"
                      disabled={job.processing}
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
                      disabled={job.processing}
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
                  controlsId="pdf-to-word-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult ? (
                  <Button
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download DOCX
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing || Boolean(scopeResult.error) || selectedPages.length === 0}
                    onClick={handleExportDocx}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <FileText className="size-4" />}
                    Convert to Word
                  </Button>
                )}
              </div>
            </div>

            {/* Customize — Collapsible on desktop, Drawer on mobile */}
            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="pdf-to-word-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize Word export"
                description="Choose headings, page breaks, and page selection."
              >
                {customizeFields}
              </AppDrawer>
            )}

            {/* Preview stage — single flat bar + sunken sheet */}
            <div className="p-4 sm:p-5 space-y-3">
              {hasZeroText && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    No selectable text found (scanned images only). Try{' '}
                    <Link to="/tools/ocr" className="font-semibold underline">
                      OCR
                    </Link>{' '}
                    first.
                  </span>
                </p>
              )}

              <div className="flex items-center justify-between gap-2">
                <SegmentedControl
                  value={previewTab}
                  onValueChange={setPreviewTab}
                  ariaLabel="Preview mode"
                  size="sm"
                  options={[
                    { value: 'word', label: 'Word' },
                    { value: 'pdf', label: 'Original' },
                  ]}
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  {selectedPages.length > 0 && (
                    <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums shrink-0">
                      {safePreviewIdx + 1} / {selectedPages.length}
                    </span>
                  )}
                </div>
              </div>

              <div className="relative rounded-lg bg-surface-sunken overflow-hidden">
                {previewTab === 'word' && (
                  <ActionTooltip label={wordFitPage ? 'Zoom in' : 'Fit page'}>
                    <button
                      type="button"
                      aria-label={wordFitPage ? 'Zoom in' : 'Fit page'}
                      aria-pressed={!wordFitPage}
                      onClick={() => setWordFitPage((v) => !v)}
                      className={`absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-full text-[11px] font-mono font-semibold backdrop-blur-md transition-colors cursor-pointer shadow-sm ${
                        !wordFitPage
                          ? 'bg-primary/90 text-primary-foreground hover:bg-primary'
                          : 'bg-black/45 text-white hover:bg-black/65'
                      }`}
                    >
                      {wordFitPage ? <ZoomIn className="size-3.5" /> : <ZoomOut className="size-3.5" />}
                      <span>{wordFitPage ? '2×' : '1×'}</span>
                    </button>
                  </ActionTooltip>
                )}
                {selectedPages.length > 1 && (
                  <button
                    type="button"
                    disabled={(previewTab === 'pdf' && pdfThumbLoading) || safePreviewIdx <= 0}
                    onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                    aria-label="Previous page"
                    className="absolute left-2 top-1/2 -translate-y-1/2 z-10 inline-flex size-10 sm:size-11 items-center justify-center rounded-full border border-border-control/55 bg-surface-elevated/95 text-foreground shadow-[var(--shadow-bench)] transition-[opacity,transform,border-color] hover:border-border-strong active:scale-95 disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <ChevronLeft className="size-4 sm:size-5" />
                  </button>
                )}
                {selectedPages.length > 1 && (
                  <button
                    type="button"
                    disabled={(previewTab === 'pdf' && pdfThumbLoading) || safePreviewIdx >= selectedPages.length - 1}
                    onClick={() => setPreviewIdx((i) => Math.min(selectedPages.length - 1, i + 1))}
                    aria-label="Next page"
                    className="absolute right-2 top-1/2 -translate-y-1/2 z-10 inline-flex size-10 sm:size-11 items-center justify-center rounded-full border border-border-control/55 bg-surface-elevated/95 text-foreground shadow-[var(--shadow-bench)] transition-[opacity,transform,border-color] hover:border-border-strong active:scale-95 disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <ChevronRight className="size-4 sm:size-5" />
                  </button>
                )}
              {previewTab === 'pdf' ? (
                <div className="min-h-[340px] max-h-[540px] flex items-center justify-center px-12 sm:px-14 py-5 overflow-hidden">
                  {pdfThumb.url ? (
                    <img
                      src={pdfThumb.url}
                      alt={`Original PDF page ${activePreviewPage?.pageNum ?? 1}`}
                      className="max-h-[490px] w-auto object-contain rounded border border-border shadow-sm bg-white transition-opacity"
                      style={{ opacity: pdfThumbLoading ? 0.6 : 1 }}
                    />
                  ) : (
                    <span className="text-xs font-mono text-muted-foreground">
                      Rendering PDF page...
                    </span>
                  )}
                </div>
              ) : (
                <div
                  ref={sheetWrapRef}
                  className="min-h-[340px] max-h-[560px] overflow-auto px-12 sm:px-14 py-4 flex justify-center items-start"
                >
                  <div
                    style={
                      wordFitPage
                        ? {
                            width: `${Math.round(pageWidthPt * fitScale)}px`,
                            height: `${Math.round(sheetHeight * fitScale)}px`,
                          }
                        : undefined
                    }
                    className={wordFitPage ? 'relative shrink-0' : 'w-full'}
                  >
                    <div
                      ref={sheetInnerRef}
                      style={{
                        ...(wordFitPage
                          ? {
                              width: `${pageWidthPt}px`,
                              minHeight: `${pageHeightPt}px`,
                              transform: `scale(${fitScale})`,
                              transformOrigin: 'top left',
                            }
                          : undefined),
                        fontFamily: fontFamilyCss(activePreviewPage?.dominantFont || 'sans'),
                      }}
                      className={`bg-white text-neutral-900 rounded border border-border shadow-sm ${
                        wordFitPage
                          ? 'px-7 py-5 space-y-[1px] text-[9.5px] leading-[1.24] tracking-[-0.01em]'
                          : 'w-full px-6 py-5 space-y-2 text-[13px] leading-relaxed'
                      }`}
                    >
                      {scopeResult.error || selectedPages.length === 0 ? (
                        <p className="text-neutral-500 italic text-xs">
                          Select valid pages on the right to preview Word content.
                        </p>
                      ) : activePreviewPage && activePreviewPage.blocks.length === 0 ? (
                        <p className="text-neutral-500 italic text-xs">
                          Page {activePreviewPage.pageNum} has no selectable text layer.
                        </p>
                      ) : (
                        activePreviewPage?.blocks.map((block, idx) => {
                          const spanScale = wordFitPage ? 1 : 1.3;
                          if (block.type === 'heading') {
                            const hasHeadingWeight =
                              block.level === 2 || (block.spans?.some((s) => s.bold) ?? true);
                            const nextBlock = activePreviewPage?.blocks[idx + 1];
                            const nextIsHorizontalRule =
                              nextBlock?.type === 'divider' && nextBlock.orientation === 'horizontal';
                            return (
                              <p
                                key={idx}
                                className={`text-neutral-900 ${
                                  hasHeadingWeight ? 'font-bold' : 'font-normal'
                                } ${
                                  block.align === 'center'
                                    ? 'text-center'
                                    : block.align === 'right'
                                      ? 'text-right'
                                      : ''
                                } ${
                                  detectHeadings
                                    ? block.level === 1
                                      ? wordFitPage
                                        ? 'pt-0 pb-0.5'
                                        : 'text-lg pt-1'
                                      : nextIsHorizontalRule
                                        ? wordFitPage
                                          ? 'pt-0.5 pb-0'
                                          : 'text-base pt-1'
                                        : wordFitPage
                                          ? 'pt-0.5 border-b border-neutral-400 pb-[1px] mb-0.5'
                                          : 'text-base pt-1 border-b border-neutral-300 pb-0.5'
                                    : ''
                                }`}
                              >
                                {block.spans && block.spans.length > 0
                                  ? renderWordSpans(block.spans, 'none', spanScale)
                                  : block.text}
                              </p>
                            );
                          }
                          if (block.type === 'split-row') {
                            return (
                              <div
                                key={idx}
                                className="flex items-baseline justify-between gap-4 text-neutral-900"
                              >
                                <span className="min-w-0">
                                  {renderWordSpans(block.left, 'none', spanScale)}
                                </span>
                                <span className="text-neutral-800 shrink-0 text-right">
                                  {renderWordSpans(block.right, 'none', spanScale)}
                                </span>
                              </div>
                            );
                          }
                          if (block.type === 'table') {
                            const richCells = block.cells;
                            return (
                              <div key={idx} className="overflow-x-auto py-0.5">
                                <table className="w-full border-collapse text-[9px]">
                                  <tbody>
                                    {block.rows.map((row, ri) => (
                                      <tr key={ri} className={ri === 0 ? 'font-bold' : ''}>
                                        {row.map((cellText, ci) => {
                                          const meta = richCells?.[ri]?.[ci];
                                          if (meta?.mergedContinuation) return null;
                                          const bgColor = meta?.fillColor || (ri === 0 ? '#F5F5F4' : undefined);
                                          const onDark = isDarkHexColor(bgColor);
                                          return (
                                            <td
                                              key={ci}
                                              colSpan={meta?.colspan}
                                              rowSpan={meta?.rowspan}
                                              style={{
                                                backgroundColor: bgColor,
                                                borderColor: meta?.borderColor || '#D4D4D4',
                                                borderWidth: `${Math.max(1, Math.round(meta?.borderSize ?? 1))}px`,
                                                borderStyle: 'solid',
                                                color: onDark ? '#FFFFFF' : undefined,
                                              }}
                                              className={`px-1.5 py-[1px] leading-[1.15] align-top whitespace-pre-line ${
                                                meta?.align === 'center' ? 'text-center' : ''
                                              }`}
                                            >
                                              {meta?.spans && meta.spans.length > 0
                                                ? renderWordSpans(meta.spans, 'none', spanScale, onDark)
                                                : cellText}
                                            </td>
                                          );
                                        })}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            );
                          }
                          if (block.type === 'divider') {
                            return block.orientation === 'vertical' ? (
                              <div
                                key={idx}
                                className="pl-2 my-1 border-l-2"
                                style={{ borderColor: block.color || '#A3A3A3' }}
                              >
                                <span className="sr-only">Vertical divider</span>
                              </div>
                            ) : (
                              <hr
                                key={idx}
                                className="my-1 border-0 border-t"
                                style={{
                                  borderTopColor: block.color || '#A3A3A3',
                                  borderTopWidth: `${Math.min(2, Math.max(1, Math.round(block.thickness ?? 1)))}px`,
                                }}
                              />
                            );
                          }
                          if (block.type === 'image') {
                            return (
                              <div
                                key={idx}
                                className={`py-1 ${block.align === 'center' ? 'flex justify-center' : ''}`}
                              >
                                <img
                                  src={block.dataUrl}
                                  alt="Extracted PDF graphic"
                                  style={{ maxWidth: `${block.widthPt}px`, maxHeight: `${block.heightPt}px` }}
                                  className="h-auto w-auto object-contain"
                                />
                              </div>
                            );
                          }
                          if (block.type === 'list-item') {
                            const isNumbered = block.numbered || (!block.bullet && /^\d+[.)]\s+/.test(block.text));
                            const cleanItem = block.bullet
                              ? block.text.replace(/^[•●▪◦*-]\s+/, '')
                              : block.text;
                            return (
                              <div
                                key={idx}
                                className={`flex gap-1.5 text-neutral-800 ${
                                  block.level === 1 ? 'pl-7' : 'pl-3'
                                }`}
                              >
                                {block.bullet && <span className="shrink-0">•</span>}
                                <span>
                                  {block.spans.length > 0
                                    ? renderWordSpans(
                                        block.spans,
                                        block.bullet ? 'bullet' : 'none',
                                        spanScale
                                      )
                                    : cleanItem}
                                </span>
                                {isNumbered && <span className="sr-only">Numbered list item</span>}
                              </div>
                            );
                          }
                          const onDarkCallout = isDarkHexColor(block.callout?.fillColor);
                          return (
                            <p
                              key={idx}
                              style={
                                block.callout
                                  ? {
                                      backgroundColor: block.callout.fillColor,
                                      borderColor: block.callout.borderColor || '#D4D4D4',
                                      borderWidth: '1px',
                                      borderStyle: block.callout.borderColor ? 'solid' : undefined,
                                      color: onDarkCallout ? '#FFFFFF' : undefined,
                                    }
                                  : undefined
                              }
                              className={`text-neutral-800 ${
                                block.align === 'center'
                                  ? 'text-center'
                                  : block.align === 'right'
                                    ? 'text-right'
                                    : ''
                              } ${block.callout ? 'px-2.5 py-1.5 rounded-sm my-1' : ''}`}
                            >
                              {renderWordSpans(block.spans, 'none', spanScale, onDarkCallout)}
                            </p>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              )}
              </div>

              {job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Export settings changed. Convert again to update the download.
                </p>
              )}
              {job.error && <ToolErrorBanner message={job.error} onRetry={handleExportDocx} />}
            </div>
          </div>

          {hasFreshResult && job.snapshot && (
            <div className="px-4 py-4 sm:px-5 space-y-2 bg-card animate-rb-fade-in">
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
                      {job.snapshot.filename} · {formatBytes(job.snapshot.size)} · {job.snapshot.meta?.exportedPages ?? selectedPages.length}p
                    </p>
                  </div>
                </div>
                <ActionTooltip label="Download DOCX">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download DOCX"
                    onClick={handleDownload}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <p className="text-xs text-muted-foreground pl-10">
                Editable in Microsoft Word, Google Docs, and LibreOffice.
              </p>
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Building Word file…'}
            progress={job.progress}
            stage="process"
            detail={`Converting ${selectedPages.length} ${selectedPages.length === 1 ? 'page' : 'pages'}`}
            onCancel={() => {
              job.cancel();
              toast.info('Conversion cancelled');
            }}
          />
        </div>
      )}
    </div>
  );
};

export default PdfToWordTool;
