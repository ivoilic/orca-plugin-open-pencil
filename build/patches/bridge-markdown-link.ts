import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/markdown/MarkdownLink.vue',
  edits: [
    {
      find: "import AppConfirmationDialog from '@/components/ui/dialog/AppConfirmationDialog.vue'\n",
      replace:
        "import AppConfirmationDialog from '@/components/ui/dialog/AppConfirmationDialog.vue'\nimport { openExternal } from '@/orca/links.ts'\n",
    },
    {
      find: "  if (href) window.open(href, '_blank', 'noopener,noreferrer')",
      replace: '  if (href) void openExternal(href)',
    },
  ],
};
