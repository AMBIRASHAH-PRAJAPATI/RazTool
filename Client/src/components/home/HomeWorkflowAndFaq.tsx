import { Link } from 'react-router-dom';
import { ArrowRight, CloudCog, Cpu, Puzzle, ShieldCheck } from 'lucide-react';
import FAQSection from '@/components/FAQSection';
import { ROADMAP_PHASES, getRegistrySummary } from '@/data/toolsCatalog';
import homeData from '@/data/homeData.json';

export default function HomeWorkflowAndFaq() {
  const { localCount, platformCount } = getRegistrySummary();
  return (
    <>
      <section className="border-y border-border bg-secondary/45 py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          <div className="lg:col-span-7 space-y-6">
            <div className="text-center sm:text-left">
              <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                03 / Workflow
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-foreground mt-1.5 text-balance">
                How RazTool Works
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {homeData.howItWorks.map((step) => (
                <div key={step.num} className="bg-card border border-border rounded-lg p-5 space-y-2.5">
                  <span className="inline-block font-mono text-xs font-semibold px-2 py-0.5 rounded bg-accent text-accent-foreground border border-foreground/15">
                    {step.num}
                  </span>
                  <h3 className="font-display text-base font-bold text-foreground">{step.title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-card border border-foreground/20 rounded-lg p-6 sm:p-7 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-md bg-primary text-primary-foreground border border-foreground/20 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-xl font-bold text-foreground">Honest Privacy</h3>
                <p className="text-xs text-muted-foreground">Clear separation of local vs. server tasks</p>
              </div>
            </div>

            <div className="space-y-3">
              <div className="p-4 rounded-md bg-accent/55 border border-foreground/15 space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-accent-foreground">
                  <Cpu className="w-4 h-4" />
                  <span>{localCount} tools processed on your device</span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  All {localCount} audio, video, image, PDF, QR, and metadata tools under /tools run locally in your browser via Web Audio API, HTML5 Canvas, PDF.js/pdf-lib, MediaPipe, QR decoders, and FFmpeg.wasm. Files stay on your device.
                </p>
              </div>

              <div className="p-4 rounded-md bg-secondary border border-border space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <CloudCog className="w-4 h-4" />
                  <span>{platformCount} server-assisted URL utilities ({localCount + platformCount} total tools)</span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  YouTube and Instagram URL lookups relay metadata through our stateless API, and temporary muxed files are deleted immediately after streaming.
                </p>
              </div>
            </div>

            <Link
              to="/legal#privacy"
              className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-foreground hover:underline"
            >
              <span>Read privacy &amp; retention details</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </section>

      <section id="upcoming" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pt-16 lg:pt-20">
        <div className="border border-border rounded-lg bg-card overflow-hidden">
          <div className="p-6 sm:p-7 border-b border-border text-center sm:text-left">
            <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
              04 / Releases &amp; Future Plans
            </span>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-foreground mt-1 text-balance">
              Phases &amp; Upcoming Features
            </h2>
            <p className="text-sm text-muted-foreground mt-1 text-pretty">
              See what tools are live in your browser today and what upcoming features are planned next.
            </p>
          </div>
          <div className="divide-y divide-border">
            {ROADMAP_PHASES.map((row) => (
              <div key={row.phase} className="px-4 sm:px-6 py-3.5 grid grid-cols-[minmax(0,1fr)_auto] items-start sm:items-center gap-3">
                <div className="text-sm min-w-0">
                  <span className="font-mono font-semibold text-foreground">{row.phase}: </span>
                  <span className="text-muted-foreground">{row.deliverables}</span>
                </div>
                <span
                  className={`text-xs font-mono px-2.5 py-0.5 rounded border shrink-0 whitespace-nowrap ${
                    row.status === 'Live'
                      ? 'bg-accent text-accent-foreground border-foreground/15'
                      : 'bg-secondary text-muted-foreground border-border'
                  }`}
                >
                  {row.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-16 lg:py-20" id="faqs">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 bg-card border border-border rounded-lg p-6 sm:p-7 space-y-5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-foreground/15 bg-accent text-accent-foreground text-xs font-mono font-semibold">
              <Puzzle className="w-3.5 h-3.5" />
              <span>Companion Extension · Coming Soon</span>
            </div>

            <div className="space-y-2">
              <h3 className="font-display text-2xl font-bold text-foreground">RazTool Browser Extension</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Quick-access popup for Chrome and Chromium browsers, coming shortly. Jump straight into Audio, Video, or open supported workflows without leaving your tab.
              </p>
            </div>

            <div className="bg-background border border-border rounded-md p-4 space-y-3">
              <div className="flex items-center justify-between text-xs font-mono border-b border-border pb-2">
                <span className="font-semibold text-foreground">RazTool Popup · MV3</span>
                <span className="text-muted-foreground">Minimal permissions</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2 rounded border border-border bg-card font-medium">MP3 Cutter</div>
                <div className="p-2 rounded border border-border bg-card font-medium">Audio Extractor</div>
                <div className="p-2 rounded border border-border bg-card font-medium">Mute Video</div>
                <div className="p-2 rounded border border-border bg-card font-medium">Open Directory</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-muted-foreground">
              <span className="px-2.5 py-1 rounded border border-border bg-secondary">Chrome</span>
              <span className="px-2.5 py-1 rounded border border-border bg-secondary">Edge</span>
              <span className="px-2.5 py-1 rounded border border-border bg-secondary">Manifest V3</span>
            </div>

            <Link
              to="/extension"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-md border border-foreground/20 hover:brightness-95 transition-all"
            >
              <span>View extension details</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="lg:col-span-7">
            <div className="mb-6 text-center sm:text-left">
              <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                05 / FAQ
              </span>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-foreground mt-1 text-balance">
                Common Questions
              </h2>
            </div>
            <FAQSection title="" items={homeData.faqs} compact />
          </div>
        </div>
      </section>
    </>
  );
}
