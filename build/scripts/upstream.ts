import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { BuildContext } from './context.ts';
import { download, extract, sha256 } from './download.ts';
import { capture, exists, log } from './process.ts';

/** Reads one file straight from the verified upstream tarball. */
export const readUpstreamFile = (ctx: BuildContext, path: string): Promise<Buffer> =>
  capture('tar', ['-xOzf', ctx.tarball, `open-pencil-${ctx.upstream.commit}/${path}`]);

const matchesTarball = async (ctx: BuildContext): Promise<boolean> => {
  for (const path of ['package.json', 'bun.lock', 'vite.config.ts']) {
    const local = join(ctx.upstreamDir, path);
    if (!(await exists(local))) return false;
    if (!(await readFile(local)).equals(await readUpstreamFile(ctx, path))) return false;
  }
  return true;
};

export const fetchUpstream = async (ctx: BuildContext): Promise<void> => {
  const { repository, commit, sha256: expected } = ctx.upstream;
  await download(
    `https://codeload.github.com/${repository}/tar.gz/${commit}`,
    ctx.tarball,
    (bytes) => sha256(bytes) === expected,
  );

  const stamp = join(ctx.cacheDir, 'upstream.sha256');
  const present = await exists(join(ctx.upstreamDir, 'package.json'));
  if (present) {
    const stamped = (await exists(stamp)) ? (await readFile(stamp, 'utf8')).trim() : undefined;
    if (stamped === expected) return;
    if (stamped === undefined && (await matchesTarball(ctx))) {
      log(`Reusing the existing upstream checkout in ${ctx.upstreamDir}`);
      await writeFile(stamp, `${expected}\n`);
      return;
    }
  }

  log(`Extracting OpenPencil ${ctx.upstream.tag} into ${ctx.upstreamDir}`);
  const staging = `${ctx.upstreamDir}.staging`;
  await extract(ctx.tarball, staging);
  await rm(stamp, { force: true });
  await rm(ctx.upstreamDir, { recursive: true, force: true });
  await rename(staging, ctx.upstreamDir);
  await writeFile(stamp, `${expected}\n`);
};
