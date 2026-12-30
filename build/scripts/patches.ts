import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import { type BuildContext, isRecord } from './context.ts';
import { sha256 } from './download.ts';
import { exists, log } from './process.ts';
import { readUpstreamFile } from './upstream.ts';

/**
 * Patch format for `build/patches/*.ts`.
 *
 * Each file exports a `patch` naming one upstream file and a list of exact search/replace edits.
 * Every `find` must occur exactly once in the file as it stands after earlier edits, or the build
 * fails. Patches apply in file-name order, always starting from the pristine upstream content.
 *
 * ```ts
 * import type { Patch } from '../scripts/patches.ts';
 *
 * export const patch: Patch = {
 *   file: 'src/router.ts',
 *   edits: [{ find: 'createWebHistory()', replace: 'createMemoryHistory()' }],
 * };
 * ```
 */
export type Edit = {
  find: string;
  replace: string;
};

export type Patch = {
  file: string;
  edits: Edit[];
};

type LoadedPatch = Patch & { name: string };

const isEdit = (value: unknown): value is Edit =>
  isRecord(value) &&
  typeof value.find === 'string' &&
  value.find.length > 0 &&
  typeof value.replace === 'string';

const isPatch = (value: unknown): value is Patch =>
  isRecord(value) &&
  typeof value.file === 'string' &&
  Array.isArray(value.edits) &&
  value.edits.length > 0 &&
  value.edits.every(isEdit);

const safePath = (root: string, path: string): string => {
  const target = join(root, normalize(path));
  const rel = relative(root, target);
  if (isAbsolute(path) || rel === '' || rel.startsWith('..')) {
    throw new Error(`Patch path escapes the upstream checkout: ${path}`);
  }
  return target;
};

const loadPatches = async (ctx: BuildContext): Promise<LoadedPatch[]> => {
  const dir = join(ctx.buildDir, 'patches');
  if (!(await exists(dir))) return [];
  const names = (await readdir(dir)).filter((name) => !name.startsWith('.')).sort();
  const patches: LoadedPatch[] = [];
  for (const name of names) {
    if (!name.endsWith('.ts')) throw new Error(`Unsupported patch file: patches/${name}`);
    const module: unknown = await import(pathToFileURL(join(dir, name)).href);
    if (!isRecord(module) || !isPatch(module.patch)) {
      throw new Error(`patches/${name} must export a valid \`patch\``);
    }
    patches.push({ ...module.patch, name });
  }
  return patches;
};

const pristineDir = (ctx: BuildContext): string =>
  join(ctx.cacheDir, 'pristine', ctx.upstream.commit);

const pristine = async (ctx: BuildContext, path: string): Promise<Buffer> => {
  const copy = safePath(pristineDir(ctx), path);
  if (await exists(copy)) return readFile(copy);
  const bytes = await readUpstreamFile(ctx, path);
  await mkdir(dirname(copy), { recursive: true });
  await writeFile(copy, bytes);
  return bytes;
};

const patchedList = (ctx: BuildContext): string => join(pristineDir(ctx), '.patched.json');

/** Puts every previously patched upstream file back to its pristine content. */
export const restorePatches = async (ctx: BuildContext): Promise<void> => {
  const list = patchedList(ctx);
  if (!(await exists(list))) return;
  const paths: unknown = JSON.parse(await readFile(list, 'utf8'));
  if (!Array.isArray(paths)) throw new Error(`${list} is corrupt`);
  for (const path of paths) {
    if (typeof path !== 'string') throw new Error(`${list} is corrupt`);
    await writeFile(safePath(ctx.upstreamDir, path), await pristine(ctx, path));
  }
  await rm(list);
};

const applyEdit = (content: string, edit: Edit, label: string): string => {
  const count = content.split(edit.find).length - 1;
  if (count !== 1) {
    throw new Error(`${label} expected exactly one match, found ${count}:\n${edit.find}`);
  }
  return content.replace(edit.find, () => edit.replace);
};

/** Restores pristine files and applies every patch. Returns a hash of the patches applied. */
export const applyPatches = async (ctx: BuildContext): Promise<string> => {
  await restorePatches(ctx);
  const patches = await loadPatches(ctx);
  const files = new Map<string, string>();
  for (const patch of patches) {
    const path = normalize(patch.file);
    safePath(ctx.upstreamDir, path);
    let content = files.get(path) ?? (await pristine(ctx, path)).toString('utf8');
    patch.edits.forEach((edit, index) => {
      content = applyEdit(content, edit, `patches/${patch.name} edit ${index + 1} (${path})`);
    });
    files.set(path, content);
    log(`Patched ${path} with ${patch.name}`);
  }
  if (files.size > 0) {
    await writeFile(patchedList(ctx), JSON.stringify([...files.keys()]));
    for (const [path, content] of files) {
      await writeFile(safePath(ctx.upstreamDir, path), content);
    }
  }
  const packagePatches = patches.filter((patch) => normalize(patch.file).startsWith('packages'));
  return sha256(JSON.stringify(packagePatches));
};
