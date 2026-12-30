import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/editor/fonts/index.ts',
  edits: [
    {
      find: "import { watch } from 'vue'",
      replace: "import { computed, watch } from 'vue'",
    },
    {
      find: `export const DEFAULT_ONLINE_FONTS = true
export const onlineFontsEnabled = useLocalStorage('op-online-fonts-enabled', DEFAULT_ONLINE_FONTS)`,
      replace: `export const DEFAULT_ONLINE_FONTS = false
export const onlineFontsEnabled = computed(() => DEFAULT_ONLINE_FONTS)`,
    },
  ],
};
