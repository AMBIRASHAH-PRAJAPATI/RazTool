# RazTool Client — Web Application

React 19 + TypeScript + Vite web application featuring **65 privacy-first in-browser tools** across Audio, Video, PDF & Office Documents, Image Studio, and Data Utilities (`https://raztool.pages.dev`).

## Overview

`Client/` is a 100% browser-side static application built with React 19, React Router v7 (SSG prerendering across 69 paths: `/`, `/tools`, `/legal`, `/404`, and 65 `/tools/:slug` routes), TypeScript, TailwindCSS v4, and Radix UI.

User files never leave the device. Processing engines run locally in browser memory using Web Audio API, HTML5 Canvas, `@ffmpeg/core` (single-thread WebAssembly), `pdfjs-dist`, `pdf-lib`, `@pdfsmaller/pdf-encrypt-lite`, `tesseract.js`, `mammoth`, `docx`, `read-excel-file`, `papaparse`, `qrcode`, `jsqr`, and `@mediapipe/tasks-vision`.

## Architecture & Project Structure

```text
Client/
├── src/
│   ├── components/
│   │   ├── home/                  # HomeHero, HomeToolsOverview, HomeWorkflowAndFaq
│   │   ├── layout/                # Shared editorial shell and navigation
│   │   ├── tools/                 # 65 tool workspaces + shared overlays & toolbars
│   │   │   ├── PdfPreviewBar.tsx  # PdfPageNavigator, PdfPageScopeSelector, PdfOutputPreview, PdfPageSummaryDrawer
│   │   │   ├── ToolWorkspaceShell.tsx # MediaDropzone, ImageFileHeader, EstimatePanel, WarningBanner, Error/Result UI
│   │   │   └── ...                # Audio, Video, Image, PDF, OCR, Office, QR, CSV/JSON/Excel tool components
│   │   ├── ui/                    # Radix / shadcn primitives (Button, Tabs, Accordion, HelpTooltip, ActionTooltip)
│   │   ├── FAQSection.tsx
│   │   ├── Footer.tsx
│   │   ├── HeroWaveformDemo.tsx   # Interactive Web Audio demo
│   │   ├── SearchModal.tsx        # Keyboard-accessible command search dialog
│   │   └── navbar.tsx
│   ├── data/
│   │   ├── homeData.json
│   │   └── toolsCatalog.ts        # Authoritative registry of all 65 tools, metadata, SEO & related slugs
│   ├── lib/
│   │   ├── audioUtils.ts          # Waveform peaks, WAV encoder, codec args
│   │   ├── backgroundMatte.ts     # Edge floodfill + foreground matte segmentation helpers
│   │   ├── csvJsonUtils.ts        # Safe CSV <-> JSON parsing, dot flattening, formula injection guard
│   │   ├── excelUtils.ts          # Multi-sheet .xlsx parsing (read-excel-file) + ZIP/CSV/JSON export
│   │   ├── ffmpegClient.ts        # Lazy FFmpeg.wasm loader (CDN + VITE_FFMPEG_BASE_URL) + VFS cleanup
│   │   ├── formCropPresets.ts     # Standard exam/passport photo & signature pixel/KB presets
│   │   ├── imageEnhance.ts        # Surface smoothing & target dimension helpers
│   │   ├── imageUtils.ts          # Canvas helpers, EXIF inspection, download utilities
│   │   ├── ocrUtils.ts            # Magic-byte image/PDF checks, page caps & local Tesseract runner
│   │   ├── pdfBuilder.ts          # Local Canvas -> PDF builder
│   │   ├── pdfJsLoader.ts         # Shared dynamic pdfjs-dist loader + single-page preview renderer
│   │   ├── pdfLibHelpers.ts       # CropBox geometry, page numbering, RGB conversion, text join
│   │   ├── pdfPageRanges.ts       # Page range parser, scope resolver, atomic Undo history helpers
│   │   ├── pdfRedactUtils.ts      # Redaction box math, phrase search boxes & rasterized PDF redaction builder
│   │   ├── pdfToWordUtils.ts      # PDF layout reconstruction, SFNT/pdf-lib font weights, vector underlines & .docx builder
│   │   ├── protectPdfUtils.ts     # Password strength validation & RC4 128-bit PDF encryption helpers
│   │   ├── seo.ts                 # Canonical metadata, OpenGraph & JSON-LD structured data helpers
│   │   ├── targetSizeSearch.ts    # Convergent binary search for target KB compression
│   │   ├── useImageBatch.ts       # Multi-image batch state lifecycle
│   │   ├── useImageWorkspace.ts   # Single-image safe file replacement & stale tracking
│   │   ├── useObjectUrl.ts        # Automatic Blob URL cleanup hook
│   │   ├── useToolJob.ts          # Shared run/cancel/snapshot/verification/stale-result hook
│   │   ├── videoUtils.ts          # Video validation & codec helpers
│   │   ├── wordToPdfUtils.ts      # Validated .docx parsing (mammoth) + WinAnsi normalized PDF export
│   │   └── zipBuilder.ts          # Store-mode ZIP archive generator + filename deduplication
│   ├── page/
│   │   ├── home.tsx               # /
│   │   ├── tools.tsx              # /tools (searchable & filterable directory)
│   │   ├── toolDetail.tsx         # /tools/:slug (lazy-loaded tool workspaces)
│   │   ├── legal.tsx              # /legal (#about, #privacy, #tools-list, #terms, #copyright, #contact)
│   │   └── notFound.tsx           # /404 & catch-all
│   ├── root.tsx
│   ├── routes.ts
│   └── index.css                  # Design tokens & reduced-motion utilities
├── tests/
│   └── core.test.ts               # Automated Node test suite (registry, SEO, PDF/Word/Excel/CSV/Redact/Audio/Image contracts)
├── public/                        # Static assets, manifest, favicon, og-image
├── react-router.config.ts
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## Tool Breakdown (65 Tools)

- **Audio (11):** `mp3-cutter`, `audio-extractor`, `audio-converter`, `audio-merger`, `audio-speed`, `audio-volume`, `audio-fade`, `silence-sections`, `audio-normalizer`, `audio-denoise`, `audio-reverse`
- **Video (11):** `mute-video`, `video-speed`, `video-cutter`, `video-converter`, `video-resizer`, `video-cropper`, `video-compressor`, `video-merger`, `video-to-gif`, `gif-to-mp4`, `video-loop-reverse`
- **PDF (22):** `image-to-pdf`, `compress-pdf`, `pdf-to-image`, `merge-pdf`, `split-pdf`, `reorder-pdf`, `watermark-pdf`, `pdf-page-numbers`, `crop-pdf`, `pdf-to-text`, `ocr`, `pdf-metadata`, `unlock-pdf`, `protect-pdf`, `redact-pdf`, `sign-pdf`, `resize-pdf`, `pdf-grayscale`, `flatten-pdf`, `pdf-extract-images`, `word-to-pdf`, `pdf-to-word`
- **Image (14):** `image-cropper`, `image-compressor`, `image-background`, `image-converter`, `image-combine-split`, `image-upscaler`, `image-enhancer`, `image-resizer`, `image-watermark`, `image-transform`, `image-filters`, `image-frames`, `app-icon-generator`, `video-thumbnail`
- **Utilities (7):** `video-metadata`, `audio-metadata`, `image-metadata`, `qr-code`, `csv-to-json`, `json-to-csv`, `excel-to-csv`

## Setup & Development

### Prerequisites
- Node.js `v22+` (v24 recommended so `node --test --experimental-strip-types` executes TypeScript tests cleanly)
- npm

### Install & Run

```bash
cd Client
npm install
npm run dev
```

Application runs at `http://localhost:5173`.

### Environment Variables

Optional environment variables in `Client/.env`:
```env
VITE_SITE_URL=https://raztool.pages.dev
# Optional: self-hosted base URL containing ffmpeg-core.js & ffmpeg-core.wasm
VITE_FFMPEG_BASE_URL=
```

### FFmpeg.wasm Engine Loading

`src/lib/ffmpegClient.ts` lazy-loads single-thread `@ffmpeg/core@0.12.10` without requiring COOP/COEP headers:
1. Optional `VITE_FFMPEG_BASE_URL` (when set)
2. `https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm`
3. `https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm` fallback

Heavy libraries (`pdfjs-dist`, `tesseract.js`, `mammoth`, `docx`, `read-excel-file`, `@ffmpeg/ffmpeg`) are lazy-imported per tool workspace to keep initial page loads lean and stay within Cloudflare Pages Free file limits.

## Scripts

```bash
npm run dev        # Start React Router + Vite development server
npm run lint       # Run ESLint across Client/
npm run typecheck  # Run react-router typegen && tsc -b
npm test           # Run Node test runner on tests/*.test.ts
npm run build      # Build static prerendered output into build/client/
npm run preview    # Serve build/client/ locally via npx serve
```

## Testing & Verification Contracts

`tests/core.test.ts` checks:
- Tool registry uniqueness, required SEO/FAQ fields, related slugs, and route mapping in `src/page/toolDetail.tsx`
- Pure geometry, compression convergence, ZIP generation, matte segmentation, and page scope bounds
- Phase 1 removal of server-side downloader routes/references from `Client/`
- Phase 2 copy hygiene (no internal engineering jargon) and layout tokens
- Phase 3 utilities: CSV <-> JSON formula protection, OCR file/page validation, RC4 PDF encryption, atomic Undo page reordering, form photo/signature presets, Word <-> PDF conversion helpers, `.xlsx` parsing/ZIP output, and PDF redaction box/search math

## Deployment

- **Cloudflare Pages (`https://raztool.pages.dev`):** Root directory `Client`, build command `npm run build`, output directory `build/client`.
