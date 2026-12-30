import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/editor/fonts/interface.ts',
  edits: [
    {
      find: "import interVariableItalic from '@open-pencil/core/assets/InterVariable-Italic.ttf?url'\nimport interVariable from '@open-pencil/core/assets/InterVariable.ttf?url'",
      replace:
        "import interVariableItalic from '@open-pencil/core/assets/InterVariable-Italic.woff2?url'\nimport interVariable from '@open-pencil/core/assets/InterVariable.woff2?url'",
    },
  ],
};
