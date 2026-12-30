import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/editor/ZoomDropdown.vue',
  edits: [
    {
      find: `function toggleRemoteCursors() {
  store.state.showRemoteCursors = !store.state.showRemoteCursors
  store.requestRepaint()
}

`,
      replace: '',
    },
    {
      find: `          <DropdownMenuItem :class="itemCls" @select.prevent="toggleRemoteCursors">
            <icon-lucide-check
              v-if="store.state.showRemoteCursors"
              class="absolute inset-s-2 size-3.5"
            />
            <span class="flex-1">{{ panels.multiplayerCursors }}</span>
            <AppShortcutText>{{
              appMenuShortcutLabel('view-multiplayer-cursors')
            }}</AppShortcutText>
          </DropdownMenuItem>
`,
      replace: '',
    },
  ],
};
