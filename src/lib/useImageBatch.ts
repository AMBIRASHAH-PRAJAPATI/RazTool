import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_MEDIA_FILE_BYTES } from './audioUtils';
import { formatExtForMime, renderImageToBlob, validateImageFile, type ImageOutputMime } from './imageUtils';
import { moveArrayItem } from './pdfPageRanges';
import {
  buildTelemetryErrorContext,
  captureEvent,
  logToPosthog,
  sanitizeTelemetryError,
} from './posthog';
import { buildZipBlob, dedupeFilenames } from './zipBuilder';

export interface BatchQueueItem {
  id: string;
  file: File;
  thumbUrl: string;
}

export interface BatchResultItem {
  id: string;
  name: string;
  origName: string;
  origSize: number;
  size: number;
  blob: Blob;
  url: string;
}

const MAX_BATCH_COUNT = 30;

export function useImageBatch() {
  const [items, setItems] = useState<BatchQueueItem[]>([]);
  const [results, setResults] = useState<BatchResultItem[]>([]);
  const [zipBlob, setZipBlob] = useState<Blob | null>(null);
  const [zipFilename, setZipFilename] = useState('razwebtools_batch.zip');
  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [completedKey, setCompletedKey] = useState('');
  const [currentKey, setCurrentKey] = useState<string | null>(null);

  const itemsRef = useRef<BatchQueueItem[]>([]);
  const resultsRef = useRef<BatchResultItem[]>([]);
  const runIdRef = useRef(0);

  itemsRef.current = items;
  resultsRef.current = results;

  const revokeResults = useCallback((list: BatchResultItem[]) => {
    list.forEach((r) => URL.revokeObjectURL(r.url));
  }, []);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      itemsRef.current.forEach((i) => URL.revokeObjectURL(i.thumbUrl));
      revokeResults(resultsRef.current);
    };
  }, [revokeResults]);

  const clearResults = useCallback(() => {
    setResults((prev) => {
      revokeResults(prev);
      return [];
    });
    setZipBlob(null);
    setCompletedKey('');
  }, [revokeResults]);

  const syncSettingsKey = useCallback((nextKey: string) => {
    setCurrentKey(nextKey);
  }, []);

  const addFiles = useCallback((incoming: FileList | File[]) => {
    const fileList = Array.from(incoming);
    if (fileList.length === 0) return;
    setError('');

    const existing = itemsRef.current;
    if (existing.length + fileList.length > MAX_BATCH_COUNT) {
      setError(`Batch mode supports up to ${MAX_BATCH_COUNT} images at once.`);
      return;
    }

    const totalSize =
      existing.reduce((s, i) => s + i.file.size, 0) +
      fileList.reduce((s, f) => s + f.size, 0);
    if (totalSize > MAX_MEDIA_FILE_BYTES) {
      setError('Total batch size exceeds the 250 MB browser safety limit.');
      return;
    }

    const validated: BatchQueueItem[] = [];
    for (const file of fileList) {
      const err = validateImageFile(file);
      if (err) {
        validated.forEach((v) => URL.revokeObjectURL(v.thumbUrl));
        setError(`"${file.name}": ${err}`);
        return;
      }
      validated.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
        file,
        thumbUrl: URL.createObjectURL(file),
      });
    }

    clearResults();
    setItems((prev) => [...prev, ...validated]);
  }, [clearResults]);

  const removeItem = useCallback(
    (id: string) => {
      clearResults();
      setItems((prev) => {
        const target = prev.find((i) => i.id === id);
        if (target) URL.revokeObjectURL(target.thumbUrl);
        return prev.filter((i) => i.id !== id);
      });
    },
    [clearResults]
  );

  const reorderItem = useCallback(
    (fromIndex: number, toIndex: number) => {
      clearResults();
      setItems((prev) => moveArrayItem(prev, fromIndex, toIndex));
    },
    [clearResults]
  );

  const clearAll = useCallback(() => {
    runIdRef.current += 1;
    setProcessing(false);
    setError('');
    clearResults();
    setItems((prev) => {
      prev.forEach((i) => URL.revokeObjectURL(i.thumbUrl));
      return [];
    });
  }, [clearResults]);

  const runBatch = useCallback(
    async (opts: {
      settingsKey: string;
      outputMime: ImageOutputMime;
      quality: number;
      targetBytes?: number;
      zipName: string;
      filenameFor: (file: File) => string;
      draw: (
        img: HTMLImageElement,
        helpers: {
          createCanvas: (w: number, h: number) => {
            canvas: HTMLCanvasElement;
            ctx: CanvasRenderingContext2D;
          };
        }
      ) => HTMLCanvasElement | Promise<HTMLCanvasElement>;
    }) => {
      const queue = itemsRef.current;
      if (queue.length === 0) return;

      const myRunId = ++runIdRef.current;
      const outputFormat = formatExtForMime(opts.outputMime);
      const startedAt = performance.now();
      setProcessing(true);
      setError('');
      clearResults();
      setProgress({ done: 0, total: queue.length });

      const outNames = dedupeFilenames(queue.map((q) => opts.filenameFor(q.file)));
      const outItems: BatchResultItem[] = [];

      let stage = 'render';
      try {
        for (let i = 0; i < queue.length; i++) {
          if (runIdRef.current !== myRunId) {
            revokeResults(outItems);
            return;
          }
          const q = queue[i];
          const blob = await renderImageToBlob(
            q.file,
            opts.outputMime,
            opts.quality,
            opts.draw,
            opts.targetBytes
          );
          if (runIdRef.current !== myRunId) {
            revokeResults(outItems);
            return;
          }
          outItems.push({
            id: q.id,
            name: outNames[i],
            origName: q.file.name,
            origSize: q.file.size,
            size: blob.size,
            blob,
            url: URL.createObjectURL(blob),
          });
          setProgress({ done: i + 1, total: queue.length });
        }

        stage = 'zip';
        const archive = await buildZipBlob(outItems.map((r) => ({ name: r.name, blob: r.blob })));
        if (runIdRef.current !== myRunId) {
          revokeResults(outItems);
          return;
        }
        setResults(outItems);
        setZipBlob(archive);
        setZipFilename(opts.zipName);
        setCompletedKey(opts.settingsKey);
        const processingTimeMs = Math.round(performance.now() - startedAt);
        captureEvent('tool_processing_completed', {
          output_format: outputFormat,
          output_size_bytes: archive.size,
          file_count: outItems.length,
          processing_time_ms: processingTimeMs,
          mode: 'batch',
        });
        logToPosthog('info', 'tool processing completed', {
          output_format: outputFormat,
          output_size_bytes: archive.size,
          file_count: outItems.length,
          processing_time_ms: processingTimeMs,
          mode: 'batch',
        });
      } catch (err) {
        revokeResults(outItems);
        if (runIdRef.current === myRunId) {
          const message = err instanceof Error ? err.message : 'Batch processing failed.';
          const safeError = sanitizeTelemetryError(message);
          const ctx = buildTelemetryErrorContext(err, 'image-batch', stage, message);
          captureEvent('tool_processing_failed', {
            output_format: outputFormat,
            file_count: queue.length,
            error_message: safeError,
            mode: 'batch',
            ...ctx,
          });
          logToPosthog('error', 'tool processing failed', {
            output_format: outputFormat,
            file_count: queue.length,
            error_message: safeError,
            processing_time_ms: Math.round(performance.now() - startedAt),
            mode: 'batch',
            ...ctx,
          });
          setError(message);
        }
      } finally {
        if (runIdRef.current === myRunId) {
          setProcessing(false);
        }
      }
    },
    [clearResults, revokeResults]
  );

  const isStale = Boolean(
    results.length > 0 && completedKey && currentKey !== null && completedKey !== currentKey
  );

  return {
    items,
    results,
    zipBlob,
    zipFilename,
    error,
    setError,
    processing,
    progress,
    isStale,
    syncSettingsKey,
    addFiles,
    removeItem,
    reorderItem,
    clearAll,
    runBatch,
  };
}
