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
    const siteUrl = (process.env.VITE_SITE_URL || env.VITE_SITE_URL || 'https://raztool.pages.dev').replace(/\/$/, '');
    const allPaths = getSitemapPaths();
    const urlEntries = allPaths
      .map((p) => {
        const normalized = p.endsWith('/') ? p : `${p}/`;
        return `  <url><loc>${siteUrl}${normalized}</loc></url>`;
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
