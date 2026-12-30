import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/shell/keyboard/registry.ts',
  edits: [
    {
      find: `import { appMenuShortcut } from '@/app/shell/menu/shortcut'
`,
      replace: `import { appMenuShortcut } from '@/app/shell/menu/shortcut'
import { isUnboundMenuShortcut } from '@/orca/trim.ts'
`,
    },
    {
      find: `  const menuKeys = (id: string) => {
`,
      replace: `  const menuKeys = (id: string): EditorShortcut['keys'] => {
    if (isUnboundMenuShortcut(id)) return []
`,
    },
  ],
};
