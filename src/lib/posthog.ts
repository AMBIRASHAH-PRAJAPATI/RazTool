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
      },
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

/** Redact quoted substrings (such as filenames) and cap error text before sending telemetry. */
export function sanitizeTelemetryError(message: string, maxLen = 200): string {
  return message.replace(/"[^"]*"/g, '"[redacted]"').slice(0, maxLen);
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
