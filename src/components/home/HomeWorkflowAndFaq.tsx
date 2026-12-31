import { Link } from 'react-router-dom';
import { ArrowRight, Cpu, Globe, ShieldCheck } from 'lucide-react';
import FAQSection from '@/components/FAQSection';
import { ROADMAP_PHASES, getRegistrySummary } from '@/data/toolsCatalog';
import homeData from '@/data/homeData.json';

export default function HomeWorkflowAndFaq() {
  const { localCount } = getRegistrySummary();
  return (
    <>
      <section className="border-y border-border-subtle bg-surface-subtle/60 py-14 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
          <div className="lg:col-span-7 space-y-6">
            <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-[-0.025em] text-foreground text-center sm:text-left text-balance">
              How it works
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6">
              {homeData.howItWorks.map((step) => (
                <div key={step.num} className="space-y-1.5 border-t border-border-subtle pt-4">
                  <span className="font-mono text-xs font-semibold text-primary-ink tabular-nums">
                    {step.num}
                  </span>
                  <h3 className="font-display text-base font-bold text-foreground">{step.title}</h3>
                  <p className="text-sm text-foreground-secondary leading-relaxed">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-card border border-border rounded-xl p-6 shadow-[var(--shadow-bench)] space-y-5">
            <div className="flex items-center gap-3 pb-4 border-b border-border-subtle">
              <div className="w-9 h-9 rounded-md bg-primary-soft text-primary-ink flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-foreground">On-device privacy</h3>
                <p className="text-xs text-muted-foreground">Local files vs network requests</p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Cpu className="w-4 h-4 text-primary-ink shrink-0" />
                  <span className="tabular-nums">{localCount} tools run locally</span>
                </div>
                <p className="text-xs text-foreground-secondary leading-relaxed pl-6">
                  Processing happens in your browser via Web Audio, Canvas, PDF.js, pdf-lib, MediaPipe, Tesseract, and FFmpeg.wasm.
                </p>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Globe className="w-4 h-4 text-muted-foreground shrink-0" />
                  <span>Engines and fonts only</span>
                </div>
                <p className="text-xs text-foreground-secondary leading-relaxed pl-6">
                  WASM engines load once from CDNs on first use. Your files are never sent out.
                </p>
              </div>
            </div>

            <Link
              to="/legal#privacy"
              className="group inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-primary-ink hover:underline underline-offset-4"
            >
              <span>Privacy details</span>
              <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
        </div>
      </section>

      <section id="upcoming" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pt-14 lg:pt-20">
        <div className="space-y-5">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-foreground text-center sm:text-left text-balance">
            Release status
          </h2>
          <div className="divide-y divide-border-subtle border-y border-border-subtle">
            {ROADMAP_PHASES.map((row) => (
              <div
                key={row.phase}
                className="py-3.5 px-1 grid grid-cols-[minmax(0,1fr)_auto] items-start sm:items-center gap-4"
              >
                <div className="text-sm min-w-0">
                  <span className="font-mono font-semibold text-foreground">{row.phase}: </span>
                  <span className="text-foreground-secondary">{row.deliverables}</span>
                </div>
                <span
                  className={`text-[11px] font-mono px-2 py-0.5 rounded-[5px] shrink-0 whitespace-nowrap ${
                    row.status === 'Live'
                      ? 'bg-success-soft text-success-ink font-semibold'
                      : 'bg-surface-subtle text-muted-foreground'
                  }`}
                >
                  {row.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-10 py-14 lg:py-20" id="faqs">
        <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-foreground mb-5 text-center sm:text-left text-balance">
          Common questions
        </h2>
        <FAQSection title="" items={homeData.faqs} compact />
      </section>
    </>
  );
}
