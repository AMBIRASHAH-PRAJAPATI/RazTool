import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { buildRouteMeta } from '@/lib/seo';
import {
  CATEGORY_ORDER,
  getCategoryLabel,
  getRegistrySummary,
} from '@/data/toolsCatalog';

export function meta() {
  return buildRouteMeta({
    title: 'About, Privacy & Terms — RazWebTools',
    description:
      'Privacy policy, processing architecture, terms of use, and contact details for RazWebTools.',
    path: '/legal',
  });
}

const REPO_ISSUES_URL = 'https://github.com/AMBIRASHAH-PRAJAPATI/RazWebTools/issues';
const LINKEDIN_URL = 'https://www.linkedin.com/in/ambirashah-prajapati/';
const LAST_UPDATED = '29 December 2026';

function LegalPage() {
  const { localCount, byCategory } = getRegistrySummary();

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-10">
      <header className="space-y-3 border-b border-border-subtle pb-6 text-center sm:text-left">
        <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Documentation &amp; policies
        </span>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-foreground text-balance">
          About, privacy &amp; terms
        </h1>
        <p className="text-xs font-mono text-muted-foreground tabular-nums">
          Last updated: {LAST_UPDATED} · {localCount} in-browser tools
        </p>
        <nav aria-label="Legal sections" className="pt-2 flex flex-wrap justify-center sm:justify-start gap-2">
          {[
            { href: '#about', label: 'About' },
            { href: '#privacy', label: 'Privacy' },
            { href: '#tools-list', label: 'Processing map' },
            { href: '#terms', label: 'Terms' },
            { href: '#copyright', label: 'Copyright' },
            { href: '#contact', label: 'Contact' },
          ].map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-xs font-mono px-3 py-1.5 rounded-md bg-surface-subtle text-foreground-secondary hover:text-foreground hover:bg-primary-soft hover:text-primary-ink transition-colors min-h-[40px] inline-flex items-center"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>

      <section id="about" className="space-y-3 scroll-mt-24">
        <h2 className="font-display text-2xl font-bold text-foreground">About RazWebTools</h2>
        <p className="text-sm sm:text-[15px] text-foreground-secondary leading-relaxed">
          RazWebTools is a local-first media utility workspace with {localCount} browser-based tools running locally (via Web Audio API, HTML5 Canvas, FFmpeg.wasm, PDF.js/pdf-lib, MediaPipe, and QR decoders). No account wall or output watermarks are added.
        </p>
        <p className="text-sm sm:text-[15px] text-foreground-secondary leading-relaxed">
          Built and maintained by{' '}
          <a
            href={LINKEDIN_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary-ink font-semibold underline underline-offset-4 hover:opacity-80 inline-flex items-center gap-1"
          >
            Ambirashah Prajapati (LinkedIn)
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </a>
          .
        </p>
      </section>

      <section id="privacy" className="space-y-3 scroll-mt-24 border-t border-border-subtle pt-8">
        <h2 className="font-display text-2xl font-bold text-foreground">Privacy policy &amp; file retention</h2>
        <ul className="space-y-3 text-sm sm:text-[15px] text-foreground-secondary list-disc pl-5 leading-relaxed">
          <li>
            <strong className="text-foreground">In-browser tools ({localCount} tools under /tools):</strong> Your audio, video, image, and PDF files stay inside your browser memory and are never uploaded to our server. Temporary Blob preview URLs are revoked automatically when you replace a file, reset, or close the tab.
          </li>
          <li>
            <strong className="text-foreground">Third-party engine &amp; font requests:</strong> FFmpeg.wasm tools download the WebAssembly engine core from public CDNs (jsDelivr with unpkg fallback, or a configured self-hosted base URL), Background Remover loads MediaPipe Vision WASM + the Selfie Segmenter model from jsDelivr / Google Cloud Storage on first use, and OCR downloads open-source Tesseract.js worker and language data from jsDelivr on first run. Your files themselves never leave your device. Web fonts may be requested from Google Fonts depending on your browser cache.
          </li>
          <li>
            <strong className="text-foreground">Cookies &amp; local storage:</strong> RazWebTools stores UI preferences (theme mode, starred favourite tools, recently used tools) and a pseudonymous PostHog session identifier in your browser&apos;s <code className="font-mono text-xs bg-surface-subtle px-1 py-0.5 rounded-[4px]">localStorage</code>. No user accounts or advertising cookies are used.
          </li>
          <li>
            <strong className="text-foreground">Privacy-first usage telemetry &amp; session replay:</strong> When enabled in production, RazWebTools uses PostHog to measure aggregate feature usage (tool counts, search selections, output formats, processing duration, client runtime errors) and record anonymized UI interaction replays to improve usability. Passwords, text inputs, file inputs, displayed filenames, local media/blob previews, canvas contents, and extracted text/table/metadata previews are masked or blocked from recording, no advertising cookies are used, and browser Do Not Track preferences are respected.
          </li>
        </ul>
      </section>

      <section id="tools-list" className="space-y-4 scroll-mt-24 border-t border-border-subtle pt-8">
        <h2 className="font-display text-2xl font-bold text-foreground">Tool processing classification</h2>
        <p className="text-sm text-foreground-secondary leading-relaxed">
          Generated directly from the RazWebTools tool registry so every surface stays consistent.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6">
          {CATEGORY_ORDER.map((category) => {
            const tools = byCategory[category];
            return (
              <div key={category} className="border-t border-border-subtle pt-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-foreground">{getCategoryLabel(category)}</h3>
                  <span className="text-xs font-mono text-muted-foreground shrink-0 tabular-nums">
                    {tools.length} tools
                  </span>
                </div>
                <ul className="space-y-1 text-xs text-foreground-secondary">
                  {tools.map((tool) => (
                    <li key={tool.slug}>
                      <Link to={`/tools/${tool.slug}`} className="hover:text-primary-ink hover:underline underline-offset-2">
                        {tool.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <section id="terms" className="space-y-3 scroll-mt-24 border-t border-border-subtle pt-8">
        <h2 className="font-display text-2xl font-bold text-foreground">Terms of use</h2>
        <p className="text-sm sm:text-[15px] text-foreground-secondary leading-relaxed">
          RazWebTools is provided as-is for personal, educational, and authorized workflows. You are solely responsible for ensuring that any media you process complies with applicable copyright laws.
        </p>
      </section>

      <section id="copyright" className="space-y-3 scroll-mt-24 border-t border-border-subtle pt-8">
        <h2 className="font-display text-2xl font-bold text-foreground">Copyright &amp; reporting</h2>
        <p className="text-sm sm:text-[15px] text-foreground-secondary leading-relaxed">
          We respect the intellectual property rights of creators and rights holders. If you are a rights holder and need to report misuse or raise a concern, reach out using the contact options below.
        </p>
      </section>

      <section id="contact" className="space-y-4 scroll-mt-24 border-t border-border-subtle pt-8">
        <h2 className="font-display text-2xl font-bold text-foreground">Contact</h2>
        <p className="text-sm sm:text-[15px] text-foreground-secondary leading-relaxed">
          For bug reports, privacy questions, or copyright inquiries, use one of the direct channels below:
        </p>
        <div className="flex flex-col sm:flex-row flex-wrap gap-3">
          <a
            href={REPO_ISSUES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary-hover transition-colors"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>Open a GitHub issue</span>
          </a>
          <a
            href={`${REPO_ISSUES_URL}/new?title=Copyright%20or%20Privacy%20Inquiry`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md border border-border bg-card text-foreground text-sm font-semibold hover:border-border-strong hover:bg-surface-subtle transition-colors"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>Privacy / copyright request</span>
          </a>
          <a
            href={LINKEDIN_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md border border-border bg-card text-foreground text-sm font-semibold hover:border-border-strong hover:bg-surface-subtle transition-colors"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>Connect on LinkedIn</span>
          </a>
        </div>
      </section>
    </div>
  );
}

export default LegalPage;
