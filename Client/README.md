# RazTool Client - Web Application

A React 19 + TypeScript + Vite web application featuring an **Editorial Utility + Swiss Grid** UI, live **FFmpeg.wasm + Web Audio** in-browser media tools, and YouTube/Instagram link utilities.

## 🚀 Overview

RazTool Client is built with React 19, React Router v7 (SSG prerendering, 37 routes), TypeScript, TailwindCSS v4, and Radix UI. It combines:
- **Client-side Audio, Video, Image & PDF Studio (`/tools`, `/tools/:slug`)** where files stay on the user's device and are processed locally via Web Audio API, HTML5 Canvas, and single-thread `FFmpeg.wasm`.
- **Platform URL Utilities (`/youtube`, `/instagram`)** backed by the RazTool Express API.

## 🔧 Technologies Used

- **Framework**: React 19.1.0
- **Language**: TypeScript (~5.8.3)
- **Build Tool**: Vite 7.0.4 (`optimizeDeps.exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util']`)
- **In-Browser Media**: `@ffmpeg/ffmpeg`, `@ffmpeg/core` (single-thread), `@ffmpeg/util`, Web Audio API, HTML5 Video, Canvas
- **Styling**: TailwindCSS 4.1.12, `tw-animate-css`, CSS design tokens (`#F7F6F2` warm off-white, `#141413` ink, `#84CC16` lime accent, dark mode toggle)
- **Typography**: `Space Grotesk`, `Inter`, `JetBrains Mono`
- **UI Components**: Radix UI (Accordion, Avatar, Separator, Slot, Tabs), Lucide React, Class Variance Authority
- **Routing**: React Router v7 (`^7.18.7`, framework mode prerendering)

## 📁 Project Structure

```text
Client/
├── src/
│   ├── components/
│   │   ├── home/                  # HomeHero, HomeToolsOverview, HomeWorkflowAndFaq
│   │   ├── layout/
│   │   │   └── downloaderLayout.tsx
│   │   ├── tools/                 # 40 browser media tool workspaces + shared shell
│   │   │   ├── AudioConverterTool.tsx
│   │   │   ├── AudioCutterTool.tsx
│   │   │   ├── AudioExtractorTool.tsx
│   │   │   ├── AudioFadeTool.tsx
│   │   │   ├── AudioMergerTool.tsx
│   │   │   ├── AudioMetadataTool.tsx
│   │   │   ├── AudioSpeedTool.tsx
│   │   │   ├── AudioVolumeTool.tsx
│   │   │   ├── GifToMp4Tool.tsx
│   │   │   ├── ImageCombineSplitTool.tsx
│   │   │   ├── ImageCompressorTool.tsx
│   │   │   ├── ImageConverterTool.tsx
│   │   │   ├── ImageCropperTool.tsx
│   │   │   ├── ImageFiltersTool.tsx
│   │   │   ├── ImageMetadataTool.tsx
│   │   │   ├── ImageResizerTool.tsx
│   │   │   ├── ImageToPdfTool.tsx
│   │   │   ├── ImageTransformTool.tsx
│   │   │   ├── ImageWatermarkTool.tsx
│   │   │   ├── MuteVideoTool.tsx
│   │   │   ├── SilenceSectionsTool.tsx
│   │   │   ├── SingleAudioFilterWorkspace.tsx
│   │   │   ├── SingleVideoWorkspace.tsx
│   │   │   ├── ToolWorkspaceShell.tsx
│   │   │   ├── VideoCompressorTool.tsx
│   │   │   ├── VideoConverterTool.tsx
│   │   │   ├── VideoCropperTool.tsx
│   │   │   ├── VideoCutterTool.tsx
│   │   │   ├── VideoMergerTool.tsx
│   │   │   ├── VideoMetadataTool.tsx
│   │   │   ├── VideoResizerTool.tsx
│   │   │   ├── VideoThumbnailTool.tsx
│   │   │   └── VideoToGifTool.tsx
│   │   ├── ui/                    # Radix / shadcn primitives
│   │   ├── FAQSection.tsx
│   │   ├── FeatureTile.tsx
│   │   ├── FeaturesSection.tsx
│   │   ├── Footer.tsx
│   │   ├── FormatTable.tsx        # Stacked mobile cards + desktop table
│   │   ├── HeroWaveformDemo.tsx   # Interactive Web Audio hero workspace
│   │   ├── InstaVideoDownload.tsx
│   │   ├── InstaVideoResult.tsx
│   │   ├── SearchModal.tsx        # Keyboard-accessible combobox/listbox search dialog
│   │   ├── YoutTubeVideoResult.tsx
│   │   ├── navbar.tsx
│   │   └── youtubevideodownloader.tsx
│   ├── data/
│   │   ├── homeData.json
│   │   └── toolsCatalog.ts        # Single registry for local tools & platform metadata
│   ├── lib/
│   │   ├── audioUtils.ts          # Waveform peaks, WAV encoder, M4A/Vorbis codec args
│   │   ├── ffmpegClient.ts        # Shared FFmpeg.wasm loader (CDN + fallback) + VFS cleanup
│   │   ├── imageUtils.ts          # Canvas helpers, EXIF parser, download helper
│   │   ├── pdfBuilder.ts          # Local Canvas -> PDF builder
│   │   ├── seo.ts                 # Route meta & canonical generator
│   │   ├── useImageWorkspace.ts   # Single-image safe replace, snapshot & stale lifecycle
│   │   ├── useObjectUrl.ts        # Automatic Blob URL revocation hook
│   │   ├── useToolJob.ts          # Shared run/cancel/snapshot/validation/stale hook
│   │   ├── utils.ts
│   │   └── videoUtils.ts          # Video validation & codec helpers
│   ├── page/
│   │   ├── extension.tsx          # /extension
│   │   ├── home.tsx               # /
│   │   ├── instagram.tsx          # /instagram
│   │   ├── legal.tsx              # /legal (#about, #privacy, #tools-list, #terms, #copyright, #contact)
│   │   ├── notFound.tsx           # /404
│   │   ├── toolDetail.tsx         # /tools/:slug
│   │   ├── tools.tsx              # /tools directory
│   │   └── youtube.tsx            # /youtube
│   ├── root.tsx                   # Document layout & theme
│   ├── routes.ts                  # Route definitions
│   ├── api.ts                     # Backend REST helpers (uses VITE_API_URL)
│   ├── index.css                  # Design tokens & reduced-motion rules
│   └── utils.ts
├── react-router.config.ts
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## 🛠️ Installation & Setup

### Prerequisites
- Node.js (v22 or higher recommended)
- npm, pnpm, or yarn
- Running RazTool server on port `4000` (required only for `/youtube` and `/instagram`)

### Install Dependencies

```bash
cd Client
npm install
```

### Environment Variables

Create `Client/.env`:
```env
VITE_API_URL=http://localhost:4000/api
VITE_SITE_URL=https://raztool.pages.dev
# Optional: self-hosted base URL containing ffmpeg-core.js & ffmpeg-core.wasm
VITE_FFMPEG_BASE_URL=
```

> **Note:** `src/api.ts` reads `import.meta.env.VITE_API_URL` (including `/api`), e.g. `http://localhost:4000/api` in development or `https://raztool.duckdns.org/api` in production.

### FFmpeg.wasm Core Loading

`src/lib/ffmpegClient.ts` loads the single-thread `@ffmpeg/core@0.12.10` engine without COOP/COEP headers, trying:
1. Optional `VITE_FFMPEG_BASE_URL` (if configured)
2. `https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm`
3. `https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm` fallback

This stays within Cloudflare Pages Free's 25 MiB per-file limit while keeping user media 100% local in browser memory.

### Start Development Server

```bash
npm run dev
```
Application runs at `http://localhost:5173`.

### Build for Production
```bash
npm run build
```

### Preview Production Build
```bash
npm run preview
```

## 🎯 Routes & Features

| Route | Description |
| :--- | :--- |
| `/` | Homepage with interactive Web Audio hero, Popular Tools, Category rows, Workflow & Honest Privacy split, Extension card, FAQ, and Footer |
| `/tools` | Searchable directory with category & format filters, `localStorage` favorites, status badges, and phased roadmap |
| `/tools/:slug` | Shared tool workspace template with breadcrumb, drag-and-drop dropzone, real progress/cancel, result preview, how-to, limitations, and FAQ |
| `/youtube` | YouTube Suite with 6 mode cards (`YouTube to MP3`, `YouTube Video & Audio`, `YouTube to MP4`, `Shorts Download`, `YouTube Video Downloader`, `Video Only`) |
| `/instagram` | Instagram Reels & Post utility with native-aspect inline video preview (`?inline=1`) and compliance notice |
| `/extension` | Companion Manifest V3 extension overview and developer install instructions |
| `/legal` | About, Privacy Policy & Retention, Terms of Use, Copyright/Reporting, Contact |

### Live In-Browser Media Tools (Phases 1–6A)
- **Phase 1:** `mp3-cutter` (MP3/WAV + fades), `audio-extractor` (MP3/WAV/M4A from local video), `mute-video` (`-c:v copy -an` stream copy)
- **Phase 2:** `audio-converter` (MP3/WAV/M4A/OGG VBR/FLAC), `audio-merger` (multi-track normalization & concat), `audio-speed` (`atempo` 0.5x–2.0x), `audio-volume` (-15 dB to +15 dB), `audio-fade`, `silence-sections` (mute or remove ranges with `0.25s` guard)
- **Phase 3:** `video-cutter` (timeline trim + playhead snap), `video-converter` (MP4/WebM/MOV), `video-resizer` (presets + aspect lock), `video-cropper` (live overlay + presets)
- **Phase 4:** `video-compressor` (CRF & 720p presets), `video-merger` (multi-clip pad & concat), `video-to-gif` (palettegen/paletteuse), `gif-to-mp4` (H.264 faststart)
- **Phase 5:** `video-thumbnail` (PNG/JPG frame extractor), `image-to-pdf` (Canvas + local PDF builder), `video-metadata` (stream & container inspector + JSON), `audio-metadata` (`ffmetadata` read + `-c copy` tag write)
- **Phase 6A (Image Studio — Canvas):** `image-compressor`, `image-resizer`, `image-cropper`, `image-converter`, `image-watermark`, `image-filters`, `image-transform`, `image-combine-split`, `image-metadata`
- **Phase 6B (Next — Image Studio WASM/JS):** PDF to JPG/PNG, HEIC to JPG/PNG, OCR, Background Removal

## 🚦 Development Scripts

```bash
npm run dev        # Start React Router / Vite dev server
npm run typecheck  # Run react-router typegen && tsc -b
npm run build      # Build static prerendered output into build/client/
npm run lint       # Run ESLint
npm run preview    # Serve build/client/ locally via npx serve
```

## 🐛 Troubleshooting

1. **FFmpeg.wasm stuck at "Loading FFmpeg.wasm engine..."**: Ensure `vite.config.ts` includes `optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] }`, delete `Client/node_modules/.vite`, and restart `npm run dev`.
2. **Server Connection Error on `/youtube` or `/instagram`**: Confirm `server/` is running on port `4000` and `Client/.env` has `VITE_API_URL=http://localhost:4000/api`.
3. **CORS Issues**: Confirm `ALLOWED_ORIGIN` or CORS settings on `server/` allow `http://localhost:5173`.
4. **Large File Errors**: Browser media tools enforce a `250 MB` safety cap (`MAX_MEDIA_FILE_BYTES`) to prevent tab memory exhaustion.

## 🚀 Deployment

- **Cloudflare Pages Free (Live — `https://raztool.pages.dev`):** Root directory `Client`, build command `npm run build`, output directory `build/client`, env `VITE_API_URL=https://raztool.duckdns.org/api` and `VITE_SITE_URL=https://raztool.pages.dev`.

## 📖 For More Details
See [Server Documentation](../server/README.md) and [Extension Documentation](../extension/README.md).
