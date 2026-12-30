import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/settings/dialog.ts',
  edits: [
    {
      find: `import { ref } from 'vue'
`,
      replace: `import { ref } from 'vue'

import { isHiddenSettingsSection } from '@/orca/trim.ts'
`,
    },
    {
      find: `export function openSettingsDialog(section?: SettingsSection, anchor?: SettingsAnchor): void {
`,
      replace: `export function openSettingsDialog(requested?: SettingsSection, anchor?: SettingsAnchor): void {
  const section = requested && isHiddenSettingsSection(requested) ? 'general' : requested
`,
    },
  ],
};
