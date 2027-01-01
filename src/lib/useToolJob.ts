import { useCallback, useRef, useState } from 'react';
import { useObjectUrl } from './useObjectUrl';
import {
  buildTelemetryErrorContext,
  captureEvent,
  logToPosthog,
  sanitizeTelemetryError,
} from './posthog';

export interface ToolOutputSnapshot<TMeta = Record<string, unknown>> {
  blob: Blob;
  url: string;
  size: number;
  mime: string;
  ext: string;
  filename: string;
  formatLabel: string;
  settingsKey: string;
  durationSec?: number;
  width?: number;
  height?: number;
  meta?: TMeta;
}

export type JobStatus = 'idle' | 'processing' | 'ready' | 'stale' | 'error';

export function formatFriendlyProcessingError(raw: unknown, fallback = 'Processing failed. Please try again.'): string {
  const msg = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : '';
  if (!msg) return fallback;
  if (/out of memory|memory access out of bounds|cannot allocate/i.test(msg)) {
    return 'Browser memory ran out while processing this file. Try a smaller file or lower output resolution.';
  }
  if (/matches no streams|does not contain any stream|stream specifier.*a/i.test(msg)) {
    return 'One of the input files is missing a required audio or video track. If merging videos without sound, switch Audio handling to "Video only".';
  }
  if (/invalid data found|moov atom not found/i.test(msg)) {
    return 'The input file appears corrupted or uses an unsupported container/codec.';
  }
  if (/ffmpeg exited with code/i.test(msg)) {
    const colonIdx = msg.indexOf(':');
    const detail = colonIdx !== -1 ? msg.slice(colonIdx + 1).trim() : '';
    return detail
      ? `The media engine could not process this file (${detail.slice(0, 220)}).`
      : 'The media engine could not encode this file with the selected settings. Try a lower bitrate or another output format.';
  }
  if (/failed to fetch|networkerror|load failed/i.test(msg)) {
    return 'Could not download the local media engine (FFmpeg.wasm). Check your connection and try again.';
  }
  return msg;
}

export async function verifyMediaBlob(
  blob: Blob,
  kind: 'audio' | 'video' | 'image' | 'pdf' | 'gif' | 'any'
): Promise<{ durationSec?: number; width?: number; height?: number }> {
  if (!blob || blob.size === 0) {
    throw new Error('The exported file is empty (0 bytes). Please adjust settings and try again.');
  }
  if (kind === 'pdf') {
    if (blob.size < 100) {
      throw new Error('Generated PDF looks incomplete. Please try again.');
    }
    return {};
  }
  if (kind === 'any') {
    return {};
  }

  const probeUrl = URL.createObjectURL(blob);
  try {
    if (kind === 'image' || kind === 'gif') {
      const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            resolve({ width: img.naturalWidth, height: img.naturalHeight });
          } else {
            reject(new Error('Generated image has invalid dimensions.'));
          }
        };
        img.onerror = () => reject(new Error('Generated image could not be decoded.'));
        img.src = probeUrl;
      });
      return dims;
    }

    const mediaDims = await new Promise<{ durationSec: number; width?: number; height?: number }>((resolve, reject) => {
      const el = document.createElement(kind === 'audio' ? 'audio' : 'video');
      el.preload = 'metadata';
      const timer = window.setTimeout(() => {
        resolve({ durationSec: Number.isFinite(el.duration) ? el.duration : 0 });
      }, 4000);
      el.onloadedmetadata = () => {
        window.clearTimeout(timer);
        const dur = Number.isFinite(el.duration) ? el.duration : 0;
        if (dur <= 0.01) {
          reject(new Error(`Generated ${kind} file is empty or unplayable.`));
          return;
        }
        if (kind === 'video') {
          const v = el as HTMLVideoElement;
          resolve({ durationSec: dur, width: v.videoWidth || undefined, height: v.videoHeight || undefined });
        } else {
          resolve({ durationSec: dur });
        }
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error(`Generated ${kind} file could not be decoded or played.`));
      };
      el.src = probeUrl;
    });
    return mediaDims;
  } finally {
    URL.revokeObjectURL(probeUrl);
  }
}

export interface RunJobParams<TMeta = Record<string, unknown>> {
  settingsKey: string;
  ext: string;
  formatLabel: string;
  filename: string;
  verifyKind?: 'audio' | 'video' | 'image' | 'pdf' | 'gif' | 'any';
  meta?: TMeta;
  execute: (helpers: {
    setStatus: (text: string) => void;
    setProgress: (pct: number | null) => void;
    isCancelled: () => boolean;
  }) => Promise<Blob>;
}

/**
 * Shared processing lifecycle hook enforcing:
 * - run-ID race/cancel safety
 * - immutable output metadata snapshot bound to the produced blob
 * - output validation before marking Ready
 * - automatic stale marking when current settingsKey diverges from snapshot
 * - automatic object URL cleanup via useObjectUrl
 */
export function useToolJob<TMeta = Record<string, unknown>>() {
  const resultUrlMgr = useObjectUrl();
  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [snapshot, setSnapshot] = useState<ToolOutputSnapshot<TMeta> | null>(null);
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const prevSyncedKeyRef = useRef<string | null>(null);
  const runIdRef = useRef(0);

  const clearResult = useCallback(() => {
    runIdRef.current += 1;
    resultUrlMgr.clear();
    setSnapshot(null);
    setProcessing(false);
    setProgress(null);
    setStatusText('');
  }, [resultUrlMgr]);

  const invalidate = useCallback(() => {
    resultUrlMgr.clear();
    setSnapshot(null);
  }, [resultUrlMgr]);

  const cancel = useCallback((onTerminate?: () => void) => {
    runIdRef.current += 1;
    onTerminate?.();
    setProcessing(false);
    setProgress(null);
    setStatusText('');
    setError('Processing cancelled.');
  }, []);

  const syncSettingsKey = useCallback((nextKey: string) => {
    if (prevSyncedKeyRef.current !== null && prevSyncedKeyRef.current !== nextKey) {
      setError('');
    }
    prevSyncedKeyRef.current = nextKey;
    setCurrentKey(nextKey);
  }, []);

  const isStale = Boolean(snapshot && currentKey !== null && snapshot.settingsKey !== currentKey);

  const runJob = useCallback(
    async ({
      settingsKey,
      ext,
      formatLabel,
      filename,
      verifyKind = 'any',
      meta,
      execute,
    }: RunJobParams<TMeta>) => {
      const thisRun = ++runIdRef.current;
      const isCancelled = () => runIdRef.current !== thisRun;
      const startedAt = performance.now();
      let lastStage = 'processing';

      setError('');
      setProcessing(true);
      setProgress(null);

      try {
        const blob = await execute({
          setStatus: (text) => {
            if (!isCancelled()) {
              lastStage = text;
              setStatusText(text);
            }
          },
          setProgress: (pct) => {
            if (!isCancelled()) setProgress(pct);
          },
          isCancelled,
        });

        if (isCancelled()) return null;

        lastStage = 'Verifying output file...';
        setStatusText(lastStage);
        const verified = await verifyMediaBlob(blob, verifyKind);
        if (isCancelled()) return null;

        const url = resultUrlMgr.setFromBlob(blob);
        setCurrentKey(settingsKey);
        const snap: ToolOutputSnapshot<TMeta> = {
          blob,
          url,
          size: blob.size,
          mime: blob.type,
          ext,
          filename,
          formatLabel,
          settingsKey,
          durationSec: verified.durationSec,
          width: verified.width,
          height: verified.height,
          meta,
        };
        setSnapshot(snap);
        captureEvent('tool_processing_completed', {
          output_format: ext,
          output_size_bytes: blob.size,
          output_duration_sec: verified.durationSec,
          processing_time_ms: Math.round(performance.now() - startedAt),
        });
        logToPosthog('info', 'tool processing completed', {
          output_format: ext,
          output_size_bytes: blob.size,
          processing_time_ms: Math.round(performance.now() - startedAt),
        });
        return snap;
      } catch (err) {
        if (!isCancelled()) {
          const friendlyMessage = formatFriendlyProcessingError(err);
          const safeError = sanitizeTelemetryError(friendlyMessage);
          const ctx = buildTelemetryErrorContext(err, 'tool-job', lastStage, friendlyMessage);
          captureEvent('tool_processing_failed', {
            output_format: ext,
            error_message: safeError,
            ...ctx,
          });
          logToPosthog('error', 'tool processing failed', {
            output_format: ext,
            error_message: safeError,
            processing_time_ms: Math.round(performance.now() - startedAt),
            ...ctx,
          });
          setError(friendlyMessage);
        }
        return null;
      } finally {
        if (!isCancelled()) {
          setProcessing(false);
          setProgress(null);
          setStatusText('');
        }
      }
    },
    [resultUrlMgr]
  );

  return {
    processing,
    statusText,
    progress,
    error,
    setError,
    snapshot,
    isStale,
    syncSettingsKey,
    runJob,
    cancel,
    invalidate,
    clearResult,
  };
}
