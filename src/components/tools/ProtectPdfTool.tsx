import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  LockKeyhole,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview } from '@/lib/pdfJsLoader';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useIsMobile } from '@/lib/useIsMobile';
import { useToolJob } from '@/lib/useToolJob';
import {
  DEFAULT_PDF_PERMISSIONS,
  protectPdfBytes,
  validatePdfForProtection,
  validateProtectionPasswords,
  type PdfProtectionPermissions,
} from '@/lib/protectPdfUtils';
import {
  ToolErrorBanner,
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
      <Input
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
        className="pr-11"
      />
      <button
        type="button"
        disabled={disabled}
        aria-label={toggleLabel}
        aria-pressed={visible}
        onClick={onToggleVisible}
        className="absolute right-0.5 top-1/2 -translate-y-1/2 size-10 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:ring-2 focus-visible:outline-ring disabled:opacity-50"
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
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
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();

  const previewUrl = useObjectUrl();
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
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
    toast.success('Download started');
  };

  const isWeakLength = userPassword.length >= 4 && userPassword.length < 8;
  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const modifiedCount =
    (ownerPassword ? 1 : 0) +
    (permissions.allowPrinting !== DEFAULT_PDF_PERMISSIONS.allowPrinting ? 1 : 0) +
    (permissions.allowCopying !== DEFAULT_PDF_PERMISSIONS.allowCopying ? 1 : 0) +
    (permissions.allowModifying !== DEFAULT_PDF_PERMISSIONS.allowModifying ? 1 : 0) +
    (permissions.allowFillingForms !== DEFAULT_PDF_PERMISSIONS.allowFillingForms ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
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

      <div className="space-y-2 pt-3 border-t border-border-subtle">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold text-foreground">Document permissions</span>
          <HelpTooltip
            label="How document permissions work"
            align="start"
            text="Applies when opened with the Open password. Anyone using the Owner password can edit or print freely."
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-y-1.5 border-y border-border-subtle py-1">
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
              htmlFor={`perm-${item.key}`}
              className="flex items-center gap-2.5 min-h-[40px] text-sm text-foreground cursor-pointer"
            >
              <Checkbox
                id={`perm-${item.key}`}
                checked={permissions[item.key]}
                disabled={job.processing}
                onCheckedChange={(checked) =>
                  setPermissions((prev) => ({
                    ...prev,
                    [item.key]: checked === true,
                  }))
                }
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      </div>

      {modifiedCount > 0 && (
        <div className="flex justify-end pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setOwnerPassword('');
              setPermissions(DEFAULT_PDF_PERMISSIONS);
            }}
          >
            Reset defaults
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile ? (
        <div className="space-y-3">
          <FileDropzone
            kind="pdf"
            accept=".pdf,application/pdf"
            title="Drop a PDF to lock with a password"
            formatsHint="PDF · 128-bit RC4 encryption in browser"
            limitHint="Max 50 MB · passwords stay local"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} />}
        </div>
      ) : (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified flat single-row toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {pageCount}p · 128-bit RC4
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace PDF"
                      disabled={job.processing}
                      onClick={() => replaceInputRef.current?.click()}
                    >
                      <FilePlus2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Start over">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Start over"
                      disabled={job.processing}
                      onClick={handleReset}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((v) => !v)}
                  controlsId="protect-pdf-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult ? (
                  <Button
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download PDF
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing || Boolean(passwordError)}
                    onClick={handleProtect}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <LockKeyhole className="size-4" />}
                    Protect PDF
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="protect-pdf-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize permissions"
                description="Set an optional owner password and PDF permissions."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border-subtle items-start">
              {previewUrl.url && (
                <div className="lg:col-span-4 bg-surface-sunken/55 p-4 sm:p-5 flex items-center justify-center">
                  <img
                    src={previewUrl.url}
                    alt={`Page 1 preview of ${sourceFile.name}`}
                    className="max-h-[240px] w-auto object-contain rounded border border-border bg-white shadow-sm"
                  />
                </div>
              )}

              <div className={`${previewUrl.url ? 'lg:col-span-8' : 'lg:col-span-12'} p-4 sm:p-5 space-y-4`}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <PasswordInputField
                    id="protect-open-password"
                    label="Open password"
                    value={userPassword}
                    visible={showOpenPassword}
                    disabled={job.processing}
                    placeholder="Min 4 characters"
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

                {passwordError && (userPassword || confirmPassword || ownerPassword) && (
                  <p className="text-xs font-medium text-destructive-ink" role="alert">
                    {passwordError}
                  </p>
                )}

                {isWeakLength && !passwordError && (
                  <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                    <span>Short passwords under 8 characters are easier to guess. Use 8+ for sensitive files.</span>
                  </p>
                )}

                <p className="text-xs text-muted-foreground">
                  Test opening the downloaded PDF in your viewer before deleting the original.
                </p>

                {job.isStale && (
                  <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Password or permissions changed. Protect again to update the download.
                  </p>
                )}
                {job.error && (
                  <ToolErrorBanner
                    message={job.error}
                    onRetry={!passwordError ? handleProtect : undefined}
                  />
                )}
              </div>
            </div>
          </div>

          {hasFreshResult && job.snapshot && (
            <div className="px-4 py-4 sm:px-5 space-y-2 bg-card animate-rb-fade-in">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex size-8 items-center justify-center rounded-full bg-success-soft text-success-ink shrink-0">
                    <svg className="size-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M5 13l4 4L19 7"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="rb-check-path"
                      />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">Protected PDF ready</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                      {job.snapshot.filename} · {formatBytes(job.snapshot.size)} · {pageCount}p locked
                    </p>
                  </div>
                </div>
                <ActionTooltip label="Download protected PDF">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download protected PDF"
                    onClick={handleDownload}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <p className="text-xs text-muted-foreground pl-10">
                Save your password somewhere safe; lost passwords cannot be recovered.
              </p>
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Encrypting PDF…'}
            progress={job.progress}
            stage="process"
            detail="Applying 128-bit RC4 encryption locally"
            onCancel={() => {
              job.cancel();
              toast.info('Encryption cancelled');
            }}
          />
        </div>
      )}
    </div>
  );
};

export default ProtectPdfTool;
