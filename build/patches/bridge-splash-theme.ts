import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/splash/theme.ts',
  edits: [
    {
      find: "import { applyPageTheme, readStoredTheme, resolveAppTheme } from '@/app/settings/theme'\n",
      replace: `import { applyPageTheme, readStoredTheme, resolveAppTheme } from '@/app/settings/theme'
import { hostColorScheme } from '@/orca/host.ts'
import { onHostColorScheme } from '@/orca/theme.ts'
`,
    },
    {
      find: `applyPageTheme(
  resolveAppTheme(readStoredTheme(), matchMedia('(prefers-color-scheme: dark)').matches)
)`,
      replace: `applyPageTheme(resolveAppTheme(readStoredTheme(), hostColorScheme() === 'dark'))
// Orca's theme may arrive after this script; the app's own theme takes over once it loads.
const stopFollowing = onHostColorScheme((scheme) => {
  if (document.documentElement.dataset.themeSetting) stopFollowing()
  else applyPageTheme(resolveAppTheme(readStoredTheme(), scheme === 'dark'))
})`,
    },
  ],
};
