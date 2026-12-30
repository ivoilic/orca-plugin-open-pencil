import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/ai/chat/panel.ts',
  edits: [
    {
      find: "import { getActiveEditorStoreOrNull, type EditorStore } from '@/app/editor/active-store'",
      replace: "import type { EditorStore } from '@/app/editor/active-store'",
    },
    {
      find: `  propertiesTab.value = 'ai'
}`,
      replace: '}',
    },
    {
      find: `export function openChat(store: EditorStore, mobile: boolean): void {
  if (mobile) {
    store.state.activeRibbonTab = 'ai'
    if (store.state.mobileDrawerSnap === 'closed') store.state.mobileDrawerSnap = 'half'
  } else if (!store.state.showUI) {
    floatingChatOpen(getActiveEditorStoreOrNull() ?? store).value = true
  } else showChatPanel()
}`,
      replace: 'export function openChat(_store: EditorStore, _mobile: boolean): void {}',
    },
    {
      find: `export function toggleChatPanel(store: EditorStore, mobile: boolean): void {
  if (mobile) {
    store.state.activeRibbonTab = store.state.activeRibbonTab === 'ai' ? 'panels' : 'ai'
    if (store.state.mobileDrawerSnap === 'closed') store.state.mobileDrawerSnap = 'half'
    return
  }
  if (!store.state.showUI) {
    // \`store\` may be the active-store proxy; the flag belongs to the document itself.
    const open = floatingChatOpen(getActiveEditorStoreOrNull() ?? store)
    open.value = !open.value
    return
  }
  propertiesTab.value = propertiesTab.value === 'ai' ? 'design' : 'ai'
}`,
      replace: 'export function toggleChatPanel(_store: EditorStore, _mobile: boolean): void {}',
    },
  ],
};
