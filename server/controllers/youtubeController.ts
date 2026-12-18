import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Writable } from 'node:stream';
import { Ytdl, parseVideoId, type VideoFormat, type VideoInfo } from '@distube/ytdl-core';
import { Request, Response } from 'express';
import ffmpegPath from 'ffmpeg-static';
import { YoutubeHelper, type VideoOut } from '../helper/youtubeHelper';
import { sanitizeFilename } from '../helper/sanitize';

const ytdl = new Ytdl();

const ffmpegBin: string = ffmpegPath && fs.existsSync(ffmpegPath) ? ffmpegPath : 'ffmpeg';

function setDownloadHeaders(res: Response, filename: string, contentType: string): void {
  res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(filename, 'download')}"`);
  res.setHeader('Content-Type', contentType);
}

function failResponse(res: Response, status: number, message: string): void {
  if (!res.headersSent) {
    res.status(status).end(message);
  } else if (!res.writableEnded) {
    res.end();
  }
}

const YTDL_ERROR_RESPONSES: Record<string, { status: number; message: string }> = {
  INVALID_URL: { status: 400, message: 'Please enter a valid YouTube video or Shorts URL.' },
  NOT_FOUND: { status: 404, message: 'Video not found or has been removed.' },
  PRIVATE: { status: 403, message: 'This video is private and cannot be accessed.' },
  AGE_RESTRICTED: { status: 403, message: 'This video is age-restricted and requires sign-in on YouTube.' },
  MEMBERS_ONLY: { status: 403, message: 'This video is restricted to channel members.' },
  PREMIUM_ONLY: { status: 403, message: 'This video requires YouTube Premium or rental.' },
  REGION_BLOCKED: { status: 403, message: 'This video is unavailable in the server region.' },
  NOT_STARTED: { status: 400, message: 'This live stream or premiere has not started yet.' },
  BOT_CHECK: {
    status: 503,
    message: 'YouTube temporarily blocked automated lookups from this server IP. Please try again later or use official YouTube download options.',
  },
  RATE_LIMITED: {
    status: 503,
    message: 'YouTube temporarily rate-limited this server IP. Please try again later.',
  },
};

function mapYoutubeError(err: unknown): { status: number; message: string } {
  const ytdlErr = err as { code?: string; attempts?: Array<{ code?: string }> } | undefined;
  const code = ytdlErr?.code;
  if (code && YTDL_ERROR_RESPONSES[code]) {
    return YTDL_ERROR_RESPONSES[code];
  }
  if (ytdlErr?.attempts?.some((a) => a.code === 'BOT_CHECK')) {
    return YTDL_ERROR_RESPONSES.BOT_CHECK;
  }
  if (ytdlErr?.attempts?.some((a) => a.code === 'RATE_LIMITED')) {
    return YTDL_ERROR_RESPONSES.RATE_LIMITED;
  }
  return { status: 500, message: 'Could not fetch video info' };
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;
const infoCache = new Map<string, { info: VideoInfo; expiresAt: number }>();

async function getCachedVideoInfo(url: string): Promise<VideoInfo> {
  const key = parseVideoId(url) ?? url;
  const cached = infoCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.info;
  }
  infoCache.delete(key);

  const info = await ytdl.getInfo(url);
  if (infoCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = infoCache.keys().next().value;
    if (oldestKey) infoCache.delete(oldestKey);
  }
  const expiresAt = Math.min(Date.now() + CACHE_TTL_MS, info.expiresAt - 60_000);
  if (expiresAt > Date.now()) {
    infoCache.set(key, { info, expiresAt });
  }
  return info;
}

const mapFormat = (f: VideoFormat, type: string): VideoOut => ({
  itag: f.itag.toString(),
  quality: f.qualityLabel || f.quality || 'unknown',
  filesize: f.contentLength,
  mimeType: `${type === 'audio-only' ? 'audio' : 'video'}/${f.container}`,
  ext: f.container,
  url: f.url ?? '',
  type,
});

export class YoutubeController {
  /**
   * Get video content information 
   */
  static async getVideoInfo(req: Request, res: Response) {
    const { url } = req.body;
    if (!url || typeof url !== 'string')
      return res.status(400).json({ error: 'Invalid YouTube URL' });

    try {
      const info = await getCachedVideoInfo(url);

      if (!info || !info.formats) {
        return res.status(500).json({ error: 'Invalid video info received.' });
      }

      const nativeCombined = info.formats
        .filter(f => f.hasVideo && f.hasAudio && f.container === 'mp4')
        .map(f => mapFormat(f, 'combined'));

      const bestMp4Audio = info.formats
        .filter(f => !f.hasVideo && f.hasAudio && f.container === 'mp4')
        .sort((a, b) => {
          const aDef = a.audioTrack?.audioIsDefault ?? true ? 1 : 0;
          const bDef = b.audioTrack?.audioIsDefault ?? true ? 1 : 0;
          if (bDef !== aDef) return bDef - aDef;
          return (b.audioBitrate ?? 0) - (a.audioBitrate ?? 0);
        })[0];

      const muxedCombined = ffmpegBin && bestMp4Audio
        ? info.formats
          .filter(f => f.hasVideo && !f.hasAudio && f.container === 'mp4' && f.videoCodec?.startsWith('avc1'))
          .map(f => ({
            ...mapFormat(f, 'combined'),
            itag: `${f.itag}-${bestMp4Audio.itag}`,
            filesize: f.contentLength && bestMp4Audio.contentLength
              ? f.contentLength + bestMp4Audio.contentLength
              : f.contentLength,
          }))
        : [];

      const combinedFormats = YoutubeHelper.dedupeFormats([
        ...nativeCombined,
        ...muxedCombined,
      ]);

      const videoOnlyFormats = YoutubeHelper.dedupeFormats(
        info.formats
          .filter(f => f.hasVideo && !f.hasAudio)
          .map(f => mapFormat(f, 'video-only'))
      );

      const defaultAudioFormats = info.formats
        .filter(f => !f.hasVideo && f.hasAudio)
        .sort((a, b) => {
          const aDef = a.audioTrack?.audioIsDefault ?? true ? 1 : 0;
          const bDef = b.audioTrack?.audioIsDefault ?? true ? 1 : 0;
          if (bDef !== aDef) return bDef - aDef;
          return (b.audioBitrate ?? 0) - (a.audioBitrate ?? 0);
        });

      const bestAudio = defaultAudioFormats[0];
      const mp3AudioFormats: VideoOut[] = ffmpegBin && bestAudio
        ? [{
          itag: `${bestAudio.itag}-mp3`,
          quality: bestAudio.audioBitrate ? `${bestAudio.audioBitrate}kbps` : '192kbps',
          filesize: undefined,
          mimeType: 'audio/mpeg',
          ext: 'mp3',
          url: bestAudio.url ?? '',
          type: 'audio-only',
        }]
        : [];

      const audioOnlyFormats = YoutubeHelper.dedupeFormats([
        ...mp3AudioFormats,
        ...defaultAudioFormats.map(f => mapFormat(f, 'audio-only')),
      ]);

      return res.json({
        videoId: info.videoDetails.id,
        title: info.videoDetails.title,
        channel: info.videoDetails.author.name,
        duration: info.videoDetails.lengthSeconds,
        viewCount: info.videoDetails.viewCount ?? 0,
        formats: {
          combined: combinedFormats,
          videoOnly: videoOnlyFormats,
          audioOnly: audioOnlyFormats
        },
        thumbnail: info.videoDetails.thumbnails && info.videoDetails.thumbnails.length
          ? info.videoDetails.thumbnails[info.videoDetails.thumbnails.length - 1].url
          : ''
      });
    } catch (err) {
      console.error('Error fetching video info:', err);
      const { status, message } = mapYoutubeError(err);
      return res.status(status).json({ error: message });
    }
  };
  /**
   * Download Youtube media 
   */
  static async downloadVideo(req: Request, res: Response) {
    const url = req.query.url as string;
    const itag = req.query.itag as string;
    if (!url || !itag)
      return res.status(400).send('Missing parameters');

    try {
      // Get video info to find the requested format
      const info = await getCachedVideoInfo(url);

      if (itag.endsWith('-mp3')) {
        const audioItag = itag.slice(0, -4);
        const audioFormat =
          info.formats.find(f => f.itag.toString() === audioItag && (f.audioTrack?.audioIsDefault ?? true)) ??
          info.formats.find(f => f.itag.toString() === audioItag);
        if (!audioFormat) {
          return res.status(404).send('Format not found');
        }

        const filename = `${info.videoDetails.id}_${audioItag}.mp3`;
        setDownloadHeaders(res, filename, 'audio/mpeg');

        const audioStream = ytdl.download(info, { format: audioFormat });
        const ffmpegProc = spawn(ffmpegBin, [
          '-loglevel', 'error',
          '-i', 'pipe:0',
          '-vn',
          '-c:a', 'libmp3lame',
          '-b:a', '192k',
          '-f', 'mp3',
          'pipe:1',
        ], {
          stdio: ['pipe', 'pipe', 'pipe'],
        });

        let cleanedUp = false;
        const cleanup = () => {
          if (cleanedUp) return;
          cleanedUp = true;
          audioStream.destroy();
          ffmpegProc.stdin?.destroy();
          if (!ffmpegProc.killed) ffmpegProc.kill('SIGKILL');
        };
        const abort = (label: string, err: Error) => {
          console.error(`${label}:`, err);
          cleanup();
          failResponse(res, 500, 'Download failed.');
        };

        res.on('close', () => {
          if (!res.writableFinished) cleanup();
        });
        ffmpegProc.stdin?.on('error', cleanup);
        ffmpegProc.stdout?.on('error', cleanup);
        audioStream.on('error', (err) => abort('Audio stream error', err));
        ffmpegProc.stderr?.on('data', (chunk) => console.error('FFmpeg stderr:', chunk.toString()));
        ffmpegProc.on('error', (err) => abort('FFmpeg error', err));

        audioStream.pipe(ffmpegProc.stdin!);
        ffmpegProc.stdout?.pipe(res);
        return;
      }

      if (/[+\-\s]/.test(itag)) {
        const [videoItag, audioItag] = itag.split(/[+\-\s]/);
        const videoFormat = info.formats.find(f => f.itag.toString() === videoItag);
        const audioFormat =
          info.formats.find(f => f.itag.toString() === audioItag && (f.audioTrack?.audioIsDefault ?? true)) ??
          info.formats.find(f => f.itag.toString() === audioItag);
        if (!videoFormat || !audioFormat) {
          return res.status(404).send('Format not found');
        }

        const filename = `${info.videoDetails.id}_${videoItag}.mp4`;
        const tmpFile = path.join(os.tmpdir(), `raztool_${Date.now()}_${Math.random().toString(36).slice(2)}.mp4`);

        const videoStream = ytdl.download(info, { format: videoFormat });
        const audioStream = ytdl.download(info, { format: audioFormat });

        const ffmpegProc = spawn(ffmpegBin, [
          '-loglevel', 'error',
          '-y',
          '-i', 'pipe:3',
          '-i', 'pipe:4',
          '-c:v', 'copy',
          '-c:a', 'copy',
          '-movflags', '+faststart',
          tmpFile,
        ], {
          stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
        });

        const videoInput = ffmpegProc.stdio[3] as Writable;
        const audioInput = ffmpegProc.stdio[4] as Writable;

        let cleanedUp = false;
        const removeTmp = () => fs.promises.unlink(tmpFile).catch(() => {});
        const cleanup = () => {
          if (cleanedUp) return;
          cleanedUp = true;
          videoStream.destroy();
          audioStream.destroy();
          videoInput.destroy();
          audioInput.destroy();
          if (!ffmpegProc.killed) ffmpegProc.kill('SIGKILL');
        };
        const abort = (label: string, err: Error) => {
          console.error(`${label}:`, err);
          cleanup();
          removeTmp();
          failResponse(res, 500, 'Download failed.');
        };

        res.on('close', () => {
          if (!res.writableFinished) {
            cleanup();
            removeTmp();
          }
        });
        videoInput.on('error', cleanup);
        audioInput.on('error', cleanup);
        videoStream.on('error', (err) => abort('Video stream error', err));
        audioStream.on('error', (err) => abort('Audio stream error', err));
        ffmpegProc.stderr?.on('data', (chunk) => console.error('FFmpeg stderr:', chunk.toString()));
        ffmpegProc.on('error', (err) => abort('FFmpeg error', err));
        ffmpegProc.on('close', (code) => {
          if (cleanedUp) return;
          if (code !== 0) {
            removeTmp();
            failResponse(res, 500, 'Download failed.');
            return;
          }
          setDownloadHeaders(res, filename, 'video/mp4');
          const fileStream = fs.createReadStream(tmpFile);
          fileStream.on('close', removeTmp);
          fileStream.on('error', (err) => {
            console.error('File stream error:', err);
            removeTmp();
            if (!res.writableEnded) res.end();
          });
          fileStream.pipe(res);
        });

        videoStream.pipe(videoInput);
        audioStream.pipe(audioInput);
        return;
      }

      const format = info.formats.find(f => f.itag.toString() === itag);

      if (!format) {
        return res.status(404).send('Format not found');
      }

      const ext = format.container || 'mp4';
      const filename = `${info.videoDetails.id}_${itag}.${ext}`;
      const contentType = format.mimeType || (format.hasAudio && format.hasVideo
        ? `video/${ext}`
        : format.hasAudio
          ? `audio/${ext}`
          : `video/${ext}`);

      setDownloadHeaders(res, filename, contentType);

      const downloadStream = ytdl.download(info, { format });

      res.on('close', () => {
        if (!res.writableFinished) {
          downloadStream.destroy();
        }
      });

      downloadStream.on('error', (err) => {
        console.error('Download stream error:', err);
        failResponse(res, 500, 'Download failed.');
      });

      downloadStream.on('end', () => {
        if (!res.writableEnded) {
          res.end();
        }
      });

      downloadStream.pipe(res);

    } catch (err) {
      console.error('Error downloading video:', err);
      const { status, message } = mapYoutubeError(err);
      return res.status(status).send(message);
    }
  };
}