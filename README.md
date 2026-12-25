# RazTool — In-Browser Media, Document & Data Studio

A privacy-first local web utility suite combining **65 in-browser tools** for Audio, Video, Image, PDF, OCR, Office documents, and Spreadsheets (`https://raztool.pages.dev`). All tools under `Client/` process user files directly in browser memory via Web Audio API, HTML5 Canvas, WebAssembly, and local JS engines without uploading user files to a server.

## Overview

- **`Client/`**: React 19 + React Router v7 (SSG prerendering across 69 paths: `/`, `/tools`, `/legal`, `/404`, and 65 `/tools/:slug` routes) + TypeScript + TailwindCSS v4 + Radix UI web application (`https://raztool.pages.dev`).
- **`server/`**: Legacy Node.js/Express API kept unchanged in the repository (no longer wired to `Client/`, which runs 100% locally in the browser).
- **`extension/`**: Legacy browser extension folder (removed from `Client/` routes and navigation).

## Repository Structure

```text
RazTool/
├── Client/          # Active web application (React 19, React Router v7, Vite 7, 65 local tools)
├── server/          # Legacy backend API (kept untouched)
├── extension/       # Legacy browser extension workspace
└── README.md        # This file
```

## Technologies Used in `Client/`

- **Framework & Routing**: React `19.1.0`, React Router `^7.18.7` (`ssr: false` static prerendering), TypeScript `~5.8.3`, Vite `7.0.4`
- **Styling & UI**: TailwindCSS `4.1.12`, Radix UI (`Accordion`, `Avatar`, `Separator`, `Slot`, `Tabs`, `Tooltip`), `lucide-react`, `class-variance-authority`, `Space Grotesk` + `Inter` + `JetBrains Mono`
- **Audio & Video**: `@ffmpeg/ffmpeg` (`^0.12.15`), `@ffmpeg/core` (`^0.12.10` single-thread via CDN or `VITE_FFMPEG_BASE_URL`), Web Audio API, HTML5 Canvas
- **Images & Vision**: HTML5 Canvas, `@mediapipe/tasks-vision` (`^1.5.0`), `qrcode` (`^1.5.4`), `jsqr` (`^1.4.0`)
- **PDF & Office Documents**: `pdfjs-dist` (`^6.5.438`), `pdf-lib` (`^1.17.1`), `@pdfsmaller/pdf-encrypt-lite` (`^1.2.0`), `tesseract.js` (`^7.0.0`), `mammoth` (`^1.13.1`), `docx` (`^9.21.0`)
- **Spreadsheets & Data**: `read-excel-file` (`^9.3.32`), `papaparse` (`^5.7.2`)

## Quick Start (`Client/`)

### Prerequisites
- Node.js `v22+` (v24 recommended for native TypeScript stripping in `npm test`)
- npm

### Run Locally

```bash
cd Client
npm install
npm run dev
```

The app runs at `http://localhost:5173`.

### Verify & Build

```bash
cd Client
npm run lint
npm run typecheck
npm test
npm run build
npm run preview
```

`npm run build` outputs static prerendered HTML and assets to `Client/build/client/`.

## Tool Catalogue (65 Local Browser Tools)

### Audio Tools (11)
- **MP3 Cutter / Trimmer** (`/tools/mp3-cutter`): Interactive waveform trim handles, preview playback, fades, and MP3/WAV export.
- **Audio Extractor from Video** (`/tools/audio-extractor`): Extracts audio from local MP4, WebM, MOV, or MKV videos into MP3, WAV, M4A, OGG, or FLAC.
- **Audio Converter** (`/tools/audio-converter`): Converts between MP3, WAV, M4A (AAC), OGG (Vorbis VBR), and FLAC.
- **Audio Merger** (`/tools/audio-merger`): Multi-track concatenation with normalized stereo output.
- **Audio Speed Changer** (`/tools/audio-speed`): `0.50x`–`2.00x` pitch-preserved tempo adjustment.
- **Audio Volume Changer** (`/tools/audio-volume`): `-15 dB` to `+15 dB` gain adjustment with clipping warning.
- **Audio Fade In / Out** (`/tools/audio-fade`): Quarter-sine, linear, and exponential fade curves.
- **Silence Sections** (`/tools/silence-sections`): Mute or remove selected ranges on the waveform with safety duration guards.
- **Audio Loudness Normalizer** (`/tools/audio-normalizer`): Two-pass EBU R128 loudness normalization (`-14 LUFS`, `-16 LUFS`, `-23 LUFS`).
- **Audio Noise Reducer** (`/tools/audio-denoise`): FFT noise reduction with high-pass and preset modes.
- **Audio Reverse** (`/tools/audio-reverse`): Reverses tracks with optional edge fade smoothing.

### Video Tools (11)
- **Mute Video** (`/tools/mute-video`): Stream-copies video (`-an`) without re-encoding.
- **Video Speed Changer** (`/tools/video-speed`): `0.25x`–`4.0x` playback speed scaling with optional audio tempo sync.
- **Video Cutter / Trimmer** (`/tools/video-cutter`): Filmstrip trim scrubber with fast copy or frame-accurate encode.
- **Video Format Converter** (`/tools/video-converter`): Converts between MP4, WebM, and MOV with quality presets.
- **Video Resizer** (`/tools/video-resizer`): Presets (`1080p`, `720p`, `480p`, `9:16`, `1:1`) and custom dimensions with Fit, Fill, and Stretch modes.
- **Video Cropper** (`/tools/video-cropper`): Interactive frame crop overlay with aspect presets.
- **Video Compressor** (`/tools/video-compressor`): CRF compression presets and optional downscaling.
- **Video Merger** (`/tools/video-merger`): Joins multiple clips with resolution normalization.
- **Video to GIF** (`/tools/video-to-gif`): Palette-optimized animated GIF export with FPS and width controls.
- **GIF to MP4** (`/tools/gif-to-mp4`): Converts animated GIFs into compact faststart H.264 MP4 videos.
- **Loop & Reverse Video** (`/tools/video-loop-reverse`): Creates multi-loop, reversed, or boomerang MP4/WebM/GIF clips.

### PDF & Office Document Tools (22)
- **Image to PDF** (`/tools/image-to-pdf`): Combines JPG, PNG, and WebP images with ordering, sizing, and Target KB compression.
- **Compress PDF** (`/tools/compress-pdf`): Size-targeted PDF compression directly in browser memory.
- **PDF to Image** (`/tools/pdf-to-image`): Renders PDF pages to PNG, JPG, or WebP plus batch ZIP download.
- **Merge PDF** (`/tools/merge-pdf`): Combines multiple PDF documents in custom order.
- **Split PDF** (`/tools/split-pdf`): Splits by range, selected pages, or individual single-page ZIP exports.
- **Delete, Swap & Reorder PDF Pages** (`/tools/reorder-pdf`): Visual drag-and-drop page organizer with multi-step Undo (`rotate`, `swap`, `duplicate`, `delete ranges`).
- **Watermark PDF** (`/tools/watermark-pdf`): Adds text or logo watermarks with live preview, page scope selector, and rotation.
- **Add Page Numbers to PDF** (`/tools/pdf-page-numbers`): Positions formatted numbers across chosen page ranges.
- **Crop PDF Pages** (`/tools/crop-pdf`): Interactive crop guides, presets, and page scope selection.
- **PDF Text Extractor** (`/tools/pdf-to-text`): Extracts selectable text per page with search filter, Markdown/TXT export, and Copy.
- **OCR: Image & Scanned PDF to Text** (`/tools/ocr`): Client-side text recognition (`Tesseract.js`) for PNG, JPG, WebP, BMP images and scanned PDFs (up to 25 pages) with multi-language packs and TXT/Copy export.
- **PDF Metadata Viewer / Editor** (`/tools/pdf-metadata`): Reads, edits, or strips Document Info and XMP properties losslessly.
- **Unlock PDF** (`/tools/unlock-pdf`): Decrypts password-protected PDFs with your open password locally.
- **Protect PDF with Password** (`/tools/protect-pdf`): Encrypts PDFs locally (`128-bit RC4`) with open password, optional owner password, and print/copy/edit permission flags.
- **Redact PDF** (`/tools/redact-pdf`): Click-and-drag redaction boxes or Find & Mark text matches, independent Black/White box fill colors, icon-only toolbar actions with `ActionTooltip`, top-right corner delete cross, page summary slide-over drawer, optional metadata strip, and permanent page rasterization so redacted text cannot be recovered.
- **Sign PDF** (`/tools/sign-pdf`): Draw, type, or upload signatures; Page 1 starts ready with one box and Page 2+ places multiple signatures wherever clicked, with drag/resize/rotate, corner delete cross, Undo, and slide-over page summary drawer.
- **Resize PDF Pages** (`/tools/resize-pdf`): Scales pages cleanly to A4, Letter, Legal, or A5 across Fit/Fill modes and page scopes.
- **Grayscale PDF** (`/tools/pdf-grayscale`): Converts pages into print-ready grayscale or thresholded B&W images.
- **Flatten PDF** (`/tools/flatten-pdf`): Locks interactive form fields losslessly or flattens annotations visually.
- **Extract Images from PDF** (`/tools/pdf-extract-images`): Extracts embedded raster photos/graphics into PNG/JPG + ZIP.
- **Word to PDF** (`/tools/word-to-pdf`): Converts `.docx` files via `Mammoth` with paper/margin/font controls and live PDF preview.
- **PDF to Word** (`/tools/pdf-to-word`): Reconstructs headings, split rows, tables, lists, font weights/styles, and vector underlines from PDF text layers into `.docx` with side-by-side Word Page vs. Original PDF comparison.

### Image Studio Tools (14)
- **Image Cropper** (`/tools/image-cropper`): Interactive aspect/freeform cropper plus government/exam **Form Photo & Signature Presets** (Passport, PAN, UPSC, SSC, JEE/NEET) with exact pixel & Target KB compression.
- **Image Compressor** (`/tools/image-compressor`): Single and batch compression with Target KB convergence.
- **Background Remover & Changer** (`/tools/image-background`): On-device matte segmentation (`MediaPipe` + floodfill) with custom backdrop colors or transparent PNG.
- **Image Format Converter** (`/tools/image-converter`): Batch conversion across PNG, JPG, WebP, and AVIF.
- **Image Combine & Split** (`/tools/image-combine-split`): Side-by-side collage joining or grid splitting into ZIP.
- **Image Upscaler** (`/tools/image-upscaler`): Bicubic Canvas upscaling (`1.5x`, `2x`, `3x`) with edge clarity controls.
- **Image Enhancer** (`/tools/image-enhancer`): Surface smoothing, exposure, contrast, and saturation controls with split compare.
- **Image Resizer** (`/tools/image-resizer`): Single & batch pixel resizing with Fit/Fill/Exact modes.
- **Image Watermark** (`/tools/image-watermark`): Live draggable text and logo watermark overlay.
- **Image Rotate, Flip & Round** (`/tools/image-transform`): Lossless rotation, mirroring, rounded corners, and frames.
- **Image Filters** (`/tools/image-filters`): Brightness, contrast, blur, pixelate, grayscale, sepia with real-time Canvas preview.
- **Frames & Borders** (`/tools/image-frames`): Solid/Matte borders and aspect framing.
- **App Icon & Favicon Generator** (`/tools/app-icon-generator`): Generates `16`–`512px` icons, maskable icons, and `site.webmanifest` in one ZIP.
- **Video Thumbnail Extractor** (`/tools/video-thumbnail`): Scrub local video frames and export stills.

### Utility & Data Tools (7)
- **Video Metadata Viewer** (`/tools/video-metadata`): Inspects streams, codecs, bitrates, and resolution locally.
- **Audio Metadata Editor** (`/tools/audio-metadata`): Edits ID3/container tags without re-encoding.
- **Image Metadata Viewer & Stripper** (`/tools/image-metadata`): Inspects and strips EXIF/camera/GPS tags.
- **QR Code Generator & Scanner** (`/tools/qr-code`): Creates customizable PNG/SVG QR codes (URL, text, Wi-Fi, email, tel) and decodes screenshots/webcam frames locally.
- **CSV to JSON Converter** (`/tools/csv-to-json`): Delimiter auto-detection, header mapping, auto types, and table/JSON preview.
- **JSON to CSV Converter** (`/tools/json-to-csv`): Dot-notation object flattening and spreadsheet formula injection guard.
- **Excel to CSV / JSON Converter** (`/tools/excel-to-csv`): Multi-sheet `.xlsx` parsing via `read-excel-file`, live Table/Text preview, header deduplication, CSV formula guard, and all-sheets ZIP export.

### Upcoming Enhancements
- **Compare PDF** (`/tools/compare-pdf`, Phase 3 final tool): Local side-by-side and inline text diff comparison between two PDF documents (`diff` / `jsdiff` + `PDF.js`).
- **Word <-> PDF Bonus Document Formatting**: Extracting text colors, table cell background fills, custom/vertical box borders, drawn arrow paths, embedded PDF raster images into `.docx`, native Word numbered lists, expanded link/rect underlines, and `.docx` colors/highlights/Unicode arrows in Word to PDF.
- **Interactive Tool Richness Batches (1 to 4)**: Multi-item drag-and-drop & Undo across list/merger tools, icon-only toolbar toolbars with `ActionTooltip` and centered corner `X` crosses across remaining components, visual Crop/Watermark/Background upgrades, and A/B audio/video result playback.

## Individual Component Documentation

- **[Client Documentation](./Client/README.md)**: Web app setup, registry architecture, test suite, FFmpeg/PDF engines, and Cloudflare Pages deployment.

## Security & Privacy Notes

- All 65 tools under `Client/` process user files strictly in browser memory with zero user file uploads.
- Spreadsheet CSV exporters include configurable formula-injection guards (`=`, `+`, `-`, `@`, tab, CR prefixes).
- **Redact PDF** rasterizes redacted pages onto flattened bitmaps rather than overlaying reversible shapes so stripped text cannot be selected or uncovered.
- Keep secrets out of `Client/` source files and `VITE_*` variables.
