import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'packages/core/src/runtime-assets/install.ts',
  edits: [
    {
      find: "import interSemiBold from '#core-assets/Inter-SemiBold.ttf?url'",
      replace: "import interSemiBold from '#core-assets/Inter-SemiBold.woff2?url'",
    },
    {
      find: "import interVariableItalic from '#core-assets/InterVariable-Italic.ttf?url'",
      replace: "import interVariableItalic from '#core-assets/InterVariable-Italic.woff2?url'",
    },
    {
      find: "import interVariable from '#core-assets/InterVariable.ttf?url'",
      replace: "import interVariable from '#core-assets/InterVariable.woff2?url'",
    },
    {
      find: "import notoNaskhArabic from '#core-assets/NotoNaskhArabic-Regular.ttf?url'\nimport emojiMetrics from '#core-assets/OpenPencilEmojiMetrics-Regular.ttf?url'",
      replace: "import notoNaskhArabic from '#core-assets/NotoNaskhArabic-Regular.woff2?url'",
    },
    {
      find: "  'Inter-SemiBold.ttf': interSemiBold,\n  'InterVariable-Italic.ttf': interVariableItalic,\n  'InterVariable.ttf': interVariable,\n  'NotoNaskhArabic-Regular.ttf': notoNaskhArabic,\n  'OpenPencilEmojiMetrics-Regular.ttf': emojiMetrics",
      replace:
        "  'Inter-SemiBold.woff2': interSemiBold,\n  'InterVariable-Italic.woff2': interVariableItalic,\n  'InterVariable.woff2': interVariable,\n  'NotoNaskhArabic-Regular.woff2': notoNaskhArabic",
    },
  ],
};
