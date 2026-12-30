import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/slides/present/PresentButton.vue',
  edits: [
    {
      find: `import { openPresenterWindow } from '@/app/editor/present/window'
`,
      replace: '',
    },
    {
      find: `
/** Presents with the presenter's window beside the deck. */
function presentWithNotes() {
  if (!store.present(currentSlide())) return
  const presentation = store.state.presentation
  if (presentation) openPresenterWindow(presentation.id, messages.value.presenterView)
}
`,
      replace: '',
    },
    {
      find: `        <DropdownMenuItem
          :class="menuUI.item({ justify: 'start' })"
          data-test-id="slides-present-notes"
          @select="presentWithNotes"
        >
          <icon-lucide-notebook-text :class="menuUI.icon()" />
          {{ messages.presentWithNotes }}
        </DropdownMenuItem>
`,
      replace: '',
    },
  ],
};
