import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/canvas/frame-header/use.ts',
  edits: [
    {
      find: `import { useViewportKind } from '@open-pencil/vue/editor/viewport-kind'
`,
      replace: '',
    },
    {
      find: `import { mentionSelectionInChat } from '@/app/ai/chat/mention-request'
`,
      replace: '',
    },
    {
      find: `  const { isMobile } = useViewportKind()
`,
      replace: '',
    },
    {
      find: 'chat: () => mentionSelectionInChat(store, isMobile.value)',
      replace: 'chat: () => undefined',
    },
  ],
};
