import { readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { BuildContext } from './context.ts';
import { exists, log } from './process.ts';

/** Bundled TrueType files the plugin ships as WOFF2. Caveat is already WOFF2. */
const BUNDLED_TTF = [
  'Inter-SemiBold.ttf',
  'InterVariable-Italic.ttf',
  'InterVariable.ttf',
  'NotoNaskhArabic-Regular.ttf',
] as const;

/** Emoji metrics do not survive WOFF2, and listing rejects TTF, so the plugin leaves them out. */
const DROPPED_FONTS = [
  'OpenPencilEmojiMetrics-Regular.ttf',
  'OpenPencilEmojiMetrics-Regular.woff2',
  'OpenPencilEmojiMetrics-OFL.txt',
] as const;

type Compress = (buffer: Uint8Array) => Promise<Uint8Array>;

const isCompressModule = (value: unknown): value is { compress: Compress } =>
  typeof value === 'object' &&
  value !== null &&
  'compress' in value &&
  typeof value.compress === 'function';

const codecPath = async (upstreamDir: string): Promise<string> => {
  const candidates = [
    join(upstreamDir, 'node_modules', 'woff2-encoder', 'dist', 'index.js'),
    join(upstreamDir, 'packages', 'core', 'node_modules', 'woff2-encoder', 'dist', 'index.js'),
  ];
  for (const path of candidates) {
    if (await exists(path)) return path;
  }
  throw new Error('woff2-encoder is not installed in the OpenPencil checkout');
};

const woff2Name = (ttf: string): string => `${ttf.slice(0, -'.ttf'.length)}.woff2`;

const dropFont = async (path: string): Promise<void> => {
  if (await exists(path)) await unlink(path);
};

/** Writes the bundled TTF faces as WOFF2 so the plugin folder stays within the listing rules. */
export const convertBundledFonts = async (ctx: BuildContext): Promise<void> => {
  const module: unknown = await import(pathToFileURL(await codecPath(ctx.upstreamDir)).href);
  if (!isCompressModule(module)) throw new Error('woff2-encoder did not export compress');
  const assetsDir = join(ctx.upstreamDir, 'packages', 'core', 'assets');
  for (const name of DROPPED_FONTS) await dropFont(join(assetsDir, name));
  for (const ttf of BUNDLED_TTF) {
    const ttfPath = join(assetsDir, ttf);
    const woff2Path = join(assetsDir, woff2Name(ttf));
    if (await exists(ttfPath)) {
      const packed = await module.compress(new Uint8Array(await readFile(ttfPath)));
      await writeFile(woff2Path, packed);
      await unlink(ttfPath);
      log(`Converted ${ttf} to ${woff2Name(ttf)}`);
      continue;
    }
    if (await exists(woff2Path)) continue;
    throw new Error(`Missing bundled font ${ttf}`);
  }
};
