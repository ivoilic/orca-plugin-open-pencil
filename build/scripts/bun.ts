import { chmod, copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import { delimiter, dirname, join } from 'node:path';

import { type BuildContext, isRecord } from './context.ts';
import { fetchNpmPackage } from './download.ts';
import { capture, exists, log } from './process.ts';

export type Bun = {
  bin: string;
  env: NodeJS.ProcessEnv;
};

const isMusl = (): boolean => {
  const report: unknown = process.report.getReport();
  return isRecord(report) && isRecord(report.header) && !report.header.glibcVersionRuntime;
};

const platformPackage = (): string => {
  const os = process.platform === 'win32' ? 'windows' : process.platform;
  const arch = process.arch === 'arm64' ? 'aarch64' : process.arch;
  const libc = os === 'linux' && isMusl() ? '-musl' : '';
  return `@oven/bun-${os}-${arch}${libc}`;
};

const installedVersion = async (bin: string): Promise<string | undefined> => {
  if (!(await exists(bin))) return undefined;
  try {
    return (await capture(bin, ['--version'])).toString().trim();
  } catch {
    return undefined;
  }
};

export const ensureBun = async (ctx: BuildContext): Promise<Bun> => {
  const version = ctx.upstream.bun;
  const binDir = join(ctx.cacheDir, 'bin');
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const bin = join(binDir, `bun${suffix}`);

  if ((await installedVersion(bin)) !== version) {
    log(`Installing Bun ${version} into ${binDir}`);
    const pkg = await fetchNpmPackage(ctx.downloadsDir, platformPackage(), version);
    const files = (await readdir(join(pkg, 'bin'))).filter((file) => file.startsWith('bun'));
    const source = files.find((file) => file.startsWith('bun.')) ?? files[0];
    if (!source) throw new Error(`No Bun binary in ${pkg}`);
    await mkdir(binDir, { recursive: true });
    for (const name of ['bun', 'bunx']) {
      const target = join(binDir, `${name}${suffix}`);
      await rm(target, { force: true });
      await copyFile(join(pkg, 'bin', source), target);
      await chmod(target, 0o755);
    }
    await rm(pkg, { recursive: true, force: true });
    const installed = await installedVersion(bin);
    if (installed !== version) throw new Error(`Expected Bun ${version}, got ${installed}`);
  }

  const env: NodeJS.ProcessEnv = { ...process.env };
  const pathKey = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  env[pathKey] = [dirname(bin), env[pathKey]].filter(Boolean).join(delimiter);
  return { bin, env };
};
