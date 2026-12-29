export type CropPresetId =
  | 'free'
  | '1:1'
  | '16:9'
  | '9:16'
  | '4:5'
  | 'passport-in-eu'
  | 'passport-us'
  | 'exam-photo'
  | 'pan-photo'
  | 'signature-compact'
  | 'signature-wide'
  | 'signature-cm';

export interface CropPresetMeta {
  id: CropPresetId;
  group: 'aspect' | 'form';
  label: string;
  ratio: number | null;
  targetPx?: { w: number; h: number; note: string };
  defaultMaxKb?: number;
}

export const CROP_PRESET_LIST: CropPresetMeta[] = [
  { id: 'free', group: 'aspect', label: 'Free', ratio: null },
  { id: '1:1', group: 'aspect', label: '1:1', ratio: 1 },
  { id: '16:9', group: 'aspect', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', group: 'aspect', label: '9:16', ratio: 9 / 16 },
  { id: '4:5', group: 'aspect', label: '4:5', ratio: 4 / 5 },
  {
    id: 'passport-in-eu',
    group: 'form',
    label: 'Passport 35×45 mm',
    ratio: 35 / 45,
    targetPx: { w: 413, h: 531, note: 'Passport Photo (35×45 mm at 300 DPI)' },
    defaultMaxKb: 100,
  },
  {
    id: 'passport-us',
    group: 'form',
    label: 'Passport 2×2 in',
    ratio: 1,
    targetPx: { w: 600, h: 600, note: 'US / Visa Square (2×2 in at 300 DPI)' },
    defaultMaxKb: 240,
  },
  {
    id: 'exam-photo',
    group: 'form',
    label: 'Exam Photo 200×230',
    ratio: 200 / 230,
    targetPx: { w: 200, h: 230, note: 'Govt Exam Photo (200×230 px, max 50 KB)' },
    defaultMaxKb: 50,
  },
  {
    id: 'pan-photo',
    group: 'form',
    label: 'PAN Photo 213×213',
    ratio: 1,
    targetPx: { w: 213, h: 213, note: 'PAN Card Photo (213×213 px, max 30 KB)' },
    defaultMaxKb: 30,
  },
  {
    id: 'signature-compact',
    group: 'form',
    label: 'Signature 140×60',
    ratio: 140 / 60,
    targetPx: { w: 140, h: 60, note: 'Compact Form Signature (140×60 px, max 20 KB)' },
    defaultMaxKb: 20,
  },
  {
    id: 'signature-wide',
    group: 'form',
    label: 'Signature 300×120',
    ratio: 300 / 120,
    targetPx: { w: 300, h: 120, note: 'Standard Portal Signature (300×120 px, max 50 KB)' },
    defaultMaxKb: 50,
  },
  {
    id: 'signature-cm',
    group: 'form',
    label: 'Signature 3.5×1.5 cm',
    ratio: 3.5 / 1.5,
    targetPx: { w: 413, h: 177, note: 'Signature Box (3.5×1.5 cm at 300 DPI, max 50 KB)' },
    defaultMaxKb: 50,
  },
];

export const CROP_PRESET_MAP: Record<CropPresetId, CropPresetMeta> = Object.fromEntries(
  CROP_PRESET_LIST.map((p) => [p.id, p])
) as Record<CropPresetId, CropPresetMeta>;

export const MIN_FORM_MAX_KB = 5;
export const MAX_FORM_MAX_KB = 2048;

export function parseOptionalFormMaxKb(raw: string): { value: number | null; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null };
  if (!/^\d+$/.test(trimmed)) {
    return { value: null, error: 'Enter a whole KB limit between 5 and 2048, or leave blank for no limit.' };
  }
  const num = parseInt(trimmed, 10);
  if (num < MIN_FORM_MAX_KB || num > MAX_FORM_MAX_KB) {
    return { value: null, error: `Target KB must be between ${MIN_FORM_MAX_KB} and ${MAX_FORM_MAX_KB}.` };
  }
  return { value: num };
}
