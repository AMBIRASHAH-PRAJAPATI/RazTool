# RazWebTools — In-Browser Media, Document & Data Studio

A privacy-first web utility suite featuring **66 in-browser tools** for Audio, Video, PDF & Office Documents, Image Studio, and Data Utilities.

**Live Site:** [https://razwebtools.pages.dev](https://razwebtools.pages.dev)

Every tool runs locally in browser memory using the Web Audio API, HTML5 Canvas, WebAssembly, and client-side JavaScript engines. User files are never uploaded to a server.

---

## Overview

- **100% Client-Side Processing:** Files stay on the user's device from import through export.
- **Static Site Generation (SSG):** React Router v7 prerenders **70 routes** (`/`, `/tools`, `/legal`, `/404`, and 66 `/tools/:slug` pages) and emits **69 URLs** in `sitemap.xml` plus `robots.txt` and `404.html` at build time.
- **Lazy-Loaded Tool Engines:** Heavy libraries (`@ffmpeg/ffmpeg`, `pdfjs-dist`, `tesseract.js`, `mammoth`, `docx`, `read-excel-file`, `@mediapipe/tasks-vision`) load only when a tool that needs them is opened, keeping initial page loads fast and well within Cloudflare Pages Free limits.
- **Standalone Frontend Repo:** This repository contains only the web application at the root. The legacy YouTube/Instagram backend (`server/`) has been split out to its own repository: [AMBIRASHAH-PRAJAPATI/IG-YT](https://github.com/AMBIRASHAH-PRAJAPATI/IG-YT).

---

## Tech Stack

- **Framework & Routing:** React `19.1.0`, React Router `^7.18.7` (`ssr: false` static prerendering), TypeScript `~5.8.3`, Vite `7.0.4`
- **Styling & UI:** TailwindCSS `4.1.12`, Radix UI (`Accordion`, `Avatar`, `Separator`, `Slot`, `Tabs`, `Tooltip`), `lucide-react`, `class-variance-authority`, `tw-animate-css`
- **Audio & Video:** `@ffmpeg/ffmpeg` (`^0.12.15`), `@ffmpeg/core` (`^0.12.10` single-thread WASM), `@ffmpeg/util` (`^0.12.2`), Web Audio API, HTML5 Canvas
- **Images & Vision:** HTML5 Canvas, `@mediapipe/tasks-vision` (`^1.5.0`), `qrcode` (`^1.5.4`), `jsqr` (`^1.4.0`)
- **PDF & Office Documents:** `pdfjs-dist` (`^6.5.438`), `pdf-lib` (`^1.17.1`), `@pdfsmaller/pdf-encrypt-lite` (`^1.2.0`), `diff` (`^10.0.1`), `tesseract.js` (`^7.0.0`), `mammoth` (`^1.13.1`), `docx` (`^9.21.0`)
- **Spreadsheets & Data:** `read-excel-file` (`^9.3.32`), `papaparse` (`^5.7.2`)
- **Analytics (Optional):** `posthog-js` (`^1.467.13`) with privacy masking enabled
- **Linting & Tests:** ESLint `^9.30.1` + `typescript-eslint`, Node native test runner (`node --test --experimental-strip-types`)

---

## Project Structure

```text
RazWebTools/
├── public/                        # Static assets, _headers, manifest.webmanifest, favicon, og-image
├── src/
│   ├── components/
│   │   ├── home/                  # HomeHero, HomeToolsOverview, HomeWorkflowAndFaq
│   │   ├── tools/                 # 66 tool workspaces + shared overlays & toolbars
│   │   │   ├── PdfPreviewBar.tsx  # PdfPageNavigator, PdfPageScopeSelector, PdfOutputPreview, PdfPageSummaryDrawer
│   │   │   ├── ToolWorkspaceShell.tsx # MediaDropzone, ImageFileHeader, EstimatePanel, WarningBanner, Error/Result UI
│   │   │   └── ...                # Audio, Video, Image, PDF, OCR, Office, QR, CSV/JSON/Excel tools
│   │   ├── ui/                    # Radix / shadcn primitives (Button, Tabs, Accordion, Tooltips, etc.)
│   │   ├── FAQSection.tsx
│   │   ├── FeatureTile.tsx
│   │   ├── Footer.tsx
│   │   ├── HeroWaveformDemo.tsx   # Interactive Web Audio demo
│   │   ├── SearchModal.tsx        # Keyboard-accessible command search dialog
│   │   └── navbar.tsx
│   ├── data/
│   │   ├── homeData.json
│   │   └── toolsCatalog.ts        # Authoritative registry of all 66 tools, metadata, SEO & related slugs
│   ├── lib/
│   │   ├── audioUtils.ts          # Waveform peaks, WAV encoder, codec args
│   │   ├── backgroundMatte.ts     # Edge floodfill + foreground matte segmentation helpers
│   │   ├── csvJsonUtils.ts        # Safe CSV <-> JSON parsing, dot flattening, formula injection guard
│   │   ├── excelUtils.ts          # Multi-sheet .xlsx parsing (read-excel-file) + ZIP/CSV/JSON export
│   │   ├── ffmpegClient.ts        # Lazy FFmpeg.wasm loader (CDN + VITE_FFMPEG_BASE_URL) + VFS cleanup
│   │   ├── formCropPresets.ts     # Passport/exam photo & signature pixel/KB presets
│   │   ├── imageEnhance.ts        # Surface smoothing & target dimension helpers
│   │   ├── imageUtils.ts          # Canvas helpers, EXIF inspection, download utilities
│   │   ├── ocrUtils.ts            # Magic-byte image/PDF checks, page caps & local Tesseract runner
│   │   ├── pdfBuilder.ts          # Local Canvas -> PDF builder
│   │   ├── pdfCompareUtils.ts     # PDF text diffing & comparison helpers
│   │   ├── pdfJsLoader.ts         # Shared dynamic pdfjs-dist loader + single-page preview renderer
│   │   ├── pdfLibHelpers.ts       # CropBox geometry, page numbering, RGB conversion, text join
│   │   ├── pdfMetadataUtils.ts    # PDF Document Info & XMP metadata reader/editor
│   │   ├── pdfPageRanges.ts       # Page range parser, scope resolver, atomic Undo history helpers
│   │   ├── pdfRedactUtils.ts      # Redaction box math, phrase search & rasterized PDF redaction builder
│   │   ├── pdfToWordUtils.ts      # PDF layout reconstruction, font weights, vector underlines & .docx builder
│   │   ├── posthog.ts             # Optional privacy-masked PostHog init & safe telemetry helpers
│   │   ├── protectPdfUtils.ts     # Password strength validation & RC4 128-bit PDF encryption helpers
│   │   ├── seo.ts                 # Canonical metadata, OpenGraph & JSON-LD structured data helpers
│   │   ├── targetSizeSearch.ts    # Convergent binary search for target KB compression
│   │   ├── useDragReorder.ts      # Shared drag-and-drop reordering hook
│   │   ├── useImageBatch.ts       # Multi-image batch state lifecycle
│   │   ├── useImageWorkspace.ts   # Single-image safe file replacement & stale tracking
│   │   ├── useObjectUrl.ts        # Automatic Blob URL cleanup hook
│   │   ├── useSnapshotHistory.ts  # Undo/reset snapshot history hook
│   │   ├── useToolJob.ts          # Shared run/cancel/snapshot/verification/stale-result hook
│   │   ├── useVideoMetadataGuard.ts # Safe video metadata validation hook
│   │   ├── videoUtils.ts          # Video validation & codec helpers
│   │   ├── watermarkUtils.ts      # Text & logo watermark helpers
│   │   ├── wordToPdfUtils.ts      # Validated .docx parsing (mammoth) + WinAnsi normalized PDF export
│   │   └── zipBuilder.ts          # Store-mode ZIP archive generator + filename deduplication
│   ├── page/
│   │   ├── home.tsx               # /
│   │   ├── tools.tsx              # /tools (searchable & filterable directory)
│   │   ├── toolDetail.tsx         # /tools/:slug (lazy-loaded tool workspaces)
│   │   ├── legal.tsx              # /legal (#about, #privacy, #tools-list, #terms, #copyright, #contact)
│   │   └── notFound.tsx           # /404 & catch-all
│   ├── index.css                  # Design tokens & reduced-motion utilities
│   ├── root.tsx
│   ├── routes.ts
│   └── utils.ts
├── tests/
│   └── core.test.ts               # Automated Node test suite (registry, SEO, PDF/Word/Excel/CSV/Redact/Audio/Image contracts)
├── .env.example
├── eslint.config.js
├── package.json
├── posthog.json
├── react-router.config.ts
├── tsconfig.json
├── vite.config.ts
└── README.md
```

---

## Setup & Development

### Prerequisites

- **Node.js `v22+`** (`v24+` recommended so `node --test --experimental-strip-types` runs TypeScript tests natively)
- **npm**

### Install & Run Locally

```bash
npm install
npm run dev
```

The development server runs at `http://localhost:5173`.

### Environment Variables

Copy `.env.example` to `.env` if you want to override defaults (all variables are optional):

```env
VITE_SITE_URL=https://razwebtools.pages.dev
# Optional: self-hosted base URL containing ffmpeg-core.js & ffmpeg-core.wasm
VITE_FFMPEG_BASE_URL=
# Optional: PostHog public project token and ingestion host
VITE_PUBLIC_POSTHOG_PROJECT_TOKEN=
VITE_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
```

> **Note:** In `react-router.config.ts` and `src/lib/seo.ts`, `localhost` / `127.0.0.1` origins are automatically ignored during production builds so generated `sitemap.xml`, `robots.txt`, and canonical URLs always fall back to `https://razwebtools.pages.dev`.

### Scripts

```bash
npm run dev        # Start React Router + Vite development server
npm run lint       # Run ESLint across the repository
npm run typecheck  # Run react-router typegen && tsc -b
npm test           # Run Node test suite on tests/*.test.ts
npm run build      # Build static prerendered output into build/client/
npm run preview    # Serve build/client/ locally via npx serve
```

---

## How It Works

### FFmpeg.wasm Engine Loading
`src/lib/ffmpegClient.ts` lazy-loads single-thread `@ffmpeg/core@0.12.10` (no COOP/COEP headers required) in this order:
1. `VITE_FFMPEG_BASE_URL` (if configured)
2. `https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm`
3. `https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm` fallback

Temporary files inside the FFmpeg virtual filesystem are cleaned up after each job completes, fails, or is canceled.

### Static Prerendering & SEO
At build end, `react-router.config.ts`:
- Copies `build/client/404/index.html` to `build/client/404.html` for Cloudflare Pages fallback handling.
- Generates `build/client/sitemap.xml` with trailing-slash canonical URLs and priorities.
- Generates `build/client/robots.txt` pointing to `${siteUrl}/sitemap.xml`.

### Automated Verification Contracts (`tests/core.test.ts`)
- Tool registry uniqueness, required SEO/FAQ metadata, related slugs, and route wiring in `src/page/toolDetail.tsx`.
- Pure geometry, target-size compression convergence, ZIP generation, matte segmentation, and page scope bounds.
- Removal of legacy server-side downloader/extension references from client source.
- Copy hygiene and UI layout token checks.
- PDF, Word, Excel, CSV/JSON, OCR, encryption, redaction, audio, video, and image utility contracts.

---

## Tool Catalog (66 Local Browser Tools)

### Audio Tools (11)
- **MP3 Cutter / Trimmer** (`/tools/mp3-cutter`) — Interactive waveform trim handles, preview playback, fades, and MP3/WAV export.
- **Audio Extractor from Video** (`/tools/audio-extractor`) — Extracts audio from local MP4, WebM, MOV, or MKV videos into MP3, WAV, M4A, OGG, or FLAC.
- **Audio Converter** (`/tools/audio-converter`) — Converts between MP3, WAV, M4A (AAC), OGG (Vorbis VBR), and FLAC.
- **Audio Merger** (`/tools/audio-merger`) — Multi-track concatenation with normalized stereo output.
- **Audio Speed Changer** (`/tools/audio-speed`) — `0.50x`–`2.00x` pitch-preserved tempo adjustment.
- **Audio Volume Changer** (`/tools/audio-volume`) — `-15 dB` to `+15 dB` gain adjustment with clipping warning.
- **Audio Fade In / Fade Out** (`/tools/audio-fade`) — Quarter-sine, linear, and exponential fade curves.
- **Silence Sections** (`/tools/silence-sections`) — Mute or remove selected ranges on the waveform with safety duration guards.
- **Audio Normalizer (LUFS)** (`/tools/audio-normalizer`) — Two-pass EBU R128 loudness normalization (`-14 LUFS`, `-16 LUFS`, `-23 LUFS`).
- **Voice & Audio Noise Reducer** (`/tools/audio-denoise`) — FFT noise reduction with high-pass and preset modes.
- **Reverse Audio** (`/tools/audio-reverse`) — Reverses tracks with optional edge fade smoothing.

### Video Tools (11)
- **Mute Video** (`/tools/mute-video`) — Stream-copies video (`-an`) without re-encoding.
- **Video Speed Changer** (`/tools/video-speed`) — `0.25x`–`4.0x` playback speed scaling with optional audio tempo sync.
- **Video Cutter / Trimmer** (`/tools/video-cutter`) — Filmstrip trim scrubber with fast copy or frame-accurate encode.
- **Video Format Converter** (`/tools/video-converter`) — Converts between MP4, WebM, and MOV with quality presets.
- **Video Resizer** (`/tools/video-resizer`) — Presets (`1080p`, `720p`, `480p`, `9:16`, `1:1`) and custom dimensions with Fit, Fill, and Stretch modes.
- **Video Cropper** (`/tools/video-cropper`) — Interactive frame crop overlay with aspect presets.
- **Video Compressor** (`/tools/video-compressor`) — CRF compression presets and optional downscaling.
- **Video Merger** (`/tools/video-merger`) — Joins multiple clips with resolution normalization.
- **Video to GIF** (`/tools/video-to-gif`) — Palette-optimized animated GIF export with FPS and width controls.
- **GIF to MP4** (`/tools/gif-to-mp4`) — Converts animated GIFs into compact faststart H.264 MP4 videos.
- **Loop, Boomerang & Reverse Video** (`/tools/video-loop-reverse`) — Creates multi-loop, reversed, or boomerang MP4/WebM/GIF clips.

### PDF & Office Document Tools (23)
- **Image to PDF** (`/tools/image-to-pdf`) — Combines JPG, PNG, and WebP images with ordering, sizing, and Target KB compression.
- **Compress PDF** (`/tools/compress-pdf`) — Size-targeted PDF compression directly in browser memory.
- **PDF to Image** (`/tools/pdf-to-image`) — Renders PDF pages to PNG, JPG, or WebP plus batch ZIP download.
- **Merge PDF** (`/tools/merge-pdf`) — Combines multiple PDF documents in custom order.
- **Split & Rotate PDF** (`/tools/split-pdf`) — Splits by range, selected pages, or individual single-page ZIP exports.
- **Delete, Swap & Reorder PDF Pages** (`/tools/reorder-pdf`) — Visual drag-and-drop page organizer with multi-step Undo (rotate, swap, duplicate, delete ranges).
- **Watermark PDF** (`/tools/watermark-pdf`) — Adds text or logo watermarks with live preview, page scope selector, and rotation.
- **Add Page Numbers to PDF** (`/tools/pdf-page-numbers`) — Positions formatted numbers across chosen page ranges.
- **Crop PDF Pages** (`/tools/crop-pdf`) — Interactive crop guides, presets, and page scope selection.
- **PDF Text Extractor** (`/tools/pdf-to-text`) — Extracts selectable text per page with search filter, Markdown/TXT export, and Copy.
- **OCR — Image & Scanned PDF to Text** (`/tools/ocr`) — Client-side text recognition (`Tesseract.js`) for PNG, JPG, WebP, BMP images and scanned PDFs (up to 25 pages) with multi-language packs and TXT/Copy export.
- **PDF Metadata Viewer & Editor** (`/tools/pdf-metadata`) — Reads, edits, or strips Document Info and XMP properties losslessly.
- **Unlock PDF** (`/tools/unlock-pdf`) — Decrypts password-protected PDFs with your open password locally.
- **Protect PDF with Password** (`/tools/protect-pdf`) — Encrypts PDFs locally (`128-bit RC4`) with open password, optional owner password, and print/copy/edit permission flags.
- **Redact PDF** (`/tools/redact-pdf`) — Click-and-drag redaction boxes or Find & Mark text matches, Black/White fill colors, page summary drawer, optional metadata strip, and permanent page rasterization.
- **Compare PDF** (`/tools/compare-pdf`) — Side-by-side and inline local text diff comparison between two PDF documents using `PDF.js` and `diff`.
- **Sign PDF** (`/tools/sign-pdf`) — Draw, type, or upload signatures with drag/resize/rotate, multi-signature placement, Undo, and page summary drawer.
- **Resize PDF Pages (A4 / Letter)** (`/tools/resize-pdf`) — Scales pages cleanly to A4, Letter, Legal, or A5 across Fit/Fill modes and page scopes.
- **Grayscale & B&W PDF** (`/tools/pdf-grayscale`) — Converts pages into print-ready grayscale or thresholded B&W images.
- **Flatten PDF Forms & Layers** (`/tools/flatten-pdf`) — Locks interactive form fields losslessly or flattens annotations visually.
- **Extract Images from PDF** (`/tools/pdf-extract-images`) — Extracts embedded raster photos/graphics into PNG/JPG + ZIP.
- **Word to PDF Converter** (`/tools/word-to-pdf`) — Converts `.docx` files via `mammoth` with paper, margin, and font controls and live PDF preview.
- **PDF to Word Converter** (`/tools/pdf-to-word`) — Reconstructs headings, tables, lists, font styles/weights, and vector underlines from PDF text layers into `.docx` with side-by-side comparison.

### Image Studio Tools (14)
- **Crop Image & Form Photo Presets** (`/tools/image-cropper`) — Freeform/aspect cropper plus Passport, PAN, UPSC, SSC, and JEE/NEET exact pixel & Target KB presets.
- **Compress Image** (`/tools/image-compressor`) — Single and batch compression with Target KB convergence.
- **Background Remover & Changer** (`/tools/image-background`) — On-device matte segmentation (`MediaPipe` + floodfill) with custom backdrop colors or transparent PNG.
- **Image Format Converter** (`/tools/image-converter`) — Batch conversion across PNG, JPG, WebP, and AVIF.
- **Combine & Split Images** (`/tools/image-combine-split`) — Side-by-side collage joining or grid splitting into ZIP.
- **Image Upscaler** (`/tools/image-upscaler`) — Bicubic Canvas upscaling (`1.5x`, `2x`, `3x`) with edge clarity controls.
- **Image Enhancer** (`/tools/image-enhancer`) — Surface smoothing, exposure, contrast, and saturation controls with split compare.
- **Resize Image** (`/tools/image-resizer`) — Single & batch pixel resizing with Fit/Fill/Exact modes.
- **Watermark Image** (`/tools/image-watermark`) — Live draggable text and logo watermark overlay.
- **Rotate, Flip, Round & Border** (`/tools/image-transform`) — Lossless rotation, mirroring, rounded corners, and frames.
- **Image Filters & Effects** (`/tools/image-filters`) — Brightness, contrast, blur, pixelate, grayscale, and sepia with real-time Canvas preview.
- **Image Frames** (`/tools/image-frames`) — Solid/Matte borders and aspect framing.
- **App Icon & Favicon Pack Generator** (`/tools/app-icon-generator`) — Generates `16`–`512px` icons, maskable icons, and `site.webmanifest` in one ZIP.
- **Video Thumbnail / Frame Extractor** (`/tools/video-thumbnail`) — Scrub local video frames and export stills.

### Utility & Data Tools (7)
- **Video Metadata Viewer** (`/tools/video-metadata`) — Inspects streams, codecs, bitrates, and resolution locally.
- **Audio Metadata Viewer / Editor** (`/tools/audio-metadata`) — Edits ID3/container tags without re-encoding.
- **Image Metadata Viewer & Stripper** (`/tools/image-metadata`) — Inspects and strips EXIF/camera/GPS tags.
- **QR Code Studio & Scanner** (`/tools/qr-code`) — Generates customizable PNG/SVG QR codes (URL, text, Wi-Fi, email, tel) and decodes screenshots or webcam frames locally.
- **CSV to JSON Converter** (`/tools/csv-to-json`) — Delimiter auto-detection, header mapping, auto types, and table/JSON preview.
- **JSON to CSV Converter** (`/tools/json-to-csv`) — Dot-notation object flattening and spreadsheet formula injection guard.
- **Excel to CSV / JSON Converter** (`/tools/excel-to-csv`) — Multi-sheet `.xlsx` parsing via `read-excel-file`, live Table/Text preview, header deduplication, CSV formula guard, and all-sheets ZIP export.

---

## Deployment (Cloudflare Pages)

Production is hosted on Cloudflare Pages at [https://razwebtools.pages.dev](https://razwebtools.pages.dev):

| Setting | Value |
| --- | --- |
| **Root directory** | `/` (empty) |
| **Build command** | `npm run build` |
| **Build output directory** | `build/client` |
| **Production source maps** | Disabled (`vite.config.ts`) |

`public/_headers` configures security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`), immutable caching for `/assets/*`, and `noindex, nofollow` on `/assets/*` and `/404*`.

---

## Security & Privacy Notes

- **Zero User File Uploads:** All 66 tools process files strictly in browser memory.
- **Privacy-First Analytics:** When PostHog is enabled via `VITE_PUBLIC_POSTHOG_PROJECT_TOKEN`, `src/lib/posthog.ts` sets `mask_all_text: true`, `maskAllInputs: true`, `respect_dnt: true`, disables canvas capture (`recordCanvas: false`), blocks `input[type="file"]`, `blob:`, `data:`, `video`, `audio`, and `canvas` elements from session replays, keeps console capture off, and redacts quoted substrings (such as filenames) from error telemetry.
- **Permanent PDF Redaction:** **Redact PDF** rasterizes redacted pages onto flattened bitmaps rather than overlaying reversible shapes so redacted text cannot be selected or uncovered.
- **Spreadsheet Safety:** CSV exporters include configurable formula-injection guards (`=`, `+`, `-`, `@`, tab, CR prefixes).
- **No Secrets in Client Code:** Never place private keys or server secrets in source files or `VITE_*` variables.
