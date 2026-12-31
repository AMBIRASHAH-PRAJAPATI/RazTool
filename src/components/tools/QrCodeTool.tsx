import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, ImagePlus, QrCode, ScanLine, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import { HelpTooltip } from '@/components/ui/tooltip';
import { canvasToBlob, downloadBlob, loadImageElement, validateImageFile } from '@/lib/imageUtils';
import { useObjectUrl } from '@/lib/useObjectUrl';
import {
  EstimatePanel,
  MediaDropzone,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

type QrTab = 'create' | 'scan';
type PayloadKind = 'url' | 'text' | 'wifi' | 'email' | 'phone';
type EccLevel = 'M' | 'Q' | 'H';

function escapeWifiField(val: string) {
  return val.replace(/([\\;,:"])/g, '\\$1');
}

const QrCodeTool = () => {
  const [tab, setTab] = useState<QrTab>('create');

  // Create mode state
  const [kind, setKind] = useState<PayloadKind>('url');
  const [urlText, setUrlText] = useState('https://razwebtools.pages.dev');
  const [plainText, setPlainText] = useState('');
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPass, setWifiPass] = useState('');
  const [wifiAuth, setWifiAuth] = useState<'WPA' | 'WEP' | 'nopass'>('WPA');
  const [emailAddr, setEmailAddr] = useState('');
  const [emailSubj, setEmailSubj] = useState('');
  const [phoneNum, setPhoneNum] = useState('');

  const [fgHex, setFgHex] = useState('#141413');
  const [bgHex, setBgHex] = useState('#ffffff');
  const [qrSize, setQrSize] = useState<256 | 512 | 1024>(512);
  const [ecc, setEcc] = useState<EccLevel>('M');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Scan mode state
  const [scanFile, setScanFile] = useState<File | null>(null);
  const scanPreviewUrl = useObjectUrl();
  const [decodedText, setDecodedText] = useState('');
  const [scanError, setScanError] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const payload = (() => {
    if (kind === 'url') return urlText.trim();
    if (kind === 'text') return plainText;
    if (kind === 'wifi') {
      if (!wifiSsid.trim()) return '';
      const passPart = wifiAuth === 'nopass' ? '' : `P:${escapeWifiField(wifiPass)};`;
      return `WIFI:T:${wifiAuth};S:${escapeWifiField(wifiSsid)};${passPart};`;
    }
    if (kind === 'email') {
      if (!emailAddr.trim()) return '';
      const q = emailSubj.trim() ? `?subject=${encodeURIComponent(emailSubj.trim())}` : '';
      return `mailto:${emailAddr.trim()}${q}`;
    }
    if (!phoneNum.trim()) return '';
    return `tel:${phoneNum.trim()}`;
  })();

  const effectiveEcc: EccLevel = logoFile ? 'H' : ecc;

  useEffect(() => {
    if (tab !== 'create') return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    const render = async () => {
      if (!payload) {
        const ctx = canvas.getContext('2d');
        canvas.width = 320;
        canvas.height = 320;
        if (ctx) {
          ctx.fillStyle = bgHex;
          ctx.fillRect(0, 0, 320, 320);
        }
        return;
      }

      const QRCode = (await import('qrcode')).default;
      if (cancelled) return;
      await QRCode.toCanvas(canvas, payload, {
        width: 320,
        margin: 2,
        errorCorrectionLevel: effectiveEcc,
        color: { dark: fgHex, light: bgHex },
      });

      if (logoFile && !cancelled) {
        try {
          const { img, url } = await loadImageElement(logoFile);
          try {
            if (cancelled) return;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            const boxSide = Math.round(canvas.width * 0.22);
            const x = Math.round((canvas.width - boxSide) / 2);
            const y = Math.round((canvas.height - boxSide) / 2);
            ctx.fillStyle = bgHex;
            ctx.fillRect(x - 4, y - 4, boxSide + 8, boxSide + 8);
            ctx.drawImage(img, x, y, boxSide, boxSide);
          } finally {
            URL.revokeObjectURL(url);
          }
        } catch {
          // Skip logo stamp if decode fails.
        }
      }
    };

    render().catch((e) => {
      if (!cancelled) {
        setError(e instanceof Error ? e.message : 'Could not render QR code.');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [tab, payload, fgHex, bgHex, effectiveEcc, logoFile]);

  const handleDownloadPng = async () => {
    if (!payload) {
      setError('Enter text, a link, or network details first.');
      return;
    }
    setError('');
    try {
      const QRCode = (await import('qrcode')).default;
      const exportCanvas = document.createElement('canvas');
      await QRCode.toCanvas(exportCanvas, payload, {
        width: qrSize,
        margin: 2,
        errorCorrectionLevel: effectiveEcc,
        color: { dark: fgHex, light: bgHex },
      });

      if (logoFile) {
        const { img, url } = await loadImageElement(logoFile);
        try {
          const ctx = exportCanvas.getContext('2d');
          if (ctx) {
            const boxSide = Math.round(exportCanvas.width * 0.22);
            const x = Math.round((exportCanvas.width - boxSide) / 2);
            const y = Math.round((exportCanvas.height - boxSide) / 2);
            ctx.fillStyle = bgHex;
            ctx.fillRect(x - 6, y - 6, boxSide + 12, boxSide + 12);
            ctx.drawImage(img, x, y, boxSide, boxSide);
          }
        } finally {
          URL.revokeObjectURL(url);
        }
      }

      const blob = await canvasToBlob(exportCanvas, 'image/png');
      downloadBlob(blob, `qrcode_${qrSize}px.png`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'QR PNG export failed.');
    }
  };

  const handleDownloadSvg = async () => {
    if (!payload) {
      setError('Enter text, a link, or network details first.');
      return;
    }
    setError('');
    try {
      const QRCode = (await import('qrcode')).default;
      const svgText = await QRCode.toString(payload, {
        type: 'svg',
        margin: 2,
        errorCorrectionLevel: effectiveEcc,
        color: { dark: fgHex, light: bgHex },
      });
      const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
      downloadBlob(blob, 'qrcode.svg');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'QR SVG export failed.');
    }
  };

  const handleLogoPick = (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      setError(`Logo: ${err}`);
      return;
    }
    setError('');
    setLogoFile(file);
  };

  const handleScanFile = async (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      setScanError(`"${file.name}": ${err}`);
      return;
    }
    setScanError('');
    setDecodedText('');
    setCopied(false);

    try {
      const { img, url } = await loadImageElement(file);
      scanPreviewUrl.setUrl(url);
      setScanFile(file);

      const maxSide = 1400;
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);

      const jsQR = (await import('jsqr')).default;
      const code = jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' });
      if (code?.data) {
        setDecodedText(code.data);
      } else {
        setScanError('No readable QR code was detected in this image. Try a clearer crop or higher-contrast photo.');
      }
    } catch {
      setScanError(`Could not decode "${file.name}".`);
    }
  };

  const isHttpUrl = /^https?:\/\/\S+$/i.test(decodedText.trim());

  const handleCopyDecoded = async () => {
    if (!decodedText) return;
    try {
      await navigator.clipboard.writeText(decodedText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setScanError('Clipboard copy failed in this browser.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-card p-1">
        {([
          { id: 'create', label: 'Create QR Code', icon: QrCode },
          { id: 'scan', label: 'Scan QR Image', icon: ScanLine },
        ] as const).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`min-h-[42px] px-3 text-xs font-mono rounded-sm inline-flex items-center justify-center gap-1.5 transition-colors ${
                tab === t.id
                  ? 'bg-primary text-primary-foreground font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'create' ? (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            {([
              { id: 'url', label: 'URL / Link' },
              { id: 'text', label: 'Plain Text' },
              { id: 'wifi', label: 'Wi-Fi' },
              { id: 'email', label: 'Email' },
              { id: 'phone', label: 'Phone' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={kind === opt.id}
                onClick={() => setKind(opt.id)}
                className={`min-h-[38px] px-2.5 text-xs font-mono rounded border transition-colors ${
                  kind === opt.id
                    ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                    : 'bg-background text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            <div className="md:col-span-7 space-y-4">
              {kind === 'url' && (
                <div className="space-y-1">
                  <label className="text-xs font-mono text-muted-foreground block">Website URL</label>
                  <input
                    type="url"
                    value={urlText}
                    onChange={(e) => setUrlText(e.target.value)}
                    placeholder="https://example.com"
                    className="w-full h-11 px-3 text-sm font-mono bg-background border border-border rounded-md"
                  />
                </div>
              )}

              {kind === 'text' && (
                <div className="space-y-1">
                  <label className="text-xs font-mono text-muted-foreground block">Text content</label>
                  <textarea
                    rows={4}
                    value={plainText}
                    onChange={(e) => setPlainText(e.target.value)}
                    placeholder="Enter any message or code snippet..."
                    className="w-full p-3 text-sm font-mono bg-background border border-border rounded-md"
                  />
                </div>
              )}

              {kind === 'wifi' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-mono text-muted-foreground block">Wi-Fi Name (SSID)</label>
                    <input
                      type="text"
                      value={wifiSsid}
                      onChange={(e) => setWifiSsid(e.target.value)}
                      placeholder="Office_WiFi"
                      className="w-full h-10 px-3 text-sm font-mono bg-background border border-border rounded-md"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-mono text-muted-foreground block">Security</label>
                    <AppSelect
                      ariaLabel="Wi-Fi security type"
                      value={wifiAuth}
                      mono
                      className="w-full"
                      onValueChange={(v) => setWifiAuth(v as 'WPA' | 'WEP' | 'nopass')}
                      options={[
                        { value: 'WPA', label: 'WPA / WPA2 / WPA3' },
                        { value: 'WEP', label: 'WEP' },
                        { value: 'nopass', label: 'None (Open)' },
                      ]}
                    />
                  </div>
                  {wifiAuth !== 'nopass' && (
                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-xs font-mono text-muted-foreground block">Password</label>
                      <input
                        type="text"
                        value={wifiPass}
                        onChange={(e) => setWifiPass(e.target.value)}
                        placeholder="Network password"
                        className="w-full h-10 px-3 text-sm font-mono bg-background border border-border rounded-md"
                      />
                    </div>
                  )}
                </div>
              )}

              {kind === 'email' && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <label className="text-xs font-mono text-muted-foreground">Email address</label>
                        <HelpTooltip
                          label="How Email QR codes open"
                          text="Builds a standard mailto link. Built-in camera apps open your mail app, while Google Lens can sometimes read the domain as a website link when a subject is included."
                        />
                      </div>
                      <input
                        type="email"
                        value={emailAddr}
                        onChange={(e) => setEmailAddr(e.target.value)}
                        placeholder="hello@example.com"
                        className="w-full h-10 px-3 text-sm font-mono bg-background border border-border rounded-md"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-mono text-muted-foreground block">Subject (optional)</label>
                      <input
                        type="text"
                        value={emailSubj}
                        onChange={(e) => setEmailSubj(e.target.value)}
                        placeholder="Quick question"
                        className="w-full h-10 px-3 text-sm font-mono bg-background border border-border rounded-md"
                      />
                    </div>
                  </div>
                </div>
              )}

              {kind === 'phone' && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <label className="text-xs font-mono text-muted-foreground">Phone number</label>
                    <HelpTooltip
                      label="Phone QR number format"
                      text="Always start with + and your country code, like +1 or +91. Without +, Google Lens may treat the digits as plain text instead of a phone number."
                    />
                  </div>
                  <input
                    type="tel"
                    value={phoneNum}
                    onChange={(e) => setPhoneNum(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full h-10 px-3 text-sm font-mono bg-background border border-border rounded-md"
                  />
                  <p className="text-[11px] font-mono text-muted-foreground">
                    Include + and your country code (for example +91 or +1) so phone cameras and Google Lens call it cleanly.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-md bg-background border border-border items-center">
                <div className="flex items-center gap-2 text-xs font-mono">
                  <input
                    type="color"
                    aria-label="QR foreground color"
                    value={fgHex}
                    onChange={(e) => setFgHex(e.target.value)}
                    className="h-9 w-10 p-0.5 bg-card border border-border rounded cursor-pointer"
                  />
                  <span>Dots</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-mono">
                  <input
                    type="color"
                    aria-label="QR background color"
                    value={bgHex}
                    onChange={(e) => setBgHex(e.target.value)}
                    className="h-9 w-10 p-0.5 bg-card border border-border rounded cursor-pointer"
                  />
                  <span>Bg</span>
                </div>
                <AppSelect
                  ariaLabel="PNG export size"
                  value={String(qrSize)}
                  size="sm"
                  mono
                  className="w-full"
                  onValueChange={(v) => setQrSize(Number(v) as 256 | 512 | 1024)}
                  options={[
                    { value: '256', label: '256×256 px' },
                    { value: '512', label: '512×512 px' },
                    { value: '1024', label: '1024×1024 px' },
                  ]}
                />
                <div className="flex items-center gap-1">
                  <AppSelect
                    ariaLabel="Error correction level"
                    value={effectiveEcc}
                    disabled={Boolean(logoFile)}
                    size="sm"
                    mono
                    className="flex-1 min-w-0"
                    onValueChange={(v) => setEcc(v as EccLevel)}
                    options={[
                      { value: 'M', label: 'ECC M (15%)' },
                      { value: 'Q', label: 'ECC Q (25%)' },
                      { value: 'H', label: 'ECC H (30%)' },
                    ]}
                  />
                  <HelpTooltip
                    label="What is QR error correction?"
                    text="Higher levels add backup data so the QR code still scans even if scratched or covered. Adding a center logo sets this to 30% automatically."
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-md bg-background border border-border text-xs font-mono">
                <span className="text-muted-foreground truncate">
                  {logoFile ? (
                    <>
                      Center logo: <span className="ph-mask">{logoFile.name}</span>
                    </>
                  ) : (
                    'Optional center logo (PNG/JPG/WebP)'
                  )}
                </span>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleLogoPick(f);
                  }}
                />
                <div className="flex items-center gap-1.5">
                  {logoFile && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setLogoFile(null)} className="h-8 px-2">
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="outline" onClick={() => logoInputRef.current?.click()} className="min-h-[36px]">
                    <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
                    {logoFile ? 'Change' : 'Add Logo'}
                  </Button>
                </div>
              </div>
            </div>

            <div className="md:col-span-5 flex flex-col items-center gap-3 p-4 rounded-md bg-secondary/40 border border-border">
              <canvas
                ref={previewCanvasRef}
                width={320}
                height={320}
                className="w-56 h-56 sm:w-64 sm:h-64 rounded border border-border bg-white"
              />
              <span className="text-[11px] font-mono text-muted-foreground">
                {payload ? `${payload.length} chars · ECC ${effectiveEcc}` : 'Waiting for content'}
              </span>
            </div>
          </div>

          <EstimatePanel
            items={[
              { label: 'Type', value: kind.toUpperCase() },
              { label: 'PNG size', value: `${qrSize}×${qrSize} px` },
              { label: 'Error correction', value: `Level ${effectiveEcc}` },
              { label: 'SVG support', value: logoFile ? 'Plain QR SVG' : 'Crisp Vector' },
            ]}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Button
              type="button"
              disabled={!payload}
              onClick={handleDownloadPng}
              className="min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download PNG ({qrSize}px)
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!payload}
              onClick={handleDownloadSvg}
              className="min-h-[44px]"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Vector SVG
            </Button>
          </div>
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      ) : (
        <div className="space-y-5">
          {!scanFile && (
              <MediaDropzone
              kind="image"
              accept="image/*,.png,.jpg,.jpeg,.webp,.gif"
              title="Drop a QR code screenshot or photo to decode locally"
              formatsLabel="PNG, JPG, WebP, GIF · Decodes URLs, Wi-Fi & text inside browser"
              onFileSelected={handleScanFile}
            />
          )}

          {scanError && <ToolErrorBanner message={scanError} onRetry={() => setScanError('')} />}

          {scanFile && (
            <div className="border border-border rounded-lg bg-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
                <div className="text-xs font-mono text-muted-foreground truncate">
                  <strong className="text-foreground ph-mask">{scanFile.name}</strong> · {formatBytes(scanFile.size)}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    scanPreviewUrl.clear();
                    setScanFile(null);
                    setDecodedText('');
                    setScanError('');
                  }}
                >
                  Scan Another Image
                </Button>
              </div>

              {scanPreviewUrl.url && (
                <div className="flex justify-center bg-secondary/40 rounded-md p-3">
                  <img src={scanPreviewUrl.url} alt="Scanned QR input" className="max-h-[240px] w-auto rounded border border-border" />
                </div>
              )}

              {decodedText && (
                <div className="space-y-3 p-4 rounded-md bg-background border border-border">
                  <span className="text-xs font-mono text-muted-foreground block">Decoded content</span>
                  <pre className="text-xs font-mono whitespace-pre-wrap break-all text-foreground bg-card p-3 rounded border border-border ph-no-capture">
                    {decodedText}
                  </pre>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" onClick={handleCopyDecoded} className="min-h-[40px]">
                      {copied ? <Check className="w-4 h-4 mr-1.5 text-success-ink" /> : <Copy className="w-4 h-4 mr-1.5" />}
                      {copied ? 'Copied' : 'Copy Text'}
                    </Button>
                    {isHttpUrl && (
                      <a
                        href={decodedText.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center px-4 min-h-[40px] text-xs font-semibold rounded-md bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
                      >
                        Open Link
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default QrCodeTool;
