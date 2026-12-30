import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/editor/fonts/browser-fetch.ts',
  edits: [
    {
      find: `const ALLOWED_WEB_FONT_HOSTS = new Set([
  'api.fontsource.org',
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.google.com',
  'fonts.gstatic.com'
])`,
      replace: 'const ALLOWED_WEB_FONT_HOSTS = new Set<string>()',
    },
  ],
};
