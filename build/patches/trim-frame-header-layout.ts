import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/editor/frame-header/layout.ts',
  edits: [
    {
      find: 'export type FrameHeaderEntry',
      replace: `const FRAME_HEADER_ACTIONS = TITLE_ACTIONS.filter((action) => action !== 'chat')

export type FrameHeaderEntry`,
    },
    {
      find: `  actions: [...TITLE_ACTIONS],
  visibility: { play: 'always', export: 'off', chat: 'hover', more: 'hover' }`,
      replace: `  actions: [...FRAME_HEADER_ACTIONS],
  visibility: { play: 'always', export: 'off', chat: 'off', more: 'hover' }`,
    },
    {
      find: 'completeOrder(stored.actions, TITLE_ACTIONS)',
      replace: 'completeOrder(stored.actions, FRAME_HEADER_ACTIONS)',
    },
    {
      find: '  for (const action of TITLE_ACTIONS) {',
      replace: '  for (const action of FRAME_HEADER_ACTIONS) {',
    },
  ],
};
