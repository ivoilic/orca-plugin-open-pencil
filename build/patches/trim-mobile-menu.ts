import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/MobileHud/context.ts',
  edits: [
    {
      find: `import IconFilePlus from '~icons/lucide/file-plus'
`,
      replace: '',
    },
    {
      find: `import IconFolderOpen from '~icons/lucide/folder-open'
`,
      replace: '',
    },
    {
      find: `import { isCloudBinding, openCloudShare, saveDocument } from '@/app/cloud/integration'
`,
      replace: '',
    },
    {
      find: `import { saveWithFeedback } from '@/app/document/io/save/feedback'
`,
      replace: '',
    },
    {
      find: `import { useNotificationMessages } from '@/app/i18n/notifications'
`,
      replace: '',
    },
    {
      find: `import { useSendLink } from '@/app/shell/share/link'
`,
      replace: '',
    },
    {
      find: `import { toast } from '@/app/shell/ui'
`,
      replace: '',
    },
    {
      find: `import { createTab, getTabForStore } from '@/app/tabs'
`,
      replace: '',
    },
    {
      find: `import { getShareURL } from '@/constants'
`,
      replace: '',
    },
    {
      find: `  const { send } = useSendLink()
`,
      replace: '',
    },
    {
      find: `  const notifications = useNotificationMessages()
`,
      replace: '',
    },
    {
      find: "import { openFileDialog } from '@/app/shell/menu/use'",
      replace: "import { createSaveMenuActions } from '@/app/shell/menu/save-actions'",
    },
    {
      find: `  const menuItems = computed<MenuAction[]>(() => [
    {
      icon: IconFilePlus,
      label: menu.value.new,
      action: () => createTab()
    },
    { icon: IconFolderOpen, label: menu.value.open, action: () => void openFileDialog() },
    {
      icon: IconSave,
      label: menu.value.save,
      action: () =>
        void saveWithFeedback(() => saveDocument(store), {
          key: store,
          isOpen: () => getTabForStore(store) !== undefined,
          hasUnsavedChanges: () => store.hasUnsavedChanges()
        })
    },
`,
      replace: `  const saving = createSaveMenuActions()
  const menuItems = computed<MenuAction[]>(() => [
    { icon: IconSave, label: menu.value.save, action: saving.save },
    { icon: IconSave, label: menu.value.saveAs, action: saving['save-as'] },
`,
    },
    {
      find: `  /**
   * Shares the document. A Cloud document opens its share dialog, where its server decides who
   * may open it. Anything else goes into a room, shared first if it is not in one, never a room it
   * opened, and its link goes out through the system share sheet, or is copied without one.
   */
  async function share() {
    // A Cloud document shares through its server; signed out, there is nothing to open yet.
    if (isCloudBinding(store.getStorageBinding())) {
      openCloudShare(store)
      return
    }
    if (!collab) return
    const roomId = collabState.value.roomId ?? collab.shareCurrentDoc()
    if (!roomId) return
    const sent = await send(getShareURL(roomId), store.state.documentName)
    if (sent === 'copied') toast.info(notifications.value.linkCopied)
  }`,
      replace: '  const share = (): void => undefined',
    },
  ],
};
