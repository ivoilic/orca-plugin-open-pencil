import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'packages/vue/src/editor/keyboard/reserved.ts',
  edits: [
    {
      find: `  'J',
  'K',
  'L',
  'N',
  'O',
  'S',
  'T',
  'W',
`,
      replace: `  'L',
`,
    },
    {
      find: `  'Mod+Alt+K'
]`,
      replace: `  'Mod+Alt+K',
  'Mod+Shift+K',
  'Mod+Shift+S'
]`,
    },
  ],
};
