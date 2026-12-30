import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/MobileHud/MobileHud.vue',
  edits: [
    {
      find: `import MobilePresencePopover from '@/components/MobileHud/MobilePresencePopover.vue'
`,
      replace: '',
    },
    {
      find: `import MobileShareButton from '@/components/MobileHud/MobileShareButton.vue'
`,
      replace: '',
    },
    {
      find: `      <MobilePresencePopover />
`,
      replace: '',
    },
    {
      find: `      <MobileShareButton />
`,
      replace: '',
    },
  ],
};
