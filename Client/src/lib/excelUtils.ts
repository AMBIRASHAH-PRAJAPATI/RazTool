import { sanitizeCsvCell, type CsvDelimiter } from './csvJsonUtils.ts';
import { buildZipBlob, dedupeFilenames } from './zipBuilder.ts';

export const MAX_EXCEL_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type ExcelCellScalar = string | number | boolean | null;

export interface ParsedExcelSheet {
  name: string;
  rows: ExcelCellScalar[][];
  rowCount: number;
  colCount: number;
}

export type ExcelExportFormat = 'csv' | 'json';

export interface ExcelConvertOptions {
  format: ExcelExportFormat;
  firstRowAsHeader: boolean;
  skipEmptyRows: boolean;
  trimCells: boolean;
  delimiter: CsvDelimiter;
  protectFormulas: boolean;
  prettyJson: boolean;
}

export interface ExcelConvertedResult {
  sheetName: string;
  format: ExcelExportFormat;
  text: string;
  columns: string[];
  previewRows: Record<string, string>[];
  rowCount: number;
  byteSize: number;
}

const PREVIEW_ROW_CAP = 50;

export async function validateExcelFile(file: File): Promise<string | null> {
  if (!file || file.size === 0) {
    return 'The selected spreadsheet is empty (0 bytes). Choose a valid .xlsx file.';
  }
  if (file.size > MAX_EXCEL_FILE_BYTES) {
    return `File exceeds the ${Math.round(MAX_EXCEL_FILE_BYTES / (1024 * 1024))} MB browser limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.xls') && !lower.endsWith('.xlsx')) {
    return 'Legacy .xls binary workbooks are not supported locally. Re-save the file as .xlsx in Excel, LibreOffice, or Google Sheets first.';
  }
  const isXlsxMime =
    file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (!lower.endsWith('.xlsx') && !isXlsxMime) {
    return 'Unsupported file type. Select a modern Excel workbook (.xlsx).';
  }
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (head.length < 4 || head[0] !== 0x50 || head[1] !== 0x4b || head[2] !== 0x03 || head[3] !== 0x04) {
    return 'File does not look like a valid .xlsx spreadsheet (missing ZIP package header).';
  }
  return null;
}

function normalizeExcelCell(val: unknown): ExcelCellScalar {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    const iso = val.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
  }
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  return String(val);
}

/**
 * Parses an `.xlsx` workbook locally using `read-excel-file` and returns normalized sheets.
 */
export async function parseExcelWorkbook(
  input: Blob | ArrayBuffer | Uint8Array
): Promise<ParsedExcelSheet[]> {
  const mod = await import('read-excel-file/universal-single-thread');
  const readXlsxFile = mod.default;
  const rawSheets = await readXlsxFile(input);

  if (!Array.isArray(rawSheets) || rawSheets.length === 0) {
    throw new Error('No worksheets were found inside this .xlsx workbook.');
  }

  return rawSheets.map((entry, idx) => {
    const rawRows = Array.isArray(entry.data) ? entry.data : [];
    const normalized = rawRows.map((row) =>
      Array.isArray(row) ? row.map((cell) => normalizeExcelCell(cell)) : []
    );

    // Trim completely blank trailing rows and find widest occupied column.
    let lastNonEmptyRow = normalized.length - 1;
    while (lastNonEmptyRow >= 0) {
      const hasVal = normalized[lastNonEmptyRow].some((c) => c !== null && String(c) !== '');
      if (hasVal) break;
      lastNonEmptyRow--;
    }
    const trimmedRows = lastNonEmptyRow >= 0 ? normalized.slice(0, lastNonEmptyRow + 1) : [];
    const colCount = trimmedRows.reduce((max, r) => {
      let lastCol = r.length - 1;
      while (lastCol >= 0 && (r[lastCol] === null || String(r[lastCol]) === '')) lastCol--;
      return Math.max(max, lastCol + 1);
    }, 0);

    const paddedRows = trimmedRows.map((r) =>
      Array.from({ length: colCount }, (_, ci) => (ci < r.length ? r[ci] : null))
    );

    return {
      name: entry.sheet || `Sheet ${idx + 1}`,
      rows: paddedRows,
      rowCount: paddedRows.length,
      colCount,
    };
  });
}

function formatCellValue(cell: ExcelCellScalar, trimCells: boolean): ExcelCellScalar {
  if (typeof cell === 'string' && trimCells) {
    return cell.trim();
  }
  return cell;
}

function dedupeHeaders(rawHeaders: ExcelCellScalar[], colCount: number, trimCells: boolean): string[] {
  const used = new Map<string, number>();
  return Array.from({ length: colCount }, (_, idx) => {
    const raw = rawHeaders[idx];
    let base =
      raw === null || raw === undefined
        ? ''
        : String(trimCells ? String(raw).trim() : raw);
    if (!base || UNSAFE_KEYS.has(base)) {
      base = `Column ${idx + 1}`;
    }
    const seen = used.get(base) ?? 0;
    used.set(base, seen + 1);
    return seen === 0 ? base : `${base} (${seen + 1})`;
  });
}

/**
 * Converts a parsed worksheet to CSV or JSON while deduplicating headers, blocking prototype keys,
 * and applying CSV formula protection when enabled.
 */
export async function convertExcelSheetToOutput(
  sheet: ParsedExcelSheet,
  options: ExcelConvertOptions
): Promise<ExcelConvertedResult> {
  if (sheet.rows.length === 0 || sheet.colCount === 0) {
    throw new Error(`Worksheet "${sheet.name}" has no populated cells to convert.`);
  }

  const headerRow = options.firstRowAsHeader ? sheet.rows[0] : [];
  const dataSourceRows = options.firstRowAsHeader ? sheet.rows.slice(1) : sheet.rows;

  const filteredRows = dataSourceRows
    .map((r) => r.map((c) => formatCellValue(c, options.trimCells)))
    .filter((r) =>
      options.skipEmptyRows ? r.some((c) => c !== null && String(c) !== '') : true
    );

  const columns = options.firstRowAsHeader
    ? dedupeHeaders(headerRow, sheet.colCount, options.trimCells)
    : Array.from({ length: sheet.colCount }, (_, idx) => `Column ${idx + 1}`);

  const previewRows = filteredRows.slice(0, PREVIEW_ROW_CAP).map((row) => {
    const rec: Record<string, string> = {};
    columns.forEach((col, ci) => {
      const val = row[ci];
      rec[col] = val === null || val === undefined ? '' : String(val);
    });
    return rec;
  });

  if (options.format === 'json') {
    const records = filteredRows.map((row) => {
      const obj: Record<string, ExcelCellScalar> = {};
      columns.forEach((col, ci) => {
        if (!UNSAFE_KEYS.has(col)) {
          obj[col] = row[ci] ?? null;
        }
      });
      return obj;
    });
    const text = options.prettyJson ? JSON.stringify(records, null, 2) : JSON.stringify(records);
    return {
      sheetName: sheet.name,
      format: 'json',
      text,
      columns,
      previewRows,
      rowCount: filteredRows.length,
      byteSize: new TextEncoder().encode(text).byteLength,
    };
  }

  const Papa = (await import('papaparse')).default;
  const exportFields = options.protectFormulas
    ? columns.map((col) => sanitizeCsvCell(col))
    : columns;
  const exportRows = filteredRows.map((row) =>
    columns.map((_, ci) => {
      const cell = row[ci];
      if (options.protectFormulas) return sanitizeCsvCell(cell);
      return cell === null || cell === undefined ? '' : String(cell);
    })
  );

  const csvText = Papa.unparse(
    options.firstRowAsHeader ? { fields: exportFields, data: exportRows } : exportRows,
    {
      delimiter: options.delimiter,
      quotes: false,
      newline: '\n',
    }
  );

  return {
    sheetName: sheet.name,
    format: 'csv',
    text: csvText,
    columns,
    previewRows,
    rowCount: filteredRows.length,
    byteSize: new TextEncoder().encode(csvText).byteLength,
  };
}

function sanitizeSheetFilename(name: string, ext: string): string {
  const clean = name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'sheet';
  return `${clean}.${ext}`;
}

/**
 * Exports all non-empty sheets from a workbook into a single ZIP archive.
 */
export async function buildExcelAllSheetsZip(
  sheets: ParsedExcelSheet[],
  baseName: string,
  options: ExcelConvertOptions
): Promise<{ blob: Blob; filename: string; exportedCount: number }> {
  const nonEmpty = sheets.filter((s) => s.rowCount > 0 && s.colCount > 0);
  if (nonEmpty.length === 0) {
    throw new Error('All worksheets in this workbook are empty.');
  }

  const rawNames = nonEmpty.map((s) => sanitizeSheetFilename(s.name, options.format));
  const uniqueNames = dedupeFilenames(rawNames);
  const mimeType =
    options.format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8';

  const entries: { name: string; blob: Blob }[] = [];
  for (let i = 0; i < nonEmpty.length; i++) {
    const converted = await convertExcelSheetToOutput(nonEmpty[i], options);
    entries.push({
      name: uniqueNames[i],
      blob: new Blob([converted.text], { type: mimeType }),
    });
  }

  const blob = await buildZipBlob(entries);
  const cleanBase = baseName.trim() || 'workbook';
  return {
    blob,
    filename: `${cleanBase}-sheets.zip`,
    exportedCount: entries.length,
  };
}
