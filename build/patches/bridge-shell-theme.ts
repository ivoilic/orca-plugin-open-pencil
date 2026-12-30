import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/shell/theme.ts',
  edits: [
    {
      find: "import { useLocalStorage, usePreferredDark } from '@vueuse/core'\nimport { computed, watch } from 'vue'",
      replace:
        "import { useLocalStorage } from '@vueuse/core'\nimport { computed, ref, watch } from 'vue'",
    },
    {
      find: "import { ACCENT_TOKENS, type AccentPalette } from '@/app/shell/accent/palette'\n",
      replace: `import { ACCENT_TOKENS, type AccentPalette } from '@/app/shell/accent/palette'
import { hostColorScheme } from '@/orca/host.ts'
import { onHostColorScheme } from '@/orca/theme.ts'
`,
    },
    {
      find: 'const prefersDark = usePreferredDark()\n',
      replace: `const prefersDark = ref(hostColorScheme() === 'dark')
onHostColorScheme((scheme) => {
  prefersDark.value = scheme === 'dark'
})
`,
    },
  ],
};
