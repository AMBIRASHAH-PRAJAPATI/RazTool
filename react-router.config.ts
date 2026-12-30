import { copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Config } from '@react-router/dev/config';
import { loadEnv } from 'vite';
import { getPrerenderPaths, getSitemapPaths } from './src/data/toolsCatalog';

export default {
  appDirectory: 'src',
  ssr: false,
  prerender: getPrerenderPaths(),
  buildEnd({ reactRouterConfig }) {
    const clientDir = resolve(reactRouterConfig.buildDirectory, 'client');
    const src404 = resolve(clientDir, '404/index.html');
    const dest404 = resolve(clientDir, '404.html');
    if (existsSync(src404)) {
      copyFileSync(src404, dest404);
    }

    const env = loadEnv(process.env.NODE_ENV || 'production', process.cwd(), 'VITE_');
    const rawSiteUrl = (process.env.VITE_SITE_URL || env.VITE_SITE_URL || '').trim().replace(/\/$/, '');
    const isLocalOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawSiteUrl);
    const siteUrl = rawSiteUrl && !isLocalOrigin ? rawSiteUrl : 'https://razwebtools.pages.dev';
    const lastmod = new Date().toISOString().slice(0, 10);
    const allPaths = getSitemapPaths();
    const urlEntries = allPaths
      .map((p) => {
        const normalized = p.endsWith('/') ? p : `${p}/`;
        const changefreq = normalized === '/' || normalized === '/tools/' ? 'weekly' : 'monthly';
        const priority =
          normalized === '/' ? '1.0' : normalized === '/tools/' ? '0.9' : normalized === '/legal/' ? '0.4' : '0.8';
        return `  <url><loc>${siteUrl}${normalized}</loc><lastmod>${lastmod}</lastmod><changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`;
      })
      .join('\n');

    writeFileSync(
      resolve(clientDir, 'sitemap.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries}\n</urlset>\n`,
      'utf8'
    );
    writeFileSync(
      resolve(clientDir, 'robots.txt'),
      `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`,
      'utf8'
    );
  },
} satisfies Config;
