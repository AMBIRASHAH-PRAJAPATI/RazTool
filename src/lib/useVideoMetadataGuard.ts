import { useEffect } from 'react';

/**
 * Triggers a clean error callback if a selected video fails to emit metadata within `timeoutMs`
 * (guards against corrupted containers or unsupported codecs hanging indefinitely on load).
 */
export function useVideoMetadataTimeout(
  pending: boolean,
  fileName: string | undefined,
  onTimeout: (message: string) => void,
  timeoutMs = 8000
): void {
  useEffect(() => {
    if (!pending || !fileName) return;
    const timer = window.setTimeout(() => {
      onTimeout(
        `Could not read metadata from "${fileName}". The video may be corrupted or use an unsupported codec.`
      );
    }, timeoutMs);
    return () => window.clearTimeout(timer);
  }, [pending, fileName, onTimeout, timeoutMs]);
}
