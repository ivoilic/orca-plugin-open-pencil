import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/document/io/browser.ts',
  edits: [
    {
      find: `/** How long a download's link stays after its click: long enough for the browser to start it. */
const DOWNLOAD_LINK_LIFETIME_MS = 100
`,
      replace: "import { saveFileInBackground } from '@/orca/files.ts'\n",
    },
    {
      find: `  // A copy, not \`data.buffer\`: a view would download the whole buffer it looks into.
  const blob = data instanceof Blob ? data : new Blob([data.slice()], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  setTimeout(() => {
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }, DOWNLOAD_LINK_LIFETIME_MS)
`,
      replace: '  saveFileInBackground(data, filename, mime)\n',
    },
  ],
};
