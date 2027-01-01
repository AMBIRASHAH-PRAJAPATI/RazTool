import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Change } from 'diff';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  Check,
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
import { Checkbox } from '@/components/ui/checkbox';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { SegmentedControl } from '@/components/ui/segmented';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { ItemPageNavigator } from './PdfPreviewBar';
import {
  ProcessingStatusBar,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';
import { useIsMobile } from '@/lib/useIsMobile';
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
      cls: 'bg-success-soft text-success-ink border-success/35',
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
                className="no-underline bg-success/20 text-success-ink rounded px-0.5 font-semibold"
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
          ? 'bg-success-soft text-success-ink'
          : part.removed
            ? 'bg-destructive/12 text-destructive'
            : 'text-foreground/85';
        const markerCls = part.added
          ? 'text-success-ink font-bold'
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
        <div className="px-3.5 py-2.5 text-xs font-mono text-muted-foreground italic bg-secondary/20 md:h-full">
          {emptyLabel}
        </div>
      );
    }

    if (granularity === 'word') {
      return (
        <div className="p-3.5 text-xs font-mono leading-relaxed whitespace-pre-wrap break-words bg-background md:h-full">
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
                  className="no-underline bg-success/20 text-success-ink rounded px-0.5 font-semibold"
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
      <div className="text-xs font-mono leading-relaxed bg-background md:h-full overflow-x-auto">
        {filteredParts.map((part, partIdx) => {
          const lines = splitDiffLines(part.value);
          const highlighted = side === 'a' ? part.removed : part.added;
          const rowCls = highlighted
            ? side === 'a'
              ? 'bg-destructive/12 text-destructive'
              : 'bg-success-soft text-success-ink'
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
        <span className="text-xs font-semibold text-foreground block">{label}</span>
        <FileDropzone
          kind="pdf"
          compact
          accept=".pdf,application/pdf"
          title={`Drop ${label.toLowerCase()} here`}
          formatsHint={`PDF · max ${MAX_COMPARE_PAGES} pages`}
          onFiles={(files) => {
            if (files[0]) onSelect(files[0]);
          }}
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
          <p className="text-sm font-mono font-semibold text-foreground truncate ph-mask" title={slot.file.name}>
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
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();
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
      toast.success('Copied diff report');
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
  const modifiedCustomCount =
    (mode !== 'per-page' ? 1 : 0) +
    (granularity !== 'line' ? 1 : 0) +
    (!ignoreWhitespace ? 1 : 0) +
    (ignoreCase ? 1 : 0) +
    (mode === 'per-page' && onlyChangedPages ? 1 : 0);

  const customizeContent = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <span className="text-xs font-semibold text-foreground">Compare scope</span>
            <HelpTooltip
              label="How compare scope works"
              text="Page by page matches Page 1 with Page 1. Whole document joins all pages first, which helps when edited paragraphs wrap onto later pages."
            />
          </div>
          <SegmentedControl
            value={mode}
            onValueChange={(nextMode) => {
              setMode(nextMode);
              setActiveSectionIdx(0);
            }}
            ariaLabel="Compare scope"
            size="sm"
            options={[
              { value: 'per-page', label: 'Page by page' },
              { value: 'whole-doc', label: 'Whole document' },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <span className="text-xs font-semibold text-foreground">Diff detail</span>
            <HelpTooltip
              label="Line diff vs Word diff"
              text="Line diff marks full changed lines for contracts and clauses. Word diff highlights only changed words inside each paragraph."
            />
          </div>
          <SegmentedControl
            value={granularity}
            onValueChange={setGranularity}
            ariaLabel="Diff detail"
            size="sm"
            options={[
              { value: 'line', label: 'Line diff' },
              { value: 'word', label: 'Word diff' },
            ]}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-3 border-t border-border-subtle">
        <div className="inline-flex items-center gap-2 min-h-[36px] text-xs">
          <Checkbox
            id="cmp-ignore-ws"
            checked={ignoreWhitespace}
            onCheckedChange={(c) => setIgnoreWhitespace(c === true)}
          />
          <label htmlFor="cmp-ignore-ws" className="text-foreground cursor-pointer">
            Ignore extra spaces
          </label>
        </div>

        <div className="inline-flex items-center gap-2 min-h-[36px] text-xs">
          <Checkbox
            id="cmp-ignore-case"
            checked={ignoreCase}
            onCheckedChange={(c) => setIgnoreCase(c === true)}
          />
          <label htmlFor="cmp-ignore-case" className="text-foreground cursor-pointer">
            Ignore letter case
          </label>
        </div>

        {mode === 'per-page' && (
          <div className="inline-flex items-center gap-2 min-h-[36px] text-xs">
            <Checkbox
              id="cmp-only-changed"
              checked={onlyChangedPages}
              onCheckedChange={(c) => {
                setOnlyChangedPages(c === true);
                setActiveSectionIdx(0);
              }}
            />
            <label htmlFor="cmp-only-changed" className="text-foreground cursor-pointer">
              Only changed pages
            </label>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Input Pair Row: equal-width w-full slots, Swap centered vertically against the boxes */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-3 md:gap-4">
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

        <div className="flex items-center justify-center md:pt-6">
          <ActionTooltip label="Swap Original (A) and Revised (B)">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Swap Original (A) and Revised (B)"
              disabled={(!slotA && !slotB) || progressA !== null || progressB !== null}
              onClick={handleSwap}
              className="h-10 w-10 rounded-full bg-card border-border-control hover:bg-surface-subtle transition-transform active:scale-95 shrink-0"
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

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {scannedFiles.length > 0 && (
        <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
          <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
          <span>
            No selectable text layer was found in {scannedFiles.join(' and ')}. If this PDF contains
            scanned page images, run{' '}
            <Link to="/tools/ocr/" className="underline font-semibold text-foreground">
              OCR PDF to Text
            </Link>{' '}
            before comparing.
          </span>
        </p>
      )}

      {comparing && <ProcessingStatusBar status="Comparing extracted PDF text..." progress={null} />}

      {/* Unified Output Card */}
      {slotA && slotB && summary && !comparing && (
        <div className="rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden divide-y divide-border-subtle">
          {/* Flat single-row toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
            <div className="flex items-center gap-3 sm:gap-4 text-xs font-mono tabular-nums min-w-0">
              <span className="font-semibold text-foreground whitespace-nowrap">
                {summary.mode === 'whole-doc'
                  ? summary.identical
                    ? 'Identical'
                    : 'Changed'
                  : `${summary.changedUnits}/${summary.comparedUnits} changed`}
              </span>
              <span className="text-success-ink font-semibold whitespace-nowrap">+{summary.totalAdded}</span>
              <span className="text-destructive font-semibold whitespace-nowrap">-{summary.totalRemoved}</span>
              <span className="text-muted-foreground whitespace-nowrap">
                {summary.pagesACount} vs {summary.pagesBCount}p
              </span>
            </div>

            <div className="flex items-center gap-1.5 w-full sm:w-auto sm:justify-end">
              <div
                className="inline-flex items-center gap-0.5 rounded-md border border-border-control/45 bg-surface-subtle p-0.5 shrink-0"
                role="group"
                aria-label="Diff view layout"
              >
                <ActionTooltip label="Unified view">
                  <button
                    type="button"
                    aria-label="Unified view"
                    aria-pressed={viewLayout === 'unified'}
                    onClick={() => setViewLayout('unified')}
                    className={`h-8 w-8 inline-flex items-center justify-center rounded-[5px] transition-colors ${
                      viewLayout === 'unified'
                        ? 'bg-card text-foreground shadow-[var(--shadow-bench)]'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Rows2 className="w-3.5 h-3.5" />
                  </button>
                </ActionTooltip>
                <ActionTooltip label="Side-by-side view">
                  <button
                    type="button"
                    aria-label="Side-by-side view"
                    aria-pressed={viewLayout === 'side-by-side'}
                    onClick={() => setViewLayout('side-by-side')}
                    className={`h-8 w-8 inline-flex items-center justify-center rounded-[5px] transition-colors ${
                      viewLayout === 'side-by-side'
                        ? 'bg-card text-foreground shadow-[var(--shadow-bench)]'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Columns2 className="w-3.5 h-3.5" />
                  </button>
                </ActionTooltip>
              </div>

              <ActionTooltip label="Clear both PDFs">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Clear both PDFs"
                  onClick={handleResetAll}
                  className="text-muted-foreground hover:text-destructive-ink"
                >
                  <RotateCcw className="size-4" />
                </Button>
              </ActionTooltip>

              <CustomizeToggle
                open={customizeOpen}
                onToggle={() => setCustomizeOpen((o) => !o)}
                controlsId="compare-customize-panel"
                modifiedCount={modifiedCustomCount}
                className="ml-auto sm:ml-0"
              />
            </div>
          </div>

          {!isMobile && (
            <CollapsiblePanel open={customizeOpen} id="compare-customize-panel">
              <div className="px-4 py-4 sm:px-5 bg-surface-subtle/45">{customizeContent}</div>
            </CollapsiblePanel>
          )}

          <div className="p-4 sm:p-5 space-y-4">
            {slotA.pages.length !== slotB.pages.length && (
              <p className="inline-flex items-start gap-2 text-xs font-medium text-warning-ink">
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                <span>
                  Page count differs: Original has {slotA.pages.length}{' '}
                  {slotA.pages.length === 1 ? 'page' : 'pages'} and Revised has{' '}
                  {slotB.pages.length} {slotB.pages.length === 1 ? 'page' : 'pages'}.
                </span>
              </p>
            )}

            {/* Identical Confirmation OR Single Paginated Difference Box */}
            {summary.identical ? (
              <p className="inline-flex items-center gap-2 text-sm font-medium text-success-ink py-1">
                <FileCheck2 className="w-4 h-4 shrink-0" />
                <span>
                  No text differences found across {summary.pagesACount}{' '}
                  {summary.pagesACount === 1 ? 'page' : 'pages'} with the active options.
                </span>
              </p>
            ) : activeSection ? (
              <section
                className="border border-border-subtle rounded-lg bg-background overflow-hidden"
                aria-label={activeSection.label}
              >
                {(() => {
                  const badge = getStatusBadge(
                    activeSection.status,
                    activeSection.addedCount,
                    activeSection.removedCount,
                    unitLabel
                  );

                  return (
                    <>
                      <div className="px-3 py-2 border-b border-border-subtle bg-surface-subtle/60 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-mono font-semibold text-foreground whitespace-nowrap shrink-0">
                            {activeSection.label}
                          </span>
                          <span className={`text-[11px] font-mono px-2 py-0.5 rounded border whitespace-nowrap ${badge.cls}`}>
                            {activeSection.status === 'added'
                              ? `+${activeSection.addedCount}`
                              : activeSection.status === 'removed'
                                ? `-${activeSection.removedCount}`
                                : activeSection.status === 'unchanged'
                                  ? 'Same'
                                  : `+${activeSection.addedCount} / -${activeSection.removedCount}`}
                            <span className="hidden sm:inline"> {unitLabel}</span>
                          </span>
                        </div>

                        {totalSections > 1 && (
                          <ItemPageNavigator
                            current={clampedIdx + 1}
                            total={totalSections}
                            prevLabel="Previous page"
                            nextLabel="Next page"
                            onChange={(next) => setActiveSectionIdx(next - 1)}
                          />
                        )}
                      </div>

                      {activeSection.status === 'unchanged' ? (
                        <p className="p-4 text-xs font-mono text-muted-foreground">
                          Extracted text matches on this page.
                        </p>
                      ) : (
                        <div className="ph-no-capture">
                          {viewLayout === 'unified' ? (
                            <UnifiedSectionBody changes={activeSection.changes} granularity={granularity} />
                          ) : (
                            <SideBySideSectionBody
                              changes={activeSection.changes}
                              granularity={granularity}
                              hasPageA={activeSection.hasPageA}
                              hasPageB={activeSection.hasPageB}
                            />
                          )}
                        </div>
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
            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border-subtle">
              <Button type="button" variant="outline" size="sm" onClick={handleCopyReport} className="min-h-[40px]">
                {copied ? <Check className="size-4 text-success-ink" /> : <Copy className="size-4" />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => handleDownloadReport('txt')} className="min-h-[40px]">
                <FileText className="size-4" />
                .TXT
              </Button>
              <Button type="button" size="sm" onClick={() => handleDownloadReport('md')} className="min-h-[40px]">
                <Download className="size-4" />
                Download .MD
              </Button>
            </div>
          </div>
        </div>
      )}

      {isMobile && (
        <AppDrawer
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          title="Customize comparison"
          description="Choose compare scope, diff detail, and matching filters."
        >
          {customizeContent}
        </AppDrawer>
      )}
    </div>
  );
};

export default ComparePdfTool;
