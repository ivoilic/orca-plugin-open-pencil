import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/document/io/source/actions.ts',
  edits: [
    {
      find: "import { isTauri } from '@/app/tauri/env'\n",
      replace:
        "import { isTauri } from '@/app/tauri/env'\nimport { saveFile } from '@/orca/files.ts'\n",
    },
    {
      find: '  const { saveFigFile, saveFigFileAs, writeFile } = createSaveActions({',
      replace: '  const { saveFigFile, writeFile } = createSaveActions({',
    },
    {
      find: '    saveFigFileAs: () => saveAndTrack(saveFigFileAs),\n',
      replace: `    // Save As exports a copy and leaves the document with its keeper.
    saveFigFileAs: async () => {
      const name = documentFileName(state.documentName, state.documentKind)
      const data = await exportFigFile(editor.graph, figExportOptions())
      return (await saveFile(data, name, 'application/octet-stream')) === 'saved'
    },
    documentRevision: () => changes.revision(),
`,
    },
  ],
};
