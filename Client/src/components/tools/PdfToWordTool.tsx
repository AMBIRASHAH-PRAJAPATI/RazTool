import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { triggerDownload } from '@/lib/utils';
import { Download, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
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
  extractHorizontalRulesFromOpList,
  extractPdfLibFontDescriptors,
  inspectSfntFontStyle,
  normalizePdfFontKey,
  stripBulletPrefixFromSpans,
  type ExtractedPdfWordPage,
  type PdfHorizontalRule,
  type PdfTextStyleMap,
  type RawPdfTextItem,
  type WordFontKind,
  type WordTextSpan,
} from '@/lib/pdfToWordUtils';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { PdfPageNavigator, PdfPageScopeSelector } from './PdfPreviewBar';
import {
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  WarningBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const MAX_WORD_CONVERT_PAGES = 200;

function fontFamilyCss(kind?: WordFontKind): string | undefined {
  if (kind === 'serif') return '"Times New Roman", "Liberation Serif", Times, Georgia, serif';
  if (kind === 'mono') return 'ui-monospace, SFMono-Regular, Menlo, monospace';
  if (kind === 'sans') return 'Inter, system-ui, -apple-system, sans-serif';
  return undefined;
}

function renderWordSpans(spans: WordTextSpan[], stripLeadingBullet = false, fontScale = 1) {
  const effectiveSpans = stripLeadingBullet ? stripBulletPrefixFromSpans(spans) : spans;
  return effectiveSpans.map((s, si) => {
    const style: React.CSSProperties = {};
    if (typeof s.fontSize === 'number') {
      style.fontSize = `${Number((s.fontSize * fontScale).toFixed(2))}px`;
    }
    const family = fontFamilyCss(s.fontFamily);
    if (family) {
      style.fontFamily = family;
    }
    return (
      <span
        key={si}
        style={style}
        className={`${s.bold ? 'font-bold text-neutral-950' : ''} ${s.italic ? 'italic' : ''} ${
          s.underline ? 'underline decoration-neutral-800 underline-offset-2' : ''
        }`}
      >
        {s.text}
      </span>
    );
  });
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

  const pdfThumb = useObjectUrl();
  const sheetWrapRef = useRef<HTMLDivElement | null>(null);
  const sheetInnerRef = useRef<HTMLDivElement | null>(null);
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

        // Resolve PDF.js commonObjs + SFNT binary OS/2 + pdf-lib FontDescriptor metadata & vector underlines.
        const resolvedStyles: PdfTextStyleMap = { ...(content.styles || {}) };
        let horizontalRules: PdfHorizontalRule[] = [];
        try {
          const opList = (await page.getOperatorList()) as {
            fnArray?: number[] | ArrayLike<number>;
            argsArray?: unknown[];
          };
          horizontalRules = extractHorizontalRulesFromOpList(opList, pdfjs.OPS);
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

        const blocks = buildPdfWordBlocksFromItems(items, resolvedStyles, horizontalRules);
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
  };

  return (
    <div className="space-y-5">
      {!sourceFile && !inspecting && (
        <div className="space-y-3">
          <MediaDropzone
            kind="pdf"
            accept=".pdf,application/pdf"
            title="Drop a PDF file to convert selectable text into Word (.docx)"
            formatsLabel="PDF · Headings, tables, lists, and text extracted locally"
            maxSizeLabel={`Up to 50 MB · Up to ${MAX_WORD_CONVERT_PAGES} pages per run`}
            onFileSelected={handleFileSelected}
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
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pages.length} ${pages.length === 1 ? 'page' : 'pages'} · ${totalWords.toLocaleString()} words selected`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          {hasZeroText && (
            <div className="space-y-2">
              <WarningBanner message="No selectable text was found in this PDF. It appears to be scanned images only." />
              <p className="text-xs text-muted-foreground">
                For scanned PDFs, use{' '}
                <Link to="/tools/ocr" className="text-foreground font-semibold underline">
                  OCR: Image &amp; Scanned PDF to Text
                </Link>{' '}
                first.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Word Output Preview / Original PDF Comparison */}
            <div className="lg:col-span-7 border border-border rounded-md bg-secondary/40 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded border border-border bg-card p-0.5">
                    {([
                      { id: 'word', label: 'Word page' },
                      { id: 'pdf', label: 'Original PDF' },
                    ] as const).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={previewTab === t.id}
                        onClick={() => setPreviewTab(t.id)}
                        className={`min-h-[36px] px-2.5 text-xs font-mono rounded-sm transition-colors ${
                          previewTab === t.id
                            ? 'bg-primary text-primary-foreground font-semibold'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  {previewTab === 'word' && (
                    <button
                      type="button"
                      aria-pressed={!wordFitPage}
                      onClick={() => setWordFitPage((v) => !v)}
                      className="min-h-[36px] px-2.5 text-xs font-mono rounded border border-border bg-card text-muted-foreground hover:text-foreground"
                    >
                      {wordFitPage ? 'Zoom in' : 'Fit page'}
                    </button>
                  )}
                </div>
                {selectedPages.length > 0 && (
                  <PdfPageNavigator
                    page={safePreviewIdx + 1}
                    pageCount={selectedPages.length}
                    loading={previewTab === 'pdf' && pdfThumbLoading}
                    onChangePage={(p) => setPreviewIdx(p - 1)}
                  />
                )}
              </div>

              {previewTab === 'pdf' ? (
                <div className="rounded border border-border bg-background min-h-[360px] max-h-[540px] flex items-center justify-center p-4 overflow-hidden">
                  {pdfThumb.url ? (
                    <img
                      src={pdfThumb.url}
                      alt={`Original PDF page ${activePreviewPage?.pageNum ?? 1}`}
                      className="max-h-[500px] w-auto object-contain rounded border border-border shadow-sm bg-white transition-opacity"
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
                  className="rounded border border-border bg-background min-h-[360px] max-h-[580px] overflow-auto p-3 flex justify-center items-start"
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
                            return (
                              <p
                                key={idx}
                                className={`text-neutral-900 ${
                                  hasHeadingWeight ? 'font-bold' : 'font-normal'
                                } ${block.align === 'center' ? 'text-center' : ''} ${
                                  detectHeadings
                                    ? block.level === 1
                                      ? wordFitPage
                                        ? 'pt-0 pb-0.5'
                                        : 'text-lg pt-1'
                                      : wordFitPage
                                        ? 'pt-1 border-b border-neutral-400 pb-0.5 mb-0.5'
                                        : 'text-base pt-1 border-b border-neutral-300 pb-0.5'
                                    : ''
                                }`}
                              >
                                {block.spans && block.spans.length > 0
                                  ? renderWordSpans(block.spans, false, spanScale)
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
                                  {renderWordSpans(block.left, false, spanScale)}
                                </span>
                                <span className="text-neutral-800 shrink-0 text-right">
                                  {renderWordSpans(block.right, false, spanScale)}
                                </span>
                              </div>
                            );
                          }
                          if (block.type === 'table') {
                            return (
                              <div key={idx} className="overflow-x-auto py-0.5">
                                <table className="w-full border-collapse border border-neutral-300 text-[9px]">
                                  <tbody>
                                    {block.rows.map((row, ri) => (
                                      <tr key={ri} className={ri === 0 ? 'bg-neutral-100 font-bold' : ''}>
                                        {row.map((cell, ci) => (
                                          <td key={ci} className="border border-neutral-300 px-2 py-1 align-top">
                                            {cell}
                                          </td>
                                        ))}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            );
                          }
                          if (block.type === 'list-item') {
                            const cleanItem = block.bullet
                              ? block.text.replace(/^[•●▪◦*-]\s+/, '')
                              : block.text;
                            return (
                              <div key={idx} className="flex gap-1.5 pl-3 text-neutral-800">
                                {block.bullet && <span className="shrink-0">•</span>}
                                <span>
                                  {block.spans.length > 0
                                    ? renderWordSpans(block.spans, block.bullet, spanScale)
                                    : cleanItem}
                                </span>
                              </div>
                            );
                          }
                          return (
                            <p
                              key={idx}
                              className={`text-neutral-800 ${block.align === 'center' ? 'text-center' : ''}`}
                            >
                              {renderWordSpans(block.spans, false, spanScale)}
                            </p>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              )}

              <p className="text-[11px] font-mono text-muted-foreground">
                {previewTab === 'word'
                  ? `Showing editable Word page ${activePreviewPage?.pageNum ?? 1}${
                      includePageBreaks && selectedPages.length > 1 ? ' (page break follows)' : ''
                    }.`
                  : `Showing original PDF page ${activePreviewPage?.pageNum ?? 1} for visual comparison.`}
              </p>
            </div>

            {/* Conversion settings */}
            <div className="lg:col-span-5 space-y-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 p-3 rounded-md border border-border bg-background">
                  <label
                    htmlFor="pdf-word-headings"
                    className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer flex-1 min-w-0"
                  >
                    <input
                      id="pdf-word-headings"
                      type="checkbox"
                      checked={detectHeadings}
                      disabled={job.processing}
                      onChange={(e) => setDetectHeadings(e.target.checked)}
                      className="w-4 h-4 accent-primary"
                    />
                    <span>Detect headings</span>
                  </label>
                  <HelpTooltip
                    label="About heading detection"
                    text="Promotes larger PDF lines into Word Heading 1 and Heading 2 styles automatically."
                  />
                </div>

                <div className="flex items-center justify-between gap-2 p-3 rounded-md border border-border bg-background">
                  <label
                    htmlFor="pdf-word-page-breaks"
                    className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer flex-1 min-w-0"
                  >
                    <input
                      id="pdf-word-page-breaks"
                      type="checkbox"
                      checked={includePageBreaks}
                      disabled={job.processing}
                      onChange={(e) => setIncludePageBreaks(e.target.checked)}
                      className="w-4 h-4 accent-primary"
                    />
                    <span>Page breaks between pages</span>
                  </label>
                  <HelpTooltip
                    label="About Word page breaks"
                    text="Inserts a Word page break after each PDF page so sections stay on separate pages."
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-md border border-border bg-background">
                <PdfPageScopeSelector
                  pageCount={pages.length}
                  scope={pageScope}
                  onChange={setPageScope}
                  onClearError={() => job.setError('')}
                />
              </div>

              <p className="text-xs text-muted-foreground leading-relaxed">
                Converts mostly text, headings, simple tables, and lists. Multi-column magazine layouts and embedded drawings may not match the original PDF pixel-for-pixel.
              </p>
            </div>
          </div>

          {job.processing && (
            <ProcessingStatusBar
              status={job.statusText || 'Building .docx file...'}
              progress={job.progress}
              onCancel={() => job.cancel()}
            />
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing || Boolean(scopeResult.error) || selectedPages.length === 0}
              onClick={handleExportDocx}
              className="w-full sm:w-auto min-h-[44px] font-semibold"
            >
              <FileText className="w-4 h-4 mr-2" />
              {job.processing
                ? 'Creating Word file...'
                : `Convert ${selectedPages.length} ${selectedPages.length === 1 ? 'Page' : 'Pages'} to Word (.docx)`}
            </Button>
          </div>
          {job.error && <ToolErrorBanner message={job.error} onRetry={handleExportDocx} />}
        </div>
      )}

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            durationLabel={`${job.snapshot.meta?.exportedPages ?? selectedPages.length} pages`}
            onReset={handleReset}
            resetLabel="Convert another PDF"
          />
          <p className="text-xs text-muted-foreground">
            Ready to edit in Microsoft Word, Google Docs, or LibreOffice.
          </p>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-2" />
              Download DOCX
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default PdfToWordTool;
