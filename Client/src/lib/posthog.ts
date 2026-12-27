import posthog from 'posthog-js';

// Initialise PostHog once, in the browser only (the build prerenders in Node).
// Call sites reach the client with `import posthog from 'posthog-js'`.
if (typeof window !== 'undefined') {
  const token = import.meta.env.VITE_PUBLIC_POSTHOG_PROJECT_TOKEN as string | undefined;
  const host = import.meta.env.VITE_PUBLIC_POSTHOG_HOST as string | undefined;

  const missing = !token ? 'VITE_PUBLIC_POSTHOG_PROJECT_TOKEN' : !host ? 'VITE_PUBLIC_POSTHOG_HOST' : null;

  if (missing) {
    if (import.meta.env.DEV) {
      throw new Error(
        `${missing} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missing} is configured`,
      );
    }
  } else {
    posthog.init(token as string, {
      api_host: host,
      defaults: '2026-08-30',
      // Autocapture uncaught exceptions and unhandled promise rejections.
      capture_exceptions: true,
      // Structured logs: only lines sent via `logToPosthog` are exported (console capture stays off).
      logs: {
        serviceName: 'raztool-web',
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
