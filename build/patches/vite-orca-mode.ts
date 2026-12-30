import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'vite/modes.ts',
  edits: [
    {
      find: "import { resolve } from 'node:path'\n",
      replace: "import { resolve } from 'node:path'\nimport process from 'node:process'\n",
    },
    {
      find: 'const BUILD_MODES = {\n',
      replace: `const BUILD_MODES = {
  // \`--mode orca\`: the editor alone, served from relative paths inside an Orca plugin frame.
  orca: {
    pages: { main: EDITOR_PAGE },
    outDir: process.env.OPENPENCIL_ORCA_OUT_DIR ?? 'dist-orca',
    base: './',
    publicDir: false,
    sourcemaps: false,
    automation: false,
    cloudSite: false,
    plugins: () => [openPencilPwaPlugin({ disable: true })]
  },
`,
    },
  ],
};
