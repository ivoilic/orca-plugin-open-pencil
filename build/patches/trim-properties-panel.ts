import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/PropertiesPanel.vue',
  edits: [
    {
      find: "import { useAIChat } from '@/app/ai/chat/use'",
      replace: "import { propertiesTab as activeTab } from '@/app/ai/chat/panel'",
    },
    {
      find: `import ChatPanel from '@/components/chat/ChatPanel.vue'
`,
      replace: '',
    },
    {
      find: `const { activeTab } = useAIChat()
`,
      replace: '',
    },
    {
      find: `        <TabsTrigger value="ai" data-test-id="properties-tab-ai" :class="tabStyles.trigger()">
          <icon-lucide-sparkles :class="tabStyles.icon()" aria-hidden="true" />
          <span :class="tabStyles.label()">{{ panels.ai }}</span>
        </TabsTrigger>
`,
      replace: '',
    },
    {
      find: `
      <TabsContent
        value="ai"
        class="flex min-h-0 flex-1 flex-col"
        :force-mount="true"
        :hidden="activeTab !== 'ai'"
      >
        <ChatPanel />
      </TabsContent>
`,
      replace: '',
    },
  ],
};
