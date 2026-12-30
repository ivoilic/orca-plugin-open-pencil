import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/commands/CommandPalette.vue',
  edits: [
    {
      find: "import { matchesKeyboardEvent, type HotkeyChord } from '@tanstack/hotkeys'",
      replace: "import { matchesKeyboardEvent } from '@tanstack/hotkeys'",
    },
    {
      find: `import { IS_BROWSER } from '@/constants'
`,
      replace: `import { IS_BROWSER } from '@/constants'
import { COMMAND_PALETTE_SHORTCUT } from '@/orca/trim.ts'
`,
    },
    {
      find: `const COMMAND_PALETTE_SHORTCUT: HotkeyChord = 'Mod+K'

`,
      replace: '',
    },
  ],
};
