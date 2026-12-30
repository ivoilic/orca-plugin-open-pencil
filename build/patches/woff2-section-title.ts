import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'packages/core/src/constants.ts',
  edits: [
    {
      find: "export const SECTION_TITLE_FONT_URL = '/Inter-SemiBold.ttf'",
      replace: "export const SECTION_TITLE_FONT_URL = '/Inter-SemiBold.woff2'",
    },
  ],
};
