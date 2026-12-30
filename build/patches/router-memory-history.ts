import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/router.ts',
  edits: [
    {
      find: "import { createRouter, createWebHistory } from 'vue-router'",
      replace: "import { createMemoryHistory, createRouter } from 'vue-router'",
    },
    {
      find: 'history: createWebHistory(),',
      replace: 'history: createMemoryHistory(),',
    },
  ],
};
