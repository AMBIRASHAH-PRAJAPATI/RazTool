import './index.css';
import { useEffect } from 'react';
import { Routes, Route, useLocation } from 'react-router-dom';
import Navbar from './components/navbar';
import Footer from './components/Footer';
import HomePage from './page/home';
import YouTube from './page/youtube';
import Instagram from './page/instagram';
import MediaToolsPage from './page/tools';
import ToolDetailPage from './page/toolDetail';
import ExtensionPage from './page/extension';
import LegalPage from './page/legal';
import { MEDIA_TOOLS } from './data/toolsCatalog';

const STATIC_ROUTE_META: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'RazTool — Useful Media Tools & Browser Utilities',
    description:
      'Privacy-first browser media tools for cutting, converting, compressing, and inspecting audio, video, and images.',
  },
  '/tools': {
    title: 'All Media Tools — RazTool',
    description:
      'Browse audio, video, image, and PDF utilities that run locally in your browser with FFmpeg.wasm and Web APIs.',
  },
  '/youtube': {
    title: 'YouTube Suite — RazTool',
    description:
      'Inspect YouTube video formats, MP3 audio, Shorts, and MP4 streams with clear rights and compliance guidance.',
  },
  '/instagram': {
    title: 'Instagram Media Tool — RazTool',
    description:
      'Preview and save public Instagram Reels, posts, and videos with clear rights and compliance guidance.',
  },
  '/extension': {
    title: 'Browser Extension — RazTool',
    description:
      'Quick-access Manifest V3 companion extension for RazTool media utilities with minimal permissions.',
  },
  '/legal': {
    title: 'Legal, Privacy & Copyright — RazTool',
    description:
      'Privacy policy, terms of use, and copyright reporting information for RazTool.',
  },
};

function setMetaContent(selector: string, content: string) {
  const el = document.querySelector<HTMLMetaElement>(selector);
  if (el) el.content = content;
}

function RouteSeo() {
  const { pathname } = useLocation();

  useEffect(() => {
    let meta = STATIC_ROUTE_META[pathname];
    if (!meta && pathname.startsWith('/tools/')) {
      const slug = pathname.slice('/tools/'.length);
      const tool = MEDIA_TOOLS.find((t) => t.slug === slug);
      if (tool) {
        meta = {
          title: `${tool.name} — RazTool`,
          description: tool.description,
        };
      }
    }
    const resolved = meta ?? STATIC_ROUTE_META['/'];
    document.title = resolved.title;
    setMetaContent('meta[name="description"]', resolved.description);
    setMetaContent('meta[property="og:title"]', resolved.title);
    setMetaContent('meta[property="og:description"]', resolved.description);
    setMetaContent('meta[name="twitter:title"]', resolved.title);
    setMetaContent('meta[name="twitter:description"]', resolved.description);
  }, [pathname]);

  return null;
}

function App() {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <RouteSeo />
      <Navbar />
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/tools" element={<MediaToolsPage />} />
          <Route path="/tools/:slug" element={<ToolDetailPage />} />
          <Route path="/youtube" element={<YouTube />} />
          <Route path="/instagram" element={<Instagram />} />
          <Route path="/extension" element={<ExtensionPage />} />
          <Route path="/legal" element={<LegalPage />} />
        </Routes>
      </main>
      <Footer />
    </div>
  );
}

export default App;
