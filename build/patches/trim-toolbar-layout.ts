import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/editor/toolbar/layout.ts',
  edits: [
    {
      find: `export const TOOLBAR_ACTIONS = ['insert-icon'] as const
export type ToolbarAction = (typeof TOOLBAR_ACTIONS)[number]`,
      replace: `export type ToolbarAction = 'insert-icon'
export const TOOLBAR_ACTIONS: readonly ToolbarAction[] = []`,
    },
  ],
};
