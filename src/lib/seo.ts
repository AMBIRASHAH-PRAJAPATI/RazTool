import type { MetaDescriptor } from 'react-router';

const DEFAULT_SITE_URL = 'https://razwebtools.pages.dev';
const rawSiteUrl = (import.meta.env.VITE_SITE_URL || '').trim().replace(/\/$/, '');
const isLocalOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawSiteUrl);

export const SITE_URL =
  import.meta.env.PROD && isLocalOrigin
    ? DEFAULT_SITE_URL
    : rawSiteUrl || DEFAULT_SITE_URL;

interface RouteMetaInput {
  title: string;
  description: string;
  path: string;
  keywords?: string[];
  noIndex?: boolean;
  imageAlt?: string;
}

/** Ensures canonical, OG, and sitemap URLs match Cloudflare Pages' trailing-slash routes. */
export function withTrailingSlash(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return clean.endsWith('/') ? clean : `${clean}/`;
}

/**
 * Builds React Router v7 meta descriptors including Open Graph, Twitter, and canonical link.
 */
export function buildRouteMeta({
  title,
  description,
  path,
  keywords,
  noIndex = false,
  imageAlt = 'RazWebTools — Private local browser tools for PDF, Office, Image, Audio & Video',
}: RouteMetaInput): MetaDescriptor[] {
  const normalizedPath = withTrailingSlash(path);
  const canonicalUrl = `${SITE_URL}${normalizedPath}`;
  const ogImageUrl = `${SITE_URL}/og-image.png`;

  return [
    { title },
    { name: 'description', content: description },
    ...(keywords && keywords.length > 0 ? [{ name: 'keywords', content: keywords.join(', ') }] : []),
    { name: 'robots', content: noIndex ? 'noindex, nofollow' : 'index, follow' },
    { tagName: 'link', rel: 'canonical', href: canonicalUrl },
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: 'RazWebTools' },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:url', content: canonicalUrl },
    { property: 'og:image', content: ogImageUrl },
    { property: 'og:image:type', content: 'image/png' },
    { property: 'og:image:width', content: '1200' },
    { property: 'og:image:height', content: '630' },
    { property: 'og:image:alt', content: imageAlt },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:url', content: canonicalUrl },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description },
    { name: 'twitter:image', content: ogImageUrl },
  ];
}
