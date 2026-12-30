import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/document/io/create.ts',
  edits: [
    {
      find: '    hasUnsavedChanges: sourceActions.hasUnsavedChanges,\n',
      replace:
        '    hasUnsavedChanges: sourceActions.hasUnsavedChanges,\n    documentRevision: sourceActions.documentRevision,\n',
    },
  ],
};
