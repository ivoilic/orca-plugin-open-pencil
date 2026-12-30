import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/settings/editor/EditorSettingsPanel.vue',
  edits: [
    {
      find: `import ImportSettingsSection from './ImportSettingsSection.vue'
`,
      replace: '',
    },
    {
      find: `      <ImportSettingsSection />
`,
      replace: '',
    },
  ],
};
