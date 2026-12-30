import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/editor/session/modules.ts',
  edits: [
    {
      find: '    hasUnsavedChanges: documentIO.hasUnsavedChanges,\n',
      replace:
        '    hasUnsavedChanges: documentIO.hasUnsavedChanges,\n    documentRevision: documentIO.documentRevision,\n',
    },
  ],
};
