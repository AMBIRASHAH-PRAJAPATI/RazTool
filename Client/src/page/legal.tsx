import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { buildRouteMeta } from '@/lib/seo';
import {
  getCategoryLabel,
  getRegistrySummary,
  type ToolCategory,
} from '@/data/toolsCatalog';

export function meta() {
  return buildRouteMeta({
    title: 'About, Privacy & Terms — RazTool',
    description:
      'Privacy policy, processing architecture, terms of use, and contact details for RazTool.',
    path: '/legal',
  });
}

const CATEGORY_ORDER: ToolCategory[] = ['audio', 'video', 'image', 'pdf', 'utilities'];
const REPO_ISSUES_URL = 'https://github.com/AMBIRASHAH-PRAJAPATI/RazTool/issues';
const LAST_UPDATED = '22 December 2026';

function LegalPage() {
  const { localCount, byCategory, platformTools } = getRegistrySummary();

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-10">
      <header className="space-y-3 border-b border-border pb-6 text-center sm:text-left">
        <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
          Documentation &amp; Policies
        </span>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-foreground text-balance">
          About, Privacy &amp; Terms
        </h1>
        <p className="text-xs font-mono text-muted-foreground">
          Last updated: {LAST_UPDATED} · {localCount} In-browser tools · {platformTools.length} Server-assisted platform tools
        </p>
        <nav aria-label="Legal sections" className="pt-2 flex flex-wrap justify-center sm:justify-start gap-2">
          {[
            { href: '#about', label: 'About' },
            { href: '#privacy', label: 'Privacy' },
            { href: '#tools-list', label: 'Processing Map' },
            { href: '#terms', label: 'Terms' },
            { href: '#copyright', label: 'Copyright' },
            { href: '#contact', label: 'Contact' },
          ].map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-xs font-mono px-2.5 py-1.5 rounded border border-border bg-secondary text-foreground hover:bg-accent transition-colors min-h-[36px] inline-flex items-center"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>

      <section id="about" className="space-y-3 scroll-mt-24">
        <h2 className="font-display text-2xl font-bold text-foreground">About RazTool</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          RazTool is a local-first media utility workspace with {localCount} browser-based tools running locally (via Web Audio API, HTML5 Canvas, FFmpeg.wasm, PDF.js/pdf-lib, MediaPipe, and QR decoders), alongside {platformTools.length} server-assisted platform link utilities for public YouTube and Instagram URLs ({localCount + platformTools.length} total). No account wall, watermarks, or tracking analytics are required.
        </p>
      </section>

      <section id="privacy" className="space-y-3 scroll-mt-24 border-t border-border pt-8">
        <h2 className="font-display text-2xl font-bold text-foreground">Privacy Policy &amp; File Retention</h2>
        <ul className="space-y-2.5 text-sm text-muted-foreground list-disc pl-5 leading-relaxed">
          <li>
            <strong>In-browser tools ({localCount} tools under /tools):</strong> Your audio, video, image, and PDF files stay inside your browser memory and are never uploaded to our server. Temporary Blob preview URLs are revoked automatically when you replace a file, reset, or close the tab.
          </li>
          <li>
            <strong>Server-assisted URL tools (/youtube, /instagram):</strong> Submitted links are forwarded to our stateless API to fetch public stream metadata and proxy or mux downloads. Temporary server files created in <code className="font-mono">os.tmpdir()</code> are deleted immediately after streaming completes or aborts.
          </li>
          <li>
            <strong>Third-party engine &amp; font requests:</strong> FFmpeg.wasm tools download the WebAssembly engine core from public CDNs (jsDelivr with unpkg fallback, or a configured self-hosted base URL), and Background Remover loads MediaPipe Vision WASM + the Selfie Segmenter model from jsDelivr / Google Cloud Storage on first use — your media files themselves are never sent to those CDNs. Web fonts may be requested from Google Fonts depending on your browser cache.
          </li>
          <li>
            <strong>Cookies &amp; local storage:</strong> RazTool stores only UI preferences (theme mode, starred favourite tools, and recently used tools) in your browser&apos;s <code className="font-mono">localStorage</code>. No user accounts, advertising cookies, or tracking analytics are used.
          </li>
        </ul>
      </section>

      <section id="tools-list" className="space-y-4 scroll-mt-24 border-t border-border pt-8">
        <h2 className="font-display text-2xl font-bold text-foreground">Tool Processing Classification</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Generated directly from the RazTool tool registry so every surface stays consistent.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {CATEGORY_ORDER.map((category) => {
            const tools = byCategory[category];
            return (
              <div key={category} className="border border-border rounded-lg bg-card p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-foreground">{getCategoryLabel(category)}</h3>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-accent text-accent-foreground border border-foreground/15 shrink-0">
                    In browser · {tools.length}
                  </span>
                </div>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {tools.map((tool) => (
                    <li key={tool.slug}>
                      <Link to={`/tools/${tool.slug}`} className="hover:text-foreground hover:underline">
                        {tool.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        <div className="border border-border rounded-lg bg-secondary/50 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-foreground">Platform Link Utilities</h3>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-card text-foreground border border-border shrink-0">
              Server-assisted · {platformTools.length}
            </span>
          </div>
          <ul className="space-y-2 text-xs text-muted-foreground">
            {platformTools.map((pt) => (
              <li key={pt.id}>
                <Link to={pt.path} className="font-semibold text-foreground hover:underline">
                  {pt.name}
                </Link>
                {' — '}
                {pt.retentionNote}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="terms" className="space-y-3 scroll-mt-24 border-t border-border pt-8">
        <h2 className="font-display text-2xl font-bold text-foreground">Terms of Use</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          RazTool is provided as-is for personal, educational, and authorized workflows. You are solely responsible for ensuring that any media you process or download complies with applicable copyright laws and third-party platform terms of service.
        </p>
      </section>

      <section id="copyright" className="space-y-3 scroll-mt-24 border-t border-border pt-8">
        <h2 className="font-display text-2xl font-bold text-foreground">Copyright &amp; Reporting</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          We respect the intellectual property rights of creators and platforms. Where official download or subscription features exist (such as YouTube Premium or creator-enabled exports), please use them. If you are a rights holder and need to report misuse or request removal/blocking of specific integrations, reach out using the contact options below.
        </p>
      </section>

      <section id="contact" className="space-y-4 scroll-mt-24 border-t border-border pt-8">
        <h2 className="font-display text-2xl font-bold text-foreground">Contact</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          For bug reports, privacy questions, copyright inquiries, or extension feedback, use one of the direct channels below:
        </p>
        <div className="flex flex-col sm:flex-row gap-3">
          <a
            href={REPO_ISSUES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md border border-foreground/20 bg-primary text-primary-foreground text-sm font-semibold hover:brightness-95 transition-all"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>Open a GitHub Issue</span>
          </a>
          <a
            href={`${REPO_ISSUES_URL}/new?title=Copyright%20or%20Privacy%20Inquiry`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md border border-border bg-card text-foreground text-sm font-semibold hover:bg-secondary transition-colors"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>Submit Copyright / Privacy Request</span>
          </a>
        </div>
      </section>
    </div>
  );
}

export default LegalPage;
