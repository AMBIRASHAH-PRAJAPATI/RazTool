import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Check, Copy, Download, FileSpreadsheet, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
import { type CsvDelimiter } from '@/lib/csvJsonUtils';
import {
  buildExcelAllSheetsZip,
  convertExcelSheetToOutput,
  parseExcelWorkbook,
  validateExcelFile,
  type ExcelConvertedResult,
  type ExcelExportFormat,
  type ParsedExcelSheet,
} from '@/lib/excelUtils';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import {
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  ToolErrorBanner,
  ToolResultHeader,
  WarningBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const RAW_PREVIEW_LIMIT = 15_000;

const DELIMITER_OPTIONS: Array<{ value: CsvDelimiter; label: string }> = [
  { value: ',', label: 'Comma (,)' },
  { value: ';', label: 'Semicolon (;)' },
  { value: '\t', label: 'Tab' },
  { value: '|', label: 'Pipe (|)' },
];

const ExcelConverterTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sheets, setSheets] = useState<ParsedExcelSheet[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [loadingWorkbook, setLoadingWorkbook] = useState(false);

  const [format, setFormat] = useState<ExcelExportFormat>('csv');
  const [firstRowAsHeader, setFirstRowAsHeader] = useState(true);
  const [skipEmptyRows, setSkipEmptyRows] = useState(true);
  const [trimCells, setTrimCells] = useState(true);
  const [delimiter, setDelimiter] = useState<CsvDelimiter>(',');
  const [protectFormulas, setProtectFormulas] = useState(true);
  const [prettyJson, setPrettyJson] = useState(true);

  const [previewTab, setPreviewTab] = useState<'table' | 'raw'>('table');
  const [converted, setConverted] = useState<ExcelConvertedResult | null>(null);
  const [convertedKey, setConvertedKey] = useState('');
  const [converting, setConverting] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const loadSeqRef = useRef(0);
  const convertSeqRef = useRef(0);

  const activeSheet = sheets[activeSheetIdx] ?? sheets[0] ?? null;

  const settingsKey = sourceFile && activeSheet
    ? `${sourceFile.name}:${sourceFile.size}:${activeSheet.name}:${activeSheetIdx}:${format}:${firstRowAsHeader}:${skipEmptyRows}:${trimCells}:${delimiter}:${protectFormulas}:${prettyJson}`
    : '';

  const isOutputReady = Boolean(converted && convertedKey === settingsKey && !converting && !error);

  useEffect(() => {
    if (!activeSheet || !sourceFile) {
      setConverted(null);
      setConvertedKey('');
      return;
    }

    const seq = ++convertSeqRef.current;
    const keySnapshot = settingsKey;
    setConverting(true);
    setError('');
    setCopied(false);

    void convertExcelSheetToOutput(activeSheet, {
      format,
      firstRowAsHeader,
      skipEmptyRows,
      trimCells,
      delimiter,
      protectFormulas,
      prettyJson,
    })
      .then((res) => {
        if (convertSeqRef.current !== seq) return;
        setConverted(res);
        setConvertedKey(keySnapshot);
      })
      .catch((err) => {
        if (convertSeqRef.current !== seq) return;
        setConverted(null);
        setConvertedKey('');
        setError(err instanceof Error ? err.message : 'Failed to convert selected worksheet.');
      })
      .finally(() => {
        if (convertSeqRef.current === seq) {
          setConverting(false);
        }
      });
  }, [
    sourceFile,
    activeSheet,
    settingsKey,
    format,
    firstRowAsHeader,
    skipEmptyRows,
    trimCells,
    delimiter,
    protectFormulas,
    prettyJson,
  ]);

  const handleFileSelected = async (file: File) => {
    const fileErr = await validateExcelFile(file);
    if (fileErr) {
      setError(`"${file.name}": ${fileErr}`);
      return;
    }

    const mySeq = ++loadSeqRef.current;
    setError('');
    setLoadingWorkbook(true);
    setCopied(false);

    try {
      const parsedSheets = await parseExcelWorkbook(file);
      if (loadSeqRef.current !== mySeq) return;
      const firstPopulated = parsedSheets.findIndex((s) => s.rowCount > 0 && s.colCount > 0);
      setSourceFile(file);
      setSheets(parsedSheets);
      setActiveSheetIdx(firstPopulated >= 0 ? firstPopulated : 0);
      setPreviewTab('table');
    } catch (err) {
      if (loadSeqRef.current === mySeq) {
        setError(
          err instanceof Error
            ? `"${file.name}": Could not read workbook (${err.message}).`
            : `"${file.name}": Failed to parse Excel file.`
        );
      }
    } finally {
      if (loadSeqRef.current === mySeq) {
        setLoadingWorkbook(false);
      }
    }
  };

  const handleReset = () => {
    loadSeqRef.current += 1;
    convertSeqRef.current += 1;
    setSourceFile(null);
    setSheets([]);
    setActiveSheetIdx(0);
    setConverted(null);
    setConvertedKey('');
    setLoadingWorkbook(false);
    setConverting(false);
    setZipBusy(false);
    setCopied(false);
    setError('');
  };

  const handleDownloadSheet = () => {
    if (!converted || !isOutputReady || !sourceFile) return;
    const baseName = stripExtension(sourceFile.name);
    const safeSheet = converted.sheetName.replace(/[\\/:*?"<>|]+/g, '-').trim();
    const fileSuffix = sheets.length > 1 && safeSheet ? `-${safeSheet}` : '';
    const mime =
      converted.format === 'json'
        ? 'application/json;charset=utf-8'
        : 'text/csv;charset=utf-8';
    downloadBlob(new Blob([converted.text], { type: mime }), `${baseName}${fileSuffix}.${converted.format}`);
  };

  const handleDownloadAllZip = async () => {
    if (!sourceFile || sheets.length <= 1 || zipBusy) return;
    setZipBusy(true);
    setError('');
    try {
      const { blob, filename } = await buildExcelAllSheetsZip(sheets, stripExtension(sourceFile.name), {
        format,
        firstRowAsHeader,
        skipEmptyRows,
        trimCells,
        delimiter,
        protectFormulas,
        prettyJson,
      });
      downloadBlob(blob, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build ZIP archive.');
    } finally {
      setZipBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!converted || !isOutputReady) return;
    try {
      await navigator.clipboard.writeText(converted.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard access was denied. Use Download instead.');
    }
  };

  const rawPreviewText = useMemo(() => {
    if (!converted) return '';
    if (converted.text.length <= RAW_PREVIEW_LIMIT) return converted.text;
    return `${converted.text.slice(0, RAW_PREVIEW_LIMIT)}\n\n... Preview truncated (${formatBytes(
      converted.byteSize
    )} total). Download or copy to inspect all ${converted.rowCount} rows.`;
  }, [converted]);

  const nonEmptySheetCount = useMemo(
    () => sheets.filter((s) => s.rowCount > 0 && s.colCount > 0).length,
    [sheets]
  );

  return (
    <div className="space-y-5">
      {!sourceFile && !loadingWorkbook && (
        <div className="space-y-3">
          <MediaDropzone
            kind="pdf"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            title="Drop an Excel workbook (.xlsx) to convert sheets to CSV or JSON"
            formatsLabel="XLSX workbooks · Multi-sheet selection and ZIP export locally"
            maxSizeLabel="Up to 20 MB · Cell values only (colors and formulas are stripped)"
            onFileSelected={handleFileSelected}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      )}

      {loadingWorkbook && (
        <ProcessingStatusBar status="Reading Excel sheets locally..." progress={null} />
      )}

      {sourceFile && sheets.length > 0 && (
        <div className="space-y-5">
          <div className="border border-border rounded-lg bg-card p-5 space-y-5">
            <ImageFileHeader
              fileName={sourceFile.name}
              metaText={`${formatBytes(sourceFile.size)} · ${sheets.length} ${
                sheets.length === 1 ? 'sheet' : 'sheets'
              }`}
              onReset={handleReset}
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onFileSelected={handleFileSelected}
            />

            <WarningBanner message="Formatting, cell colors, merged styling, and Excel formulas are not kept. Cached values export cleanly as plain CSV or JSON." />

            {/* Worksheet tabs when workbook has sheets */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                  Worksheet
                </span>
                <HelpTooltip
                  label="Selecting worksheets"
                  text="Switch sheets to preview and export individually, or use Download All ZIP when converting multi-sheet workbooks."
                />
              </div>
              <div className="flex flex-wrap gap-2">
                {sheets.map((s, idx) => (
                  <button
                    key={`${s.name}-${idx}`}
                    type="button"
                    aria-pressed={activeSheetIdx === idx}
                    onClick={() => setActiveSheetIdx(idx)}
                    className={`min-h-[44px] px-3.5 py-2 rounded border text-xs font-mono transition-colors ${
                      activeSheetIdx === idx
                        ? 'bg-primary text-primary-foreground border-primary font-semibold'
                        : 'bg-background border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span className="ph-mask">{s.name}</span>{' '}
                    <span className="opacity-75">
                      ({s.rowCount}x{s.colCount})
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Conversion options grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 border-t border-border">
              <div className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                    Output format
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { id: 'csv', label: 'CSV' },
                    { id: 'json', label: 'JSON' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={format === opt.id}
                      onClick={() => setFormat(opt.id)}
                      className={`min-h-[44px] px-3 rounded border text-xs font-mono transition-colors ${
                        format === opt.id
                          ? 'bg-primary text-primary-foreground border-primary font-semibold'
                          : 'bg-background border-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {format === 'csv' ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                      CSV delimiter
                    </span>
                    <HelpTooltip
                      label="CSV delimiter choice"
                      text="Comma works with most apps; Semicolon suits regional European Excel settings; Tab produces TSV text."
                    />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {DELIMITER_OPTIONS.map((d) => (
                      <button
                        key={d.value}
                        type="button"
                        aria-pressed={delimiter === d.value}
                        onClick={() => setDelimiter(d.value)}
                        className={`min-h-[44px] px-2.5 rounded border text-xs font-mono transition-colors ${
                          delimiter === d.value
                            ? 'bg-primary text-primary-foreground border-primary font-semibold'
                            : 'bg-background border-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                      JSON layout
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {([
                      { id: true, label: 'Pretty (2-space)' },
                      { id: false, label: 'Minified' },
                    ] as const).map((opt) => (
                      <button
                        key={String(opt.id)}
                        type="button"
                        aria-pressed={prettyJson === opt.id}
                        onClick={() => setPrettyJson(opt.id)}
                        className={`min-h-[44px] px-3 rounded border text-xs font-mono transition-colors ${
                          prettyJson === opt.id
                            ? 'bg-primary text-primary-foreground border-primary font-semibold'
                            : 'bg-background border-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Clean boolean toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex items-center justify-between gap-2 min-h-[44px] px-3 rounded border border-border bg-background text-xs font-mono">
                <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={firstRowAsHeader}
                    onChange={(e) => setFirstRowAsHeader(e.target.checked)}
                    className="w-4 h-4 accent-primary"
                  />
                  <span>First row is header</span>
                </label>
                <HelpTooltip
                  label="Header row mapping"
                  text="Uses row 1 as JSON object keys and CSV column headers. Uncheck if your spreadsheet has no title row."
                />
              </div>

              <div className="flex items-center justify-between gap-2 min-h-[44px] px-3 rounded border border-border bg-background text-xs font-mono">
                <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={skipEmptyRows}
                    onChange={(e) => setSkipEmptyRows(e.target.checked)}
                    className="w-4 h-4 accent-primary"
                  />
                  <span>Skip empty rows</span>
                </label>
                <HelpTooltip
                  label="Skipping blank rows"
                  text="Drops completely blank rows inside the spreadsheet so CSV lines and JSON arrays stay clean."
                />
              </div>

              <div className="flex items-center justify-between gap-2 min-h-[44px] px-3 rounded border border-border bg-background text-xs font-mono">
                <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={trimCells}
                    onChange={(e) => setTrimCells(e.target.checked)}
                    className="w-4 h-4 accent-primary"
                  />
                  <span>Trim extra spaces</span>
                </label>
                <HelpTooltip
                  label="Trimming whitespace"
                  text="Removes accidental leading and trailing spaces inside text cells."
                />
              </div>

              {format === 'csv' && (
                <div className="flex items-center justify-between gap-2 min-h-[44px] px-3 rounded border border-border bg-background text-xs font-mono">
                  <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={protectFormulas}
                      onChange={(e) => setProtectFormulas(e.target.checked)}
                      className="w-4 h-4 accent-primary"
                    />
                    <span>Spreadsheet formula guard</span>
                  </label>
                  <HelpTooltip
                    label="Formula injection protection"
                    text="Prefixes cells starting with =, +, -, or @ cleanly so opening the exported CSV will not run active spreadsheet formulas."
                  />
                </div>
              )}
            </div>

            {error && <ToolErrorBanner message={error} />}
          </div>

          {converting && (
            <ProcessingStatusBar status="Formatting worksheet output..." progress={null} />
          )}

          {/* Output preview & download */}
          {converted && !error && (
            <div className="border border-border rounded-lg bg-card p-5 sm:p-6 space-y-4">
              <ToolResultHeader
                formatLabel={`${converted.sheetName} · ${converted.format.toUpperCase()}`}
                sizeBytes={converted.byteSize}
                durationLabel={`${converted.rowCount} rows · ${converted.columns.length} cols`}
                onReset={handleReset}
                resetLabel="Clear"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-md border border-border bg-secondary p-1 gap-1">
                  <button
                    type="button"
                    aria-pressed={previewTab === 'table'}
                    onClick={() => setPreviewTab('table')}
                    className={`min-h-[40px] px-3 rounded text-xs font-mono inline-flex items-center gap-1.5 ${
                      previewTab === 'table'
                        ? 'bg-card text-foreground font-semibold border border-border'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    Table ({Math.min(50, converted.rowCount)} of {converted.rowCount})
                  </button>
                  <button
                    type="button"
                    aria-pressed={previewTab === 'raw'}
                    onClick={() => setPreviewTab('raw')}
                    className={`min-h-[40px] px-3 rounded text-xs font-mono inline-flex items-center gap-1.5 ${
                      previewTab === 'raw'
                        ? 'bg-card text-foreground font-semibold border border-border'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    {converted.format === 'json' ? 'JSON text' : 'CSV text'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!isOutputReady}
                    onClick={handleCopy}
                    className="min-h-[44px] flex-1 sm:flex-none"
                  >
                    {copied ? <Check className="w-4 h-4 mr-1.5" /> : <Copy className="w-4 h-4 mr-1.5" />}
                    {copied ? 'Copied' : 'Copy output'}
                  </Button>
                  <Button
                    type="button"
                    disabled={!isOutputReady}
                    onClick={handleDownloadSheet}
                    className="min-h-[44px] flex-1 sm:flex-none font-semibold"
                  >
                    <Download className="w-4 h-4 mr-1.5" />
                    Download .{converted.format.toUpperCase()}
                  </Button>
                  {nonEmptySheetCount > 1 && (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={!isOutputReady || zipBusy}
                      onClick={handleDownloadAllZip}
                      className="min-h-[44px] flex-1 sm:flex-none"
                    >
                      <Archive className="w-4 h-4 mr-1.5" />
                      {zipBusy ? 'Zipping...' : `All ${nonEmptySheetCount} sheets (.zip)`}
                    </Button>
                  )}
                </div>
              </div>

              {previewTab === 'table' ? (
                <div className="overflow-x-auto border border-border rounded-md ph-no-capture">
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead className="bg-secondary border-b border-border">
                      <tr>
                        {converted.columns.map((col, idx) => (
                          <th
                            key={`${col}-${idx}`}
                            className="px-3 py-2 font-semibold text-foreground whitespace-nowrap"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {converted.previewRows.map((row, rowIdx) => (
                        <tr key={rowIdx} className="hover:bg-secondary/40">
                          {converted.columns.map((col, colIdx) => (
                            <td
                              key={`${rowIdx}-${colIdx}`}
                              className="px-3 py-2 text-muted-foreground max-w-[260px] truncate"
                              title={row[col] ?? ''}
                            >
                              {row[col] ?? ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <pre className="p-4 rounded-md border border-border bg-background text-xs font-mono text-foreground overflow-x-auto max-h-[360px] ph-no-capture">
                  {rawPreviewText}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ExcelConverterTool;
