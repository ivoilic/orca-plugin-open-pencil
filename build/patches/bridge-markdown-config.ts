import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/shell/markdown/config.ts',
  edits: [
    {
      find: "export const MARKDOWN_ORIGIN = IS_BROWSER ? window.location.origin : 'http://localhost/'",
      replace: `export const MARKDOWN_ORIGIN = !IS_BROWSER
  ? 'http://localhost/'
  : window.location.origin === 'null'
    ? 'https://openpencil-orca.invalid'
    : window.location.origin`,
    },
  ],
};
