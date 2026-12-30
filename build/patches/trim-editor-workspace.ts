import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/editor/EditorWorkspace.vue',
  edits: [
    {
      find: 'import { floatingChatOpen, propertiesTab }',
      replace: 'import { propertiesTab }',
    },
    {
      find: `import FloatingChat from '@/components/chat/FloatingChat.vue'
`,
      replace: '',
    },
    {
      find: `/** Whether the AI chat floats over the canvas while the panels are hidden; Toggle AI chat opens it too. */
`,
      replace: '',
    },
    {
      find: `const floatingChat = floatingChatOpen(store)
`,
      replace: '',
    },
    {
      find: `                :chat-open="floatingChat"
`,
      replace: '',
    },
    {
      find: `                @toggle-chat="floatingChat = !floatingChat"
`,
      replace: '',
    },
    {
      find: `              <FloatingChat v-if="!canvasAlone && floatingChat" @close="floatingChat = false" />
`,
      replace: '',
    },
  ],
};
