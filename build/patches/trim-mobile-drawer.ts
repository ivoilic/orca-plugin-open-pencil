import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/MobileDrawer.vue',
  edits: [
    {
      find: `import ChatPanel from '@/components/chat/ChatPanel.vue'
`,
      replace: '',
    },
    {
      find: `  if (store.state.activeRibbonTab === 'ai') return 'ai'
`,
      replace: '',
    },
    {
      find: "type DrawerTab = 'layers' | 'design' | 'code' | 'ai'",
      replace: "type DrawerTab = 'layers' | 'design' | 'code'",
    },
    {
      find: "if (tab === 'code' || tab === 'ai') {",
      replace: "if (tab === 'code') {",
    },
    {
      find: `
          <TabsTrigger
            data-test-id="mobile-ribbon-ai"
            value="ai"
            class="flex h-full cursor-pointer items-center justify-center px-3 transition-colors outline-none select-none data-[state=active]:text-primary"
            @click="toggleTab('ai')"
          >
            <icon-lucide-sparkles class="size-4" />
          </TabsTrigger>
`,
      replace: '',
    },
    {
      find: `
        <TabsContent value="ai" class="mt-0 h-full data-[state=inactive]:hidden">
          <div data-test-id="mobile-drawer-ai" class="flex h-full flex-col">
            <ChatPanel />
          </div>
        </TabsContent>
`,
      replace: '',
    },
  ],
};
