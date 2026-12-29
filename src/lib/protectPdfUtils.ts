import { detectMagicSignature } from './ocrUtils.ts';
import { MAX_PDF_BYTES } from './pdfJsLoader.ts';

export interface PdfProtectionPermissions {
  allowPrinting: boolean;
  allowHighQualityPrint: boolean;
  allowCopying: boolean;
  allowModifying: boolean;
  allowAnnotating: boolean;
  allowFillingForms: boolean;
}

export const DEFAULT_PDF_PERMISSIONS: PdfProtectionPermissions = {
  allowPrinting: true,
  allowHighQualityPrint: true,
  allowCopying: false,
  allowModifying: false,
  allowAnnotating: false,
  allowFillingForms: true,
};

export async function validatePdfForProtection(file: File): Promise<string | null> {
  if (!file || file.size === 0) {
    return 'Selected PDF is empty (0 bytes).';
  }
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    return 'Unsupported file type. Please choose a PDF (.pdf) file.';
  }
  if (file.size > MAX_PDF_BYTES) {
    return `PDF exceeds the ${Math.round(MAX_PDF_BYTES / (1024 * 1024))} MB browser limit.`;
  }
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (detectMagicSignature(head) !== 'pdf') {
    return `"${file.name}" does not have a valid PDF file signature.`;
  }
  return null;
}

export async function validateProtectionPasswords(params: {
  userPassword: string;
  confirmPassword: string;
  ownerPassword: string;
}): Promise<string | null> {
  const { userPassword, confirmPassword, ownerPassword } = params;
  if (!userPassword && !ownerPassword) {
    return 'Enter an open password or an owner permissions password.';
  }
  if (userPassword !== confirmPassword) {
    return 'Open password and confirmation do not match.';
  }
  if (userPassword.length > 0 && userPassword.length < 4) {
    return 'Use at least 4 characters for the open password.';
  }

  const { encodePasswordLegacy } = await import('@pdfsmaller/pdf-encrypt-lite');
  try {
    if (userPassword) encodePasswordLegacy(userPassword);
    if (ownerPassword) encodePasswordLegacy(ownerPassword);
  } catch {
    return 'Passwords must use standard ASCII or Latin characters (emojis and special Unicode symbols are not supported by standard PDF encryption).';
  }

  return null;
}

export async function protectPdfBytes(params: {
  pdfBytes: Uint8Array;
  userPassword: string;
  ownerPassword?: string;
  permissions?: Partial<PdfProtectionPermissions>;
}): Promise<Uint8Array> {
  const { pdfBytes, userPassword, ownerPassword, permissions } = params;
  const { encryptPDF, AlreadyEncryptedError, PasswordEncodingError } = await import(
    '@pdfsmaller/pdf-encrypt-lite'
  );

  const perms: PdfProtectionPermissions = {
    ...DEFAULT_PDF_PERMISSIONS,
    ...permissions,
  };

  try {
    return await encryptPDF(pdfBytes, userPassword, {
      ownerPassword: ownerPassword || undefined,
      allowPrinting: perms.allowPrinting,
      allowHighQualityPrint: perms.allowPrinting && perms.allowHighQualityPrint,
      allowCopying: perms.allowCopying,
      allowExtraction: perms.allowCopying,
      allowModifying: perms.allowModifying,
      allowAssembly: perms.allowModifying,
      allowAnnotating: perms.allowAnnotating,
      allowFillingForms: perms.allowFillingForms,
    });
  } catch (err) {
    if (err instanceof AlreadyEncryptedError || (err instanceof Error && err.name === 'AlreadyEncryptedError')) {
      throw new Error(
        'This PDF is already password-protected. Unlock it with Unlock PDF before setting a new password.'
      );
    }
    if (err instanceof PasswordEncodingError || (err instanceof Error && err.name === 'PasswordEncodingError')) {
      throw new Error(
        'Password contains characters not supported by standard PDF encryption. Use ASCII or Latin characters.'
      );
    }
    throw err;
  }
}
