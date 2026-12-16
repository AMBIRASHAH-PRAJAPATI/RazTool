import { buildRouteMeta } from '@/lib/seo';

export function meta() {
  return buildRouteMeta({
    title: 'About, Privacy & Terms — RazTool',
    description:
      'Privacy policy, terms of use, and copyright reporting information for RazTool.',
    path: '/legal',
  });
}

function LegalPage() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-12">
      <header className="space-y-2 border-b border-border pb-6">
        <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
          Documentation &amp; Policies
        </span>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-foreground">
          About, Privacy &amp; Terms
        </h1>
      </header>

      <section id="about" className="space-y-3 scroll-mt-24">
        <h2 className="font-display text-2xl font-bold text-foreground">About RazTool</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          RazTool is a free-tier-first media utility workspace combining client-side audio/video processing (Web Audio API and FFmpeg.wasm) with platform link utilities.
        </p>
      </section>

      <section id="privacy" className="space-y-3 scroll-mt-24 border-t border-border pt-8">
        <h2 className="font-display text-2xl font-bold text-foreground">Privacy Policy &amp; File Retention</h2>
        <ul className="space-y-2 text-sm text-muted-foreground list-disc pl-5 leading-relaxed">
          <li>
            <strong>Local Browser Tools (/tools):</strong> Audio Cutter, Audio Extractor, and Mute Video run inside your browser. Your files are not uploaded to any server, and generated Blob URLs are revoked when you reset or leave the page.
          </li>
          <li>
            <strong>Server-Assisted URL Tools (/youtube, /instagram):</strong> URLs submitted are forwarded through our stateless API to retrieve public stream metadata. Temporary muxing files in <code className="font-mono">os.tmpdir()</code> are deleted immediately after streaming completes or aborts.
          </li>
          <li>
            <strong>Local Preferences:</strong> Theme choice and tool favorites are stored only in your browser&apos;s <code className="font-mono">localStorage</code>. No user accounts or tracking analytics are used.
          </li>
        </ul>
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
          We respect the intellectual property rights of creators and platforms. Where official download or subscription features exist (such as YouTube Premium or creator-enabled exports), please use them. If you are a rights holder and need to report misuse or request removal/blocking of specific integrations, reach out via the contact details below.
        </p>
      </section>

      <section id="contact" className="space-y-3 scroll-mt-24 border-t border-border pt-8">
        <h2 className="font-display text-2xl font-bold text-foreground">Contact</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          For bug reports, copyright inquiries, or extension support, please open an issue in the RazTool project repository or contact the maintainer directly.
        </p>
      </section>
    </div>
  );
}

export default LegalPage;
