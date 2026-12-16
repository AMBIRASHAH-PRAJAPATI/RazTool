import { useCallback, useState } from 'react';
import { loadImageElement, renderImageToBlob, validateImageFile, type ImageOutputMime } from './imageUtils';
import { useObjectUrl } from './useObjectUrl';

interface ImageLoadedInfo {
  file: File;
  width: number;
  height: number;
}

/**
 * Shared state, object-URL lifecycle, file validation, and canvas export pipeline for single-image tools.
 */
export function useImageWorkspace() {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [error, setError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [resultBlob, setResultBlob] = useState<Blob | null>(null);

  const preview = useObjectUrl();
  const result = useObjectUrl();

  const clearResult = useCallback(() => {
    result.clear();
    setResultBlob(null);
  }, [result]);

  const selectFile = useCallback(
    async (file: File, onLoaded?: (info: ImageLoadedInfo) => void) => {
      preview.clear();
      clearResult();
      setError('');
      const validationError = validateImageFile(file);
      if (validationError) {
        setError(validationError);
        return;
      }
      try {
        const { img, url } = await loadImageElement(file);
        const width = img.naturalWidth || 800;
        const height = img.naturalHeight || 800;
        setSourceFile(file);
        preview.setUrl(url);
        setDims({ w: width, h: height });
        onLoaded?.({ file, width, height });
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load image.');
      }
    },
    [clearResult, preview]
  );

  const exportImage = useCallback(
    async (
      outputMime: ImageOutputMime,
      quality: number,
      draw: Parameters<typeof renderImageToBlob>[3],
      fallbackError = 'Image export failed.'
    ) => {
      if (!sourceFile) return null;
      setError('');
      setIsProcessing(true);
      clearResult();
      try {
        const blob = await renderImageToBlob(sourceFile, outputMime, quality, draw);
        setResultBlob(blob);
        result.setFromBlob(blob);
        return blob;
      } catch (e) {
        setError(e instanceof Error ? e.message : fallbackError);
        return null;
      } finally {
        setIsProcessing(false);
      }
    },
    [clearResult, result, sourceFile]
  );

  const reset = useCallback(
    (onReset?: () => void) => {
      preview.clear();
      clearResult();
      setSourceFile(null);
      setDims({ w: 0, h: 0 });
      setError('');
      onReset?.();
    },
    [clearResult, preview]
  );

  return {
    sourceFile,
    previewUrl: preview.url,
    dims,
    error,
    setError,
    isProcessing,
    resultBlob,
    resultUrl: result.url,
    clearResult,
    selectFile,
    exportImage,
    reset,
  };
}
