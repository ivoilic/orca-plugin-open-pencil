import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/EditorCanvas.vue',
  edits: [
    {
      find: "import { useAIChat } from '@/app/ai/chat/use'",
      replace: "import { propertiesTab } from '@/app/ai/chat/panel'",
    },
    {
      find: `const { activeTab: propertiesTab } = useAIChat()
`,
      replace: '',
    },
  ],
};
