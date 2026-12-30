import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'index.html',
  edits: [
    {
      find: `    <link rel="icon" href="/favicon.ico" sizes="any" />
    <link rel="icon" type="image/png" sizes="96x96" href="/brand/favicon-96x96.png" />
    <link rel="icon" type="image/svg+xml" href="/brand/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
`,
      replace: '',
    },
  ],
};
