import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Download,
  FileText,
  Files,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { triggerDownload } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { SegmentedControl } from '@/components/ui/segmented';
import { ProcessingStageOverlay, type ProcessingStage } from '@/components/ui/processing-overlay';
import { ActionTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { MAX_MEDIA_FILE_BYTES } from '@/lib/audioUtils';
import {
  MAX_PDF_PAGES,
  renderPdfThumbnails,
  validatePdfFile,
} from '@/lib/pdfJsLoader';
import {
  commitReorderStep,
  moveArrayItem,
  resolveOptionalPageRange,
  undoReorderStep,
  type ReorderHistoryState,
} from '@/lib/pdfPageRanges';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';
import { VisualPageBoard, type BoardPageItem } from './VisualPageBoard';

interface SourcePdf {
  id: string;
  file: File;
  pageCount: number;
  pageRange: string;
  thumbUrl?: string;
}

interface MergeBoardSnapshot {
  sources: SourcePdf[];
  pages: BoardPageItem[];
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

const DEFAULT_OUTPUT_NAME = 'merged.pdf';

const MergePdfTool = () => {
  const [board, setBoard] = useState<ReorderHistoryState<MergeBoardSnapshot>>({
    items: [{ sources: [], pages: [] }],
    past: [],
  });
  const current = board.items[0];
  const sources = current.sources;
  const pages = current.pages;
  const history = board.past;

  const [viewMode, setViewMode] = useState<'files' | 'pages'>('pages');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [outputName, setOutputName] = useState(DEFAULT_OUTPUT_NAME);
  const [stripMetadata, setStripMetadata] = useState(false);
  const [loadingCount, setLoadingCount] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [isMobile, setIsMobile] = useState(false);
  const [processingStage, setProcessingStage] = useState<ProcessingStage>('engine');
  const [draftRanges, setDraftRanges] = useState<Record<string, string>>({});
  const [rangeErrors, setRangeErrors] = useState<Record<string, string>>({});

  const addInputRef = useRef<HTMLInputElement | null>(null);
  const mergeBtnRef = useRef<HTMLButtonElement | null>(null);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);
  const thumbUrlsRef = useRef<string[]>([]);
  // Persistent cache: sourceId -> (pageNum -> blob URL) so restoring pages after range changes keeps real thumbnails.
  const thumbCacheRef = useRef<Map<string, Map<number, string>>>(new Map());
  const mountedRef = useRef(true);

  const job = useToolJob<{ pageCount: number; totalInputBytes: number }>();
  const { syncSettingsKey } = job;

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const urls = thumbUrlsRef.current;
    const cache = thumbCacheRef.current;
    return () => {
      mountedRef.current = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.length = 0;
      cache.clear();
    };
  }, []);

  const settingsKey = useMemo(
    () =>
      [
        outputName.trim() || DEFAULT_OUTPUT_NAME,
        stripMetadata ? 'strip' : 'keep',
        pages.map((p) => `${p.sourceId}:${p.sourcePageNum}:${p.rotation}`).join(','),
      ].join('|'),
    [outputName, stripMetadata, pages]
  );

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const commitState = useCallback(
    (updater: (prev: MergeBoardSnapshot) => MergeBoardSnapshot) => {
      setBoard((prev) => commitReorderStep(prev, (arr) => [updater(arr[0])]));
    },
    []
  );

  const hasRangeError = useMemo(
    () => sources.some((s) => Boolean(resolveOptionalPageRange(s.pageRange, s.pageCount).error)),
    [sources]
  );

  const modifiedCustomCount = useMemo(() => {
    let n = 0;
    if (outputName.trim() && outputName.trim() !== DEFAULT_OUTPUT_NAME) n += 1;
    if (stripMetadata) n += 1;
    n += sources.filter((s) => s.pageRange.trim().length > 0).length;
    return n;
  }, [outputName, stripMetadata, sources]);

  const totalInputBytes = useMemo(
    () => sources.reduce((acc, s) => acc + s.file.size, 0),
    [sources]
  );

  const busy = job.processing || loadingCount;
  const hasFreshResult = Boolean(job.snapshot && !job.isStale);

  const handleAddFiles = useCallback(
    async (incoming: File[]) => {
      if (incoming.length === 0) return;
      job.setError('');

      const nextTotal = totalInputBytes + incoming.reduce((acc, f) => acc + f.size, 0);
      if (nextTotal > MAX_MEDIA_FILE_BYTES) {
        const msg = 'Total combined PDF size exceeds the 250 MB browser limit.';
        job.setError(msg);
        toast.error(msg, { id: 'merge-error' });
        return;
      }

      for (const file of incoming) {
        const err = validatePdfFile(file);
        if (err) {
          const msg = `"${file.name}": ${err}`;
          job.setError(msg);
          toast.error(msg, { id: 'merge-error' });
          return;
        }
      }

      setLoadingCount(true);
      try {
        const { PDFDocument } = await import('pdf-lib');
        const newSources: SourcePdf[] = [];
        const newPages: BoardPageItem[] = [];

        for (const file of incoming) {
          try {
            const buf = await file.arrayBuffer();
            const doc = await PDFDocument.load(buf);
            const count = doc.getPageCount();
            const sourceId = makeId('src');
            newSources.push({ id: sourceId, file, pageCount: count, pageRange: '' });

            const canThumb = count <= MAX_PDF_PAGES;
            for (let p = 1; p <= count; p++) {
              newPages.push({
                id: makeId('pg'),
                sourceId,
                sourceFile: file,
                sourceName: file.name,
                sourcePageNum: p,
                rotation: 0,
                thumbLoading: canThumb,
              });
            }
          } catch {
            const msg = `"${file.name}": Could not read PDF. Encrypted or corrupted files cannot be merged in the browser.`;
            job.setError(msg);
            toast.error(msg, { id: 'merge-error' });
            return;
          }
        }

        toast.dismiss('merge-error');
        commitState((prev) => ({
          sources: [...prev.sources, ...newSources],
          pages: [...prev.pages, ...newPages],
        }));
        setAnnouncement(
          `Added ${plural(newSources.length, 'PDF')} (${plural(newPages.length, 'page')}).`
        );

        // Render real thumbnails for EVERY page in background without blocking interaction.
        for (const src of newSources) {
          if (src.pageCount > MAX_PDF_PAGES) continue;
          try {
            const thumbs = await renderPdfThumbnails(src.file, 260, () => !mountedRef.current);
            if (!mountedRef.current) {
              thumbs.forEach((t) => {
                if (t.thumbUrl) URL.revokeObjectURL(t.thumbUrl);
              });
              break;
            }
            const thumbMap = new Map(thumbs.map((t) => [t.pageNum, t.thumbUrl]));
            thumbCacheRef.current.set(src.id, thumbMap);
            thumbs.forEach((t) => {
              if (t.thumbUrl) thumbUrlsRef.current.push(t.thumbUrl);
            });
            const cover = thumbMap.get(1);

            setBoard((prev) => {
              const patchSnap = (snap: MergeBoardSnapshot): MergeBoardSnapshot => ({
                sources: snap.sources.map((s) =>
                  s.id === src.id && cover ? { ...s, thumbUrl: cover } : s
                ),
                pages: snap.pages.map((pg) =>
                  pg.sourceId === src.id
                    ? {
                        ...pg,
                        thumbUrl: thumbMap.get(pg.sourcePageNum) ?? pg.thumbUrl,
                        thumbLoading: false,
                      }
                    : pg
                ),
              });
              return {
                items: [patchSnap(prev.items[0])],
                past: prev.past.map((arr) => [patchSnap(arr[0])]),
              };
            });
          } catch {
            // Stop shimmer cleanly on thumbnail render failure.
            setBoard((prev) => {
              const clearLoading = (snap: MergeBoardSnapshot): MergeBoardSnapshot => ({
                ...snap,
                pages: snap.pages.map((pg) =>
                  pg.sourceId === src.id ? { ...pg, thumbLoading: false } : pg
                ),
              });
              return {
                items: [clearLoading(prev.items[0])],
                past: prev.past.map((arr) => [clearLoading(arr[0])]),
              };
            });
          }
        }
      } finally {
        if (mountedRef.current) setLoadingCount(false);
      }
    },
    [commitState, job, totalInputBytes]
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0 || busy) return;
    job.setError('');
    setSelectedIds(new Set());
    setRangeErrors({});
    const prevTop = history[history.length - 1]?.[0];
    if (prevTop) {
      const nextDrafts: Record<string, string> = {};
      prevTop.sources.forEach((s) => {
        nextDrafts[s.id] = s.pageRange;
      });
      setDraftRanges(nextDrafts);
    }
    setBoard((prev) => undoReorderStep(prev));
    setAnnouncement('Undid last change.');
  }, [history, busy, job]);

  const handleReverse = () => {
    if (busy) return;
    if (viewMode === 'files' && sources.length >= 2) {
      commitState((prev) => {
        const revSources = [...prev.sources].reverse();
        const revPages = revSources.flatMap((s) => prev.pages.filter((p) => p.sourceId === s.id));
        return { sources: revSources, pages: revPages };
      });
      setAnnouncement('Reversed PDF order.');
    } else if (pages.length >= 2) {
      commitState((prev) => ({ ...prev, pages: [...prev.pages].reverse() }));
      setAnnouncement('Reversed page order.');
    }
  };

  const handleReorderPages = useCallback(
    (fromId: string, toId: string) => {
      commitState((prev) => {
        const fromIdx = prev.pages.findIndex((p) => p.id === fromId);
        const toIdx = prev.pages.findIndex((p) => p.id === toId);
        if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return prev;
        setAnnouncement(`Moved page ${fromIdx + 1} to position ${toIdx + 1}.`);
        return { ...prev, pages: moveArrayItem(prev.pages, fromIdx, toIdx) };
      });
    },
    [commitState]
  );

  const handleMovePageRelative = useCallback(
    (id: string, delta: -1 | 1) => {
      commitState((prev) => {
        const idx = prev.pages.findIndex((p) => p.id === id);
        const target = idx + delta;
        if (idx < 0 || target < 0 || target >= prev.pages.length) return prev;
        setAnnouncement(`Moved page ${idx + 1} to position ${target + 1}.`);
        return { ...prev, pages: moveArrayItem(prev.pages, idx, target) };
      });
    },
    [commitState]
  );

  const handleRotatePages = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      commitState((prev) => ({
        ...prev,
        pages: prev.pages.map((p) =>
          idSet.has(p.id) ? { ...p, rotation: (((p.rotation + 90) % 360) as 0 | 90 | 180 | 270) } : p
        ),
      }));
      setAnnouncement(`Rotated ${plural(ids.length, 'page')} 90 degrees.`);
    },
    [commitState]
  );

  const handleDuplicatePage = useCallback(
    (id: string) => {
      commitState((prev) => {
        const idx = prev.pages.findIndex((p) => p.id === id);
        if (idx < 0) return prev;
        const copy: BoardPageItem = { ...prev.pages[idx], id: makeId('pg') };
        const next = [...prev.pages];
        next.splice(idx + 1, 0, copy);
        setAnnouncement(`Duplicated page ${idx + 1}.`);
        return { ...prev, pages: next };
      });
    },
    [commitState]
  );

  const handleDeletePages = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      const removedCount = ids.length;
      commitState((prev) => {
        const nextPages = prev.pages.filter((p) => !idSet.has(p.id));
        const usedIds = new Set(nextPages.map((p) => p.sourceId));
        return {
          sources: prev.sources.filter((s) => usedIds.has(s.id)),
          pages: nextPages,
        };
      });
      setSelectedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      setAnnouncement(`Removed ${plural(removedCount, 'page')}.`);
      toast.info(`Removed ${plural(removedCount, 'page')}`, {
        actionLabel: 'Undo',
        onAction: () => {
          setBoard((prev) => undoReorderStep(prev));
          setAnnouncement('Restored removed pages.');
        },
      });
    },
    [commitState]
  );

  const handleRemoveSource = (sourceId: string) => {
    const target = sources.find((s) => s.id === sourceId);
    commitState((prev) => ({
      sources: prev.sources.filter((s) => s.id !== sourceId),
      pages: prev.pages.filter((p) => p.sourceId !== sourceId),
    }));
    toast.info(`Removed ${target?.file.name ?? 'PDF'}`, {
      actionLabel: 'Undo',
      onAction: () => setBoard((prev) => undoReorderStep(prev)),
    });
  };

  const handleMoveSource = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sources.length) return;
    commitState((prev) => {
      const nextSources = moveArrayItem(prev.sources, index, target);
      const nextPages = nextSources.flatMap((s) => prev.pages.filter((p) => p.sourceId === s.id));
      return { sources: nextSources, pages: nextPages };
    });
  };

  const handleApplyRange = (sourceId: string, overrideText?: string) => {
    const src = sources.find((s) => s.id === sourceId);
    if (!src) return;
    const raw = overrideText ?? draftRanges[sourceId] ?? src.pageRange;
    const trimmed = raw.trim();
    const resolved = resolveOptionalPageRange(trimmed, src.pageCount);

    if (resolved.error) {
      setRangeErrors((prev) => ({ ...prev, [sourceId]: resolved.error! }));
      return;
    }

    setRangeErrors((prev) => {
      if (!(sourceId in prev)) return prev;
      const next = { ...prev };
      delete next[sourceId];
      return next;
    });
    setDraftRanges((prev) => ({ ...prev, [sourceId]: trimmed }));

    const cachedThumbs = thumbCacheRef.current.get(sourceId);
    commitState((prev) => {
      const nextSources = prev.sources.map((s) =>
        s.id === sourceId ? { ...s, pageRange: trimmed } : s
      );
      const existingByNum = new Map<number, BoardPageItem>();
      for (const p of prev.pages) {
        if (p.sourceId === sourceId && !existingByNum.has(p.sourcePageNum)) {
          existingByNum.set(p.sourcePageNum, p);
        }
      }
      const rebuiltForSrc: BoardPageItem[] = resolved.pages.map((num) => {
        const match = existingByNum.get(num);
        const cachedThumb = cachedThumbs?.get(num);
        if (match) {
          return match.thumbUrl ? match : { ...match, thumbUrl: cachedThumb, thumbLoading: false };
        }
        return {
          id: makeId('pg'),
          sourceId,
          sourceFile: src.file,
          sourceName: src.file.name,
          sourcePageNum: num,
          rotation: 0,
          thumbUrl: cachedThumb,
          thumbLoading: false,
        };
      });
      const firstIdx = prev.pages.findIndex((p) => p.sourceId === sourceId);
      const withoutSrc = prev.pages.filter((p) => p.sourceId !== sourceId);
      const insertAt = firstIdx < 0 ? withoutSrc.length : Math.min(firstIdx, withoutSrc.length);
      withoutSrc.splice(insertAt, 0, ...rebuiltForSrc);
      return { sources: nextSources, pages: withoutSrc };
    });
    setAnnouncement(
      trimmed
        ? `Applied range ${trimmed} (${plural(resolved.pages.length, 'page')}) for ${src.file.name}.`
        : `Showing all ${plural(src.pageCount, 'page')} for ${src.file.name}.`
    );
    toast.success(
      trimmed
        ? `Applied pages ${trimmed} (${plural(resolved.pages.length, 'page')})`
        : `Restored all ${plural(src.pageCount, 'page')}`,
      { id: `range-${sourceId}` }
    );
  };

  const handleResetDefaults = () => {
    setOutputName(DEFAULT_OUTPUT_NAME);
    setStripMetadata(false);
    setDraftRanges({});
    setRangeErrors({});
    const hasFiltered = sources.some((s) => s.pageRange.trim().length > 0);
    if (hasFiltered) {
      commitState((prev) => {
        const nextSources = prev.sources.map((s) => ({ ...s, pageRange: '' }));
        const nextPages: BoardPageItem[] = [];
        for (const s of nextSources) {
          const cachedThumbs = thumbCacheRef.current.get(s.id);
          const existingByNum = new Map<number, BoardPageItem>();
          for (const p of prev.pages) {
            if (p.sourceId === s.id && !existingByNum.has(p.sourcePageNum)) {
              existingByNum.set(p.sourcePageNum, p);
            }
          }
          for (let num = 1; num <= s.pageCount; num++) {
            const match = existingByNum.get(num);
            const cachedThumb = cachedThumbs?.get(num);
            nextPages.push(
              match
                ? match.thumbUrl
                  ? match
                  : { ...match, thumbUrl: cachedThumb, thumbLoading: false }
                : {
                    id: makeId('pg'),
                    sourceId: s.id,
                    sourceFile: s.file,
                    sourceName: s.file.name,
                    sourcePageNum: num,
                    rotation: 0,
                    thumbUrl: cachedThumb,
                    thumbLoading: false,
                  }
            );
          }
        }
        return { sources: nextSources, pages: nextPages };
      });
    }
    toast.info('Reset options to defaults');
  };

  const handleClearAll = () => {
    if (sources.length === 0) return;
    const prevSnapshot = current;
    const prevHistory = history;
    job.clearResult();
    job.setError('');
    toast.dismiss('merge-error');
    setSelectedIds(new Set());
    setDraftRanges({});
    setRangeErrors({});
    setBoard({ items: [{ sources: [], pages: [] }], past: [] });
    toast.info('Cleared all PDFs', {
      actionLabel: 'Undo',
      onAction: () => {
        setBoard({ items: [prevSnapshot], past: prevHistory });
        setAnnouncement('Restored cleared PDFs.');
      },
    });
  };

  const handleMerge = async () => {
    if (pages.length === 0) {
      job.setError('Add at least one PDF page to export.');
      return;
    }
    if (hasRangeError) {
      job.setError('Fix the highlighted page range in Customize before merging.');
      setCustomizeOpen(true);
      return;
    }

    const safeName = (outputName.trim() || DEFAULT_OUTPUT_NAME).replace(/\.pdf$/i, '') + '.pdf';
    setProcessingStage('engine');

    const snap = await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${plural(pages.length, 'page')}`,
      filename: safeName,
      verifyKind: 'pdf',
      meta: { pageCount: pages.length, totalInputBytes },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        setStatus('Loading PDF engine…');
        const { PDFDocument, degrees } = await import('pdf-lib');
        if (isCancelled()) return new Blob();

        setProcessingStage('process');
        const merged = await PDFDocument.create();
        const docCache = new Map<string, Awaited<ReturnType<typeof PDFDocument.load>>>();

        for (let i = 0; i < pages.length; i++) {
          if (isCancelled()) return new Blob();
          const pg = pages[i];
          setStatus(`Adding page ${i + 1} of ${pages.length}…`);

          let srcDoc = docCache.get(pg.sourceId);
          if (!srcDoc) {
            const bytes = await pg.sourceFile.arrayBuffer();
            srcDoc = await PDFDocument.load(bytes);
            docCache.set(pg.sourceId, srcDoc);
          }

          const [copied] = await merged.copyPages(srcDoc, [pg.sourcePageNum - 1]);
          if (pg.rotation !== 0) {
            const existing = copied.getRotation().angle ?? 0;
            copied.setRotation(degrees((existing + pg.rotation) % 360));
          }
          merged.addPage(copied);
          setProgress(Math.round(((i + 1) / pages.length) * 92));
        }

        if (stripMetadata) {
          merged.setTitle('');
          merged.setAuthor('');
          merged.setSubject('');
          merged.setKeywords([]);
          merged.setProducer('');
          merged.setCreator('RazWebTools');
        }

        setProcessingStage('verify');
        setStatus('Saving and checking merged PDF…');
        const saved = await merged.save();
        setProgress(100);
        return new Blob([new Uint8Array(saved)], { type: 'application/pdf' });
      },
    });

    if (snap) {
      toast.success(`Merged PDF ready (${plural(pages.length, 'page')})`);
    }
  };

  const handleCancelProcessing = () => {
    job.cancel();
    toast.info('Merge cancelled');
  };

  const lastOutcome: 'success' | 'cancelled' | 'error' | null =
    job.snapshot && !job.isStale
      ? 'success'
      : job.error === 'Processing cancelled.'
        ? 'cancelled'
        : job.error
          ? 'error'
          : null;

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
    toast.success('Download started');
  };

  const customizeContent = (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="merge-output-name" className="text-xs font-semibold text-foreground">
            Output file name
          </label>
          <Input
            id="merge-output-name"
            value={outputName}
            disabled={busy}
            onChange={(e) => setOutputName(e.target.value)}
            placeholder={DEFAULT_OUTPUT_NAME}
            className="font-mono text-xs"
          />
        </div>

        <div className="flex items-center justify-between gap-3 pt-1 sm:pt-5">
          <div className="min-w-0">
            <label htmlFor="merge-strip-meta" className="text-xs font-semibold text-foreground block">
              Remove document metadata
            </label>
            <p className="text-[11px] text-muted-foreground">
              Clears title, author, and subject fields.
            </p>
          </div>
          <Switch
            id="merge-strip-meta"
            checked={stripMetadata}
            disabled={busy}
            onCheckedChange={setStripMetadata}
          />
        </div>
      </div>

      {sources.length > 0 && (
        <div className="space-y-2.5 pt-3 border-t border-border-subtle">
          <p className="text-xs font-semibold text-foreground">Page ranges per PDF</p>
          <div className="divide-y divide-border-subtle">
            {sources.map((src) => {
              const draft = draftRanges[src.id] ?? src.pageRange;
              const isDirty = draft.trim() !== src.pageRange.trim();
              const draftErr = rangeErrors[src.id];
              const canEdit = src.pageCount > 1;
              return (
                <div
                  key={src.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-xs font-medium text-foreground">
                      {src.file.name}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {plural(src.pageCount, 'page')}
                      {src.pageRange.trim() ? ` · Applied: ${src.pageRange.trim()}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1 sm:items-end">
                    <div className="flex items-center gap-1.5">
                      <Input
                        value={draft}
                        disabled={busy || !canEdit}
                        aria-label={`Page range for ${src.file.name}`}
                        aria-invalid={Boolean(draftErr)}
                        placeholder={!canEdit ? 'Page 1 only' : `All (1-${src.pageCount})`}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraftRanges((prev) => ({ ...prev, [src.id]: val }));
                          if (rangeErrors[src.id]) {
                            setRangeErrors((prev) => {
                              const next = { ...prev };
                              delete next[src.id];
                              return next;
                            });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && canEdit) {
                            e.preventDefault();
                            handleApplyRange(src.id);
                          }
                        }}
                        className="w-full sm:w-36 font-mono text-xs"
                      />
                      {canEdit && (
                        <>
                          <ActionTooltip label="Apply page range">
                            <Button
                              type="button"
                              size="icon"
                              variant={isDirty ? 'default' : 'outline'}
                              aria-label={`Apply page range for ${src.file.name}`}
                              disabled={busy || !isDirty}
                              onClick={() => handleApplyRange(src.id)}
                            >
                              <Check className="size-4" />
                            </Button>
                          </ActionTooltip>
                          {(src.pageRange.trim() || draft.trim()) && (
                            <ActionTooltip label="Clear page range">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                aria-label={`Clear page range for ${src.file.name}`}
                                disabled={busy}
                                onClick={() => handleApplyRange(src.id, '')}
                              >
                                <X className="size-4" />
                              </Button>
                            </ActionTooltip>
                          )}
                        </>
                      )}
                    </div>
                    {draftErr && (
                      <p className="text-[11px] text-destructive-ink" role="alert">
                        {draftErr}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex justify-end pt-2 border-t border-border-subtle">
        <Button type="button" variant="ghost" size="sm" onClick={handleResetDefaults}>
          Reset defaults
        </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Single hidden file input triggered by toolbar + Add and grid + Add PDFs */}
      <input
        ref={addInputRef}
        type="file"
        multiple
        accept="application/pdf,.pdf"
        disabled={busy}
        className="hidden"
        onChange={(e) => {
          handleAddFiles(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />

      {sources.length === 0 ? (
        <div className="space-y-3">
          <FileDropzone
            accept="application/pdf,.pdf"
            multiple
            kind="pdf"
            disabled={loadingCount}
            title={loadingCount ? 'Reading PDF pages…' : 'Drop PDF files here or click to browse'}
            formatsHint="PDF"
            limitHint="Up to 250 MB combined"
            onFiles={handleAddFiles}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      ) : (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          {/* Background locked with inert + aria-hidden whenever ProcessingStageOverlay is open */}
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Single flat smart-default toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <SegmentedControl
                  value={viewMode}
                  onValueChange={setViewMode}
                  ariaLabel="View mode"
                  size="sm"
                  options={[
                    { value: 'files', label: 'Files' },
                    { value: 'pages', label: 'Pages' },
                  ]}
                />
                <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                  {plural(sources.length, 'file')} · {plural(pages.length, 'page')} ·{' '}
                  {formatBytes(totalInputBytes)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Add more PDFs">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Add more PDFs"
                      disabled={busy}
                      onClick={() => addInputRef.current?.click()}
                    >
                      <Plus className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Undo last change">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Undo last change"
                      disabled={busy || history.length === 0}
                      onClick={handleUndo}
                    >
                      <Undo2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Reverse order">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Reverse order"
                      disabled={busy || (viewMode === 'files' ? sources.length < 2 : pages.length < 2)}
                      onClick={handleReverse}
                    >
                      <ArrowUpDown className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Clear all PDFs">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Clear all PDFs"
                      disabled={busy}
                      onClick={handleClearAll}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((o) => !o)}
                  controlsId="merge-customize-panel"
                  modifiedCount={modifiedCustomCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult ? (
                  <Button
                    ref={downloadBtnRef}
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download PDF
                  </Button>
                ) : (
                  <Button
                    ref={mergeBtnRef}
                    type="button"
                    loading={job.processing}
                    disabled={busy || pages.length === 0 || hasRangeError}
                    onClick={handleMerge}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <Files className="size-4" />}
                    {`Merge ${plural(pages.length, 'page')}`}
                  </Button>
                )}
              </div>
            </div>

            {/* Inline Customize panel (desktop >= 640px) */}
            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="merge-customize-panel">
                <div className="px-4 py-4 sm:px-5 bg-surface-subtle/45">
                  {customizeContent}
                </div>
              </CollapsiblePanel>
            )}

            {/* Sunken preview / page organizer stage */}
            <div className="bg-surface-sunken/55 p-4 sm:p-5 space-y-3">
              {job.error && (
                <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />
              )}

              {job.snapshot && job.isStale && (
                <p
                  role="status"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink"
                >
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Pages or options changed. Merge again to refresh the download.
                </p>
              )}

              {viewMode === 'pages' ? (
                <VisualPageBoard
                  pages={pages}
                  selectedIds={selectedIds}
                  busy={busy}
                  announcement={announcement}
                  onToggleSelect={(id, checked) =>
                    setSelectedIds((prev) => {
                      const next = new Set(prev);
                      if (checked) next.add(id);
                      else next.delete(id);
                      return next;
                    })
                  }
                  onSelectAll={() => setSelectedIds(new Set(pages.map((p) => p.id)))}
                  onClearSelection={() => setSelectedIds(new Set())}
                  onReorder={handleReorderPages}
                  onMoveRelative={handleMovePageRelative}
                  onRotate={handleRotatePages}
                  onDuplicate={handleDuplicatePage}
                  onDelete={handleDeletePages}
                  onAddClick={() => addInputRef.current?.click()}
                />
              ) : (
                <ul className="divide-y divide-border-subtle rounded-lg border border-border-control/40 bg-card overflow-hidden">
                  {sources.map((src, idx) => {
                    const includedCount = pages.filter((p) => p.sourceId === src.id).length;
                    return (
                      <li
                        key={src.id}
                        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-3.5 py-3"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span className="font-mono text-xs font-semibold text-muted-foreground tabular-nums w-5 text-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="w-10 h-12 rounded-[4px] border border-border-subtle bg-white overflow-hidden flex items-center justify-center shrink-0">
                            {src.thumbUrl ? (
                              <img
                                src={src.thumbUrl}
                                alt={`${src.file.name} cover`}
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <FileText className="size-4 text-muted-foreground" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p
                              className="truncate font-mono text-xs font-medium text-foreground"
                              title={src.file.name}
                            >
                              {src.file.name}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                              <Badge variant="secondary" className="font-mono tabular-nums">
                                {plural(includedCount, 'page')}
                              </Badge>
                              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                {formatBytes(src.file.size)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <ActionTooltip label="Move up">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Move ${src.file.name} up`}
                              disabled={busy || idx === 0}
                              onClick={() => handleMoveSource(idx, -1)}
                            >
                              <ArrowUp className="size-4" />
                            </Button>
                          </ActionTooltip>
                          <ActionTooltip label="Move down">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Move ${src.file.name} down`}
                              disabled={busy || idx === sources.length - 1}
                              onClick={() => handleMoveSource(idx, 1)}
                            >
                              <ArrowDown className="size-4" />
                            </Button>
                          </ActionTooltip>
                          <ActionTooltip label="Remove PDF">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Remove ${src.file.name}`}
                              disabled={busy}
                              onClick={() => handleRemoveSource(src.id)}
                              className="text-muted-foreground hover:text-destructive-ink"
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </ActionTooltip>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Distinct Output Stage */}
            {hasFreshResult && job.snapshot && (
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
                      <p className="text-sm font-semibold text-foreground">
                        Ready to download
                      </p>
                      <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                        {job.snapshot.filename} · {plural(job.snapshot.meta?.pageCount ?? pages.length, 'page')} ·{' '}
                        {formatBytes(job.snapshot.size)}
                      </p>
                    </div>
                  </div>
                  <ActionTooltip label="Download PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Download PDF"
                      onClick={handleDownload}
                      className="shrink-0"
                    >
                      <Download className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <PdfOutputPreview blob={job.snapshot.blob} label="Merged PDF preview" />
              </div>
            )}
          </div>

          {/* Immersive Processing Overlay over the active workspace */}
          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Merging PDFs…'}
            progress={job.progress}
            stage={processingStage}
            detail={`Combining ${plural(pages.length, 'page')} in your browser`}
            onCancel={handleCancelProcessing}
            returnFocusRef={mergeBtnRef}
            successFocusRef={downloadBtnRef}
            lastOutcome={lastOutcome}
          />
        </div>
      )}

      {/* Mobile Customize bottom sheet (< 640px) */}
      {isMobile && (
        <AppDrawer
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          title="Customize merge"
          description="Set file name, metadata, and per-file page ranges."
        >
          {customizeContent}
        </AppDrawer>
      )}
    </div>
  );
};

export default MergePdfTool;
