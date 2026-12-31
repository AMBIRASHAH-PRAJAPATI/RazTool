import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ActionTooltip } from '@/components/ui/tooltip';
import { renderSinglePdfPagePreview } from '@/lib/pdfJsLoader';
import {
  resolvePdfPageScope,
  type PdfPageScopeMode,
  type PdfPageScopeState,
} from '@/lib/pdfPageRanges';
import { useObjectUrl } from '@/lib/useObjectUrl';

interface ItemPageNavigatorProps {
  current: number;
  total: number;
  loading?: boolean;
  labelPrefix?: string;
  prevLabel?: string;
  nextLabel?: string;
  onChange: (next: number) => void;
}

/**
 * Shared Prev / Next item switcher: hides Previous on item 1 and hides Next on the last item.
 */
export function ItemPageNavigator({
  current,
  total,
  loading = false,
  labelPrefix,
  prevLabel = 'Previous',
  nextLabel = 'Next',
  onChange,
}: ItemPageNavigatorProps) {
  if (total <= 1) {
    return (
      <span className="text-xs font-mono text-muted-foreground">
        {labelPrefix ? `${labelPrefix} 1 of 1` : '1 / 1'}
      </span>
    );
  }

  return (
    <div className="inline-flex items-center gap-1.5 shrink-0">
      {current > 1 && (
        <ActionTooltip label={prevLabel}>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => onChange(Math.max(1, current - 1))}
            aria-label={prevLabel}
            className="h-11 w-11 p-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
        </ActionTooltip>
      )}
      <span className="text-xs font-mono text-foreground min-w-[68px] text-center px-1">
        {labelPrefix ? `${labelPrefix} ${current} / ${total}` : `${current} / ${total}`}
      </span>
      {current < total && (
        <ActionTooltip label={nextLabel}>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => onChange(Math.min(total, current + 1))}
            aria-label={nextLabel}
            className="h-11 w-11 p-0"
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
        </ActionTooltip>
      )}
    </div>
  );
}

interface PdfPageNavigatorProps {
  page: number;
  pageCount: number;
  loading?: boolean;
  onChangePage: (nextPage: number) => void;
}

/** Compact Prev / Next page switcher shared across multi-page PDF tool previews. */
export function PdfPageNavigator({
  page,
  pageCount,
  loading = false,
  onChangePage,
}: PdfPageNavigatorProps) {
  return (
    <ItemPageNavigator
      current={page}
      total={pageCount}
      loading={loading}
      labelPrefix="Page"
      prevLabel="Previous PDF page"
      nextLabel="Next PDF page"
      onChange={onChangePage}
    />
  );
}

interface PdfPageScopeSelectorProps {
  pageCount: number;
  scope: PdfPageScopeState;
  onChange: (next: PdfPageScopeState) => void;
  onClearError?: () => void;
}

/** Shared 3-mode page target selector: All, Custom (individual page toggles), and Page Range (`1-4, 6`). */
export function PdfPageScopeSelector({
  pageCount,
  scope,
  onChange,
  onClearError,
}: PdfPageScopeSelectorProps) {
  const togglePage = (p: number) => {
    const exists = scope.selectedPages.includes(p);
    const nextPages = exists
      ? scope.selectedPages.filter((x) => x !== p)
      : [...scope.selectedPages, p].sort((a, b) => a - b);
    onChange({ ...scope, selectedPages: nextPages });
    onClearError?.();
  };

  const switchMode = (nextMode: PdfPageScopeMode) => {
    if (nextMode === scope.mode) return;
    onChange({
      mode: nextMode,
      selectedPages: nextMode === 'selected' ? [] : scope.selectedPages,
      customText: `1-${pageCount}`,
    });
    onClearError?.();
  };

  const resolved = resolvePdfPageScope(scope, pageCount);

  return (
    <div className="space-y-2.5 pt-2 border-t border-border/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-mono text-muted-foreground">Target pages</span>
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold border ${
            resolved.error
              ? 'bg-destructive/15 text-destructive border-destructive/40'
              : 'bg-primary text-primary-foreground border-foreground/20'
          }`}
        >
          {resolved.error
            ? `${resolved.pages.length} of ${pageCount} selected`
            : `${resolved.pages.length} of ${pageCount} pages selected`}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-card p-1">
        {([
          { id: 'all', label: `All (${pageCount})` },
          { id: 'selected', label: 'Custom' },
          { id: 'custom', label: 'Page range' },
        ] as { id: PdfPageScopeMode; label: string }[]).map((opt) => (
          <button
            key={opt.id}
            type="button"
            aria-pressed={scope.mode === opt.id}
            onClick={() => switchMode(opt.id)}
            className={`min-h-[36px] px-2 text-xs font-mono rounded-sm transition-colors ${
              scope.mode === opt.id
                ? 'bg-accent text-accent-foreground font-semibold'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {scope.mode === 'selected' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-muted-foreground">
              Click page numbers to include:
            </span>
            {scope.selectedPages.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  onChange({ ...scope, selectedPages: [] });
                  onClearError?.();
                }}
                className="h-8 text-xs font-mono"
              >
                Clear
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded border border-border bg-card">
            {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => {
              const active = scope.selectedPages.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={active}
                  onClick={() => togglePage(p)}
                  className={`min-w-[36px] h-9 px-2 text-xs font-mono rounded border transition-colors ${
                    active
                      ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                      : 'bg-background text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {scope.mode === 'custom' && (
        <div className="space-y-1.5">
          <span className="text-[11px] font-mono text-muted-foreground block">
            Enter page numbers or ranges (e.g. 1-3 or 1, 3, {pageCount}):
          </span>
          <input
            type="text"
            value={scope.customText}
            onChange={(e) => {
              onChange({ ...scope, customText: e.target.value });
              onClearError?.();
            }}
            placeholder={`e.g. 1-4 or 1, 3, ${pageCount}`}
            aria-invalid={Boolean(resolved.error)}
            className={`w-full h-10 px-3 text-xs font-mono bg-card border rounded-md ${
              resolved.error ? 'border-destructive focus-visible:outline-destructive' : 'border-border'
            }`}
          />
        </div>
      )}

      {resolved.error && (
        <p role="alert" className="text-xs font-mono font-medium text-destructive bg-destructive/10 border border-destructive/30 rounded px-2.5 py-1.5">
          {resolved.error}
        </p>
      )}
    </div>
  );
}

interface PdfOutputPreviewProps {
  blob: Blob;
  label?: string;
}

/** Renders an inspectable page-by-page preview of an exported PDF Blob inside the result card. */
export function PdfOutputPreview({ blob, label = 'Output preview' }: PdfOutputPreviewProps) {
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [pageDims, setPageDims] = useState({ w: 0, h: 0 });
  const [loading, setLoading] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const preview = useObjectUrl();

  useEffect(() => {
    setPage(1);
  }, [blob]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPreviewError(false);

    const file = new File([blob], 'output.pdf', { type: 'application/pdf' });
    renderSinglePdfPagePreview(file, page, 560)
      .then((info) => {
        if (cancelled) {
          if (info.thumbUrl) URL.revokeObjectURL(info.thumbUrl);
          return;
        }
        setPageCount(info.pageCount);
        setPageDims({ w: info.widthPt, h: info.heightPt });
        if (info.thumbUrl) preview.setUrl(info.thumbUrl);
        else preview.clear();
      })
      .catch(() => {
        if (!cancelled) setPreviewError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [blob, page]);

  if (previewError) return null;

  return (
    <div
      className="space-y-2.5"
      onKeyDown={(e) => {
        if (pageCount <= 1) return;
        if (e.key === 'ArrowLeft' && page > 1) {
          e.preventDefault();
          setPage((p) => Math.max(1, p - 1));
        } else if (e.key === 'ArrowRight' && page < pageCount) {
          e.preventDefault();
          setPage((p) => Math.min(pageCount, p + 1));
        }
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground min-w-0">
          <span className="truncate">{label}</span>
          {pageDims.w > 0 && (
            <span className="hidden sm:inline tabular-nums shrink-0">
              · {pageDims.w}×{pageDims.h} pt
            </span>
          )}
          {loading && <Spinner size="xs" className="text-foreground shrink-0" />}
        </div>
        {pageCount > 0 && (
          <span
            aria-label={`Page ${page} of ${pageCount}`}
            className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums shrink-0"
          >
            {page} / {pageCount}
          </span>
        )}
      </div>

      <div className="relative flex items-center justify-center rounded-lg bg-surface-sunken px-12 sm:px-14 py-4 min-h-[240px]">
        {pageCount > 1 && (
          <ActionTooltip label="Previous page">
            <button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="absolute left-2 top-1/2 -translate-y-1/2 z-10 inline-flex size-10 sm:size-11 items-center justify-center rounded-full border border-border-control/55 bg-surface-elevated/95 text-foreground shadow-[var(--shadow-bench)] transition-[opacity,transform,border-color,background-color] hover:border-border-strong hover:bg-card active:scale-95 disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-ring"
            >
              <ChevronLeft className="size-4 sm:size-5" />
            </button>
          </ActionTooltip>
        )}

        {preview.url ? (
          <img
            src={preview.url}
            alt={`Exported PDF page ${page}`}
            className="max-h-[380px] sm:max-h-[440px] max-w-full w-auto rounded-[3px] bg-white shadow-[var(--shadow-bench)] block"
          />
        ) : (
          <div className="h-44 flex items-center justify-center text-xs font-mono text-muted-foreground">
            Rendering preview…
          </div>
        )}

        {pageCount > 1 && (
          <ActionTooltip label="Next page">
            <button
              type="button"
              disabled={loading || page >= pageCount}
              onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              aria-label="Next page"
              className="absolute right-2 top-1/2 -translate-y-1/2 z-10 inline-flex size-10 sm:size-11 items-center justify-center rounded-full border border-border-control/55 bg-surface-elevated/95 text-foreground shadow-[var(--shadow-bench)] transition-[opacity,transform,border-color,background-color] hover:border-border-strong hover:bg-card active:scale-95 disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-ring"
            >
              <ChevronRight className="size-4 sm:size-5" />
            </button>
          </ActionTooltip>
        )}
      </div>
    </div>
  );
}

export interface PdfPageItemSummary {
  pageNum: number;
  count: number;
}

/**
 * Groups placed overlays (signatures, redaction boxes) by page number in ascending order.
 */
export function summarizePdfItemsByPage<T extends { pageNum: number }>(
  items: T[]
): PdfPageItemSummary[] {
  const counts = new Map<number, number>();
  for (const item of items) {
    counts.set(item.pageNum, (counts.get(item.pageNum) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([pageNum, count]) => ({ pageNum, count }));
}

interface PdfPageSummaryDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  summaryLabel: string;
  emptyLabel: string;
  activePage: number;
  entries: PdfPageItemSummary[];
  onJumpPage: (pageNum: number) => void;
  onClearPage?: (pageNum: number) => void;
}

/**
 * Reusable top-right corner summary pill and right-to-left slide-over drawer
 * inside a `relative overflow-hidden` PDF stage container.
 */
export function PdfPageSummaryDrawer({
  open,
  onOpenChange,
  summaryLabel,
  emptyLabel,
  activePage,
  entries,
  onJumpPage,
  onClearPage,
}: PdfPageSummaryDrawerProps) {
  return (
    <>
      <div className="absolute top-2.5 right-2.5 z-10">
        <ActionTooltip label={`Open to get details (${summaryLabel})`} side="left">
          <button
            type="button"
            aria-label={`Open page details (${summaryLabel})`}
            aria-expanded={open}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOpenChange(true);
            }}
            className="min-h-[40px] w-10 rounded-md border border-border bg-card/95 backdrop-blur-sm text-foreground shadow-sm inline-flex items-center justify-center hover:bg-accent transition-colors"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
          </button>
        </ActionTooltip>
      </div>

      {open && (
        <div
          aria-hidden="true"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onOpenChange(false);
          }}
          className="absolute inset-0 z-20 bg-foreground/15"
        />
      )}

      <aside
        aria-label={summaryLabel}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-y-0 right-0 z-30 w-full sm:w-[44%] sm:min-w-[235px] bg-card border-l border-border shadow-xl flex flex-col transition-transform duration-200 ease-out ${
          open ? 'translate-x-0 pointer-events-auto' : 'translate-x-full pointer-events-none'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-border bg-secondary/40">
          <button
            type="button"
            aria-label="Close summary drawer"
            onClick={() => onOpenChange(false)}
            className="min-h-[40px] px-2.5 rounded border border-border bg-card text-xs font-mono inline-flex items-center justify-center hover:bg-accent transition-colors shrink-0"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono font-semibold text-foreground truncate">
            {summaryLabel}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {entries.length === 0 ? (
            <p className="text-xs font-mono text-muted-foreground text-center py-6">
              {emptyLabel}
            </p>
          ) : (
            entries.map((entry) => {
              const isCurrent = entry.pageNum === activePage;
              return (
                <div
                  key={entry.pageNum}
                  className={`flex items-center gap-1.5 rounded border px-2 py-1 ${
                    isCurrent
                      ? 'bg-accent/70 border-primary text-foreground'
                      : 'bg-background border-border text-foreground'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onJumpPage(entry.pageNum);
                      onOpenChange(false);
                    }}
                    className="flex-1 min-h-[38px] text-left px-1.5 text-xs font-mono hover:underline"
                  >
                    <span className="font-semibold">{entry.count}</span> on page{' '}
                    <span className="font-semibold">{entry.pageNum}</span>
                  </button>
                  {onClearPage && (
                    <button
                      type="button"
                      aria-label={`Clear page ${entry.pageNum}`}
                      onClick={() => onClearPage(entry.pageNum)}
                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>
    </>
  );
}
