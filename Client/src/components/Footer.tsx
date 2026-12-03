import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';

const Footer = () => {
  return (
    <footer className="mt-20 border-t border-border bg-card text-card-foreground">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-10">
        <div className="lg:col-span-2 space-y-3">
          <Link to="/" className="inline-flex items-center gap-2 font-display text-lg font-bold tracking-tight">
            <span className="w-2.5 h-2.5 bg-primary border border-foreground/30 inline-block" aria-hidden="true" />
            <span>RazTool</span>
          </Link>
          <p className="text-sm text-muted-foreground max-w-sm leading-relaxed">
            Practical, privacy-conscious audio, video, and file utilities. Local tools process directly in your browser; platform URL utilities use a stateless relay.
          </p>
          <div className="inline-flex items-center gap-2 text-xs font-mono px-2.5 py-1 rounded border border-border bg-secondary text-foreground">
            <ShieldCheck className="w-3.5 h-3.5 text-lime-700 dark:text-lime-400" />
            <span>Honest local vs. server labels</span>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-foreground">Media Tools</h3>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li><Link to="/tools?category=audio" className="hover:text-foreground transition-colors">Audio Tools</Link></li>
            <li><Link to="/tools?category=video" className="hover:text-foreground transition-colors">Video Tools</Link></li>
            <li><Link to="/tools?category=image-pdf" className="hover:text-foreground transition-colors">Image &amp; PDF</Link></li>
            <li><Link to="/tools/mp3-cutter" className="hover:text-foreground transition-colors">MP3 Cutter</Link></li>
            <li><Link to="/tools/mute-video" className="hover:text-foreground transition-colors">Mute Video</Link></li>
          </ul>
        </div>

        <div className="space-y-3">
          <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-foreground">Platform &amp; Add-ons</h3>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li><Link to="/youtube" className="hover:text-foreground transition-colors">YouTube Suite</Link></li>
            <li><Link to="/instagram" className="hover:text-foreground transition-colors">Instagram Reels</Link></li>
            <li><Link to="/extension" className="hover:text-foreground transition-colors">Browser Extension</Link></li>
            <li><Link to="/tools" className="hover:text-foreground transition-colors">All Tools Directory</Link></li>
          </ul>
        </div>

        <div className="space-y-3">
          <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-foreground">Company &amp; Legal</h3>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li><Link to="/legal#about" className="hover:text-foreground transition-colors">About</Link></li>
            <li><Link to="/legal#privacy" className="hover:text-foreground transition-colors">Privacy Policy</Link></li>
            <li><Link to="/legal#terms" className="hover:text-foreground transition-colors">Terms of Use</Link></li>
            <li><Link to="/legal#copyright" className="hover:text-foreground transition-colors">Copyright &amp; Reporting</Link></li>
            <li><Link to="/legal#contact" className="hover:text-foreground transition-colors">Contact</Link></li>
          </ul>
        </div>
      </div>

      <div className="border-t border-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted-foreground">
          <p>© {new Date().getFullYear()} RazTool. Built for personal and authorized media workflows.</p>
          <p>Zero accounts required · Local files never leave your browser.</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
