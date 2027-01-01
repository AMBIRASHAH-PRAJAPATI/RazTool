import { useCallback, useRef, useState } from 'react';
import { formatExtForMime, loadImageElement, renderImageToBlob, validateImageFile, type ImageOutputMime } from './imageUtils';
import {
  buildTelemetryErrorContext,
  captureEvent,
  logToPosthog,
  sanitizeTelemetryError,
} from './posthog';
import { useObjectUrl } from './useObjectUrl';

interface ImageLoadedInfo {
  file: File;
  width: number;
  height: number;
}

export interface ImageExportSnapshot {
  blob: Blob;
  size: number;
  mime: ImageOutputMime;
  ext: string;
  width: number;
  height: number;
  settingsKey: string;
}

/**
 * Shared state, object-URL lifecycle, safe file validation/replacement,
 * generation-token race safety, output verification, and immutable export snapshot
 * for single-image tools.
 */
export function useImageWorkspace() {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [error, setError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [resultSnapshot, setResultSnapshot] = useState<ImageExportSnapshot | null>(null);
  const [currentSettingsKey, setCurrentSettingsKey] = useState('');
  const runIdRef = useRef(0);

  const preview = useObjectUrl();
  const result = useObjectUrl();

  const clearResult = useCallback(() => {
    runIdRef.current += 1;
    result.clear();
    setResultSnapshot(null);
    setIsProcessing(false);
  }, [result]);

  const invalidateResult = useCallback(() => {
    result.clear();
    setResultSnapshot(null);
  }, [result]);

  const syncSettingsKey = useCallback((key: string) => {
    setCurrentSettingsKey(key);
  }, []);

  /**
   * Validates the candidate file BEFORE replacing the active workspace.
   * If invalid or unreadable, the existing file, preview, and result remain intact.
   */
  const selectFile = useCallback(
    async (file: File, onLoaded?: (info: ImageLoadedInfo) => void) => {
      setError('');
      const validationError = validateImageFile(file);
      if (validationError) {
        setError(`"${file.name}": ${validationError}`);
        return false;
      }
      try {
        const { img, url } = await loadImageElement(file);
        const width = img.naturalWidth || 0;
        const height = img.naturalHeight || 0;
        if (width <= 0 || height <= 0) {
          URL.revokeObjectURL(url);
          setError(`"${file.name}" could not be decoded as a valid image.`);
          return false;
        }
        clearResult();
        setSourceFile(file);
        preview.setUrl(url);
        setDims({ w: width, h: height });
        onLoaded?.({ file, width, height });
        return true;
      } catch (e) {
        setError(
          e instanceof Error
            ? `"${file.name}": ${e.message}`
            : `"${file.name}" failed to load as an image.`
        );
        return false;
      }
    },
    [clearResult, preview]
  );

  const exportImage = useCallback(
    async (
      outputMime: ImageOutputMime,
      quality: number,
      draw: Parameters<typeof renderImageToBlob>[3],
      fallbackError = 'Image export failed.',
      settingsKey?: string,
      targetBytes?: number
    ) => {
      if (!sourceFile) return null;
      const thisRun = ++runIdRef.current;
      const resolvedKey = settingsKey ?? currentSettingsKey;
      const ext = formatExtForMime(outputMime);
      const startedAt = performance.now();
      setError('');
      setIsProcessing(true);
      result.clear();
      setResultSnapshot(null);

      let stage = 'render';
      try {
        const blob = await renderImageToBlob(sourceFile, outputMime, quality, draw, targetBytes);
        if (runIdRef.current !== thisRun) return null;
        if (!blob || blob.size === 0) {
          throw new Error('Exported image is empty (0 bytes).');
        }
        stage = 'verify';
        const checkUrl = URL.createObjectURL(blob);
        let outDims = { w: 0, h: 0 };
        try {
          outDims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                resolve({ w: img.naturalWidth, h: img.naturalHeight });
              } else {
                reject(new Error('Exported image has invalid dimensions.'));
              }
            };
            img.onerror = () => reject(new Error('Exported image could not be decoded.'));
            img.src = checkUrl;
          });
        } finally {
          URL.revokeObjectURL(checkUrl);
        }

        if (runIdRef.current !== thisRun) return null;

        result.setFromBlob(blob);
        setResultSnapshot({
          blob,
          size: blob.size,
          mime: outputMime,
          ext,
          width: outDims.w,
          height: outDims.h,
          settingsKey: resolvedKey,
        });
        const processingTimeMs = Math.round(performance.now() - startedAt);
        captureEvent('tool_processing_completed', {
          output_format: ext,
          output_size_bytes: blob.size,
          processing_time_ms: processingTimeMs,
          mode: 'single',
        });
        logToPosthog('info', 'tool processing completed', {
          output_format: ext,
          output_size_bytes: blob.size,
          processing_time_ms: processingTimeMs,
          mode: 'single',
        });
        return blob;
      } catch (e) {
        if (runIdRef.current === thisRun) {
          const message = e instanceof Error ? e.message : fallbackError;
          const safeError = sanitizeTelemetryError(message);
          const ctx = buildTelemetryErrorContext(e, 'image-single', stage, message);
          captureEvent('tool_processing_failed', {
            output_format: ext,
            error_message: safeError,
            mode: 'single',
            ...ctx,
          });
          logToPosthog('error', 'tool processing failed', {
            output_format: ext,
            error_message: safeError,
            processing_time_ms: Math.round(performance.now() - startedAt),
            mode: 'single',
            ...ctx,
          });
          setError(message);
        }
        return null;
      } finally {
        if (runIdRef.current === thisRun) {
          setIsProcessing(false);
        }
      }
    },
    [currentSettingsKey, result, sourceFile]
  );

  const reset = useCallback(
    (onReset?: () => void) => {
      preview.clear();
      clearResult();
      setSourceFile(null);
      setDims({ w: 0, h: 0 });
      setError('');
      setCurrentSettingsKey('');
      onReset?.();
    },
    [clearResult, preview]
  );

  const isResultStale = Boolean(
    resultSnapshot &&
      currentSettingsKey &&
      resultSnapshot.settingsKey &&
      resultSnapshot.settingsKey !== currentSettingsKey
  );

  return {
    sourceFile,
    previewUrl: preview.url,
    dims,
    error,
    setError,
    isProcessing,
    resultBlob: isResultStale ? null : (resultSnapshot?.blob ?? null),
    resultUrl: isResultStale ? '' : result.url,
    resultSnapshot,
    isResultStale,
    syncSettingsKey,
    invalidateResult,
    clearResult,
    selectFile,
    exportImage,
    reset,
  };
}
