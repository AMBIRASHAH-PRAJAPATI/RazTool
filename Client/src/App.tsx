import './index.css';
import { Routes, Route } from 'react-router-dom';
import Navbar from './components/navbar';
import Footer from './components/Footer';
import HomePage from './page/home';
import YouTube from './page/youtube';
import Instagram from './page/instagram';
import MediaToolsPage from './page/tools';
import ToolDetailPage from './page/toolDetail';
import ExtensionPage from './page/extension';
import LegalPage from './page/legal';

function App() {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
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
