import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/shell/memory/release.ts',
  edits: [
    {
      find: `import { releaseFinishedRunCopies } from '@/app/ai/reply/run'
`,
      replace: '',
    },
    {
      find: `    releaseFinishedRunCopies(store)
`,
      replace: '',
    },
  ],
};
