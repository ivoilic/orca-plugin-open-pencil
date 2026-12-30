import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'packages/core/src/text/font/bundled.ts',
  edits: [
    {
      find: "[`Inter|${weight}`, '/InterVariable.ttf']",
      replace: "[`Inter|${weight}`, '/InterVariable.woff2']",
    },
    {
      find: "[`Inter|${weight} Italic`, '/InterVariable-Italic.ttf']",
      replace: "[`Inter|${weight} Italic`, '/InterVariable-Italic.woff2']",
    },
    {
      find: "  'Noto Naskh Arabic|Regular': '/NotoNaskhArabic-Regular.ttf',\n  'OpenPencil Emoji Metrics|Regular': '/OpenPencilEmojiMetrics-Regular.ttf'",
      replace: "  'Noto Naskh Arabic|Regular': '/NotoNaskhArabic-Regular.woff2'",
    },
    {
      find: "Maps a bundled font's file name (`InterVariable.ttf`) to the URL it loads from.",
      replace: "Maps a bundled font's file name (`InterVariable.woff2`) to the URL it loads from.",
    },
  ],
};
