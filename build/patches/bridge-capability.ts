import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/document/io/capability.ts',
  edits: [
    { find: "import { IS_BROWSER } from '@/constants'\n\n", replace: '' },
    {
      find: "  return IS_BROWSER && typeof window.showSaveFilePicker === 'function'",
      replace: '  return false',
    },
    {
      find: `export async function pickBrowserSaveFile(
  options: FilePickerOptions
): Promise<FileSystemFileHandle | null> {
  // Checked inline rather than through the predicate so TypeScript narrows the method.
  if (!IS_BROWSER || typeof window.showSaveFilePicker !== 'function') return null
  return window.showSaveFilePicker(options)
}`,
      replace: `export async function pickBrowserSaveFile(
  _options: FilePickerOptions
): Promise<FileSystemFileHandle | null> {
  return null
}`,
    },
  ],
};
