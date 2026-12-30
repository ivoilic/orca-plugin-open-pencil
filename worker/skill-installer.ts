import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  unlink,
} from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { type SkillProvider, skillProviders } from './skill-providers.ts';

const SKILL_NAME = 'open-pencil';
const IGNORED_FILES = new Set(['.DS_Store']);

export type SkillPlacement =
  | { provider: string; path: string; kind: 'link'; target: string }
  | { provider: string; path: string; kind: 'copy'; hash: string };

export type SkillReceipt = {
  path: string;
  hash: string;
  placements: SkillPlacement[];
};

export type SkillInstallerOptions = {
  homeDir: string;
  sourceDir: string;
  env: Readonly<Record<string, string | undefined>>;
  platform: NodeJS.Platform;
  receipt: SkillReceipt | null;
};

export type SkillAction =
  'installed' | 'updated' | 'unchanged' | 'removed' | 'skipped' | 'conflict';

export type SkillReport = {
  action: SkillAction;
  installed: boolean;
  path: string;
  /** Providers whose skill folder now holds the skill this plugin placed. */
  providers: string[];
  conflicts: string[];
  errors: string[];
};

export type SkillInstallerResult = {
  receipt: SkillReceipt | null;
  report: SkillReport;
};

type Ownership = 'missing' | 'owned' | 'foreign' | 'modified';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const errorCode = (error: unknown): string | undefined =>
  isRecord(error) && typeof error.code === 'string' ? error.code : undefined;

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const parsePlacement = (value: unknown): SkillPlacement | null => {
  if (!isRecord(value)) return null;
  const { provider, path, kind, target, hash } = value;
  if (typeof provider !== 'string' || typeof path !== 'string') return null;
  if (basename(path) !== SKILL_NAME) return null;
  if (kind === 'link' && typeof target === 'string') return { provider, path, kind, target };
  if (kind === 'copy' && typeof hash === 'string') return { provider, path, kind, hash };
  return null;
};

/** Reads a stored receipt, or null when the value is absent or malformed. */
export const parseSkillReceipt = (value: unknown): SkillReceipt | null => {
  if (!isRecord(value)) return null;
  const { path, hash, placements } = value;
  if (typeof path !== 'string' || typeof hash !== 'string' || !Array.isArray(placements)) {
    return null;
  }
  const parsed = placements.map(parsePlacement);
  const valid = parsed.filter((placement): placement is SkillPlacement => placement !== null);
  return valid.length === parsed.length ? { path, hash, placements: valid } : null;
};

export const canonicalSkillPath = (homeDir: string): string =>
  resolve(homeDir, '.agents', 'skills', SKILL_NAME);

const lstatOrNull = async (path: string): Promise<Stats | null> => {
  try {
    return await lstat(path);
  } catch (error) {
    const code = errorCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
};

const isDirectory = async (path: string): Promise<boolean> => {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    const code = errorCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') return false;
    throw error;
  }
};

export const hashSkillDir = async (dir: string): Promise<string> => {
  const hash = createHash('sha256');
  const visit = async (current: string, prefix: string): Promise<void> => {
    const names = (await readdir(current)).filter((name) => !IGNORED_FILES.has(name)).sort();
    for (const name of names) {
      const path = join(current, name);
      const key = prefix ? `${prefix}/${name}` : name;
      const info = await lstat(path);
      if (info.isSymbolicLink()) {
        hash.update(JSON.stringify(['link', key, await readlink(path)]));
      } else if (info.isDirectory()) {
        hash.update(JSON.stringify(['dir', key]));
        await visit(path, key);
      } else {
        const content = info.isFile() ? await readFile(path) : Buffer.alloc(0);
        hash.update(JSON.stringify(['file', key, content.length]));
        hash.update(content);
      }
    }
  };
  await visit(dir, '');
  return hash.digest('hex');
};

const copyOwnership = async (path: string, hash: string | null): Promise<Ownership> => {
  const info = await lstatOrNull(path);
  if (!info) return 'missing';
  if (hash === null) return 'foreign';
  if (!info.isDirectory()) return 'modified';
  return (await hashSkillDir(path)) === hash ? 'owned' : 'modified';
};

const linkTarget = async (path: string): Promise<string> =>
  resolve(dirname(path), await readlink(path));

const placementOwnership = async (placement: SkillPlacement): Promise<Ownership> => {
  if (placement.kind === 'copy') return copyOwnership(placement.path, placement.hash);
  const info = await lstatOrNull(placement.path);
  if (!info) return 'missing';
  if (!info.isSymbolicLink()) return 'modified';
  const actual = await linkTarget(placement.path);
  const expected = resolve(placement.target);
  const same =
    process.platform === 'win32'
      ? actual.toLowerCase() === expected.toLowerCase()
      : actual === expected;
  return same ? 'owned' : 'modified';
};

const conflictText = (path: string, ownership: Ownership): string =>
  ownership === 'modified'
    ? `${path} was changed after this plugin installed it, so it was left alone.`
    : `${path} already exists and was not installed by this plugin, so it was left alone.`;

const canonicalOwnership = async (path: string, receipt: SkillReceipt | null): Promise<Ownership> =>
  copyOwnership(path, receipt && receipt.path === path ? receipt.hash : null);

/** Builds a replacement beside `target` and swaps it in with renames. */
const replaceAtomically = async (
  target: string,
  build: (staged: string) => Promise<void>,
  expectedHash: string | null,
): Promise<void> => {
  const parent = dirname(target);
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, `.${SKILL_NAME}-tmp-`));
  const staged = join(staging, 'next');
  const previous = join(staging, 'previous');
  let keepStaging = false;
  try {
    await build(staged);
    if (expectedHash === null) {
      if (await lstatOrNull(target)) throw new Error(`${target} appeared during installation`);
      await rename(staged, target);
      return;
    }
    if ((await copyOwnership(target, expectedHash)) !== 'owned') {
      throw new Error(`${target} changed during installation`);
    }
    await rename(target, previous);
    try {
      await rename(staged, target);
    } catch (error) {
      keepStaging = true;
      await rename(previous, target);
      keepStaging = false;
      throw error;
    }
  } finally {
    if (!keepStaging) await rm(staging, { recursive: true, force: true });
  }
};

const writeCopy = async (
  sourceDir: string,
  target: string,
  expectedHash: string | null,
): Promise<string> => {
  let hash = '';
  await replaceAtomically(
    target,
    async (staged) => {
      await cp(sourceDir, staged, { recursive: true, dereference: true });
      hash = await hashSkillDir(staged);
    },
    expectedHash,
  );
  return hash;
};

const removeCopy = async (target: string): Promise<void> => {
  const staging = await mkdtemp(join(dirname(target), `.${SKILL_NAME}-tmp-`));
  try {
    await rename(target, join(staging, 'previous'));
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
};

const removePlacement = async (placement: SkillPlacement): Promise<void> => {
  if (placement.kind === 'link') await unlink(placement.path);
  else await removeCopy(placement.path);
};

const writeLink = async (
  path: string,
  target: string,
  platform: NodeJS.Platform,
): Promise<void> => {
  const parent = dirname(path);
  await mkdir(parent, { recursive: true });
  await symlink(target, path, platform === 'win32' ? 'junction' : 'dir');
};

const agentHome = (provider: SkillProvider, options: SkillInstallerOptions): string => {
  const override = provider.homeEnv ? options.env[provider.homeEnv]?.trim() : undefined;
  if (override) {
    if (override === '~') return resolve(options.homeDir);
    if (/^~[\\/]/.test(override)) return resolve(options.homeDir, override.slice(2));
    return resolve(options.homeDir, override);
  }
  return resolve(options.homeDir, ...provider.homeSegments);
};

const assertSource = async (sourceDir: string): Promise<void> => {
  const info = await lstatOrNull(join(sourceDir, 'SKILL.md'));
  if (!info) throw new Error(`The bundled skill is missing at ${sourceDir}`);
};

const sourceHash = async (sourceDir: string): Promise<string> => {
  await assertSource(sourceDir);
  return hashSkillDir(sourceDir);
};

const report = (
  path: string,
  action: SkillAction,
  receipt: SkillReceipt | null,
  conflicts: string[] = [],
  errors: string[] = [],
): SkillReport => ({
  action,
  installed: receipt !== null,
  path,
  providers: receipt?.placements.map((placement) => placement.provider) ?? [],
  conflicts,
  errors,
});

const ownedReceipt = (options: SkillInstallerOptions, path: string): SkillReceipt | null =>
  options.receipt && options.receipt.path === path ? options.receipt : null;

const refreshPlacement = async (
  placement: SkillPlacement,
  sourceDir: string,
  hash: string,
): Promise<SkillPlacement> => {
  if (placement.kind === 'link' || placement.hash === hash) return placement;
  return { ...placement, hash: await writeCopy(sourceDir, placement.path, placement.hash) };
};

export const installSkill = async (
  options: SkillInstallerOptions,
): Promise<SkillInstallerResult> => {
  const path = canonicalSkillPath(options.homeDir);
  const previous = ownedReceipt(options, path);
  const ownership = await canonicalOwnership(path, previous);
  if (ownership === 'foreign' || ownership === 'modified') {
    return {
      receipt: previous,
      report: report(path, 'conflict', previous, [conflictText(path, ownership)]),
    };
  }

  const hash = await sourceHash(options.sourceDir);
  const current = ownership === 'owned' && previous ? previous.hash : null;
  const written = current === hash ? hash : await writeCopy(options.sourceDir, path, current);

  const conflicts: string[] = [];
  const errors: string[] = [];
  const placements: SkillPlacement[] = [];
  const handled = new Set<string>();
  const canonicalRoot = await realpath(dirname(path));

  for (const provider of skillProviders) {
    const home = agentHome(provider, options);
    if (!(await isDirectory(home))) continue;
    const root = join(home, 'skills');
    const linkPath = join(root, SKILL_NAME);
    if (handled.has(linkPath)) continue;
    handled.add(linkPath);
    const known = previous?.placements.find((placement) => placement.path === linkPath);
    try {
      if ((await isDirectory(root)) && (await realpath(root)) === canonicalRoot) continue;
      const state = known
        ? await placementOwnership(known)
        : (await lstatOrNull(linkPath))
          ? 'foreign'
          : 'missing';
      if (state === 'owned' && known) {
        placements.push(await refreshPlacement(known, options.sourceDir, written));
        continue;
      }
      if (state !== 'missing') {
        conflicts.push(conflictText(linkPath, state));
        if (known) placements.push(known);
        continue;
      }
      try {
        await writeLink(linkPath, path, options.platform);
        placements.push({ provider: provider.id, path: linkPath, kind: 'link', target: path });
      } catch (error) {
        if (options.platform !== 'win32' || (await lstatOrNull(linkPath))) throw error;
        const copyHash = await writeCopy(options.sourceDir, linkPath, null);
        placements.push({ provider: provider.id, path: linkPath, kind: 'copy', hash: copyHash });
      }
    } catch (error) {
      errors.push(`${provider.displayName}: ${errorMessage(error)}`);
      if (known && !placements.includes(known)) placements.push(known);
    }
  }

  for (const placement of previous?.placements ?? []) {
    if (handled.has(placement.path)) continue;
    const state = await placementOwnership(placement);
    if (state === 'missing') continue;
    if (state === 'owned') {
      placements.push(await refreshPlacement(placement, options.sourceDir, written));
    } else {
      conflicts.push(conflictText(placement.path, state));
      placements.push(placement);
    }
  }

  const receipt: SkillReceipt = { path, hash: written, placements };
  const action: SkillAction =
    current === null ? 'installed' : current === written ? 'unchanged' : 'updated';
  return { receipt, report: report(path, action, receipt, conflicts, errors) };
};

export const removeSkill = async (
  options: SkillInstallerOptions,
): Promise<SkillInstallerResult> => {
  const path = canonicalSkillPath(options.homeDir);
  const previous = ownedReceipt(options, path);
  const ownership = await canonicalOwnership(path, previous);
  if (!previous) {
    if (ownership === 'missing') return { receipt: null, report: report(path, 'skipped', null) };
    return {
      receipt: null,
      report: report(path, 'conflict', null, [conflictText(path, ownership)]),
    };
  }

  const conflicts: string[] = [];
  const kept: SkillPlacement[] = [];
  for (const placement of previous.placements) {
    const state = await placementOwnership(placement);
    if (state === 'owned') await removePlacement(placement);
    else if (state !== 'missing') {
      conflicts.push(conflictText(placement.path, state));
      kept.push(placement);
    }
  }

  if (ownership === 'owned') await removeCopy(path);
  else if (ownership !== 'missing') conflicts.unshift(conflictText(path, ownership));

  if (conflicts.length > 0) {
    const receipt: SkillReceipt = { ...previous, placements: kept };
    const result = report(path, 'conflict', receipt, conflicts);
    return { receipt, report: { ...result, installed: ownership === 'modified' } };
  }
  return { receipt: null, report: report(path, 'removed', null) };
};

export const refreshSkill = async (
  options: SkillInstallerOptions,
): Promise<SkillInstallerResult> => {
  const path = canonicalSkillPath(options.homeDir);
  const previous = ownedReceipt(options, path);
  if (!previous) return { receipt: options.receipt, report: report(path, 'skipped', null) };

  const ownership = await canonicalOwnership(path, previous);
  if (ownership === 'missing') return { receipt: previous, report: report(path, 'skipped', null) };
  if (ownership !== 'owned') {
    return {
      receipt: previous,
      report: report(path, 'conflict', previous, [conflictText(path, ownership)]),
    };
  }

  const hash = await sourceHash(options.sourceDir);
  const written =
    previous.hash === hash ? hash : await writeCopy(options.sourceDir, path, previous.hash);

  const conflicts: string[] = [];
  const errors: string[] = [];
  const placements: SkillPlacement[] = [];
  for (const placement of previous.placements) {
    const state = await placementOwnership(placement);
    if (state === 'missing') continue;
    if (state !== 'owned') {
      conflicts.push(conflictText(placement.path, state));
      placements.push(placement);
      continue;
    }
    try {
      placements.push(await refreshPlacement(placement, options.sourceDir, written));
    } catch (error) {
      errors.push(`${placement.provider}: ${errorMessage(error)}`);
      placements.push(placement);
    }
  }

  const receipt: SkillReceipt = { path, hash: written, placements };
  const action = previous.hash === written ? 'unchanged' : 'updated';
  return { receipt, report: report(path, action, receipt, conflicts, errors) };
};

/** Reports whether the plugin's skill is installed and any conflict at its locations. */
export const inspectSkill = async (options: SkillInstallerOptions): Promise<SkillReport> => {
  const path = canonicalSkillPath(options.homeDir);
  const previous = ownedReceipt(options, path);
  const ownership = await canonicalOwnership(path, previous);
  const conflicts: string[] = [];
  if (ownership === 'foreign' || ownership === 'modified') {
    conflicts.push(conflictText(path, ownership));
  }
  const placements: SkillPlacement[] = [];
  for (const placement of previous?.placements ?? []) {
    const state = await placementOwnership(placement);
    if (state === 'owned') placements.push(placement);
    else if (state !== 'missing') conflicts.push(conflictText(placement.path, state));
  }
  const installed = ownership === 'owned' || ownership === 'modified';
  return {
    action: conflicts.length > 0 ? 'conflict' : installed ? 'unchanged' : 'skipped',
    installed,
    path,
    providers: placements.map((placement) => placement.provider),
    conflicts,
    errors: [],
  };
};
