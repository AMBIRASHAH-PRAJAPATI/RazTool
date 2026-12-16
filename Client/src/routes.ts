import { type RouteConfig, index, route } from '@react-router/dev/routes';

export default [
  index('page/home.tsx'),
  route('tools', 'page/tools.tsx'),
  route('tools/:slug', 'page/toolDetail.tsx'),
  route('youtube', 'page/youtube.tsx'),
  route('instagram', 'page/instagram.tsx'),
  route('extension', 'page/extension.tsx'),
  route('legal', 'page/legal.tsx'),
  route('404', 'page/notFound.tsx'),
  route('*', 'page/notFound.tsx', { id: 'catch-all' }),
] satisfies RouteConfig;
