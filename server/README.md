# RazTool Server - Backend API

A Node.js + Express 5 + TypeScript backend server providing YouTube metadata/muxing/MP3 transcoding and Instagram media extraction/proxying.

## 🚀 Overview

The RazTool server powers the `/youtube` and `/instagram` URL utilities in the web client and browser extension. It minimizes upstream requests and improves playback compatibility using in-memory `VideoInfo` caching, `ffmpeg-static` stream muxing, and multi-stage Instagram fallbacks.

## 🔧 Technologies Used

- **Runtime**: Node.js (`^22.22.2 || >=24.15.0`)
- **Framework**: Express.js (`^5.1.0`)
- **Language**: TypeScript (`^5.9.2`)
- **Media Processing**:
  - `@distube/ytdl-core` (`^5.2.3`) — YouTube `Ytdl` client & stream downloader
  - `ffmpeg-static` (`^5.3.0`) — Native FFmpeg binary for H.264 + AAC MP4 muxing and 192kbps MP3 transcoding
  - `puppeteer` (`^24.17.1`) — Headless Chromium fallback for Instagram embed/post extraction
- **Security & Rate Limiting**: `cors` allowlist, `express-rate-limit` (`^8.0.1`) with `trust proxy = 1`, SSRF guard on Instagram media proxy
- **Development**: `ts-node`, `dotenv`

## 📁 Project Structure

```text
server/
├── controllers/
│   ├── youtubeController.ts    # VideoInfo cache, H.264+AAC muxing, MP3 transcoding
│   └── instagramController.ts  # Content info & media download/proxy handlers
├── helper/
│   ├── youtubeHelper.ts        # Format deduplication & shared types
│   └── instagramHelper.ts      # GraphQL, embed HTML, OpenGraph, Puppeteer & stream proxy
├── routes/
│   ├── youtubeRouter.ts        # /api/youtube/* routes + rate limiters
│   └── instagramRouter.ts      # /api/instagram/* routes + rate limiters
├── validator/
│   └── validate.ts             # express-rate-limit middleware definitions
├── server.ts                   # Express app setup, trust proxy, CORS, routes
├── package.json
├── tsconfig.json
└── README.md
```

## 🛠️ Installation & Setup

### Prerequisites
- Node.js (v22 or higher)
- npm or pnpm
- Outbound internet access (for YouTube/Instagram requests)

### Install Dependencies

```bash
cd server
npm install
```

### Environment Variables

Create `server/.env`:

```env
PORT=4000
NODE_ENV=development
ALLOWED_ORIGIN=http://localhost:5173
```

**Environment Variables Explained:**
- `PORT`: Server port (default: `4000`)
- `ALLOWED_ORIGIN`: Comma-separated list of allowed frontend/extension origins for production CORS allowlisting (unknown origins receive `403 CORS_FORBIDDEN`)
- `NODE_ENV`: Environment mode (`development` / `production`)

### Start the Server

```bash
# Development (TypeScript via ts-node)
npm run dev

# Production (compile then run dist/server.js)
npm run typecheck && npm run build && npm start
```

Listens on `http://localhost:4000`:
```text
Backend server listening at http://localhost:4000
```

## 📚 API Endpoints

### Base URL
- Local: `http://localhost:4000`
- Production (AWS EC2 + Nginx + Let's Encrypt): `https://raztool.duckdns.org`

### Health Endpoint
```http
GET /health
```
Returns:
```json
{
  "status": "ok",
  "uptime": 123.45
}
```

### YouTube Endpoints

#### Get Video Information
```http
POST /api/youtube/video-info
Content-Type: application/json

{
  "url": "https://www.youtube.com/watch?v=VIDEO_ID"
}
```

**Behavior:**
- Uses `getCachedVideoInfo(url)` keyed by `parseVideoId(url) ?? url` (`MAX_CACHE_ENTRIES = 100`, 10-minute TTL capped before `info.expiresAt`).
- Pairs H.264 (`avc1`) video-only streams with the **default-language** MP4 audio stream (`audioTrack?.audioIsDefault ?? true`) to build QuickTime-compatible `combined` entries (`itag: "<videoItag>-<audioItag>"`).
- Synthesizes a `192kbps` MP3 option (`itag: "<bestAudioItag>-mp3"`) at the top of `formats.audioOnly`.

#### Download Video / Audio
```http
GET /api/youtube/download?url=VIDEO_URL&itag=FORMAT_ITAG
```

**Supported `itag` modes:**
- **`<videoItag>-<audioItag>` (or `+` / space):** Downloads both streams via `ytdl.download()`, muxes with `ffmpeg-static` (`-c:v copy -c:a copy -movflags +faststart`) into a temporary file in `os.tmpdir()`, streams to the HTTP response, and immediately unlinks the temp file on completion, close, or error.
- **`<audioItag>-mp3`:** Pipes the default-language audio stream into `ffmpeg-static` (`-vn -c:a libmp3lame -b:a 192k -f mp3`) and streams `audio/mpeg`.
- **Single `<itag>`:** Streams the format directly via `ytdl.download()`.

### Instagram Endpoints

#### Content Information
```http
POST /api/instagram/content-info
Content-Type: application/json

{
  "url": "https://www.instagram.com/reel/REEL_ID/"
}
```

**Supported URL paths:** `/p/`, `/reel/`, `/reels/`, `/tv/`.

**Extraction pipeline (`server/helper/instagramHelper.ts`):**
1. Instagram `/graphql/query`
2. Embed HTML fallback (`/p/<shortcode>/embed/captioned/`)
3. OpenGraph `<meta property="og:video|og:image">` fallback
4. Headless Chromium (`puppeteer`) fallback intercepting GraphQL or DOM `<video>`/`<img>`

#### Download / Proxy Media
```http
GET /api/instagram/download?media_url=ENCODED_CDN_URL&filename=reel.mp4&inline=1
```

**Parameters:**
- `media_url` (or `url`): Instagram CDN URL (required)
- `filename`: Optional download filename
- `inline`: Set `inline=1` to omit `Content-Disposition: attachment` for browser `<video>` / `<img>` previews

## 🔐 Rate Limiting & Proxy Trust

Configured in [server/validator/validate.ts](./validator/validate.ts) and [server/server.ts](./server/server.ts):
- `app.set('trust proxy', 1)` — ensures `req.ip` reflects the real client IP behind Nginx or Cloudflare Tunnel.
- `contentInfoRateLimit`: **30 requests per 15 minutes** per IP (`/video-info`, `/content-info`).
- `downloadRateLimit`: **20 requests per 10 minutes** per IP (`/download`).

## 🔍 API Testing & Typechecking

```bash
# Typecheck server TypeScript
npm run typecheck

# Health check
curl http://localhost:4000/health

# Test YouTube video info
curl -X POST http://localhost:4000/api/youtube/video-info \
  -H "Content-Type: application/json" \
  -d '{"url": "https://www.youtube.com/watch?v=jNQXAC9IVRw"}'

# Test combined H.264+AAC MP4 download
curl -G http://localhost:4000/api/youtube/download \
  -d "url=https://www.youtube.com/watch?v=jNQXAC9IVRw" \
  -d "itag=133-140" \
  --output video.mp4
```

## 🐛 Troubleshooting

1. **Port Already in Use (`EADDRINUSE :::4000`)**: Change `PORT` in `server/.env` or stop the process using port `4000`.
2. **YouTube `BOT_CHECK` / `Could not fetch video info`**: Ensure the server has outbound network access and `@distube/ytdl-core` is up to date (`^5.2.3` or newer). Note that cloud datacenter IPs may receive `BOT_CHECK` (`503`) upstream from YouTube.
3. **Instagram `401` / `403` / `login required`**: Instagram aggressively gates unauthenticated IPs and private/login-only posts; only public links are supported.
4. **Linux / Puppeteer Chromium Dependencies**: Install Chromium system deps using `sudo npx puppeteer browsers install chrome --install-deps` on Ubuntu EC2 instances.

## ⚠️ Important Notes

- In-memory `VideoInfo` cache holds at most 100 entries for 10 minutes (capped before YouTube URL expiration).
- Temporary muxing files in `os.tmpdir()` are deleted on all terminal stream/process states.
- For production, enable strict CORS allowlists in `server.ts` using `ALLOWED_ORIGIN` and run behind HTTPS (Nginx + Let's Encrypt or Cloudflare Tunnel).
