import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Bun } from './bun.ts';
import { type BuildContext, readJson, readString } from './context.ts';
import { fetchNpmPackage } from './download.ts';
import { exists, log, run } from './process.ts';

/**
 * Workspace packages whose `dist` the editor build resolves. Upstream builds these together with
 * their dependencies. `core` and `mcp` are loaded by `vite.config.ts` itself; `embed` and several
 * of core's dependencies have no source alias in `vite/aliases.ts`.
 */
const PACKAGES = ['@open-pencil/core', '@open-pencil/mcp', '@open-pencil/embed'];

const HTML_ENGINE = '@open-pencil/html-engine';

const ensureHtmlEngineWasm = async (ctx: BuildContext, bun: Bun): Promise<void> => {
  const packageDir = join(ctx.upstreamDir, 'packages', 'html-engine');
  const wasmDir = join(packageDir, 'wasm');
  const options = { cwd: packageDir, env: bun.env };
  const isCurrent = (): Promise<boolean> =>
    run(bun.bin, ['scripts/wasm.ts', '--check'], options).then(
      () => true,
      () => false,
    );

  if ((await exists(join(wasmDir, 'THIRD-PARTY-NOTICES.md'))) && (await isCurrent())) return;

  try {
    const pkg = await fetchNpmPackage(ctx.downloadsDir, HTML_ENGINE, ctx.upstream.version);
    await rm(wasmDir, { recursive: true, force: true });
    await cp(join(pkg, 'wasm'), wasmDir, { recursive: true });
    await rm(pkg, { recursive: true, force: true });
    if (await isCurrent()) {
      log(`Using the published ${HTML_ENGINE}@${ctx.upstream.version} WASM`);
      return;
    }
    log('The published HTML engine WASM does not match the upstream sources');
  } catch (error) {
    log(`Could not reuse the published HTML engine WASM: ${String(error)}`);
  }

  log('Falling back to building the HTML engine WASM with Rust');
  await rm(wasmDir, { recursive: true, force: true });
  await run(bun.bin, ['run', 'build:wasm'], options);
};

export const installUpstream = async (ctx: BuildContext, bun: Bun): Promise<void> => {
  const manifest = await readJson(join(ctx.upstreamDir, 'package.json'));
  const version = readString(manifest, 'version');
  if (version !== ctx.upstream.version) {
    throw new Error(`Upstream is ${version}, expected ${ctx.upstream.version}`);
  }
  log('Installing upstream dependencies');
  await run(bun.bin, ['install', '--frozen-lockfile'], { cwd: ctx.upstreamDir, env: bun.env });
};

export const buildPackages = async (
  ctx: BuildContext,
  bun: Bun,
  patchHash: string,
): Promise<void> => {
  await ensureHtmlEngineWasm(ctx, bun);

  const stamp = join(ctx.upstreamDir, 'node_modules', '.openpencil-orca-packages');
  const key = [ctx.upstream.commit, patchHash, ...PACKAGES].join(' ');
  const built = await Promise.all(
    PACKAGES.map((name) =>
      exists(join(ctx.upstreamDir, 'packages', name.replace('@open-pencil/', ''), 'dist')),
    ),
  );
  if (
    built.every(Boolean) &&
    (await exists(stamp)) &&
    (await readFile(stamp, 'utf8')).trim() === key
  ) {
    log('Workspace packages are up to date');
    return;
  }

  await rm(stamp, { force: true });
  log(`Building workspace packages: ${PACKAGES.join(', ')}`);
  await run(bun.bin, ['run', 'build:packages', ...PACKAGES], {
    cwd: ctx.upstreamDir,
    env: bun.env,
  });
  await writeFile(stamp, `${key}\n`);
};
