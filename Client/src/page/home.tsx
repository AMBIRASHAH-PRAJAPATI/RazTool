import { Link } from 'react-router-dom';
import {
  ArrowRight,
  AudioLines,
  CloudCog,
  Cpu,
  FileImage,
  Film,
  Instagram,
  Puzzle,
  Scissors,
  ShieldCheck,
  VolumeX,
  Youtube,
  Zap,
} from 'lucide-react';
import HeroWaveformDemo from '@/components/HeroWaveformDemo';
import FAQSection from '@/components/FAQSection';
import { ROADMAP_PHASES } from '@/data/toolsCatalog';
import { buildRouteMeta } from '@/lib/seo';

export function meta() {
  return buildRouteMeta({
    title: 'RazTool — Useful Media Tools & Browser Utilities',
    description:
      'Privacy-first browser media tools for cutting, converting, compressing, and inspecting audio, video, and images.',
    path: '/',
  });
}

const HOME_FAQS = [
  {
    question: 'Are my files uploaded to a server?',
    answer:
      'Not for browser-based tools. MP3 Cutter, Audio Extractor, and Mute Video execute locally inside your browser using Web Audio API and FFmpeg.wasm. Only platform URL utilities (/youtube and /instagram) use a stateless server relay.',
  },
  {
    question: 'Which audio and video formats are supported?',
    answer:
      'Phase 1 local tools accept MP3, WAV, AAC, M4A, OGG for audio and MP4, WebM, MOV, MKV for video, exporting MP3, WAV, AAC, MP4, or WebM depending on the tool.',
  },
  {
    question: 'Is there a file size limit?',
    answer:
      'Because browser tools process files inside local RAM/WASM memory, we recommend files up to 250 MB for smooth performance across desktop and mobile browsers.',
  },
  {
    question: 'Do I need an account or installation?',
    answer:
      'No account or sign-up is required. All web tools run directly in modern Chrome, Firefox, Edge, and Safari browsers.',
  },
  {
    question: 'What happens if processing fails on a large or unusual file?',
    answer:
      'You receive an explicit error message and a retry path. You can reset the FFmpeg worker without reloading the entire page, and temporary object URLs are revoked automatically.',
  },
  {
    question: 'What does the RazTool browser extension do?',
    answer:
      'The companion Manifest V3 extension gives toolbar shortcuts into RazTool audio, video, and local file tools without broad permissions.',
  },
];

const POPULAR_TOOLS = [
  {
    title: 'MP3 Cutter / Trimmer',
    description: 'Visualize waveform peaks, pick exact start/end times, apply fades, and export MP3 or WAV.',
    category: 'Audio',
    mode: 'Runs in browser',
    isLocal: true,
    icon: Scissors,
    to: '/tools/mp3-cutter',
  },
  {
    title: 'Audio Extractor',
    description: 'Pull clean MP3, WAV, or AAC audio directly out of a local MP4, WebM, or MOV video file.',
    category: 'Audio / Video',
    mode: 'Runs in browser',
    isLocal: true,
    icon: AudioLines,
    to: '/tools/audio-extractor',
  },
  {
    title: 'Mute Video',
    description: 'Strip audio tracks from video clips with zero-loss stream copy (-c:v copy -an).',
    category: 'Video',
    mode: 'Runs in browser',
    isLocal: true,
    icon: VolumeX,
    to: '/tools/mute-video',
  },
  {
    title: 'YouTube Suite',
    description: 'Dedicated modes for MP3, Video+Audio MP4, Shorts, and Video-Only streams.',
    category: 'Platform URL',
    mode: 'Server assisted',
    isLocal: false,
    icon: Youtube,
    to: '/youtube',
  },
  {
    title: 'Instagram Reels',
    description: 'Preview public Reels in native aspect ratio and save original MP4 or photo files.',
    category: 'Platform URL',
    mode: 'Server assisted',
    isLocal: false,
    icon: Instagram,
    to: '/instagram',
  },
  {
    title: 'Video Trimmer',
    description: 'Cut start and end points on MP4 and WebM clips locally with timeline handles.',
    category: 'Video',
    mode: 'Runs in browser',
    isLocal: true,
    icon: Film,
    to: '/tools/video-cutter',
  },
];

const CATEGORIES = [
  {
    title: 'Audio Tools',
    subtitle: 'Cut, extract, convert, merge, adjust speed or volume, and manage silence ranges.',
    formats: ['MP3', 'WAV', 'AAC', 'OGG'],
    icon: AudioLines,
    to: '/tools?category=audio',
  },
  {
    title: 'Video Tools',
    subtitle: 'Mute tracks, trim clips, compress, resize, crop, convert formats, and build GIFs.',
    formats: ['MP4', 'WEBM', 'MOV', 'GIF'],
    icon: Film,
    to: '/tools?category=video',
  },
  {
    title: 'Image & PDF',
    subtitle: 'Extract crisp full-resolution video frames and assemble images into clean PDFs.',
    formats: ['PNG', 'JPG', 'WEBP', 'PDF'],
    icon: FileImage,
    to: '/tools?category=image-pdf',
  },
  {
    title: 'Platform & File Utilities',
    subtitle: 'YouTube & Instagram link tools plus local audio/video metadata inspectors.',
    formats: ['URL', 'MP4', 'MP3', 'TAGS'],
    icon: Zap,
    to: '/youtube',
  },
];

function HomePage() {
  return (
    <div className="w-full">
      {/* 1. Hero Section: Asymmetric Swiss Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pt-10 pb-16 lg:pt-16 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-5 space-y-6">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded border border-border bg-card text-xs font-mono text-muted-foreground">
              <span className="w-2 h-2 rounded-full bg-primary inline-block" aria-hidden="true" />
              <span>Browser-First Media Utilities</span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-foreground leading-[1.08]">
              Useful media tools. No editing software required.
            </h1>

            <p className="text-base sm:text-lg text-muted-foreground leading-relaxed">
              Trim audio, extract soundtracks, mute videos, or save authorized media—directly from a clean workspace with honest local vs. server labels.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/tools"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-primary text-primary-foreground rounded-md border border-foreground/20 hover:brightness-95 transition-all"
              >
                <span>Explore tools</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/tools?category=audio"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-card text-foreground rounded-md border border-border hover:border-foreground/40 transition-colors"
              >
                <span>Browse audio &amp; video</span>
              </Link>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-5 text-xs font-mono text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-lime-700 dark:text-lime-400" />
                Processed on your device
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-lime-700 dark:text-lime-400" />
                Zero install · Free tier
              </span>
            </div>
          </div>

          <div className="lg:col-span-7">
            <HeroWaveformDemo />
          </div>
        </div>
      </section>

      {/* 2. Popular Tools */}
      <section className="border-y border-border bg-secondary/45 py-16 lg:py-20" id="popular-tools">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div>
              <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                01 / Curated Utilities
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-foreground mt-1.5">
                Popular Tools
              </h2>
            </div>
            <p className="text-sm text-muted-foreground max-w-md">
              Focused single-task tools with transparent execution labels—never fake progress or hidden uploads.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {POPULAR_TOOLS.map((tool) => {
              const Icon = tool.icon;
              return (
                <Link
                  key={tool.title}
                  to={tool.to}
                  className="group bg-card border border-border hover:border-foreground/45 rounded-lg p-6 transition-all hover:-translate-y-0.5 flex flex-col justify-between gap-5"
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="w-10 h-10 rounded-md bg-accent text-accent-foreground border border-foreground/10 flex items-center justify-center">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-mono rounded border ${
                          tool.isLocal
                            ? 'bg-accent text-accent-foreground border-foreground/15'
                            : 'bg-secondary text-secondary-foreground border-border'
                        }`}
                      >
                        {tool.mode}
                      </span>
                    </div>
                    <div>
                      <h3 className="font-display text-lg font-bold text-foreground group-hover:underline decoration-2 underline-offset-4">
                        {tool.title}
                      </h3>
                      <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
                        {tool.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs font-mono text-muted-foreground pt-3 border-t border-border/70">
                    <span>{tool.category}</span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Browse by Category */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-16 lg:py-20" id="categories">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
              02 / Directory
            </span>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-foreground mt-1.5">
              Browse by Category
            </h2>
          </div>
          <Link to="/tools" className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground hover:underline">
            <span>View full tool directory</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="divide-y divide-border border border-border rounded-lg bg-card overflow-hidden">
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            return (
              <Link
                key={cat.title}
                to={cat.to}
                className="group flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 hover:bg-secondary/50 transition-colors"
              >
                <div className="flex items-start sm:items-center gap-4">
                  <div className="w-10 h-10 rounded-md bg-secondary border border-border flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5 text-foreground" />
                  </div>
                  <div>
                    <h3 className="font-display text-lg font-bold text-foreground">{cat.title}</h3>
                    <p className="text-sm text-muted-foreground mt-0.5">{cat.subtitle}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {cat.formats.map((fmt) => (
                    <span
                      key={fmt}
                      className="px-2.5 py-1 text-xs font-mono bg-background border border-border rounded text-foreground"
                    >
                      {fmt}
                    </span>
                  ))}
                  <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:translate-x-1 transition-transform ml-1" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 4. How RazTool Works & Honest Privacy */}
      <section className="border-y border-border bg-secondary/45 py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          <div className="lg:col-span-7 space-y-6">
            <div>
              <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                03 / Workflow
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-foreground mt-1.5">
                How RazTool Works
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                { num: '01', title: 'Choose a tool', desc: 'Pick an audio, video, or URL utility from the directory with no sign-up.' },
                { num: '02', title: 'Add file or link', desc: 'Drop a local media file into your browser or paste a supported link.' },
                { num: '03', title: 'Adjust & preview', desc: 'Set trim handles, pick output formats, and preview before exporting.' },
                { num: '04', title: 'Export result', desc: 'Save your processed file directly with object URLs cleaned up afterward.' },
              ].map((step) => (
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
                  <span>Processed on your device</span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Audio cutting, video audio extraction, and video muting execute locally via Web Audio API and FFmpeg.wasm. Files stay in browser memory.
                </p>
              </div>

              <div className="p-4 rounded-md bg-secondary border border-border space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <CloudCog className="w-4 h-4" />
                  <span>Server-assisted URL utilities</span>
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

      {/* 5. Phases & Upcoming Features */}
      <section id="upcoming" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pt-16 lg:pt-20">
        <div className="border border-border rounded-lg bg-card overflow-hidden">
          <div className="p-6 sm:p-7 border-b border-border">
            <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
              04 / Releases &amp; Future Plans
            </span>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-foreground mt-1">
              Phases &amp; Upcoming Features
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              See what tools are live in your browser today and what upcoming features are planned next.
            </p>
          </div>
          <div className="divide-y divide-border">
            {ROADMAP_PHASES.map((row) => (
              <div key={row.phase} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="text-sm">
                  <span className="font-mono font-semibold text-foreground">{row.phase}: </span>
                  <span className="text-muted-foreground">{row.deliverables}</span>
                </div>
                <span
                  className={`text-xs font-mono px-2.5 py-0.5 rounded border w-fit ${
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

      {/* 6. Extension & FAQ */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-16 lg:py-20" id="faqs">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 bg-card border border-border rounded-lg p-6 sm:p-7 space-y-5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-foreground/15 bg-accent text-accent-foreground text-xs font-mono font-semibold">
              <Puzzle className="w-3.5 h-3.5" />
              <span>Companion Extension</span>
            </div>

            <div className="space-y-2">
              <h3 className="font-display text-2xl font-bold text-foreground">RazTool Browser Extension</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Quick-access popup for Chrome and Chromium browsers—jump straight into Audio, Video, or open supported workflows without leaving your tab.
              </p>
            </div>

            {/* Realistic Popup Preview */}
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
            <div className="mb-6">
              <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                05 / FAQ
              </span>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-foreground mt-1">
                Common Questions
              </h2>
            </div>
            <FAQSection title="" items={HOME_FAQS} compact />
          </div>
        </div>
      </section>
    </div>
  );
}

export default HomePage;
