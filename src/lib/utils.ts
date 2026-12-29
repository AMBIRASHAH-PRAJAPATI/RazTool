import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { captureEvent } from "./posthog"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Triggers a browser file download from an object or remote URL.
 */
export function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  const dot = filename.lastIndexOf('.');
  captureEvent('tool_output_downloaded', {
    file_extension: dot >= 0 ? filename.slice(dot + 1).toLowerCase() : undefined,
  });
}
