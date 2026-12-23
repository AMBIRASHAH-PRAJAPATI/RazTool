import { useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Check, Copy, Download, FileSpreadsheet, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import {
  convertCsvToJson,
  convertJsonToCsv,
  decodeUtf8TextSafely,
  detectDirection,
  validateDataFile,
  type ConversionDirection,
  type ConvertedDataResult,
  type CsvDelimiter,
} from '@/lib/csvJsonUtils';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  WarningBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const SAMPLE_CSV = `name,role,score,notes
Asha Verma,Designer,94,"Leads design systems"
Rohan Mehta,Developer,88,"Builds PDF tools"
Neha Nair,Tester,91,"Verifies mobile flows"`;

const SAMPLE_JSON = `[
  {
    "id": 101,
    "user": { "name": "Asha Verma", "city": "Pune" },
    "tags": ["design", "qa"],
    "active": true
  },
  {
    "id": 102,
    "user": { "name": "Rohan Mehta", "city": "Bengaluru" },
    "tags": ["pdf", "canvas"],
    "active": true
  }
]`;

const RAW_PREVIEW_LIMIT = 12_000;

const CsvJsonTool = () => {
  const [direction, setDirection] = useState<ConversionDirection>('csv-to-json');
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [rawInput, setRawInput] = useState('');
  const [inputVersion, setInputVersion] = useState(0);
  const [csvDelimiter, setCsvDelimiter] = useState<'auto' | CsvDelimiter>('auto');
  const [jsonDelimiter, setJsonDelimiter] = useState<CsvDelimiter>(',');
  const [includeHeader, setIncludeHeader] = useState(true);
  const [prettyJson, setPrettyJson] = useState(true);
  const [detectTypes, setDetectTypes] = useState(false);
  const [protectFormulas, setProtectFormulas] = useState(true);
  const [previewTab, setPreviewTab] = useState<'table' | 'raw'>('table');

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<ConvertedDataResult | null>(null);
  const [resultKey, setResultKey] = useState('');

  const seqRef = useRef(0);

  const settingsKey = `${direction}:${inputVersion}:${csvDelimiter}:${jsonDelimiter}:${includeHeader}:${prettyJson}:${detectTypes}:${protectFormulas}`;
  const isStale = Boolean(result && resultKey !== settingsKey);

  const handleFileSelected = async (file: File) => {
    const fileErr = validateDataFile(file);
    if (fileErr) {
      setError(`"${file.name}": ${fileErr}`);
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const decoded = decodeUtf8TextSafely(buffer, file.name);
      const guessed = detectDirection(file.name, decoded);
      setError('');
      setSourceFile(file);
      setRawInput(decoded);
      setInputVersion((v) => v + 1);
      setDirection(guessed);
      setResult(null);
      setCopied(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not read "${file.name}".`);
    }
  };

  const handleReset = () => {
    seqRef.current += 1;
    setProcessing(false);
    setSourceFile(null);
    setRawInput('');
    setResult(null);
    setResultKey('');
    setError('');
    setCopied(false);
  };

  const handleConvert = async () => {
    const currentSeq = ++seqRef.current;
    const keyAtStart = settingsKey;
    setError('');
    setProcessing(true);
    setCopied(false);

    try {
      // Yield one frame so ProcessingStatusBar and Cancel button paint cleanly on large inputs.
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      if (currentSeq !== seqRef.current) return;

      const converted =
        direction === 'csv-to-json'
          ? await convertCsvToJson(rawInput, {
              delimiter: csvDelimiter,
              hasHeader: includeHeader,
              pretty: prettyJson,
              dynamicTyping: detectTypes,
            })
          : await convertJsonToCsv(rawInput, {
              delimiter: jsonDelimiter,
              includeHeader,
              protectFormulas,
            });

      if (currentSeq !== seqRef.current) return;
      setResult(converted);
      setResultKey(keyAtStart);
      setPreviewTab('table');
    } catch (err) {
      if (currentSeq === seqRef.current) {
        setError(err instanceof Error ? err.message : 'Conversion failed.');
      }
    } finally {
      if (currentSeq === seqRef.current) {
        setProcessing(false);
      }
    }
  };

  const handleCancel = () => {
    seqRef.current += 1;
    setProcessing(false);
    setError('Conversion cancelled.');
  };

  const handleDownload = () => {
    if (!result || isStale) return;
    const baseName = sourceFile ? stripExtension(sourceFile.name) : 'converted-data';
    if (result.direction === 'csv-to-json') {
      downloadBlob(
        new Blob([result.text], { type: 'application/json;charset=utf-8' }),
        `${baseName}.json`
      );
    } else {
      downloadBlob(
        new Blob([result.text], { type: 'text/csv;charset=utf-8' }),
        `${baseName}.csv`
      );
    }
  };

  const handleCopy = async () => {
    if (!result || isStale) return;
    try {
      await navigator.clipboard.writeText(result.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard copy failed in this browser. Download the file instead.');
    }
  };

  const inputBytes = useMemo(() => new TextEncoder().encode(rawInput).byteLength, [rawInput]);
  const rawPreviewText = useMemo(() => {
    if (!result) return '';
    return result.text.length > RAW_PREVIEW_LIMIT
      ? `${result.text.slice(0, RAW_PREVIEW_LIMIT)}\n\n... (preview trimmed; download exports the full ${result.rowCount} rows)`
      : result.text;
  }, [result]);

  return (
    <div className="space-y-6">
      <div className="border border-border rounded-lg bg-card p-5 sm:p-6 space-y-5">
        {sourceFile ? (
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · Loaded locally`}
            accept=".csv,.tsv,.json,.txt,text/csv,application/json"
            onFileSelected={handleFileSelected}
            onReset={handleReset}
          />
        ) : (
          <MediaDropzone
            kind="pdf"
            accept=".csv,.tsv,.json,.txt,text/csv,application/json"
            title="Drop a CSV, TSV, or JSON file — or paste text below"
            formatsLabel="CSV, TSV, JSON"
            maxSizeLabel="Max 20 MB"
            disabled={processing}
            onFileSelected={handleFileSelected}
          />
        )}

        {/* Mode switch */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-mono text-muted-foreground">Conversion mode</span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setRawInput(direction === 'csv-to-json' ? SAMPLE_CSV : SAMPLE_JSON);
                  setInputVersion((v) => v + 1);
                  setSourceFile(null);
                  setResult(null);
                  setError('');
                }}
                className="min-h-[44px] px-3 text-xs font-mono rounded-md border border-border bg-secondary text-foreground hover:border-foreground/40"
              >
                Load sample
              </button>
              {rawInput && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="min-h-[44px] px-3 text-xs font-mono rounded-md border border-border bg-background text-muted-foreground hover:text-foreground"
                >
                  Clear input
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDirection('csv-to-json')}
              className={`min-h-[44px] px-3 py-2 text-xs sm:text-sm font-mono rounded-md border transition-colors ${
                direction === 'csv-to-json'
                  ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                  : 'bg-background text-muted-foreground border-border hover:text-foreground'
              }`}
            >
              CSV / TSV → JSON
            </button>
            <button
              type="button"
              onClick={() => setDirection('json-to-csv')}
              className={`min-h-[44px] px-3 py-2 text-xs sm:text-sm font-mono rounded-md border transition-colors ${
                direction === 'json-to-csv'
                  ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                  : 'bg-background text-muted-foreground border-border hover:text-foreground'
              }`}
            >
              JSON → CSV
            </button>
          </div>
        </div>

        {/* Paste / edit input */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
            <label htmlFor="csv-json-input">
              {direction === 'csv-to-json' ? 'CSV or TSV input' : 'JSON input (object or array)'}
            </label>
            <span>{formatBytes(inputBytes)}</span>
          </div>
          <textarea
            id="csv-json-input"
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              setInputVersion((v) => v + 1);
              if (error) setError('');
            }}
            rows={7}
            spellCheck={false}
            placeholder={
              direction === 'csv-to-json'
                ? 'name,role,score\nAsha,Designer,94'
                : '[{"name": "Asha", "profile": {"role": "Designer"}}]'
            }
            className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-xs sm:text-sm font-mono text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {/* Format options */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 border-t border-border/70">
          <div className="space-y-1.5">
            <span className="text-xs font-mono text-muted-foreground block">
              {direction === 'csv-to-json' ? 'Input delimiter' : 'CSV delimiter'}
            </span>
            <div className="grid grid-cols-5 gap-1.5">
              {(direction === 'csv-to-json'
                ? ([
                    { id: 'auto', label: 'Auto' },
                    { id: ',', label: ',' },
                    { id: ';', label: ';' },
                    { id: '\t', label: 'Tab' },
                    { id: '|', label: '|' },
                  ] as const)
                : ([
                    { id: ',', label: ',' },
                    { id: ';', label: ';' },
                    { id: '\t', label: 'Tab' },
                    { id: '|', label: '|' },
                  ] as const)
              ).map((opt) => {
                const active =
                  direction === 'csv-to-json' ? csvDelimiter === opt.id : jsonDelimiter === opt.id;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() =>
                      direction === 'csv-to-json'
                        ? setCsvDelimiter(opt.id as 'auto' | CsvDelimiter)
                        : setJsonDelimiter(opt.id as CsvDelimiter)
                    }
                    className={`min-h-[44px] px-2 text-xs font-mono rounded border transition-colors ${
                      active
                        ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                        : 'bg-background text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2.5 min-h-[44px] px-3 rounded border border-border bg-background text-xs font-mono cursor-pointer">
              <input
                type="checkbox"
                checked={includeHeader}
                onChange={(e) => setIncludeHeader(e.target.checked)}
                className="w-4 h-4 accent-primary"
              />
              <span>
                {direction === 'csv-to-json' ? 'First row contains column headers' : 'Include column header row'}
              </span>
            </label>

            {direction === 'csv-to-json' ? (
              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-2 min-h-[44px] px-3 rounded border border-border bg-background text-xs font-mono cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prettyJson}
                    onChange={(e) => setPrettyJson(e.target.checked)}
                    className="w-4 h-4 accent-primary"
                  />
                  <span>Pretty JSON</span>
                </label>
                <label className="flex items-center gap-2 min-h-[44px] px-3 rounded border border-border bg-background text-xs font-mono cursor-pointer">
                  <input
                    type="checkbox"
                    checked={detectTypes}
                    onChange={(e) => setDetectTypes(e.target.checked)}
                    className="w-4 h-4 accent-primary"
                  />
                  <span>Auto types</span>
                </label>
              </div>
            ) : (
              <label className="flex items-center gap-2.5 min-h-[44px] px-3 rounded border border-border bg-background text-xs font-mono cursor-pointer">
                <input
                  type="checkbox"
                  checked={protectFormulas}
                  onChange={(e) => setProtectFormulas(e.target.checked)}
                  className="w-4 h-4 accent-primary"
                />
                <span>Formula injection guard (&apos; prefix on = + - @)</span>
              </label>
            )}
          </div>
        </div>

        {direction === 'json-to-csv' && (
          <WarningBanner message="Nested JSON objects flatten into dot-notation columns (e.g. user.name); arrays serialize cleanly inside cells." />
        )}

        <EstimatePanel
          items={[
            { label: 'Mode', value: direction === 'csv-to-json' ? 'CSV → JSON' : 'JSON → CSV' },
            { label: 'Input size', value: formatBytes(inputBytes) },
            { label: 'Headers', value: includeHeader ? 'Enabled' : 'Disabled' },
            {
              label: direction === 'csv-to-json' ? 'Format' : 'CSV safety',
              value: direction === 'csv-to-json' ? (prettyJson ? 'Indented JSON' : 'Minified JSON') : (protectFormulas ? 'Guarded' : 'Raw'),
            },
          ]}
        />

        {isStale && <StaleResultNotice />}
        {processing && (
          <ProcessingStatusBar
            status={direction === 'csv-to-json' ? 'Parsing CSV to JSON...' : 'Flattening JSON to CSV...'}
            progress={null}
            onCancel={handleCancel}
          />
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <Button
            type="button"
            disabled={processing || !rawInput.trim()}
            onClick={handleConvert}
            className="min-h-[44px] flex-1 font-semibold"
          >
            <ArrowLeftRight className="w-4 h-4 mr-2" />
            {direction === 'csv-to-json' ? 'Convert to JSON' : 'Convert to CSV'}
          </Button>
        </div>

        {error && <ToolErrorBanner message={error} onRetry={rawInput.trim() ? handleConvert : undefined} />}
      </div>

      {/* Result preview & download */}
      {result && !isStale && (
        <div className="border border-border rounded-lg bg-card p-5 sm:p-6 space-y-4">
          <ToolResultHeader
            formatLabel={result.direction === 'csv-to-json' ? 'JSON' : 'CSV'}
            sizeBytes={result.byteSize}
            durationLabel={`${result.rowCount} rows · ${result.columns.length} cols`}
            onReset={handleReset}
            resetLabel="Clear"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-md border border-border bg-secondary p-1 gap-1">
              <button
                type="button"
                onClick={() => setPreviewTab('table')}
                className={`min-h-[38px] px-3 rounded text-xs font-mono inline-flex items-center gap-1.5 ${
                  previewTab === 'table'
                    ? 'bg-card text-foreground font-semibold border border-border'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                Table ({Math.min(25, result.rowCount)} of {result.rowCount})
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab('raw')}
                className={`min-h-[38px] px-3 rounded text-xs font-mono inline-flex items-center gap-1.5 ${
                  previewTab === 'raw'
                    ? 'bg-card text-foreground font-semibold border border-border'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                {result.direction === 'csv-to-json' ? 'JSON text' : 'CSV text'}
              </button>
            </div>

            <div className="flex flex-wrap gap-2 w-full sm:w-auto">
              <Button
                type="button"
                variant="outline"
                onClick={handleCopy}
                className="min-h-[44px] flex-1 sm:flex-none"
              >
                {copied ? <Check className="w-4 h-4 mr-1.5" /> : <Copy className="w-4 h-4 mr-1.5" />}
                {copied ? 'Copied' : 'Copy output'}
              </Button>
              <Button
                type="button"
                onClick={handleDownload}
                className="min-h-[44px] flex-1 sm:flex-none font-semibold"
              >
                <Download className="w-4 h-4 mr-1.5" />
                {result.direction === 'csv-to-json' ? 'Download .JSON' : 'Download .CSV'}
              </Button>
            </div>
          </div>

          {previewTab === 'table' ? (
            <div className="overflow-x-auto border border-border rounded-md">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead className="bg-secondary border-b border-border">
                  <tr>
                    {result.columns.map((col, idx) => (
                      <th key={`${col}-${idx}`} className="px-3 py-2 font-semibold text-foreground whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {result.previewRows.map((row, rowIdx) => (
                    <tr key={rowIdx} className="hover:bg-secondary/40">
                      {result.columns.map((col, colIdx) => (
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
            <pre className="p-4 rounded-md border border-border bg-background text-xs font-mono text-foreground overflow-x-auto max-h-[360px]">
              {rawPreviewText}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};

export default CsvJsonTool;
