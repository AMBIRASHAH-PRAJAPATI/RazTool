import posthog from 'posthog-js';

// Initialise PostHog once, in the browser only (the build prerenders in Node).
// Call sites reach the client with `import posthog from 'posthog-js'`.
if (typeof window !== 'undefined') {
  const token = import.meta.env.VITE_PUBLIC_POSTHOG_PROJECT_TOKEN as string | undefined;
  const host = import.meta.env.VITE_PUBLIC_POSTHOG_HOST as string | undefined;

  const missing = !token ? 'VITE_PUBLIC_POSTHOG_PROJECT_TOKEN' : !host ? 'VITE_PUBLIC_POSTHOG_HOST' : null;

  if (missing) {
    if (import.meta.env.DEV) {
      console.warn(
        `${missing} variable required by PostHog is missing or un-configured; analytics events will not be sent until ${missing} is configured.`,
      );
    }
  } else {
    posthog.init(token as string, {
      api_host: host,
      defaults: '2026-08-30',
      // Keep user files and inputs private while allowing UI session replay.
      session_recording: {
        maskAllInputs: true,
        // File inputs are not covered by maskAllInputs, and blob:/data:/canvas/media hold local user files.
        blockSelector: 'input[type="file"], img[src^="blob:"], img[src^="data:"], video, audio, canvas',
        captureCanvas: { recordCanvas: false },
      },
      mask_all_text: true,
      persistence: 'localStorage',
      respect_dnt: true,
      // Autocapture uncaught exceptions and unhandled promise rejections.
      capture_exceptions: true,
      // Structured logs: only lines sent via `logToPosthog` are exported (console capture stays off).
      logs: {
        serviceName: 'razwebtools-web',
        environment: import.meta.env.MODE,
        beforeSend: (record) => sanitizePosthogLog(record),
      },
      // Scrub quoted strings, file paths, and unquoted filenames from events & exceptions before sending.
      before_send: (event) => (event ? sanitizePosthogEvent(event) : null),
    });
  }
}

/** Slug of the tool page the user is on (/tools/:slug), or undefined elsewhere. */
export function currentToolSlug(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const match = window.location.pathname.match(/^\/tools\/([^/]+)/);
  return match ? match[1] : undefined;
}

/** Capture an event only when PostHog is configured and loaded; never throws. */
export function captureEvent(event: string, properties?: Record<string, unknown>): void {
  if (typeof window === 'undefined' || !posthog.__loaded) return;
  try {
    posthog.capture(event, { tool_slug: currentToolSlug(), ...properties });
  } catch {
    // Analytics must never break the app.
  }
}

const FILE_EXT_PATTERN =
  /\b[A-Za-z0-9_()-]+\.(?:pdf|png|jpe?g|webp|gif|bmp|svg|tiff?|heic|avif|mp3|wav|m4a|flac|ogg|aac|opus|mp4|webm|mov|mkv|avi|csv|tsv|json|xlsx?|docx?|pptx?|txt|zip|rtf)\b/gi;
const WINDOWS_PATH_PATTERN = /\b[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n]+\\)*[^\\/:*?"<>|\r\n]*/g;
const UNIX_USER_PATH_PATTERN = /\/(?:Users|home|tmp|var|private|Desktop|Documents|Downloads)\/[^\s"'`]+/g;

/**
 * Redact quoted substrings (such as filenames/sheet names), local file paths,
 * and unquoted filenames with common media/document extensions before sending telemetry.
 */
export function sanitizeTelemetryError(message: string, maxLen = 200): string {
  return message
    .replace(/"[^"]*"/g, '"[redacted]"')
    .replace(/(^|[\s:(])'[^']+'/g, "$1'[redacted]'")
    .replace(WINDOWS_PATH_PATTERN, '[redacted-path]')
    .replace(UNIX_USER_PATH_PATTERN, '[redacted-path]')
    .replace(FILE_EXT_PATTERN, '[redacted-file]')
    .slice(0, maxLen);
}

/**
 * Extract a privacy-safe diagnostic frame (no origin, query string, hash, or local OS path)
 * from the first app stack line of an Error, skipping the error message header line.
 */
function extractSafeStackLocation(err: unknown): string | undefined {
  if (!(err instanceof Error) || typeof err.stack !== 'string') return undefined;
  const lines = err.stack.split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    // Skip Chrome/V8 message header ("Error: ...") and empty lines
    if (!line || (!line.startsWith('at ') && !line.includes('@'))) continue;
    // Match Chrome ("at fn (url:line:col)" / "at url:line:col") or Safari/Firefox ("fn@url:line:col")
    const chromeMatch = line.match(/^at\s+(?:([^\s(]+)\s+\()?([^)]+?):(\d+):(\d+)\)?$/);
    const ffMatch = !chromeMatch ? line.match(/^([^@]*)@([^@]+?):(\d+):(\d+)$/) : null;
    const match = chromeMatch ?? ffMatch;
    if (!match) continue;
    const fnName = match[1]?.trim() || '<anon>';
    const rawPath = match[2].split('?')[0].split('#')[0];
    const baseName = rawPath.split(/[\\/]/).pop() || 'unknown';
    return `${fnName} @ ${baseName}:${match[3]}:${match[4]}`.slice(0, 120);
  }
  return undefined;
}

export interface TelemetryErrorContext {
  error_type: string;
  error_source: 'tool-job' | 'image-single' | 'image-batch';
  error_stage: string;
  error_location?: string;
  raw_error?: string;
}

/** Build structured, filename-free diagnostics for caught tool processing errors. */
export function buildTelemetryErrorContext(
  err: unknown,
  source: TelemetryErrorContext['error_source'],
  stage: string,
  displayedMessage?: string
): TelemetryErrorContext {
  const errorType = err instanceof Error ? err.name || 'Error' : typeof err;
  const rawMessage = err instanceof Error ? err.message : undefined;
  const safeRaw =
    rawMessage && rawMessage !== displayedMessage
      ? sanitizeTelemetryError(rawMessage)
      : undefined;
  const location = extractSafeStackLocation(err);

  return {
    error_type: errorType,
    error_source: source,
    error_stage: sanitizeTelemetryError(stage || 'processing', 80),
    ...(location ? { error_location: location } : {}),
    ...(safeRaw ? { raw_error: safeRaw } : {}),
  };
}

/** Scrub error messages and exception payloads before PostHog sends any event. */
export function sanitizePosthogEvent<
  T extends { event: string; properties?: Record<string, unknown> },
>(result: T): T {
  const props = result.properties;
  if (!props) return result;

  for (const key of ['error_message', 'raw_error', 'error_stage'] as const) {
    if (typeof props[key] === 'string') {
      props[key] = sanitizeTelemetryError(props[key] as string);
    }
  }

  if (result.event === '$exception') {
    if (typeof props.$exception_message === 'string') {
      props.$exception_message = sanitizeTelemetryError(props.$exception_message);
    }
    if (Array.isArray(props.$exception_values)) {
      props.$exception_values = props.$exception_values.map((v) =>
        typeof v === 'string' ? sanitizeTelemetryError(v) : v
      );
    }
    if (Array.isArray(props.$exception_list)) {
      props.$exception_list = props.$exception_list.map((entry) => {
        if (entry && typeof entry === 'object' && 'value' in entry) {
          const record = entry as Record<string, unknown>;
          if (typeof record.value === 'string') {
            return { ...record, value: sanitizeTelemetryError(record.value) };
          }
        }
        return entry;
      });
    }
  }

  return result;
}

/** Scrub error text from structured PostHog log records before export. */
export function sanitizePosthogLog<
  T extends { body?: unknown; attributes?: Record<string, unknown> },
>(record: T): T {
  const nextBody =
    typeof record.body === 'string' ? sanitizeTelemetryError(record.body) : record.body;
  const attrs = record.attributes;
  if (attrs) {
    let nextAttrs: Record<string, unknown> | undefined;
    for (const key of ['error_message', 'raw_error', 'error_stage'] as const) {
      if (typeof attrs[key] === 'string') {
        if (!nextAttrs) nextAttrs = { ...attrs };
        nextAttrs[key] = sanitizeTelemetryError(attrs[key] as string);
      }
    }
    if (nextAttrs) {
      return { ...record, body: nextBody, attributes: nextAttrs };
    }
  }
  return nextBody === record.body ? record : { ...record, body: nextBody };
}

/**
 * Send a purpose-written structured log line to PostHog Logs; never throws.
 * Only call sites using this helper are exported - the app's console output is not.
 * Do not pass file names, file contents or user input in `attributes`.
 */
export function logToPosthog(
  level: 'debug' | 'info' | 'warn' | 'error',
  message: string,
  attributes?: Record<string, unknown>,
): void {
  if (typeof window === 'undefined' || !posthog.__loaded) return;
  try {
    posthog.logger[level](message, { tool_slug: currentToolSlug(), ...attributes });
  } catch {
    // Logging must never break the app.
  }
}

export default posthog;
