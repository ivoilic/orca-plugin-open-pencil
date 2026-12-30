import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/editor/WorkspacePill.vue',
  edits: [
    {
      find: `  chatOpen = false,
`,
      replace: '',
    },
    {
      find: `  /** Whether the AI chat floats over the canvas, which the pill opens and closes. */
`,
      replace: '',
    },
    {
      find: `  chatOpen?: boolean
`,
      replace: '',
    },
    {
      find: `  toggleChat: []
`,
      replace: '',
    },
    {
      find: `    <IconButton
      v-if="mode === 'collapsed'"
      toggle
      :active="chatOpen"
      :label="chatOpen ? editor.closeChat : editor.openChat"
      data-test-id="editor-toggle-chat"
      @click="emit('toggleChat')"
    >
      <icon-lucide-sparkles class="size-3.5" />
    </IconButton>
`,
      replace: '',
    },
  ],
};
