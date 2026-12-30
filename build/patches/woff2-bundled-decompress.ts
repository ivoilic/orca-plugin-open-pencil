import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'packages/core/src/text/font/manager.ts',
  edits: [
    {
      find: `  /** Reads a bundled font; concurrent loads of one file share a request. */
  fetchBundledFont(url: string): Promise<ArrayBuffer | null> {
    return this.bundled.fetch(url)
  }`,
      replace: `  /** Reads a bundled font; concurrent loads of one file share a request. */
  async fetchBundledFont(url: string): Promise<ArrayBuffer | null> {
    const data = await this.bundled.fetch(url)
    return data ? sfntFont(data) : null
  }`,
    },
  ],
};
