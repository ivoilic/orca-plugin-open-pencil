import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/document/io/save/actions.ts',
  edits: [
    { find: '    const downloadName = getDownloadName()\n', replace: '' },
    {
      find: `    if (downloadName) {
      return withProgress(async (progress) => {
        const { stream, version } = await buildVersionedFigStream()
        await download(downloadName, progress.track(stream))
        await onDownloadSuccess?.(version)
        return true
      })
    }
    return saveFigFileAs()
`,
      replace: `    // Without Orca's keeper there is nowhere to save in place.
    return Promise.resolve(false)
`,
    },
  ],
};
