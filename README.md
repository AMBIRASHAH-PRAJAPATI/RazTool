# RazTool — Multi-Platform Media Downloader & Browser Media Studio

A full-stack media utility supporting YouTube & Instagram downloads alongside privacy-first, in-browser Audio and Video tools.

## Overview

- **Client (`Client/`):** React 19 + TypeScript + Vite 7 + Tailwind CSS v4 + Radix UI + FFmpeg.wasm
  - `/` — Editorial Utility landing page with interactive Web Audio hero, Popular Tools, Categories, Workflow & Honest Privacy, Extension preview, FAQ, and Footer
  - `/tools` — Searchable tool directory with category/format filters, local favorites, and roadmap
  - `/tools/:slug` — Shared individual tool template (**Phase 1 Live via FFmpeg.wasm & Web Audio**: `mp3-cutter`, `audio-extractor`, `mute-video`)
  - `/youtube` — YouTube Suite with 6 dedicated mode cards (**YouTube to MP3**, **YouTube Video & Audio**, **YouTube to MP4**, **Shorts Download**, **YouTube Video Downloader**, **Video Only**)
  - `/instagram` — Instagram Reels, Posts & Video utility with native-aspect preview
  - `/extension` — Companion Manifest V3 extension overview
  - `/legal` — About, Privacy Policy, Terms, Copyright/Reporting, Contact
- **Server (`server/`):** Node.js + Express 5 + TypeScript + `@distube/ytdl-core` v5 + `ffmpeg-static` + `puppeteer` + `express-rate-limit`
- **Extension (`extension/`):** Chrome Extension (Manifest V3)

## Documentation

- **[scope.md](./scope.md)** — Zero-cost hosting plan (Oracle Cloud Always Free + Cloudflare Pages), VM/cache/worker limits, library matrix, and 5-phase roadmap
- **[TECH_DOC.md](./TECH_DOC.md)** — System architecture, API reference, muxing/caching pipeline, and client-side tool internals

## Quick Start

### 1. Start the Backend Server

```bash
cd server
npm install
npm start
```

Runs at `http://localhost:4000`.

Optional `server/.env`:
```env
PORT=4000
ALLOWED_ORIGIN=http://localhost:5173
INSTAGRAM_COOKIE=
```

### 2. Start the Web Client

```bash
cd Client
npm install
npm run dev
```

Runs at `http://localhost:5173`.

`Client/.env`:
```env
VITE_API_URL=http://localhost:4000/api
```

### 3. Build the Chrome Extension

```bash
cd extension
npm install
npm run build
```

Load `extension/dist` via `chrome://extensions/` with Developer Mode enabled.

## API Endpoints

- `POST /api/youtube/video-info` — Returns cached video metadata plus `combined` (H.264 + AAC muxed), `videoOnly`, and `audioOnly` (including `mp3`) formats
- `GET /api/youtube/download?url=...&itag=...` — Streams muxed MP4 (`-movflags +faststart`), single stream, or `192kbps` MP3
- `POST /api/instagram/content-info` — Extracts post/reel metadata with GraphQL, embed HTML, OpenGraph, and Puppeteer fallbacks
- `GET /api/instagram/download?media_url=...&inline=1` — Downloads or proxies Instagram media

## Disclaimer

This tool is for educational and personal use only. Users are responsible for respecting content creators' rights and applicable platform terms of service.
