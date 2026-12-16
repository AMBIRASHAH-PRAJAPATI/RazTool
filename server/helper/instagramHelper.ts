import { Response } from 'express';
import puppeteer from 'puppeteer';
import { Readable } from 'stream';

export interface InstagramContent {
  id: string;
  shortcode: string;
  type: 'post' | 'reel';
  is_video: boolean;
  video_url?: string;
  display_url: string;
  thumbnail_url: string;
  owner: {
    id: string;
    username: string;
    full_name?: string;
    profile_pic_url?: string;
    is_verified?: boolean;
  };
  video_duration?: number;
  taken_at_timestamp?: number;
}

export interface InstagramApiResponse {
  success: boolean;
  data?: InstagramContent;
  error?: string;
  message?: string;
}

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Extract shortcode from the URL
export function extractShortcode(url: string): string | null {
  try {
    const p = new URL(url).pathname;
    const parts = p.split('/').filter(Boolean);
    if (['p', 'reel', 'reels', 'tv'].includes(parts[0]) && parts[1]) return parts[1];
  } catch {}
  return null;
}

function unescapeJsonString(raw: string): string {
  try {
    return JSON.parse(`"${raw.replace(/"/g, '\\"')}"`);
  } catch {
    return raw.replace(/\\u0026/g, '&').replace(/\\\//g, '/');
  }
}

function mapGraphqlMedia(media: any, shortcode: string): InstagramContent {
  return {
    id: media.id || shortcode,
    shortcode: media.shortcode || shortcode,
    type: media.product_type === 'clips' ? 'reel' : 'post',
    is_video: Boolean(media.is_video),
    video_url: media.video_url,
    display_url: media.display_url || media.thumbnail_src || '',
    thumbnail_url: media.thumbnail_src || media.display_url || '',
    owner: {
      id: media.owner?.id || '',
      username: media.owner?.username || 'instagram',
      full_name: media.owner?.full_name,
      profile_pic_url: media.owner?.profile_pic_url,
      is_verified: media.owner?.is_verified,
    },
    video_duration: media.video_duration,
    taken_at_timestamp: media.taken_at_timestamp,
  };
}

async function fetchFromGraphql(shortcode: string): Promise<InstagramContent | null> {
  const body = new URLSearchParams({
    av: '0',
    __d: 'www',
    __user: '0',
    __a: '1',
    __req: 'b',
    variables: JSON.stringify({ shortcode }),
    doc_id: '8845758582119845',
  });

  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Content-Type': 'application/x-www-form-urlencoded',
    Origin: 'https://www.instagram.com',
    Referer: `https://www.instagram.com/reel/${shortcode}/`,
    'X-IG-App-ID': '936619743392459',
    'X-FB-Friendly-Name': 'PolarisPostActionLoadPostQueryQuery',
  };

  if (process.env.INSTAGRAM_COOKIE) {
    headers.Cookie = process.env.INSTAGRAM_COOKIE;
    const csrf = process.env.INSTAGRAM_COOKIE.match(/csrftoken=([^;]+)/)?.[1];
    if (csrf) headers['X-CSRFToken'] = csrf;
  }

  const resp = await fetch('https://www.instagram.com/graphql/query', {
    method: 'POST',
    headers,
    body,
  });
  if (!resp.ok) return null;

  const json = (await resp.json()) as any;
  const media = json?.data?.xdt_shortcode_media;
  return media ? mapGraphqlMedia(media, shortcode) : null;
}

async function fetchFromEmbed(shortcode: string): Promise<InstagramContent | null> {
  const resp = await fetch(`https://www.instagram.com/p/${shortcode}/embed/captioned/`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
  });
  if (!resp.ok) return null;
  const html = await resp.text();

  const videoMatch = html.match(/"video_url":"([^"]+)"/);
  const displayMatch = html.match(/"display_url":"([^"]+)"/);
  const imgTagMatch = html.match(/class="EmbeddedMediaImage"[^>]+src="([^"]+)"/);
  const usernameMatch = html.match(/"username":"([^"]+)"/) || html.match(/class="UsernameText"[^>]*>([^<]+)</);

  const videoUrl = videoMatch ? unescapeJsonString(videoMatch[1]) : undefined;
  const displayUrl = displayMatch
    ? unescapeJsonString(displayMatch[1])
    : imgTagMatch
      ? imgTagMatch[1].replace(/&amp;/g, '&')
      : '';

  if (!videoUrl && !displayUrl) return null;

  return {
    id: shortcode,
    shortcode,
    type: videoUrl ? 'reel' : 'post',
    is_video: Boolean(videoUrl),
    video_url: videoUrl,
    display_url: displayUrl,
    thumbnail_url: displayUrl,
    owner: {
      id: '',
      username: usernameMatch ? usernameMatch[1] : 'instagram',
    },
  };
}

async function fetchFromMeta(shortcode: string): Promise<InstagramContent | null> {
  const resp = await fetch(`https://www.instagram.com/reel/${shortcode}/`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
  });
  if (!resp.ok) return null;
  const html = await resp.text();

  const ogVideo = html.match(/<meta[^>]+property="og:video"[^>]+content="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&');
  const ogImage = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&');

  if (!ogVideo && !ogImage) return null;

  return {
    id: shortcode,
    shortcode,
    type: ogVideo ? 'reel' : 'post',
    is_video: Boolean(ogVideo),
    video_url: ogVideo,
    display_url: ogImage || '',
    thumbnail_url: ogImage || '',
    owner: {
      id: '',
      username: 'instagram',
    },
  };
}

async function fetchFromPuppeteer(shortcode: string): Promise<InstagramContent | null> {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.setUserAgent(USER_AGENT);

    let gqlMedia: any = null;
    page.on('response', async (resp) => {
      if (gqlMedia) return;
      const url = resp.url();
      if (url.includes('/graphql/query') || url.includes('/api/v1/media')) {
        try {
          const json = (await resp.json()) as any;
          if (json?.data?.xdt_shortcode_media) {
            gqlMedia = json.data.xdt_shortcode_media;
          }
        } catch {}
      }
    });

    for (const targetUrl of [
      `https://www.instagram.com/p/${shortcode}/embed/captioned/`,
      `https://www.instagram.com/reel/${shortcode}/`,
    ]) {
      await page.goto(targetUrl, { waitUntil: 'networkidle2', timeout: 20000 }).catch(() => {});
      if (gqlMedia) return mapGraphqlMedia(gqlMedia, shortcode);

      const extracted = await page.evaluate(() => {
        const doc = (globalThis as any).document;
        const video = doc.querySelector('video');
        const videoSrc = video?.src || video?.querySelector('source')?.getAttribute('src') || '';
        const poster = video?.getAttribute('poster') || '';
        const embedImg = doc.querySelector('img.EmbeddedMediaImage');
        const fallbackImg = Array.from(doc.querySelectorAll('img')).find((img: any) => {
          const src = img.src || '';
          return src.includes('cdninstagram.com') && !src.includes('static.cdninstagram.com') && img.naturalWidth > 150;
        }) as any;
        const displayUrl = embedImg?.src || poster || fallbackImg?.src || '';
        const username =
          doc.querySelector('.UsernameText')?.textContent?.trim() ||
          doc.querySelector('a.Username')?.textContent?.trim() ||
          'instagram';
        return { videoSrc, displayUrl, username };
      });

      if (extracted.videoSrc || extracted.displayUrl) {
        return {
          id: shortcode,
          shortcode,
          type: extracted.videoSrc ? 'reel' : 'post',
          is_video: Boolean(extracted.videoSrc),
          video_url: extracted.videoSrc || undefined,
          display_url: extracted.displayUrl,
          thumbnail_url: extracted.displayUrl,
          owner: {
            id: '',
            username: extracted.username,
          },
        };
      }
    }

    return null;
  } finally {
    await browser.close();
  }
}

export async function fetchInstagramPost(shortcode: string): Promise<InstagramApiResponse> {
  try {
    const data =
      (await fetchFromGraphql(shortcode)) ||
      (await fetchFromEmbed(shortcode)) ||
      (await fetchFromMeta(shortcode)) ||
      (await fetchFromPuppeteer(shortcode));

    if (!data) {
      return {
        success: false,
        error: 'FETCH_FAILED',
        message: 'Instagram blocked unauthenticated access (login/cookie required or post is private).',
      };
    }

    return { success: true, data };
  } catch (err: any) {
    return {
      success: false,
      error: 'FETCH_FAILED',
      message: err.message || 'Unknown error',
    };
  }
}

const ALLOWED_MEDIA_HOST_SUFFIXES = ['.cdninstagram.com', '.fbcdn.net', '.instagram.com'];

function isAllowedInstagramCdnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_MEDIA_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

function sanitizeFilename(name: string | undefined, fallback: string): string {
  if (!name) return fallback;
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  return cleaned || fallback;
}

export async function downloadInstagramMedia(
  mediaUrl: string,
  res: Response,
  filename?: string,
  inline = false
): Promise<void> {
  if (!isAllowedInstagramCdnUrl(mediaUrl)) {
    res.status(400).json({
      success: false,
      error: 'INVALID_MEDIA_URL',
      message: 'Only HTTPS Instagram CDN URLs are allowed',
    });
    return;
  }

  try {
    const resp = await fetch(mediaUrl, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'error',
    });
    if (!resp.ok || !resp.body) {
      res.status(502).send('Download failed');
      return;
    }
    const contentType = resp.headers.get('Content-Type') || 'application/octet-stream';
    const ext = contentType.includes('video') ? 'mp4' : 'jpg';
    const safeFilename = sanitizeFilename(filename, `instagram.${ext}`);
    if (!inline) {
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    }
    res.setHeader('Content-Type', contentType);
    const length = resp.headers.get('Content-Length');
    if (length) res.setHeader('Content-Length', length);

    const nodeStream = Readable.fromWeb(resp.body as any);
    nodeStream.pipe(res);
  } catch (err: any) {
    console.error('Instagram media download error:', err?.message || err);
    res.status(500).send('Download error');
  }
}
