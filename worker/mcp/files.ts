import { createHash, randomBytes } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { MAX_FIG_BYTES } from './constants.ts';
import { errorCode, isMissing } from './errors.ts';

export const sha256 = (bytes: Uint8Array | string): string =>
  createHash('sha256').update(bytes).digest('hex');

export const isFig = (path: string): boolean => extname(path).toLowerCase() === '.fig';

export const documentNameOf = (path: string): string => basename(path, extname(path));

export const isInside = (root: string, path: string): boolean => {
  const rest = relative(root, path);
  return rest === '' || (rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest));
};

export const isInGitDir = (path: string): boolean =>
  path.split(/[\\/]/).some((part) => part.toLowerCase() === '.git');

/** The real path of `path`, resolving the nearest existing folder when it does not exist yet. */
export const canonicalPath = async (path: string): Promise<string> => {
  if (!isAbsolute(path)) throw new Error(`Expected an absolute path: ${path}`);
  let current = resolve(path);
  const missing: string[] = [];
  for (let depth = 0; depth < 128; depth++) {
    try {
      return join(await realpath(current), ...missing);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    const link = await lstat(current).catch(() => undefined);
    if (link?.isSymbolicLink()) throw new Error(`Refusing a dangling link: ${current}`);
    const parent = dirname(current);
    if (parent === current) throw new Error(`Cannot resolve ${path}`);
    missing.unshift(basename(current));
    current = parent;
  }
  throw new Error(`Cannot resolve ${path}`);
};

export type DiskFile = { bytes: Uint8Array; hash: string; mode: number };

export const readDiskFile = async (path: string): Promise<DiskFile> => {
  const info = await stat(path);
  if (!info.isFile()) throw new Error(`${path} is not a file`);
  if (info.size > MAX_FIG_BYTES) throw new Error(`${path} is larger than 64 MiB`);
  const bytes = new Uint8Array(await readFile(path));
  return { bytes, hash: sha256(bytes), mode: info.mode & 0o777 };
};

export const diskHash = async (path: string): Promise<string | undefined> => {
  try {
    return (await readDiskFile(path)).hash;
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
};

export const pathExists = async (path: string): Promise<boolean> => {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
};

export const renameWithRetry = async (from: string, to: string): Promise<void> => {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = errorCode(error);
      const busy = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES';
      if (process.platform !== 'win32' || !busy || attempt >= 5) throw error;
      await delay(50 * (attempt + 1));
    }
  }
};

/** Writes a file that must not exist yet. */
export const writeNewFile = async (path: string, bytes: Uint8Array): Promise<void> => {
  await mkdir(dirname(path), { recursive: true });
  try {
    await writeFile(path, bytes, { flag: 'wx' });
  } catch (error) {
    if (errorCode(error) === 'EEXIST') throw new Error(`${path} already exists`);
    throw error;
  }
};

/**
 * Replaces `path` with `bytes` in one rename, unless `check` throws or returns false first.
 * Returns whether the file was replaced.
 */
export const replaceFile = async (
  path: string,
  bytes: Uint8Array,
  mode: number,
  check: () => Promise<boolean>,
): Promise<boolean> => {
  const temp = join(dirname(path), `.${basename(path)}.${randomBytes(6).toString('hex')}.tmp`);
  try {
    await writeFile(temp, bytes, { flag: 'wx', mode });
    if (!(await check())) return false;
    await renameWithRetry(temp, path);
    return true;
  } finally {
    await rm(temp, { force: true }).catch(() => undefined);
  }
};
