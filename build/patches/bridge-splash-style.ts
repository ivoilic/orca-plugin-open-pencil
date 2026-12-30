import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/splash/style.css',
  edits: [
    {
      find: "url('/brand/app-icon.svg')",
      replace: "url('../../public/brand/app-icon.svg?inline')",
    },
  ],
};
