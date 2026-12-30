import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'packages/vue/src/i18n/locale.ts',
  edits: [
    {
      find: '  browserLocale.set(resolveBrowserLocale(languages))',
      replace: `  const hostLocale = (globalThis as typeof globalThis & { orca?: { locale?: string } }).orca
    ?.locale
  browserLocale.set(resolveBrowserLocale(hostLocale ? [hostLocale] : languages))`,
    },
  ],
};
