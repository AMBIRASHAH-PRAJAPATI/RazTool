import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';

const linkClass =
  'inline-flex items-center min-h-[38px] text-muted-foreground hover:text-foreground transition-colors duration-[var(--duration-fast)] rounded-sm';

const Footer = () => {
  return (
    <footer className="mt-20 border-t border-border-subtle bg-card text-card-foreground">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-12 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-x-6 gap-y-8 lg:gap-10">
        <div className="col-span-2 md:col-span-3 lg:col-span-2 space-y-3.5">
          <Link to="/" className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight">
            <span
              className="w-3 h-3 rounded-[3px] bg-primary inline-flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <span className="w-1 h-1 rounded-full bg-primary-foreground" />
            </span>
            <span>RazWebTools</span>
          </Link>
          <p className="text-sm text-foreground-secondary max-w-sm leading-relaxed">
            Audio, video, image, PDF, and data tools that run directly inside your browser memory. No accounts, no uploads.
          </p>
          <div className="inline-flex items-center gap-2 text-xs font-mono text-primary-ink pt-0.5">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>In-browser processing · Zero file uploads</span>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Media tools
          </h3>
          <ul className="space-y-0.5 text-sm">
            <li><Link to="/tools?category=audio" className={linkClass}>Audio tools</Link></li>
            <li><Link to="/tools?category=video" className={linkClass}>Video tools</Link></li>
            <li><Link to="/tools?category=image" className={linkClass}>Image tools</Link></li>
            <li><Link to="/tools?category=pdf" className={linkClass}>PDF tools</Link></li>
            <li><Link to="/tools/mp3-cutter" className={linkClass}>MP3 Cutter</Link></li>
            <li><Link to="/tools/mute-video" className={linkClass}>Mute Video</Link></li>
          </ul>
        </div>

        <div className="space-y-2">
          <h3 className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Popular
          </h3>
          <ul className="space-y-0.5 text-sm">
            <li><Link to="/tools" className={linkClass}>All tools directory</Link></li>
            <li><Link to="/tools/compress-pdf" className={linkClass}>Compress PDF</Link></li>
            <li><Link to="/tools/image-background" className={linkClass}>Background Remover</Link></li>
            <li><Link to="/tools/qr-code" className={linkClass}>QR Code Studio</Link></li>
          </ul>
        </div>

        <div className="col-span-2 md:col-span-1 space-y-2">
          <h3 className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Policies
          </h3>
          <ul className="grid grid-cols-2 md:grid-cols-1 gap-x-4 space-y-0.5 text-sm">
            <li><Link to="/legal#about" className={linkClass}>About</Link></li>
            <li><Link to="/legal#privacy" className={linkClass}>Privacy policy</Link></li>
            <li><Link to="/legal#terms" className={linkClass}>Terms of use</Link></li>
            <li><Link to="/legal#copyright" className={linkClass}>Copyright</Link></li>
            <li><Link to="/legal#contact" className={linkClass}>Contact</Link></li>
          </ul>
        </div>
      </div>

      <div className="border-t border-border-subtle">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left text-xs text-muted-foreground">
          <p>© {new Date().getFullYear()} RazWebTools. For personal and authorized media workflows.</p>
          <p className="font-mono">Local files never leave your device</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
