# RazTool - Media Utility Platform & Multi-Platform Downloader

A privacy-first web media studio and multi-platform downloader combining **browser-side Audio/Video tools** (`FFmpeg.wasm` + Web Audio API) with **YouTube and Instagram utilities** across web and browser extension surfaces.

## 🚀 Overview

RazTool consists of three main components plus architecture/scope documentation:

- **Client (`Client/`)**: React 19 + React Router v7 + TypeScript web application featuring an Editorial Utility + Swiss Grid UI, 39 live in-browser media tools, and YouTube/Instagram URL utilities (`https://raztool.pages.dev`).
- **Server (`server/`)**: Node.js/Express/TypeScript backend API for YouTube format resolution/muxing/MP3 transcoding and Instagram media extraction/proxying (`https://raztool.duckdns.org`).
- **Extension (`extension/`)**: Chrome Manifest V3 browser extension (React + TypeScript — upcoming).

## 📁 Project Structure

```text
RazTool/
├── server/          # Backend API (Node.js + Express 5 + TypeScript + ffmpeg-static)
├── Client/          # Web application (React 19 + React Router v7 + Vite 7 + FFmpeg.wasm)
├── extension/       # Chrome browser extension (Manifest V3 + React + TypeScript)
└── README.md        # This file
```

## 🔧 Technologies Used

### Backend (`server/`)
- **Runtime**: Node.js (`^22.22.2 || >=24.15.0`)
- **Framework**: Express.js 5.1 + TypeScript
- **Media Processing**: `@distube/ytdl-core` (`^5.2.3`), `ffmpeg-static` (`^5.3.0`), `puppeteer` (`^24.17.1`)
- **Security & Performance**: `cors` allowlist, `express-rate-limit` (`trust proxy = 1`), SSRF guard on Instagram media proxy, in-memory `VideoInfo` cache (10-min TTL, max 100 entries)
- **Config**: `dotenv`

### Frontend (`Client/`)
- **Framework**: React 19.1.0 + React Router v7 (`^7.18.7`, SSG prerendering) + TypeScript
- **Build Tool**: Vite 7.0.4 (`optimizeDeps.exclude` for `@ffmpeg/ffmpeg` and `@ffmpeg/util`)
- **In-Browser Media Processing**: `@ffmpeg/ffmpeg` (`^0.12.15`), `@ffmpeg/core` (`^0.12.10` single-thread via CDN with optional `VITE_FFMPEG_BASE_URL`), `@ffmpeg/util`, Web Audio API, HTML5 Video, Canvas
- **Styling & UI**: TailwindCSS 4.1.12, Radix UI, Lucide React, `Space Grotesk` + `Inter` + `JetBrains Mono`
- **Routing**: React Router DOM 7

### Extension (`extension/`)
- **Framework**: React 19.1.0 + TypeScript
- **Build Tool**: Vite 7.0.4 with `@crxjs/vite-plugin`
- **Extension API**: Chrome Extension Manifest V3
- **Styling**: TailwindCSS 4.1.11

## 🛠️ Quick Start

### Prerequisites
- Node.js (v22 or higher recommended for Node `fetch` / `Readable.fromWeb` and `@distube/ytdl-core` v5)
- npm or pnpm
- Chrome browser (for extension)

### 1. Start the Backend Server (Required for YouTube & Instagram URL tools)

```bash
cd server
npm install
cp .env.example .env
npm run dev
```

The server will run on `http://localhost:4000` (health check: `GET /health`). For production, run `npm run typecheck && npm run build && npm start` (`node dist/server.js`).

> **Note:** Local Media Tools under `/tools` run 100% in the browser without the backend, while `/youtube` and `/instagram` require the server to be running.

### 2. Launch the Web Client

```bash
cd Client
npm install
npm run dev
```

The web app will be available at `http://localhost:5173`.

### 3. Install the Browser Extension

```bash
cd extension
npm install
npm run build
```

Then load the extension in Chrome:

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** in the top right
3. Click **Load unpacked** and select the `extension/dist` folder
4. The extension will appear in your extensions list

## 🔗 Component Integration & Workflow

### Architecture Overview

```text
┌────────────────────────┐    ┌─────────────────┐    ┌────────────────────────┐
│        Client          │    │   Extension     │    │        Server          │
│ (React 19 + FFmpeg.wasm│    │ (Chrome Ext.)   │    │  (Node.js + Express)   │
│      Port: 5173)       │    │                 │    │       Port: 4000       │
└───────────┬────────────┘    └────────┬────────┘    └───────────┬────────────┘
            │                          │                         │
   ┌────────┴────────┐                 │                         │
   │ Local Browser   │                 └─────────────────────────┤
   │ Tools (/tools)  │                                           │
   │  • Web Audio    │         REST API (VITE_API_URL):          │
   │  • FFmpeg.wasm  │         • POST /api/youtube/video-info    │
   │  (Zero upload)  │         • GET  /api/youtube/download      │
   └─────────────────┘         • POST /api/instagram/content-info│
                               • GET  /api/instagram/download    │
```

### Communication Flow

1. **Local Media Tools (`/tools`, `/tools/:slug`)**: Process audio, video, image, and PDF files directly inside the user's browser via Web Audio API, HTML5 Canvas, and single-thread `FFmpeg.wasm` (loaded from optional `VITE_FFMPEG_BASE_URL`, jsDelivr, or unpkg fallback). No user media leaves the device.
2. **Server (`server/`)**: Provides cached YouTube stream lookups, on-the-fly H.264 + AAC MP4 muxing (`-movflags +faststart`), 192kbps MP3 transcoding, and Instagram GraphQL/embed/meta/Puppeteer extraction + inline media proxying.
3. **Client (`Client/`)**: Offers the Editorial Utility landing page (`/`), searchable tool directory (`/tools`), individual tool workspaces (`/tools/:slug`), YouTube 6-mode suite (`/youtube`), Instagram Reels utility (`/instagram`), Extension guide (`/extension`), and Legal/Privacy pages (`/legal`).
4. **Extension (`extension/`)**: Integrates with browser workflows and communicates with the configured API endpoint.

## 📚 API Endpoints

### Base URL
`http://localhost:4000`

### YouTube Endpoints

#### Get Video Information
```http
POST /api/youtube/video-info
Content-Type: application/json

{
  "url": "https://www.youtube.com/watch?v=VIDEO_ID"
}
```

**Response:**
```json
{
  "videoId": "VIDEO_ID",
  "title": "Video Title",
  "channel": "Channel Name",
  "duration": 180,
  "viewCount": 1000000,
  "formats": {
    "combined": [
      {
        "itag": "135-140",
        "quality": "480p",
        "filesize": 12345678,
        "mimeType": "video/mp4",
        "ext": "mp4",
        "url": "https://...",
        "type": "combined"
      }
    ],
    "videoOnly": [...],
    "audioOnly": [
      {
        "itag": "140-mp3",
        "quality": "130kbps",
        "mimeType": "audio/mpeg",
        "ext": "mp3",
        "url": "https://...",
        "type": "audio-only"
      }
    ]
  },
  "thumbnail": "https://..."
}
```

#### Download Video / Audio
```http
GET /api/youtube/download?url=VIDEO_URL&itag=FORMAT_ITAG
```
Supports single `itag`s, muxed `<videoItag>-<audioItag>` pairs (H.264 + default-language AAC), and `<audioItag>-mp3` transcoding.

### Instagram Endpoints

#### Content Information
```http
POST /api/instagram/content-info
Content-Type: application/json

{
  "url": "https://www.instagram.com/reel/REEL_ID/"
}
```

#### Download / Proxy Media
```http
GET /api/instagram/download?media_url=ENCODED_CDN_URL&filename=output.mp4&inline=1
```
Pass `inline=1` to stream inline for browser `<video>` / `<img>` previews; omit `inline` to force attachment download.

## 🎯 Features

### In-Browser Media Tools (`/tools`) — Phases 1–6A Live
- **MP3 Cutter / Trimmer** (`/tools/mp3-cutter`): Canvas waveform, start/end handles, audio selection preview, fade-in/out, and MP3/WAV export.
- **Audio Extractor from Video** (`/tools/audio-extractor`): Extracts audio tracks from local MP4, WebM, MOV, or MKV videos into MP3, WAV, or M4A (AAC).
- **Mute Video** (`/tools/mute-video`): Strips audio via stream copy (`-c:v copy -an`) with zero video re-encoding.
- **Audio Converter** (`/tools/audio-converter`): Converts between MP3, WAV, M4A (AAC), OGG (Vorbis VBR mono/stereo safe), and FLAC with selectable bitrate/quality presets.
- **Audio Merger** (`/tools/audio-merger`): Multi-file upload, track reordering, 44.1 kHz stereo normalization, and MP3/WAV/M4A/OGG export.
- **Audio Speed Changer** (`/tools/audio-speed`): `0.50x`–`2.00x` tempo adjustment with pitch preservation (`atempo`) and `source → expected` duration readout.
- **Audio Volume Changer** (`/tools/audio-volume`): `-15 dB` to `+15 dB` gain adjustment (`volume`).
- **Audio Fade In / Fade Out** (`/tools/audio-fade`): Quarter-sine, linear, and exponential fade ramps.
- **Silence Sections** (`/tools/silence-sections`): Waveform range selector to mute (`volume=0`) or remove (`atrim` + `concat`) sections, with a `0.25s` minimum remaining-track guard on Remove.
- **Video Cutter / Trimmer** (`/tools/video-cutter`): Timeline scrubber with playhead snap, frame-accurate or fast keyframe copy, and MP4/WebM export.
- **Video Format Converter** (`/tools/video-converter`): Converts between MP4 (H.264), WebM (VP8), and MOV with CRF presets.
- **Video Resizer** (`/tools/video-resizer`): Scales to 1080p, 720p, 480p, 9:16, 1:1, or custom aspect-locked dimensions with blur/Enter numeric commit and explicit `Fit (Pad)`, `Fill (Crop)`, and `Stretch` modes.
- **Video Cropper** (`/tools/video-cropper`): Live crop overlay with Free, 16:9, 9:16, 1:1, and 4:5 presets.
- **Video Compressor** (`/tools/video-compressor`): CRF quality presets and 720p downscaling in-browser.
- **Video Merger** (`/tools/video-merger`): Multi-clip upload, ordering, resolution padding, and audio normalization.
- **Video to GIF** (`/tools/video-to-gif`): Palette-optimized animated GIF export with start/duration/FPS/width controls.
- **GIF to MP4** (`/tools/gif-to-mp4`): Converts animated GIFs into lightweight faststart H.264 MP4s.
- **Video Thumbnail / Frame Extractor** (`/tools/video-thumbnail`): Scrub any frame on a local video and export full-resolution PNG or JPG stills.
- **Image to PDF** (`/tools/image-to-pdf`): Arrange PNG, JPG, and WebP images into a multi-page PDF locally (A4, Letter, or Fit to Image).
- **Video Metadata Viewer** (`/tools/video-metadata`): Inspect container, resolution, codec, FPS, and bitrate metadata with JSON copy.
- **Audio Metadata Viewer / Editor** (`/tools/audio-metadata`): Read and update writable ID3/container tags (`Title`, `Artist`, `Album`, `Date`, `Track`, `Genre`, `Comment`) via lossless `-c copy` remuxing with dirty-state Save enablement.
- **Image Studio (Phase 6A — Canvas)**: Compress (`/tools/image-compressor`), Resize (`/tools/image-resizer`), Crop (`/tools/image-cropper`), Format Converter (`/tools/image-converter`), Watermark (`/tools/image-watermark` with live overlay preview), Filters (`/tools/image-filters` with exact `<canvas>` pixelate preview), Rotate/Flip/Round/Border (`/tools/image-transform` with square circular avatar preview), Combine & Split (`/tools/image-combine-split`), and Metadata Viewer/Stripper (`/tools/image-metadata`).
- **Phase 6B — Image Studio WASM/JS (Next)**: PDF to JPG/PNG, HEIC to JPG/PNG, Image OCR, and Background Removal.

### Platform URL Utilities
- **YouTube Suite (`/youtube`)**: 6 interactive mode cards (**YouTube to MP3**, **YouTube Video & Audio**, **YouTube to MP4**, **Shorts Download**, **YouTube Video Downloader**, **Video Only**) + QuickTime-compatible H.264 + AAC muxing and MP3 transcoding.
- **Instagram Utility (`/instagram`)**: Supports `/p/`, `/reel/`, `/reels/`, `/tv/` with native-aspect inline video preview and download.

### Technical Highlights
- **Free-Tier Hosting Blueprint**: Deployed on **Cloudflare Pages** (`https://raztool.pages.dev`) + **AWS EC2 Ubuntu** behind Nginx & Let's Encrypt (`https://raztool.duckdns.org`).
- **Safe Processing & Result Integrity**: Single authoritative registry (`Client/src/data/toolsCatalog.ts`), shared `useToolJob` & upgraded `useImageWorkspace` (stale-result invalidation, immutable snapshots, run-ID cancel tokens, output verification, safe `Change file` replacement), and automatic `useObjectUrl` cleanup.
- **Anti-Ban & Resource Safeguards**: 100-entry `VideoInfo` cache, `express-rate-limit` with `trust proxy = 1`, SSRF guard on Instagram media proxy, automatic temp-file cleanup, and `URL.revokeObjectURL` cleanup.
- **Command Search, Keyboard & Theme**: Keyboard-accessible `MediaDropzone`, `combobox`/`listbox` navigation + focus trap in `SearchModal`, `localStorage` favorites, Light/Dark theme toggle, and `prefers-reduced-motion` support.

## 🚦 Development

Each component can be developed independently:

1. **Server**: Start dev with `npm run dev` (or prod with `npm run build && npm start`) in `server/`
2. **Client**: Start with `npm run dev` in `Client/`
3. **Extension**: Build with `npm run build` in `extension/`

### Development Workflow
1. Start the server (`cd server && npm run dev`)
2. Start the client (`cd Client && npm run dev`)
3. Typecheck server (`cd server && npm run typecheck`), typecheck client (`./Client/node_modules/.bin/tsc -p Client/tsconfig.json --noEmit`), and build client (`cd Client && npm run build`)

## 🔧 Environment Configuration

### Server (`server/.env`)
```env
PORT=4000
NODE_ENV=development
ALLOWED_ORIGIN=http://localhost:5173
```

### Client (`Client/.env`)
```env
VITE_API_URL=http://localhost:4000/api
VITE_SITE_URL=https://raztool.pages.dev
# Optional: self-hosted base URL containing ffmpeg-core.js & ffmpeg-core.wasm
VITE_FFMPEG_BASE_URL=
```

### Extension (`extension/.env`)
```env
VITE_API_URL=http://localhost:4000/api
```

> **Important:** `Client/src/api.ts` reads `import.meta.env.VITE_API_URL` (including the `/api` suffix). Do not use `VITE_API_BASE_URL` unless you also update `api.ts`.

## 📖 Individual Component Documentation

- **[Server Documentation](./server/README.md)**: Backend API setup, endpoints, FFmpeg muxing, caching, and configuration
- **[Client Documentation](./Client/README.md)**: Web application setup, FFmpeg.wasm loader, routes, and components
- **[Extension Documentation](./extension/README.md)**: Browser extension installation, development, and Chrome setup

## 🐛 Troubleshooting

### Common Issues

1. **Server Connection Errors**
   - Ensure the backend server is running on port `4000`
   - Verify `Client/.env` has `VITE_API_URL=http://localhost:4000/api`
   - Check CORS configuration if deploying to a custom domain

2. **FFmpeg.wasm Hangs on "Loading FFmpeg.wasm engine..."**
   - Ensure `Client/vite.config.ts` keeps `optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] }`
   - Check network access to `cdn.jsdelivr.net` / `unpkg.com` (or configure `VITE_FFMPEG_BASE_URL` for self-hosted `ffmpeg-core.js` & `ffmpeg-core.wasm`)
   - Clear `Client/node_modules/.vite` and restart `npm run dev`

3. **YouTube / Instagram Fetch Errors**
   - Make sure the server has outbound network access
   - Update `@distube/ytdl-core` in `server/` if YouTube changes its player API
   - Note that YouTube often returns `BOT_CHECK` (`503`) to cloud datacenter IPs

4. **Extension Installation Issues**
   - Build the extension first (`cd extension && npm run build`)
   - Enable Developer Mode in Chrome and load `extension/dist`

### Debug Mode
```bash
NODE_ENV=development npm run dev
```

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Make your changes and verify `tsc` / `vite build`
4. Update documentation (READMEs)
5. Commit and submit a pull request

## 📦 Dependencies Summary

### Server
- `express` (`^5.1.0`), `typescript`, `@distube/ytdl-core` (`^5.2.3`), `ffmpeg-static` (`^5.3.0`), `puppeteer` (`^24.17.1`), `cors`, `express-rate-limit`, `dotenv`

### Client
- `react` (`^19.1.0`), `react-router-dom` (`^7.8.2`), `typescript`, `vite` (`^7.0.4`), `tailwindcss` (`^4.1.12`), `@ffmpeg/ffmpeg`, `@ffmpeg/core`, `@ffmpeg/util`, Radix UI, `lucide-react`

### Extension
- `react` (`^19.1.0`), `typescript`, `@crxjs/vite-plugin`, `tailwindcss`, `lucide-react`

## ⚠️ Disclaimer

This tool is for educational and personal use only. Use official platform download or subscription options (such as YouTube Premium or creator exports) where available, and respect content creators' rights and platform terms of service.

## 🔐 Security Considerations

- Local browser tools (`/tools`) process files in memory and never upload user media to the server.
- Validate file types, sizes (250 MB browser limit), and MIME headers on inputs.
- Configure strict `ALLOWED_ORIGIN` CORS allowlists and HTTPS in production deployments.
- Never commit `server/.env` or other `.env` credentials to version control.
