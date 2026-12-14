# RazTool Client - Web Application

A React 19 + TypeScript + Vite web application featuring an **Editorial Utility + Swiss Grid** UI, live **FFmpeg.wasm + Web Audio** in-browser media tools, and YouTube/Instagram link utilities.

## 🚀 Overview

RazTool Client is a single-page application (SPA) built with React 19, TypeScript, TailwindCSS v4, and Radix UI. It combines:
- **Client-side Audio & Video Studio (`/tools`, `/tools/:slug`)** where files stay on the user's device and are processed locally via Web Audio API and single-thread `FFmpeg.wasm`.
- **Platform URL Utilities (`/youtube`, `/instagram`)** backed by the RazTool Express API.

## 🔧 Technologies Used

- **Framework**: React 19.1.0
- **Language**: TypeScript (~5.8.3)
- **Build Tool**: Vite 7.0.4 (`optimizeDeps.exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util']`)
- **In-Browser Media**: `@ffmpeg/ffmpeg`, `@ffmpeg/core` (single-thread), `@ffmpeg/util`, Web Audio API, HTML5 Video, Canvas
- **Styling**: TailwindCSS 4.1.12, `tw-animate-css`, CSS design tokens (`#F7F6F2` warm off-white, `#141413` ink, `#84CC16` lime accent, dark mode toggle)
- **Typography**: `Space Grotesk`, `Inter`, `JetBrains Mono`
- **UI Components**: Radix UI (Accordion, Avatar, Separator, Slot, Tabs), Lucide React, Class Variance Authority
- **Routing**: React Router DOM 7

## 📁 Project Structure

```text
Client/
├── public/
│   └── ffmpeg/
│       ├── ffmpeg-core.js         # Single-thread FFmpeg.wasm JS loader
│       └── ffmpeg-core.wasm       # Single-thread FFmpeg.wasm binary (~31 MB)
├── src/
│   ├── components/
│   │   ├── layout/
│   │   │   └── downloaderLayout.tsx
│   │   ├── tools/                 # Phase 1 & 2 browser media tool workspaces
│   │   │   ├── AudioConverterTool.tsx
│   │   │   ├── AudioCutterTool.tsx
│   │   │   ├── AudioExtractorTool.tsx
│   │   │   ├── AudioFadeTool.tsx
│   │   │   ├── AudioMergerTool.tsx
│   │   │   ├── AudioSpeedTool.tsx
│   │   │   ├── AudioVolumeTool.tsx
│   │   │   ├── MuteVideoTool.tsx
│   │   │   ├── SilenceSectionsTool.tsx
│   │   │   ├── SingleAudioFilterWorkspace.tsx
│   │   │   └── ToolWorkspaceShell.tsx
│   │   ├── ui/                    # Radix / shadcn primitives
│   │   ├── FAQSection.tsx
│   │   ├── FeatureTile.tsx
│   │   ├── FeaturesSection.tsx
│   │   ├── Footer.tsx
│   │   ├── FormatTable.tsx
│   │   ├── HeroWaveformDemo.tsx   # Interactive Web Audio hero workspace
│   │   ├── InstaVideoDownload.tsx
│   │   ├── InstaVideoResult.tsx
│   │   ├── SearchModal.tsx        # Cmd+K / Ctrl+K tool search dialog
│   │   ├── YoutTubeVideoResult.tsx
│   │   ├── navbar.tsx
│   │   └── youtubevideodownloader.tsx
│   ├── data/
│   │   └── toolsCatalog.ts        # Central catalog for YouTube cards & Media Tools
│   ├── lib/
│   │   ├── audioUtils.ts          # Waveform peaks, WAV encoder, codec args, validators
│   │   ├── ffmpegClient.ts        # Shared FFmpeg.wasm runner + VFS cleanup
│   │   └── utils.ts
│   ├── page/
│   │   ├── extension.tsx          # /extension
│   │   ├── home.tsx               # /
│   │   ├── instagram.tsx          # /instagram
│   │   ├── legal.tsx              # /legal (#about, #privacy, #terms, #copyright, #contact)
│   │   ├── toolDetail.tsx         # /tools/:slug
│   │   ├── tools.tsx              # /tools directory
│   │   └── youtube.tsx            # /youtube
│   ├── App.tsx                    # Route definitions
│   ├── api.ts                     # Backend REST helpers (uses VITE_API_URL)
│   ├── index.css                  # Design tokens & reduced-motion rules
│   ├── main.tsx
│   └── utils.ts
├── index.html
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
```

> **Note:** `src/api.ts` reads `import.meta.env.VITE_API_URL` (including `/api`), e.g. `http://localhost:4000/api` in development or `https://api.yourdomain.com/api` in production.

### FFmpeg.wasm Static Core Files

`Client/public/ffmpeg/` holds `ffmpeg-core.js` and `ffmpeg-core.wasm` (copied from `node_modules/@ffmpeg/core/dist/esm/`). If `/ffmpeg/` is unavailable (for example, on static hosts with a 25 MiB per-file asset cap like Cloudflare Pages Free), `src/lib/ffmpegClient.ts` automatically falls back to `unpkg.com/@ffmpeg/core@0.12.10/dist/esm`.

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
- **Phase 1:** `mp3-cutter` (MP3/WAV + fades), `audio-extractor` (MP3/WAV/AAC from local video), `mute-video` (`-c:v copy -an` stream copy)
- **Phase 2:** `audio-converter` (MP3/WAV/AAC/OGG/FLAC), `audio-merger` (multi-track normalization & concat), `audio-speed` (`atempo` 0.5x–2.0x), `audio-volume` (-15 dB to +15 dB), `audio-fade`, `silence-sections` (mute or remove ranges)
- **Phase 3:** `video-cutter` (timeline trim + playhead snap), `video-converter` (MP4/WebM/MOV), `video-resizer` (presets + aspect lock), `video-cropper` (live overlay + presets)
- **Phase 4:** `video-compressor` (CRF & 720p presets), `video-merger` (multi-clip pad & concat), `video-to-gif` (palettegen/paletteuse), `gif-to-mp4` (H.264 faststart)
- **Phase 5:** `video-thumbnail` (PNG/JPG frame extractor), `image-to-pdf` (Canvas + local PDF builder), `video-metadata` (stream & container inspector + JSON), `audio-metadata` (`ffmetadata` read + `-c copy` tag write)
- **Phase 6A (Image Studio — Canvas):** `image-compressor`, `image-resizer`, `image-cropper`, `image-converter`, `image-watermark`, `image-filters`, `image-transform`, `image-combine-split`, `image-metadata`
- **Phase 6B (Next — Image Studio WASM/JS):** PDF to JPG/PNG, HEIC to JPG/PNG, OCR, Background Removal

## 🚦 Development Scripts

```bash
npm run dev      # Start Vite dev server
npm run build    # TypeScript check (tsc -b) + Vite production build
npm run lint     # Run ESLint
npm run preview  # Preview dist/ build locally
```

## 🐛 Troubleshooting

1. **FFmpeg.wasm stuck at "Loading FFmpeg.wasm engine..."**: Ensure `vite.config.ts` includes `optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] }`, delete `Client/node_modules/.vite`, and restart `npm run dev`.
2. **Server Connection Error on `/youtube` or `/instagram`**: Confirm `server/` is running on port `4000` and `Client/.env` has `VITE_API_URL=http://localhost:4000/api`.
3. **CORS Issues**: Confirm `ALLOWED_ORIGIN` or CORS settings on `server/` allow `http://localhost:5173`.
4. **Large File Errors**: Browser media tools enforce a `250 MB` safety cap (`MAX_MEDIA_FILE_BYTES`) to prevent tab memory exhaustion.

## 🚀 Deployment

- **Cloudflare Pages Free (Recommended):** Build command `npm run build`, output directory `dist`, env `VITE_API_URL=https://api.yourdomain.com/api`. (Because Cloudflare Pages caps individual files at 25 MiB, remove `dist/ffmpeg/ffmpeg-core.wasm` before uploading if deploying to Pages Free—`ffmpegClient.ts` will fall back to CDN automatically.)
- **Oracle VM (Nginx):** Serves `dist/` directly including `/ffmpeg/ffmpeg-core.wasm`.

## 📖 For More Details
See [Server Documentation](../server/README.md), [Scope & Roadmap](../scope.md), and [Technical Documentation](../TECH_DOC.md).
