import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/shell/menu/schema/index.ts',
  edits: [
    {
      find: "import { ARRANGE_MENU } from './arrange'",
      replace: `import { trimMenu, trimMenuItems } from '@/orca/trim.ts'

import { ARRANGE_MENU } from './arrange'`,
    },
    {
      find: 'export const APP_MENU_SCHEMA = [',
      replace: 'export const APP_MENU_SCHEMA = trimMenu([',
    },
    {
      find: '] satisfies AppMenuGroupSchema[]',
      replace: '] satisfies AppMenuGroupSchema[])',
    },
    {
      find: 'export const APP_MENU_APP_ITEMS = [',
      replace: 'export const APP_MENU_APP_ITEMS = trimMenuItems([',
    },
    {
      find: '] satisfies AppMenuActionItem[]',
      replace: '] satisfies AppMenuActionItem[])',
    },
  ],
};
