import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Manages a single browser object URL and revokes it automatically on replacement or unmount.
 */
export function useObjectUrl() {
  const [url, setUrlState] = useState('');
  const urlRef = useRef('');

  const revokeCurrent = useCallback(() => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = '';
    }
  }, []);

  const setUrl = useCallback(
    (nextUrl: string) => {
      if (urlRef.current && urlRef.current !== nextUrl) {
        URL.revokeObjectURL(urlRef.current);
      }
      urlRef.current = nextUrl;
      setUrlState(nextUrl);
    },
    []
  );

  const setFromBlob = useCallback(
    (blob: Blob) => {
      const next = URL.createObjectURL(blob);
      setUrl(next);
      return next;
    },
    [setUrl]
  );

  const clear = useCallback(() => {
    revokeCurrent();
    setUrlState('');
  }, [revokeCurrent]);

  useEffect(() => revokeCurrent, [revokeCurrent]);

  return { url, setUrl, setFromBlob, clear };
}
