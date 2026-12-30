import { cp, mkdir, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';

import type { Bun } from './bun.ts';
import type { BuildContext } from './context.ts';
import { exists, log, run } from './process.ts';

export const UPSTREAM_NOTICES = 'THIRD-PARTY-NOTICES.md';

const EXCLUDED = new Set(['.vite', UPSTREAM_NOTICES]);

export const copyBridge = async (ctx: BuildContext): Promise<void> => {
  const source = join(ctx.buildDir, 'src');
  const target = join(ctx.upstreamDir, 'src', 'orca');
  await rm(target, { recursive: true, force: true });
  if (await exists(source)) await cp(source, target, { recursive: true });
  else await mkdir(target, { recursive: true });
  const shared = join(ctx.repoDir, 'worker', 'shared');
  if (await exists(shared)) await cp(shared, join(target, 'shared'), { recursive: true });
};

export const buildEditor = async (ctx: BuildContext, bun: Bun): Promise<void> => {
  await rm(ctx.outDir, { recursive: true, force: true });
  const env: NodeJS.ProcessEnv = { ...bun.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('VITE_')) delete env[key];
  }
  env.NODE_ENV = 'production';
  env.VITE_OPENPENCIL_CLOUD = 'off';
  env.OPENPENCIL_ORCA_OUT_DIR = ctx.outDir;
  log('Building the editor with Vite (--mode orca)');
  const vite = join(ctx.upstreamDir, 'node_modules', 'vite', 'bin', 'vite.js');
  await run(process.execPath, [vite, 'build', '--mode', 'orca'], { cwd: ctx.upstreamDir, env });
};

export const publishEditor = async (ctx: BuildContext): Promise<string> => {
  const target = join(ctx.repoDir, 'editor');
  await rm(target, { recursive: true, force: true });
  await cp(ctx.outDir, target, {
    recursive: true,
    filter: (source) => !EXCLUDED.has(relative(ctx.outDir, source)),
  });
  log(`Wrote ${target}`);
  return target;
};
