import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/shell/support/render.ts',
  edits: [
    {
      find: "import { IS_TAURI } from '@open-pencil/core/constants'\n",
      replace: `import { openExternal } from '@/orca/links.ts'

import appIcon from '../../../../public/brand/app-icon.svg?url'
`,
    },
    {
      find: `  // The desktop WebView must not navigate away from the app; hand links to the OS.
  if (!IS_TAURI) return
  event.preventDefault()
  void import('@tauri-apps/plugin-opener').then(({ openUrl }) => openUrl(href))
`,
      replace: `  event.preventDefault()
  void openExternal(href)
`,
    },
    { find: "  icon.src = '/brand/app-icon.svg'", replace: '  icon.src = appIcon' },
  ],
};
