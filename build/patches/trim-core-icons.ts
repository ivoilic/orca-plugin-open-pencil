import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'packages/core/src/icons/index.ts',
  edits: [
    {
      find: "import { createIconifyProvider, type IconProvider } from './provider'",
      replace: "import type { IconProvider } from './provider'",
    },
    {
      find: 'export const iconify: IconProvider = createIconifyProvider()',
      replace: `export const iconify: IconProvider = {
  search: async () => ({ icons: [], total: 0, collections: {} }),
  icons: async () => new Map(),
  previews: async () => new Map(),
  collections: async () => [],
  browse: async () => []
}`,
    },
    {
      find: 'export const defaultIcons: IconProvider = createIconProvider()',
      replace: 'export const defaultIcons: IconProvider = iconify',
    },
  ],
};
