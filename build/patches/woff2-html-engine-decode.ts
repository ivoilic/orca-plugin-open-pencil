import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'packages/core/src/text/font/woff2.ts',
  edits: [
    {
      find: `  const { default: decompress } = await import('woff2-encoder/decompress')
  return new Uint8Array(await decompress(data)).buffer`,
      replace: `  // The editor frame refuses eval. The HTML engine already decompresses WOFF2.
  const { loadHTMLEngine } = await import('@open-pencil/html-engine')
  const decoded = (await loadHTMLEngine()).decodeFont(new Uint8Array(data))
  return decoded.buffer.slice(decoded.byteOffset, decoded.byteOffset + decoded.byteLength)`,
    },
  ],
};
