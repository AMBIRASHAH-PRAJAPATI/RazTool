import { Link } from 'react-router-dom';
import { ExternalLink, Info } from 'lucide-react';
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
const LAST_UPDATED = '1 January 2027';

function LegalPage() {
  const { localCount, byCategory } = getRegistrySummary();

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
      <header className="space-y-3 border-b border-border-subtle pb-6">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-foreground text-balance">
          About, privacy &amp; terms
        </h1>
        <p className="text-xs font-mono text-muted-foreground tabular-nums">
          Last updated: {LAST_UPDATED} · {localCount} in-browser tools
        </p>
        <p className="inline-flex items-start gap-2 text-xs text-warning-ink pt-1">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Draft policy text provided for transparency and awaiting formal legal review.</span>
        </p>
        <nav aria-label="Legal sections" className="pt-2 flex flex-wrap gap-2">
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
              className="text-xs font-medium px-3 py-1.5 rounded-md bg-surface-subtle text-foreground-secondary hover:bg-primary-soft hover:text-primary-ink transition-colors min-h-[40px] inline-flex items-center"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>

      <section id="about" className="space-y-3 scroll-mt-24">
        <h2 className="font-display text-2xl font-bold text-foreground">About RazWebTools</h2>
        <p className="text-sm sm:text-[15px] text-foreground-secondary leading-relaxed">
          RazWebTools is a browser-based media utility suite with {localCount} tools running locally via Web Audio API, HTML5 Canvas, FFmpeg.wasm, PDF.js, pdf-lib, MediaPipe, Tesseract, and QR decoders. No accounts or output watermarks are added.
        </p>
        <p className="text-sm sm:text-[15px] text-foreground-secondary leading-relaxed">
          Built and maintained by{' '}
          <a
            href={LINKEDIN_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary-ink font-semibold underline underline-offset-4 hover:opacity-80 inline-flex items-center gap-1 min-h-[28px] py-1"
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
            <strong className="text-foreground">In-browser tools ({localCount} tools under /tools):</strong> Your files stay in your browser memory and are not uploaded to a RazWebTools server. Temporary preview URLs are revoked when you replace a file, reset, or close the tab.
          </li>
          <li>
            <strong className="text-foreground">Fonts &amp; third-party engine requests:</strong> UI fonts are self-hosted with the app bundle (no external Google Fonts requests). FFmpeg.wasm loads its engine from public CDNs (jsDelivr with unpkg fallback, or a configured self-hosted base URL), Background Remover loads MediaPipe Vision WASM and model assets on first use, and OCR downloads Tesseract.js worker and language data on first run.
          </li>
          <li>
            <strong className="text-foreground">Cookies &amp; local storage:</strong> RazWebTools stores UI preferences (theme mode, starred tools, recently used tools) and a pseudonymous PostHog session identifier in your browser&apos;s <code className="font-mono text-xs bg-surface-subtle px-1 py-0.5 rounded-[4px]">localStorage</code>. No user accounts or advertising cookies are used.
          </li>
          <li>
            <strong className="text-foreground">Usage analytics &amp; error diagnostics:</strong> When configured in production, PostHog records aggregate tool usage (tool slug, search selection, output format, duration, and sanitized error context) plus masked UI session replays. Inputs, text, file inputs, local media/blob previews, canvas output, and filenames/local paths inside error messages are masked or redacted before sending. Browser Do Not Track preferences are respected.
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
                    {tools.length} {tools.length === 1 ? 'tool' : 'tools'}
                  </span>
                </div>
                <ul className="space-y-1 text-xs text-foreground-secondary">
                  {tools.map((tool) => (
                    <li key={tool.slug}>
                      <Link to={`/tools/${tool.slug}`} className="inline-flex items-center min-h-[28px] hover:text-primary-ink hover:underline underline-offset-2">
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
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md border border-border-control bg-card text-foreground text-sm font-semibold hover:border-border-strong hover:bg-surface-subtle transition-colors"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>Privacy / copyright request</span>
          </a>
          <a
            href={LINKEDIN_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md border border-border-control bg-card text-foreground text-sm font-semibold hover:border-border-strong hover:bg-surface-subtle transition-colors"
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
