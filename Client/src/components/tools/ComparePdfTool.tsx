import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Change } from 'diff';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Download,
  FileCheck2,
  FileText,
  RotateCcw,
  Rows2,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import {
  MediaDropzone,
  ProcessingStatusBar,
  ToolErrorBanner,
  WarningBanner,
  formatBytes,
} from './ToolWorkspaceShell';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import {
  MAX_COMPARE_BYTES,
  MAX_COMPARE_PAGES,
  buildPdfDiffReport,
  comparePdfPages,
  extractPdfTextPages,
  validatePdfFile,
  type CompareGranularity,
  type CompareMode,
  type DiffSectionStatus,
  type PdfCompareSummary,
  type PdfExtractedPage,
} from '@/lib/pdfCompareUtils';

type DiffViewLayout = 'unified' | 'side-by-side';

interface LoadedPdfSlot {
  file: File;
  pages: PdfExtractedPage[];
  hasSelectableText: boolean;
}

function getStatusBadge(status: DiffSectionStatus, addedCount: number, removedCount: number, unit: string) {
  if (status === 'unchanged') {
    return {
      text: 'No changes',
      cls: 'bg-secondary text-muted-foreground border-border',
    };
  }
  if (status === 'added') {
    return {
      text: `Added (+${addedCount} ${unit})`,
      cls: 'bg-lime-500/15 text-lime-900 dark:text-lime-200 border-lime-500/35',
    };
  }
  if (status === 'removed') {
    return {
      text: `Removed (-${removedCount} ${unit})`,
      cls: 'bg-destructive/12 text-destructive border-destructive/30',
    };
  }
  return {
    text: `+${addedCount} / -${removedCount} ${unit}`,
    cls: 'bg-accent text-accent-foreground border-foreground/15',
  };
}

function splitDiffLines(value: string): string[] {
  if (!value) return [];
  const trimmed = value.endsWith('\n') ? value.slice(0, -1) : value;
  return trimmed.split('\n');
}

const UnifiedSectionBody: React.FC<{
  changes: Change[];
  granularity: CompareGranularity;
}> = ({ changes, granularity }) => {
  if (granularity === 'word') {
    return (
      <div className="p-3.5 text-xs font-mono leading-relaxed whitespace-pre-wrap break-words bg-background max-h-[520px] overflow-y-auto">
        {changes.map((part, idx) => {
          if (part.added) {
            return (
              <ins
                key={idx}
                className="no-underline bg-lime-500/25 text-lime-950 dark:text-lime-100 rounded px-0.5 font-semibold"
              >
                {part.value}
              </ins>
            );
          }
          if (part.removed) {
            return (
              <del
                key={idx}
                className="bg-destructive/18 text-destructive rounded px-0.5 line-through decoration-destructive/70"
              >
                {part.value}
              </del>
            );
          }
          return <span key={idx}>{part.value}</span>;
        })}
      </div>
    );
  }

  return (
    <div className="text-xs font-mono leading-relaxed bg-background max-h-[520px] overflow-auto">
      {changes.map((part, partIdx) => {
        const lines = splitDiffLines(part.value);
        const marker = part.added ? '+' : part.removed ? '-' : ' ';
        const rowCls = part.added
          ? 'bg-lime-500/15 text-lime-950 dark:text-lime-100'
          : part.removed
            ? 'bg-destructive/12 text-destructive'
            : 'text-foreground/85';
        const markerCls = part.added
          ? 'text-lime-700 dark:text-lime-300 font-bold'
          : part.removed
            ? 'text-destructive font-bold'
            : 'text-muted-foreground';

        return lines.map((line, lineIdx) => (
          <div
            key={`${partIdx}-${lineIdx}`}
            className={`grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2 px-3 py-0.5 border-b border-border/30 last:border-b-0 ${rowCls}`}
          >
            <span className={`select-none text-center ${markerCls}`} aria-hidden="true">
              {marker}
            </span>
            <span className="whitespace-pre-wrap break-words min-w-0">{line || ' '}</span>
          </div>
        ));
      })}
    </div>
  );
};

const SideBySideSectionBody: React.FC<{
  changes: Change[];
  granularity: CompareGranularity;
  hasPageA: boolean;
  hasPageB: boolean;
}> = ({ changes, granularity, hasPageA, hasPageB }) => {
  const renderPane = (side: 'a' | 'b', emptyLabel: string, present: boolean) => {
    if (!present) {
      return (
        <div className="p-3.5 text-xs font-mono text-muted-foreground italic bg-secondary/20 h-full">
          {emptyLabel}
        </div>
      );
    }

    if (granularity === 'word') {
      return (
        <div className="p-3.5 text-xs font-mono leading-relaxed whitespace-pre-wrap break-words bg-background h-full">
          {changes.map((part, idx) => {
            if (side === 'a') {
              if (part.added) return null;
              if (part.removed) {
                return (
                  <del
                    key={idx}
                    className="bg-destructive/18 text-destructive rounded px-0.5 line-through decoration-destructive/70"
                  >
                    {part.value}
                  </del>
                );
              }
              return <span key={idx}>{part.value}</span>;
            }
            if (part.removed) return null;
            if (part.added) {
              return (
                <ins
                  key={idx}
                  className="no-underline bg-lime-500/25 text-lime-950 dark:text-lime-100 rounded px-0.5 font-semibold"
                >
                  {part.value}
                </ins>
              );
            }
            return <span key={idx}>{part.value}</span>;
          })}
        </div>
      );
    }

    const filteredParts = changes.filter((part) => (side === 'a' ? !part.added : !part.removed));
    return (
      <div className="text-xs font-mono leading-relaxed bg-background h-full overflow-x-auto">
        {filteredParts.map((part, partIdx) => {
          const lines = splitDiffLines(part.value);
          const highlighted = side === 'a' ? part.removed : part.added;
          const rowCls = highlighted
            ? side === 'a'
              ? 'bg-destructive/12 text-destructive'
              : 'bg-lime-500/15 text-lime-950 dark:text-lime-100'
            : 'text-foreground/85';
          const marker = highlighted ? (side === 'a' ? '-' : '+') : ' ';

          return lines.map((line, lineIdx) => (
            <div
              key={`${partIdx}-${lineIdx}`}
              className={`grid grid-cols-[1.25rem_minmax(0,1fr)] gap-1.5 px-2.5 py-0.5 border-b border-border/30 last:border-b-0 ${rowCls}`}
            >
              <span className="select-none text-center text-muted-foreground font-bold" aria-hidden="true">
                {marker}
              </span>
              <span className="whitespace-pre-wrap break-words min-w-0">{line || ' '}</span>
            </div>
          ));
        })}
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border max-h-[520px] overflow-y-auto">
      <div className="min-w-0">
        <div className="px-3 py-1.5 bg-secondary/40 border-b border-border text-[11px] font-mono text-muted-foreground sticky top-0 z-10 backdrop-blur-xs">
          Original (A)
        </div>
        {renderPane('a', 'Page not present in Original PDF', hasPageA)}
      </div>
      <div className="min-w-0">
        <div className="px-3 py-1.5 bg-secondary/40 border-b border-border text-[11px] font-mono text-muted-foreground sticky top-0 z-10 backdrop-blur-xs">
          Revised (B)
        </div>
        {renderPane('b', 'Page not present in Revised PDF', hasPageB)}
      </div>
    </div>
  );
};

interface SlotCardProps {
  label: string;
  slot: LoadedPdfSlot | null;
  loadingProgress: number | null;
  onSelect: (file: File) => void;
  onClear: () => void;
}

const PdfCompareSlot: React.FC<SlotCardProps> = ({
  label,
  slot,
  loadingProgress,
  onSelect,
  onClear,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  if (loadingProgress !== null) {
    return (
      <div className="border border-border rounded-lg bg-card p-4 space-y-2">
        <span className="text-xs font-mono font-semibold text-foreground block">{label}</span>
        <ProcessingStatusBar status="Reading text from PDF pages..." progress={loadingProgress} />
      </div>
    );
  }

  if (!slot) {
    return (
      <div className="space-y-2">
        <span className="text-xs font-mono font-semibold text-foreground block">{label}</span>
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title={`Drop ${label.toLowerCase()} here`}
          formatsLabel="PDF · Text layer"
          maxSizeLabel={`Max 50 MB · ${MAX_COMPARE_PAGES} pages`}
          onFileSelected={onSelect}
        />
      </div>
    );
  }

  return (
    <div className="border border-border rounded-lg bg-card px-4 py-3.5 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 rounded-md bg-accent text-accent-foreground border border-foreground/15 flex items-center justify-center shrink-0">
          <FileText className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block">
            {label}
          </span>
          <p className="text-sm font-mono font-semibold text-foreground truncate" title={slot.file.name}>
            {slot.file.name}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {formatBytes(slot.file.size)} · {slot.pages.length}{' '}
            {slot.pages.length === 1 ? 'page' : 'pages'}
            {!slot.hasSelectableText ? ' · Scanned / no text' : ''}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (picked) onSelect(picked);
            e.target.value = '';
          }}
        />
        <ActionTooltip label={`Replace ${label}`}>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={`Replace ${label}`}
            onClick={() => inputRef.current?.click()}
            className="min-h-[44px] min-w-[44px]"
          >
            <Upload className="w-4 h-4" />
          </Button>
        </ActionTooltip>
        <ActionTooltip label={`Remove ${label}`}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${label}`}
            onClick={onClear}
            className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-destructive"
          >
            <X className="w-4 h-4" />
          </Button>
        </ActionTooltip>
      </div>
    </div>
  );
};

const ComparePdfTool: React.FC = () => {
  const [slotA, setSlotA] = useState<LoadedPdfSlot | null>(null);
  const [slotB, setSlotB] = useState<LoadedPdfSlot | null>(null);
  const [progressA, setProgressA] = useState<number | null>(null);
  const [progressB, setProgressB] = useState<number | null>(null);
  const [error, setError] = useState('');

  const [mode, setMode] = useState<CompareMode>('per-page');
  const [granularity, setGranularity] = useState<CompareGranularity>('line');
  const [viewLayout, setViewLayout] = useState<DiffViewLayout>('side-by-side');
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(true);
  const [onlyChangedPages, setOnlyChangedPages] = useState(false);
  const [activeSectionIdx, setActiveSectionIdx] = useState(0);

  const [summary, setSummary] = useState<PdfCompareSummary | null>(null);
  const [comparing, setComparing] = useState(false);
  const [copied, setCopied] = useState(false);

  const seqARef = useRef(0);
  const seqBRef = useRef(0);

  const loadSlotFile = async (which: 'A' | 'B', file: File) => {
    const validationError = validatePdfFile(file, MAX_COMPARE_BYTES);
    if (validationError) {
      setError(validationError);
      return;
    }

    const seqRef = which === 'A' ? seqARef : seqBRef;
    const setSlot = which === 'A' ? setSlotA : setSlotB;
    const setProgress = which === 'A' ? setProgressA : setProgressB;

    const mySeq = ++seqRef.current;
    setError('');
    setProgress(0);

    try {
      const pages = await extractPdfTextPages(
        file,
        (pct) => {
          if (mySeq === seqRef.current) setProgress(pct);
        },
        () => mySeq !== seqRef.current
      );
      if (mySeq !== seqRef.current) return;

      const hasSelectableText = pages.some((p) => p.text.trim().length > 0);
      setSlot({ file, pages, hasSelectableText });
      setActiveSectionIdx(0);
    } catch (err) {
      if (mySeq !== seqRef.current) return;
      const msg = err instanceof Error ? err.message : 'Unable to read text from this PDF.';
      setError(
        msg.includes('password')
          ? 'This PDF is password protected. Unlock it first, then compare.'
          : msg
      );
    } finally {
      if (mySeq === seqRef.current) {
        setProgress(null);
      }
    }
  };

  useEffect(() => {
    if (!slotA || !slotB) {
      setSummary(null);
      setComparing(false);
      return;
    }

    let cancelled = false;
    setComparing(true);

    comparePdfPages(slotA.pages, slotB.pages, {
      mode,
      granularity,
      ignoreCase,
      ignoreWhitespace,
      onlyChangedPages: mode === 'per-page' ? onlyChangedPages : false,
    })
      .then((res) => {
        if (!cancelled) {
          setSummary(res);
          setActiveSectionIdx((prev) =>
            res.sections.length === 0 ? 0 : Math.min(prev, res.sections.length - 1)
          );
          setComparing(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setComparing(false);
          setError(err instanceof Error ? err.message : 'Failed to compare extracted PDF text.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [slotA, slotB, mode, granularity, ignoreCase, ignoreWhitespace, onlyChangedPages]);

  const handleSwap = () => {
    if (!slotA && !slotB) return;
    seqARef.current += 1;
    seqBRef.current += 1;
    setSlotA(slotB);
    setSlotB(slotA);
    setActiveSectionIdx(0);
    setError('');
  };

  const handleResetAll = () => {
    seqARef.current += 1;
    seqBRef.current += 1;
    setSlotA(null);
    setSlotB(null);
    setProgressA(null);
    setProgressB(null);
    setSummary(null);
    setActiveSectionIdx(0);
    setError('');
    setCopied(false);
  };

  const scannedFiles = useMemo(() => {
    const missing: string[] = [];
    if (slotA && !slotA.hasSelectableText) missing.push(`Original (${slotA.file.name})`);
    if (slotB && !slotB.hasSelectableText) missing.push(`Revised (${slotB.file.name})`);
    return missing;
  }, [slotA, slotB]);

  const handleCopyReport = async () => {
    if (!summary || !slotA || !slotB) return;
    try {
      const report = buildPdfDiffReport(summary, 'txt', slotA.file.name, slotB.file.name);
      await navigator.clipboard.writeText(report);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard copy failed in this browser. Download as .TXT instead.');
    }
  };

  const handleDownloadReport = (format: 'md' | 'txt') => {
    if (!summary || !slotA || !slotB) return;
    const report = buildPdfDiffReport(summary, format, slotA.file.name, slotB.file.name);
    const baseA = stripExtension(slotA.file.name);
    const baseB = stripExtension(slotB.file.name);
    const blob = new Blob([report], { type: 'text/plain;charset=utf-8' });
    downloadBlob(blob, `${baseA}_vs_${baseB}_diff.${format}`);
  };

  const unitLabel = granularity === 'word' ? 'words' : 'lines';
  const totalSections = summary?.sections.length ?? 0;
  const clampedIdx = totalSections > 0 ? Math.min(activeSectionIdx, totalSections - 1) : 0;
  const activeSection = summary?.sections[clampedIdx] ?? null;

  return (
    <div className="space-y-5">
      {/* Input Pair Row with Centered Icon Swap */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
        <PdfCompareSlot
          label="Original PDF (A)"
          slot={slotA}
          loadingProgress={progressA}
          onSelect={(f) => loadSlotFile('A', f)}
          onClear={() => {
            seqARef.current += 1;
            setSlotA(null);
            setProgressA(null);
          }}
        />

        <div className="flex justify-center">
          <ActionTooltip label="Swap Original (A) and Revised (B)">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Swap Original (A) and Revised (B)"
              disabled={(!slotA && !slotB) || progressA !== null || progressB !== null}
              onClick={handleSwap}
              className="h-11 w-11 rounded-full bg-card border-border hover:bg-secondary/80 transition-transform active:scale-95"
            >
              <ArrowLeftRight className="w-4 h-4 hidden md:block" />
              <ArrowUpDown className="w-4 h-4 md:hidden" />
            </Button>
          </ActionTooltip>
        </div>

        <PdfCompareSlot
          label="Revised PDF (B)"
          slot={slotB}
          loadingProgress={progressB}
          onSelect={(f) => loadSlotFile('B', f)}
          onClear={() => {
            seqBRef.current += 1;
            setSlotB(null);
            setProgressB(null);
          }}
        />
      </div>

      {/* Comparison Input Options (unboxed toolbar strip on canvas, distinct from Output card) */}
      {slotA && slotB && (
        <div className="py-3 border-y border-border/70 space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1 min-w-0">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1">
                  <span className="text-xs font-mono font-semibold text-foreground">
                    Compare scope
                  </span>
                  <HelpTooltip
                    label="How compare scope works"
                    text="Page by page matches Page 1 with Page 1. Whole document joins all pages first, which helps when edited paragraphs wrap onto later pages."
                  />
                </div>
                <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-background p-1">
                  {(
                    [
                      { id: 'per-page', label: 'Page by page' },
                      { id: 'whole-doc', label: 'Whole document' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={mode === opt.id}
                      onClick={() => {
                        setMode(opt.id);
                        setActiveSectionIdx(0);
                      }}
                      className={`min-h-[38px] px-2.5 rounded-sm text-xs font-mono transition-colors ${
                        mode === opt.id
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1">
                  <span className="text-xs font-mono font-semibold text-foreground">
                    Diff detail
                  </span>
                  <HelpTooltip
                    label="Line diff vs Word diff"
                    text="Line diff marks full changed lines for contracts and clauses. Word diff highlights only changed words inside each paragraph."
                  />
                </div>
                <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-background p-1">
                  {(
                    [
                      { id: 'line', label: 'Line diff' },
                      { id: 'word', label: 'Word diff' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={granularity === opt.id}
                      onClick={() => setGranularity(opt.id)}
                      className={`min-h-[38px] px-2.5 rounded-sm text-xs font-mono transition-colors ${
                        granularity === opt.id
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <ActionTooltip label="Clear both PDFs">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Clear both PDFs"
                onClick={handleResetAll}
                className="min-h-[44px] min-w-[44px] shrink-0 text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="w-4 h-4" />
              </Button>
            </ActionTooltip>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-2.5 border-t border-border/60">
            <label className="inline-flex items-center gap-2 min-h-[40px] text-xs font-mono text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={ignoreWhitespace}
                onChange={(e) => setIgnoreWhitespace(e.target.checked)}
                className="w-4 h-4 accent-lime-600"
              />
              <span>Ignore extra spaces</span>
              <HelpTooltip
                label="Ignore extra spaces"
                text="Collapses spacing differences from PDF column gaps or line padding while keeping actual wording changes visible."
              />
            </label>

            <label className="inline-flex items-center gap-2 min-h-[40px] text-xs font-mono text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={ignoreCase}
                onChange={(e) => setIgnoreCase(e.target.checked)}
                className="w-4 h-4 accent-lime-600"
              />
              <span>Ignore letter case</span>
              <HelpTooltip
                label="Ignore letter case"
                text="Treats uppercase and lowercase versions of the same word as unchanged."
              />
            </label>

            {mode === 'per-page' && (
              <label className="inline-flex items-center gap-2 min-h-[40px] text-xs font-mono text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyChangedPages}
                  onChange={(e) => {
                    setOnlyChangedPages(e.target.checked);
                    setActiveSectionIdx(0);
                  }}
                  className="w-4 h-4 accent-lime-600"
                />
                <span>Only changed pages</span>
                <HelpTooltip
                  label="Only changed pages"
                  text="Hides pages with matching text so you can step straight through edited pages."
                />
              </label>
            )}
          </div>
        </div>
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {scannedFiles.length > 0 && (
        <WarningBanner
          message={
            <span>
              No selectable text layer was found in {scannedFiles.join(' and ')}. If this PDF contains
              scanned page images, run{' '}
              <Link to="/tools/ocr/" className="underline font-semibold text-foreground">
                OCR PDF to Text
              </Link>{' '}
              before comparing.
            </span>
          }
        />
      )}

      {comparing && <ProcessingStatusBar status="Comparing extracted PDF text..." progress={null} />}

      {/* Output Card */}
      {slotA && slotB && summary && !comparing && (
        <div className="border border-border rounded-lg bg-card p-4 sm:p-5 space-y-4">
          {/* Output Top Bar: Colored page-count warning text on left + Icon-only layout toggle on right */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              {slotA.pages.length !== slotB.pages.length && (
                <p className="inline-flex items-start gap-2 text-xs font-mono font-medium text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Page count differs: Original has {slotA.pages.length}{' '}
                    {slotA.pages.length === 1 ? 'page' : 'pages'} and Revised has{' '}
                    {slotB.pages.length} {slotB.pages.length === 1 ? 'page' : 'pages'}.
                  </span>
                </p>
              )}
            </div>

            <div
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background p-1 shrink-0"
              role="group"
              aria-label="Diff view layout"
            >
              <ActionTooltip label="Unified view">
                <button
                  type="button"
                  aria-label="Unified view"
                  aria-pressed={viewLayout === 'unified'}
                  onClick={() => setViewLayout('unified')}
                  className={`h-9 w-9 inline-flex items-center justify-center rounded-sm transition-colors ${
                    viewLayout === 'unified'
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
                  }`}
                >
                  <Rows2 className="w-4 h-4" />
                </button>
              </ActionTooltip>
              <ActionTooltip label="Side-by-side view">
                <button
                  type="button"
                  aria-label="Side-by-side view"
                  aria-pressed={viewLayout === 'side-by-side'}
                  onClick={() => setViewLayout('side-by-side')}
                  className={`h-9 w-9 inline-flex items-center justify-center rounded-sm transition-colors ${
                    viewLayout === 'side-by-side'
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
                  }`}
                >
                  <Columns2 className="w-4 h-4" />
                </button>
              </ActionTooltip>
            </div>
          </div>

          {/* Inline Summary (No surrounding box) */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 pb-3 border-b border-border text-xs font-mono">
            <span className="text-foreground">
              {summary.mode === 'whole-doc' ? (
                <>
                  Status:{' '}
                  <strong className="font-semibold">
                    {summary.identical ? 'Identical text' : 'Differences found'}
                  </strong>
                </>
              ) : (
                <>
                  Changed pages:{' '}
                  <strong className="font-semibold">
                    {summary.changedUnits} of {summary.comparedUnits}
                  </strong>
                </>
              )}
            </span>
            <span className="text-lime-700 dark:text-lime-400 font-semibold">
              +{summary.totalAdded} added {unitLabel}
            </span>
            <span className="text-destructive font-semibold">
              -{summary.totalRemoved} removed {unitLabel}
            </span>
            <span className="text-muted-foreground">
              Pages: {summary.pagesACount} vs {summary.pagesBCount}
            </span>
          </div>

          {/* Identical Confirmation OR Single Paginated Difference Box */}
          {summary.identical ? (
            <p className="inline-flex items-center gap-2 text-sm font-medium text-lime-800 dark:text-lime-300 py-1">
              <FileCheck2 className="w-4 h-4 shrink-0" />
              <span>
                No text differences found across {summary.pagesACount}{' '}
                {summary.pagesACount === 1 ? 'page' : 'pages'} with the active options.
              </span>
            </p>
          ) : activeSection ? (
            <section
              className="border border-border rounded-md bg-background overflow-hidden"
              aria-label={activeSection.label}
            >
              {(() => {
                const badge = getStatusBadge(
                  activeSection.status,
                  activeSection.addedCount,
                  activeSection.removedCount,
                  unitLabel
                );
                const hasPrev = clampedIdx > 0;
                const hasNext = clampedIdx < totalSections - 1;

                return (
                  <>
                    <div className="px-3.5 py-2 border-b border-border bg-secondary/40 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-xs font-mono font-semibold text-foreground">
                          {activeSection.label}
                        </span>
                        <span className={`text-[11px] font-mono px-2 py-0.5 rounded border ${badge.cls}`}>
                          {badge.text}
                        </span>
                      </div>

                      {totalSections > 1 && (
                        <div className="inline-flex items-center gap-1.5 shrink-0">
                          <ActionTooltip label="Previous page">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-label="Previous page"
                              disabled={!hasPrev}
                              onClick={() => setActiveSectionIdx((i) => Math.max(0, i - 1))}
                              className="h-9 w-9 p-0"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </Button>
                          </ActionTooltip>
                          <span className="text-xs font-mono text-muted-foreground px-1">
                            {clampedIdx + 1} / {totalSections}
                          </span>
                          <ActionTooltip label="Next page">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-label="Next page"
                              disabled={!hasNext}
                              onClick={() =>
                                setActiveSectionIdx((i) => Math.min(totalSections - 1, i + 1))
                              }
                              className="h-9 w-9 p-0"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </Button>
                          </ActionTooltip>
                        </div>
                      )}
                    </div>

                    {activeSection.status === 'unchanged' ? (
                      <p className="p-4 text-xs font-mono text-muted-foreground">
                        Extracted text matches on this page.
                      </p>
                    ) : viewLayout === 'unified' ? (
                      <UnifiedSectionBody changes={activeSection.changes} granularity={granularity} />
                    ) : (
                      <SideBySideSectionBody
                        changes={activeSection.changes}
                        granularity={granularity}
                        hasPageA={activeSection.hasPageA}
                        hasPageB={activeSection.hasPageB}
                      />
                    )}
                  </>
                );
              })()}
            </section>
          ) : (
            <p className="text-xs font-mono text-muted-foreground">
              No changed pages to show under the current filter.
            </p>
          )}

          {/* Export Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-border/70">
            <Button
              type="button"
              variant="outline"
              onClick={handleCopyReport}
              className="min-h-[44px]"
            >
              {copied ? (
                <Check className="w-4 h-4 mr-1.5 text-lime-600" />
              ) : (
                <Copy className="w-4 h-4 mr-1.5" />
              )}
              {copied ? 'Copied Report' : 'Copy Report'}
            </Button>
            <Button
              type="button"
              onClick={() => handleDownloadReport('md')}
              className="min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download .MD
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleDownloadReport('txt')}
              className="min-h-[44px]"
            >
              <FileText className="w-4 h-4 mr-1.5" />
              Download .TXT
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ComparePdfTool;
