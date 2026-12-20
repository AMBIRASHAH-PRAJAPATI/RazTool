import { Link } from 'react-router-dom';
import { ArrowRight, Check, Puzzle, ShieldCheck } from 'lucide-react';
import { buildRouteMeta } from '@/lib/seo';
import { getRegistrySummary } from '@/data/toolsCatalog';

export function meta() {
  return buildRouteMeta({
    title: 'Browser Extension | RazTool',
    description:
      'Upcoming Manifest V3 companion extension for RazTool media utilities with minimal permissions.',
    path: '/extension',
  });
}

function ExtensionPage() {
  const { localCount } = getRegistrySummary();
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-12">
      <header className="space-y-4 border-b border-border pb-8 text-center sm:text-left">
        <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-accent text-accent-foreground border border-foreground/15 text-xs font-mono font-semibold">
          <Puzzle className="w-3.5 h-3.5 shrink-0" />
          <span>Chrome Manifest V3 · Coming Soon</span>
        </div>
        <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-foreground text-balance">
          RazTool Browser Extension
        </h1>
        <p className="text-base text-muted-foreground max-w-2xl mx-auto sm:mx-0 leading-relaxed text-pretty">
          A lightweight companion extension for launching RazTool audio, video, and local-file workflows right from your browser toolbar. Currently in development and will be available shortly.
        </p>
      </header>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-6 space-y-5">
          <h2 className="font-display text-2xl font-bold text-foreground">What it will provide</h2>
          <ul className="space-y-3 text-sm text-muted-foreground">
            {[
              'Toolbar popup with one-click shortcuts to Audio, Video, and Image/PDF tools.',
              'Open-in-RazTool workflow for local files or supported page contexts.',
              'Minimal Manifest V3 permissions, with no broad <all_urls> access or cookie harvesting.',
              'Will be available shortly on the Chrome Web Store after permissions and policy review.',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-lime-700 dark:text-lime-400 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <div className="p-4 rounded-lg border border-border bg-card space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <ShieldCheck className="w-4 h-4 text-lime-700 dark:text-lime-400" />
              <span>Permissions &amp; Privacy</span>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              The Manifest V3 extension requests only <code className="font-mono">activeTab</code> (to read the active tab URL on <code className="font-mono">youtube.com</code> when clicked) and <code className="font-mono">downloads</code> (to save chosen exports). It does not collect browsing history or extract private cookies, and heavy media processing stays inside the RazTool web workspace.
            </p>
          </div>
        </div>

        {/* Realistic Extension Popup & Status Card */}
        <div className="lg:col-span-6 space-y-4">
          <div className="border border-foreground/20 rounded-lg bg-card p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2 font-display font-bold text-sm">
                <span className="w-2.5 h-2.5 bg-primary border border-foreground/30 inline-block" />
                <span>RazTool Extension</span>
              </div>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-secondary text-muted-foreground border border-border">
                Upcoming
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <Link to="/tools/mp3-cutter" className="p-3 rounded border border-border bg-background hover:border-foreground/40 font-medium">
                MP3 Cutter
              </Link>
              <Link to="/tools/audio-extractor" className="p-3 rounded border border-border bg-background hover:border-foreground/40 font-medium">
                Audio Extractor
              </Link>
              <Link to="/tools/mute-video" className="p-3 rounded border border-border bg-background hover:border-foreground/40 font-medium">
                Mute Video
              </Link>
              <Link to="/youtube" className="p-3 rounded border border-border bg-background hover:border-foreground/40 font-medium">
                YouTube Suite
              </Link>
            </div>

            <div className="pt-2 border-t border-border text-xs text-muted-foreground space-y-1.5">
              <p className="font-semibold text-foreground">Availability</p>
              <p>
                The browser extension is an upcoming release and will be available shortly. All {localCount} local audio, video, image, and PDF utilities work directly in your browser today.
              </p>
            </div>
          </div>

          <Link
            to="/tools"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-md border border-foreground/20"
          >
            <span>Use web tools now</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </section>
    </div>
  );
}

export default ExtensionPage;
