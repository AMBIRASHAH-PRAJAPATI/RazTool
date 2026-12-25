import { useEffect, useState, type ReactNode } from 'react';
import { Download, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview } from '@/lib/pdfJsLoader';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import {
  DEFAULT_PDF_PERMISSIONS,
  protectPdfBytes,
  validatePdfForProtection,
  validateProtectionPasswords,
  type PdfProtectionPermissions,
} from '@/lib/protectPdfUtils';
import {
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  WarningBanner,
  formatBytes,
} from './ToolWorkspaceShell';

interface PasswordInputFieldProps {
  id: string;
  label: string;
  headerAction?: ReactNode;
  value: string;
  visible: boolean;
  disabled: boolean;
  placeholder: string;
  toggleLabel: string;
  onChange: (value: string) => void;
  onToggleVisible: () => void;
  onEnter?: () => void;
}

const PasswordInputField = ({
  id,
  label,
  headerAction,
  value,
  visible,
  disabled,
  placeholder,
  toggleLabel,
  onChange,
  onToggleVisible,
  onEnter,
}: PasswordInputFieldProps) => (
  <div className="space-y-1.5">
    <div className="flex items-center gap-1.5 min-h-[28px]">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {headerAction}
    </div>
    <div className="relative">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        value={value}
        autoComplete="new-password"
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onEnter) onEnter();
        }}
        placeholder={placeholder}
        className="w-full h-11 pl-3 pr-11 rounded-md border border-input bg-background text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <button
        type="button"
        disabled={disabled}
        aria-label={toggleLabel}
        aria-pressed={visible}
        onClick={onToggleVisible}
        className="absolute right-0 top-0 w-11 h-11 inline-flex items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  </div>
);

const ProtectPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [fileVersion, setFileVersion] = useState(0);
  const [pageCount, setPageCount] = useState(1);

  const [userPassword, setUserPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [showOpenPassword, setShowOpenPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showOwnerPassword, setShowOwnerPassword] = useState(false);
  const [permissions, setPermissions] = useState<PdfProtectionPermissions>(DEFAULT_PDF_PERMISSIONS);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const previewUrl = useObjectUrl();
  const job = useToolJob<{ encryptedPages: number }>();

  const settingsKey = [
    fileVersion,
    userPassword,
    confirmPassword,
    ownerPassword,
    permissions.allowPrinting,
    permissions.allowHighQualityPrint,
    permissions.allowCopying,
    permissions.allowModifying,
    permissions.allowAnnotating,
    permissions.allowFillingForms,
  ].join(':');

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [settingsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let active = true;
    void validateProtectionPasswords({ userPassword, confirmPassword, ownerPassword }).then((err) => {
      if (active) setPasswordError(err);
    });
    return () => {
      active = false;
    };
  }, [userPassword, confirmPassword, ownerPassword]);

  const handleFileSelected = async (file: File) => {
    job.setError('');
    const err = await validatePdfForProtection(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    try {
      const preview = await renderSinglePdfPagePreview(file, 1, 460);
      setSourceFile(file);
      setPageCount(preview.pageCount);
      setFileVersion((v) => v + 1);
      previewUrl.setUrl(preview.thumbUrl);
      job.clearResult();
    } catch (errLoad) {
      const msg = errLoad instanceof Error ? errLoad.message.toLowerCase() : '';
      if (msg.includes('password')) {
        job.setError(
          'This PDF is already password-protected. Unlock it with Unlock PDF before adding a new password.'
        );
      } else {
        job.setError(`"${file.name}" could not be read cleanly. Check that it is a valid PDF.`);
      }
    }
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    setSourceFile(null);
    setPageCount(1);
    setUserPassword('');
    setConfirmPassword('');
    setOwnerPassword('');
    setShowOpenPassword(false);
    setShowConfirmPassword(false);
    setShowOwnerPassword(false);
    setPermissions(DEFAULT_PDF_PERMISSIONS);
    previewUrl.clear();
  };

  const handleProtect = async () => {
    if (!sourceFile || passwordError) return;
    const outFilename = `${stripExtension(sourceFile.name)}_protected.pdf`;
    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: 'PROTECTED PDF',
      filename: outFilename,
      verifyKind: 'any',
      meta: { encryptedPages: pageCount },
      execute: async ({ isCancelled, setStatus, setProgress }) => {
        setStatus('Reading PDF structure...');
        setProgress(25);
        const inputBytes = new Uint8Array(await sourceFile.arrayBuffer());
        if (isCancelled()) throw new Error('Processing cancelled.');

        setStatus('Encrypting PDF with 128-bit RC4 protection...');
        setProgress(65);
        const outBytes = await protectPdfBytes({
          pdfBytes: inputBytes,
          userPassword,
          ownerPassword,
          permissions,
        });
        if (isCancelled()) throw new Error('Processing cancelled.');

        setProgress(95);
        return new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
      },
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    downloadBlob(job.snapshot.blob, job.snapshot.filename);
  };

  const isWeakLength = userPassword.length >= 4 && userPassword.length < 8;

  return (
    <div className="space-y-6">
      {!sourceFile ? (
        <div className="space-y-4">
          <MediaDropzone
            kind="pdf"
            accept=".pdf,application/pdf"
            title="Drop a PDF document to lock with a password"
            formatsLabel="PDF · Text and links stay sharp"
            maxSizeLabel="Up to 50 MB · Passwords stay on your device"
            onFileSelected={handleFileSelected}
          />
          {job.error && <ToolErrorBanner message={job.error} />}
        </div>
      ) : (
        <div className="border border-border rounded-lg bg-card p-5 sm:p-6 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}`}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
            onReset={handleReset}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {previewUrl.url && (
              <div className="lg:col-span-4 border border-border rounded-md bg-secondary/40 p-3 space-y-2">
                <span className="text-[11px] font-mono text-muted-foreground block">
                  Page 1 preview
                </span>
                <div className="bg-background border border-border rounded overflow-hidden flex items-center justify-center max-h-[250px]">
                  <img
                    src={previewUrl.url}
                    alt={`Page 1 preview of ${sourceFile.name}`}
                    className="max-h-[240px] w-auto object-contain"
                  />
                </div>
              </div>
            )}

            <div className={`${previewUrl.url ? 'lg:col-span-8' : 'lg:col-span-12'} space-y-5`}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <PasswordInputField
                  id="protect-open-password"
                  label="Open password"
                  value={userPassword}
                  visible={showOpenPassword}
                  disabled={job.processing}
                  placeholder="Enter password (min 4 chars)"
                  toggleLabel={showOpenPassword ? 'Hide open password' : 'Show open password'}
                  onChange={setUserPassword}
                  onToggleVisible={() => setShowOpenPassword((v) => !v)}
                  onEnter={handleProtect}
                />

                <PasswordInputField
                  id="protect-confirm-password"
                  label="Confirm open password"
                  value={confirmPassword}
                  visible={showConfirmPassword}
                  disabled={job.processing}
                  placeholder="Re-enter open password"
                  toggleLabel={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  onChange={setConfirmPassword}
                  onToggleVisible={() => setShowConfirmPassword((v) => !v)}
                  onEnter={handleProtect}
                />
              </div>

              <PasswordInputField
                id="protect-owner-password"
                label="Owner password (optional)"
                headerAction={
                  <HelpTooltip
                    label="What is an owner password?"
                    align="start"
                    text="Sets a separate password that lets you unlock or change the permissions below. If you leave this blank, one is generated automatically."
                  />
                }
                value={ownerPassword}
                visible={showOwnerPassword}
                disabled={job.processing}
                placeholder="Set separate admin password"
                toggleLabel={showOwnerPassword ? 'Hide owner password' : 'Show owner password'}
                onChange={setOwnerPassword}
                onToggleVisible={() => setShowOwnerPassword((v) => !v)}
                onEnter={handleProtect}
              />

              {passwordError && (userPassword || confirmPassword || ownerPassword) && (
                <p className="text-xs font-medium text-destructive" role="alert">
                  {passwordError}
                </p>
              )}

              {isWeakLength && !passwordError && (
                <WarningBanner message="Short passwords under 8 characters are easier to guess offline. Use 8+ characters for sensitive files." />
              )}

              <div className="space-y-2 pt-3 border-t border-border/70">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium text-foreground">
                    Document permissions
                  </span>
                  <HelpTooltip
                    label="How document permissions work"
                    align="start"
                    text="These rules apply when the file is opened with the Open password. Anyone using the Owner password can still edit or print freely."
                  />
                </div>
                <div className="rounded-md border border-border bg-background grid grid-cols-1 sm:grid-cols-2">
                  {(
                    [
                      { key: 'allowPrinting', label: 'Allow printing' },
                      { key: 'allowCopying', label: 'Allow copying text & images' },
                      { key: 'allowModifying', label: 'Allow editing pages' },
                      { key: 'allowFillingForms', label: 'Allow form filling & signing' },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-2.5 min-h-[44px] px-3 text-sm text-foreground cursor-pointer hover:bg-secondary/40 transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={permissions[item.key]}
                        disabled={job.processing}
                        onChange={(e) =>
                          setPermissions((prev) => ({
                            ...prev,
                            [item.key]: e.target.checked,
                          }))
                        }
                        className="w-4 h-4 accent-primary"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                Uses 128-bit RC4 PDF encryption in your browser. Test opening the output file in your PDF viewer before deleting the original.
              </p>
            </div>
          </div>

          {job.isStale && <StaleResultNotice />}
          {job.processing && (
            <ProcessingStatusBar
              status={job.statusText || 'Protecting PDF...'}
              progress={job.progress}
              onCancel={() => job.cancel()}
            />
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <Button
              type="button"
              disabled={job.processing || Boolean(passwordError)}
              onClick={handleProtect}
              className="min-h-[44px] flex-1 font-semibold"
            >
              <LockKeyhole className="w-4 h-4 mr-2" />
              Protect PDF with Password
            </Button>
          </div>

          {job.error && (
            <ToolErrorBanner
              message={job.error}
              onRetry={!passwordError ? handleProtect : undefined}
            />
          )}
        </div>
      )}

      {job.snapshot && !job.isStale && (
        <div className="border border-border rounded-lg bg-card p-5 sm:p-6 space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            durationLabel={`${pageCount} ${pageCount === 1 ? 'page' : 'pages'} · Locked`}
            onReset={handleReset}
            resetLabel="Protect another PDF"
          />
          <p className="text-xs text-muted-foreground">
            Your PDF is now encrypted on your device. Save your password somewhere safe, as lost passwords cannot be recovered.
          </p>
          <Button
            type="button"
            onClick={handleDownload}
            className="min-h-[44px] w-full sm:w-auto font-semibold"
          >
            <Download className="w-4 h-4 mr-2" />
            Download Protected PDF
          </Button>
        </div>
      )}
    </div>
  );
};

export default ProtectPdfTool;
