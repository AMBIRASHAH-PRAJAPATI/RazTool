export type ConversionDirection = 'csv-to-json' | 'json-to-csv';
export type CsvDelimiter = ',' | ';' | '\t' | '|';

export const MAX_DATA_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PLAIN_NUMBER_RE = /^-?\d+(\.\d+)?$/;

export function validateDataFile(file: File, expected?: ConversionDirection): string | null {
  if (!file || file.size === 0) return 'The selected file is empty.';
  if (file.size > MAX_DATA_FILE_BYTES) {
    return 'File exceeds the 20 MB browser limit. Split it into smaller files or trim rows first.';
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (expected === 'csv-to-json') {
    if (ext === 'json') {
      return 'This tool converts CSV or TSV to JSON. Open JSON to CSV for .json files.';
    }
    const allowedCsvExts = ['csv', 'tsv', 'txt'];
    const allowedCsvMime = file.type.startsWith('text/') || file.type === 'application/csv' || file.type === 'application/vnd.ms-excel' || file.type === '';
    if (!allowedCsvExts.includes(ext) && !allowedCsvMime) {
      return 'Unsupported file type. Choose a .csv, .tsv, or plain text file.';
    }
    return null;
  }
  if (expected === 'json-to-csv') {
    if (ext === 'csv' || ext === 'tsv') {
      return 'This tool converts JSON to CSV. Open CSV to JSON for .csv or .tsv files.';
    }
    const allowedJsonExts = ['json', 'txt'];
    const allowedJsonMime = file.type === 'application/json' || file.type.startsWith('text/') || file.type === '';
    if (!allowedJsonExts.includes(ext) && !allowedJsonMime) {
      return 'Unsupported file type. Choose a .json or plain text file.';
    }
    return null;
  }
  const allowedExts = ['csv', 'tsv', 'json', 'txt'];
  const allowedMime =
    file.type.startsWith('text/') ||
    file.type === 'application/json' ||
    file.type === 'application/csv' ||
    file.type === 'application/vnd.ms-excel' ||
    file.type === '';
  if (!allowedExts.includes(ext) && !allowedMime) {
    return 'Unsupported file type. Choose a .csv, .tsv, .json, or plain text file.';
  }
  return null;
}

export function decodeUtf8TextSafely(buffer: ArrayBuffer, fileName = 'file'): string {
  const probe = new Uint8Array(buffer, 0, Math.min(8192, buffer.byteLength));
  for (let i = 0; i < probe.length; i++) {
    if (probe[i] === 0) {
      throw new Error(`"${fileName}" appears to be binary data rather than UTF-8 CSV or JSON text.`);
    }
  }
  return new TextDecoder('utf-8').decode(buffer);
}

export function detectDirection(fileName: string, content: string): ConversionDirection {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'json') return 'json-to-csv';
  if (ext === 'csv' || ext === 'tsv') return 'csv-to-json';
  const trimmed = content.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json-to-csv';
  return 'csv-to-json';
}

/**
 * Neutralizes spreadsheet formula prefixes (=, +, -, @, tab, CR) on CSV export.
 * Plain finite decimal literals (e.g. -42 or -3.14) stay untouched for numeric columns.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }

  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (text.length === 0) return '';

  const firstChar = text[0];
  if (firstChar === '\t' || firstChar === '\r') {
    return `'${text}`;
  }

  const trimmedStart = text.trimStart();
  if (trimmedStart.length === 0) return text;
  const lead = trimmedStart[0];
  if (lead === '=' || lead === '+' || lead === '@') {
    return `'${text}`;
  }
  if (lead === '-' && !PLAIN_NUMBER_RE.test(text.trim())) {
    return `'${text}`;
  }
  return text;
}

type PrimitiveCell = string | number | boolean | null;

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

/** Flattens nested JSON objects into dot-notation column keys; arrays serialize as JSON strings. */
export function flattenRecord(
  input: unknown,
  prefix = '',
  out: Record<string, PrimitiveCell> = {}
): Record<string, PrimitiveCell> {
  if (!isPlainObject(input)) {
    const key = prefix || 'value';
    if (input === null || input === undefined) {
      out[key] = null;
    } else if (typeof input === 'string' || typeof input === 'number' || typeof input === 'boolean') {
      out[key] = typeof input === 'number' && !Number.isFinite(input) ? null : input;
    } else {
      out[key] = JSON.stringify(input);
    }
    return out;
  }

  const entries = Object.entries(input);
  if (entries.length === 0 && prefix) {
    out[prefix] = '';
    return out;
  }

  for (const [rawKey, val] of entries) {
    if (UNSAFE_KEYS.has(rawKey)) continue;
    const key = prefix ? `${prefix}.${rawKey}` : rawKey;
    if (val === null || val === undefined) {
      out[key] = null;
    } else if (isPlainObject(val)) {
      flattenRecord(val, key, out);
    } else if (Array.isArray(val)) {
      out[key] = JSON.stringify(val);
    } else if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      out[key] = typeof val === 'number' && !Number.isFinite(val) ? null : val;
    } else {
      out[key] = String(val);
    }
  }
  return out;
}

export interface ConvertedDataResult {
  direction: ConversionDirection;
  text: string;
  columns: string[];
  previewRows: Record<string, string>[];
  rowCount: number;
  byteSize: number;
}

const PREVIEW_ROW_CAP = 25;

export async function convertCsvToJson(
  rawText: string,
  options: {
    delimiter?: 'auto' | CsvDelimiter;
    hasHeader?: boolean;
    pretty?: boolean;
    dynamicTyping?: boolean;
  } = {}
): Promise<ConvertedDataResult> {
  if (!rawText.trim()) {
    throw new Error('Paste CSV text or upload a .csv/.tsv file first.');
  }

  const Papa = (await import('papaparse')).default;
  const hasHeader = options.hasHeader ?? true;
  const pretty = options.pretty ?? true;
  const dynamicTyping = options.dynamicTyping ?? false;

  const parsed = Papa.parse<unknown>(rawText, {
    delimiter: options.delimiter && options.delimiter !== 'auto' ? options.delimiter : '',
    header: hasHeader,
    dynamicTyping,
    skipEmptyLines: 'greedy',
  });

  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    const firstErr = parsed.errors[0];
    const rowHint = typeof firstErr.row === 'number' ? ` (row ${firstErr.row + 1})` : '';
    throw new Error(`Could not parse CSV${rowHint}: ${firstErr.message}`);
  }

  const rows = parsed.data;
  if (rows.length === 0) {
    throw new Error('No data rows found in the CSV input.');
  }

  let columns: string[] = [];
  if (hasHeader && parsed.meta.fields && parsed.meta.fields.length > 0) {
    columns = parsed.meta.fields;
  } else if (Array.isArray(rows[0])) {
    columns = (rows[0] as unknown[]).map((_, idx) => `Column ${idx + 1}`);
  }

  const previewRows = rows.slice(0, PREVIEW_ROW_CAP).map((row) => {
    const record: Record<string, string> = {};
    if (isPlainObject(row)) {
      for (const col of columns) {
        const val = row[col];
        record[col] = val === null || val === undefined ? '' : String(val);
      }
    } else if (Array.isArray(row)) {
      columns.forEach((col, i) => {
        const val = row[i];
        record[col] = val === null || val === undefined ? '' : String(val);
      });
    }
    return record;
  });

  const jsonText = pretty ? JSON.stringify(rows, null, 2) : JSON.stringify(rows);
  return {
    direction: 'csv-to-json',
    text: jsonText,
    columns,
    previewRows,
    rowCount: rows.length,
    byteSize: new TextEncoder().encode(jsonText).byteLength,
  };
}

export async function convertJsonToCsv(
  rawText: string,
  options: {
    delimiter?: CsvDelimiter;
    includeHeader?: boolean;
    protectFormulas?: boolean;
  } = {}
): Promise<ConvertedDataResult> {
  if (!rawText.trim()) {
    throw new Error('Paste JSON text or upload a .json file first.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Invalid JSON syntax';
    throw new Error(`Invalid JSON: ${detail}`);
  }

  const rawItems = Array.isArray(parsed) ? parsed : isPlainObject(parsed) ? [parsed] : null;
  if (!rawItems || rawItems.length === 0) {
    throw new Error('JSON must be a non-empty object or an array of objects/values.');
  }

  const flatRows = rawItems.map((item) => flattenRecord(item));
  const columnSet = new Set<string>();
  for (const row of flatRows) {
    for (const key of Object.keys(row)) {
      columnSet.add(key);
    }
  }
  const columns = Array.from(columnSet);
  if (columns.length === 0) {
    throw new Error('No keys or fields found in the JSON input.');
  }

  const protectFormulas = options.protectFormulas ?? true;
  const exportFields = protectFormulas ? columns.map((col) => sanitizeCsvCell(col)) : columns;
  const exportRows = flatRows.map((row) =>
    columns.map((col) => {
      const cell = row[col] ?? '';
      return protectFormulas ? sanitizeCsvCell(cell) : cell === null || cell === undefined ? '' : String(cell);
    })
  );

  const Papa = (await import('papaparse')).default;
  const includeHeader = options.includeHeader ?? true;
  const csvText = Papa.unparse(
    includeHeader ? { fields: exportFields, data: exportRows } : exportRows,
    {
      delimiter: options.delimiter ?? ',',
      quotes: false,
      newline: '\n',
    }
  );

  const previewRows = flatRows.slice(0, PREVIEW_ROW_CAP).map((row) => {
    const rec: Record<string, string> = {};
    for (const col of columns) {
      const val = row[col];
      rec[col] = val === null || val === undefined ? '' : String(val);
    }
    return rec;
  });

  return {
    direction: 'json-to-csv',
    text: csvText,
    columns,
    previewRows,
    rowCount: flatRows.length,
    byteSize: new TextEncoder().encode(csvText).byteLength,
  };
}
