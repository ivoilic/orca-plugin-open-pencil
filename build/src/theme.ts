import { type ColorScheme, getHost } from './host.ts';

/** Calls `handler` whenever Orca switches between light and dark. */
export const onHostColorScheme = (handler: (scheme: ColorScheme) => void): (() => void) => {
  const subscription = getHost()?.on('theme', ({ colorScheme }) => handler(colorScheme));
  return () => subscription?.dispose();
};
