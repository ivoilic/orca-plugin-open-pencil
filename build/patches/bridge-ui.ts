import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/shell/ui.ts',
  edits: [
    { find: "import { invoke } from '@tauri-apps/api/core'\n", replace: '' },
    {
      find: "import { isTauri } from '@/app/tauri/env'\n",
      replace: "import { openExternal } from '@/orca/links.ts'\n",
    },
    {
      find: `  if (isTauri()) {
    // An app command, so native tests can read the address instead of opening a browser.
    await invoke('open_external_url', { url })
  } else {
    // Without an opener, the page cannot navigate the editor's tab.
    window.open(url, '_blank', 'noopener,noreferrer')
  }
`,
      replace: '  await openExternal(url)\n',
    },
  ],
};
