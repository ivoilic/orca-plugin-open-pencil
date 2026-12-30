import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import {
  type SkillInstallerOptions,
  type SkillReceipt,
  canonicalSkillPath,
  inspectSkill,
  installSkill,
  parseSkillReceipt,
  refreshSkill,
  removeSkill,
} from '../../worker/skill-installer.ts';

let root = '';
let homeDir = '';
let sourceDir = '';

const options = (
  receipt: SkillReceipt | null = null,
  overrides: Partial<SkillInstallerOptions> = {},
): SkillInstallerOptions => ({
  homeDir,
  sourceDir,
  env: {},
  platform: process.platform,
  receipt,
  ...overrides,
});

const exists = async (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    () => false,
  );

const skillText = (dir: string): Promise<string> => readFile(join(dir, 'SKILL.md'), 'utf8');

const providerPath = (agentHome: string): string =>
  join(homeDir, agentHome, 'skills', 'open-pencil');

const writeSkill = async (dir: string, text: string): Promise<void> => {
  await mkdir(join(dir, 'references'), { recursive: true });
  await writeFile(join(dir, 'SKILL.md'), text);
  await writeFile(join(dir, 'references', 'cli.md'), 'cli');
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'openpencil-skill-'));
  homeDir = join(root, 'home');
  sourceDir = join(root, 'source');
  await mkdir(homeDir);
  await writeSkill(sourceDir, 'v1');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('installSkill', () => {
  test('copies to the canonical folder and links existing agents', async () => {
    await mkdir(join(homeDir, '.claude'));
    await mkdir(join(homeDir, '.cursor', 'skills'), { recursive: true });
    await mkdir(join(homeDir, '.gemini'));

    const { receipt, report } = await installSkill(options());
    const canonical = canonicalSkillPath(homeDir);

    assert.equal(canonical, join(homeDir, '.agents', 'skills', 'open-pencil'));
    assert.equal(report.action, 'installed');
    assert.deepEqual(report.providers, ['claude', 'cursor']);
    assert.equal(await skillText(canonical), 'v1');
    assert.ok((await lstat(providerPath('.claude'))).isSymbolicLink());
    assert.equal(await skillText(providerPath('.cursor')), 'v1');
    assert.equal(await exists(join(homeDir, '.gemini', 'config')), false);
    assert.equal(await exists(join(homeDir, '.grok')), false);
    assert.deepEqual(await readdir(join(homeDir, '.agents', 'skills')), ['open-pencil']);
    assert.deepEqual(parseSkillReceipt(JSON.parse(JSON.stringify(receipt))), receipt);
  });

  test('honors home env overrides', async () => {
    const claudeHome = join(root, 'claude-home');
    await mkdir(claudeHome);
    await mkdir(join(homeDir, '.claude'));

    await installSkill(options(null, { env: { CLAUDE_CONFIG_DIR: claudeHome } }));

    assert.equal(await skillText(join(claudeHome, 'skills', 'open-pencil')), 'v1');
    assert.equal(await exists(providerPath('.claude')), false);
  });

  test('skips an override whose folder does not exist', async () => {
    await mkdir(join(homeDir, '.claude'));
    const missing = join(root, 'missing');

    const { report } = await installSkill(options(null, { env: { CLAUDE_CONFIG_DIR: missing } }));

    assert.deepEqual(report.providers, []);
    assert.equal(await exists(missing), false);
  });

  test('links on Windows', async () => {
    await mkdir(join(homeDir, '.claude'));
    const { receipt, report } = await installSkill(options(null, { platform: 'win32' }));
    assert.deepEqual(report.errors, []);
    assert.equal(receipt?.placements[0]?.kind, 'link');
    assert.equal(await skillText(providerPath('.claude')), 'v1');
  });

  test('leaves a foreign skill alone', async () => {
    const canonical = canonicalSkillPath(homeDir);
    await writeSkill(canonical, 'mine');
    await mkdir(join(homeDir, '.claude'));

    const { receipt, report } = await installSkill(options());

    assert.equal(receipt, null);
    assert.equal(report.action, 'conflict');
    assert.equal(report.installed, false);
    assert.equal(await skillText(canonical), 'mine');
    assert.equal(await exists(providerPath('.claude')), false);
  });

  test('does not adopt an identical foreign skill', async () => {
    await writeSkill(canonicalSkillPath(homeDir), 'v1');
    const { receipt, report } = await installSkill(options());
    assert.equal(receipt, null);
    assert.equal(report.conflicts.length, 1);
  });

  test('leaves a foreign provider skill alone', async () => {
    await writeSkill(providerPath('.claude'), 'mine');

    const { receipt, report } = await installSkill(options());

    assert.ok(receipt);
    assert.deepEqual(receipt.placements, []);
    assert.equal(report.conflicts.length, 1);
    assert.equal(await skillText(providerPath('.claude')), 'mine');
  });

  test('updates an unmodified install and adds new agents', async () => {
    const first = await installSkill(options());
    await writeFile(join(sourceDir, 'SKILL.md'), 'v2');
    await mkdir(join(homeDir, '.kiro'));

    const { receipt, report } = await installSkill(options(first.receipt));

    assert.equal(report.action, 'updated');
    assert.notEqual(receipt?.hash, first.receipt?.hash);
    assert.equal(await skillText(providerPath('.kiro')), 'v2');
  });

  test('does not overwrite a user-edited install', async () => {
    const first = await installSkill(options());
    const canonical = canonicalSkillPath(homeDir);
    await writeFile(join(canonical, 'notes.md'), 'edited');
    await writeFile(join(sourceDir, 'SKILL.md'), 'v2');

    const { receipt, report } = await installSkill(options(first.receipt));

    assert.equal(report.action, 'conflict');
    assert.deepEqual(receipt, first.receipt);
    assert.equal(await skillText(canonical), 'v1');
  });

  test('skips a provider folder that is the canonical folder', async () => {
    await mkdir(join(homeDir, '.agents', 'skills'), { recursive: true });
    await mkdir(join(homeDir, '.claude'));
    await symlink(join(homeDir, '.agents', 'skills'), join(homeDir, '.claude', 'skills'));

    const { report } = await installSkill(options());

    assert.deepEqual(report.providers, []);
    assert.deepEqual(report.conflicts, []);
  });
});

describe('refreshSkill', () => {
  test('does nothing when never installed', async () => {
    const { receipt, report } = await refreshSkill(options());
    assert.equal(receipt, null);
    assert.equal(report.action, 'skipped');
    assert.equal(await exists(canonicalSkillPath(homeDir)), false);
  });

  test('updates an unmodified install', async () => {
    await mkdir(join(homeDir, '.claude'));
    const first = await installSkill(options());
    await writeFile(join(sourceDir, 'SKILL.md'), 'v2');

    const { receipt, report } = await refreshSkill(options(first.receipt));

    assert.equal(report.action, 'updated');
    assert.equal(await skillText(providerPath('.claude')), 'v2');
    assert.equal(receipt?.placements.length, 1);
    assert.deepEqual(await readdir(join(homeDir, '.agents', 'skills')), ['open-pencil']);
  });

  test('updates an owned copy placement', async () => {
    const first = await installSkill(options());
    assert.ok(first.receipt);
    const copyPath = providerPath('.claude');
    await writeSkill(copyPath, 'v1');
    const receipt: SkillReceipt = {
      ...first.receipt,
      placements: [{ provider: 'claude', path: copyPath, kind: 'copy', hash: first.receipt.hash }],
    };
    await writeFile(join(sourceDir, 'SKILL.md'), 'v2');

    const next = await refreshSkill(options(receipt));

    assert.equal(await skillText(copyPath), 'v2');
    const placement = next.receipt?.placements[0];
    assert.ok(placement?.kind === 'copy');
    assert.equal(placement.hash, next.receipt?.hash);
  });

  test('leaves an edited install alone', async () => {
    const first = await installSkill(options());
    const canonical = canonicalSkillPath(homeDir);
    await writeFile(join(canonical, 'SKILL.md'), 'edited');
    await writeFile(join(sourceDir, 'SKILL.md'), 'v2');

    const { receipt, report } = await refreshSkill(options(first.receipt));

    assert.equal(report.action, 'conflict');
    assert.deepEqual(receipt, first.receipt);
    assert.equal(await skillText(canonical), 'edited');
  });

  test('does not recreate a deleted install', async () => {
    const first = await installSkill(options());
    await rm(canonicalSkillPath(homeDir), { recursive: true });

    const { report } = await refreshSkill(options(first.receipt));

    assert.equal(report.action, 'skipped');
    assert.equal(await exists(canonicalSkillPath(homeDir)), false);
  });
});

describe('removeSkill', () => {
  test('removes the copy and its links', async () => {
    await mkdir(join(homeDir, '.claude'));
    const first = await installSkill(options());

    const { receipt, report } = await removeSkill(options(first.receipt));

    assert.equal(receipt, null);
    assert.equal(report.action, 'removed');
    assert.deepEqual(await readdir(join(homeDir, '.agents', 'skills')), []);
    assert.deepEqual(await readdir(join(homeDir, '.claude', 'skills')), []);
  });

  test('does not remove a foreign skill', async () => {
    const canonical = canonicalSkillPath(homeDir);
    await writeSkill(canonical, 'mine');

    const { report } = await removeSkill(options());

    assert.equal(report.action, 'conflict');
    assert.equal(await skillText(canonical), 'mine');
  });

  test('does not remove an edited skill', async () => {
    const first = await installSkill(options());
    const canonical = canonicalSkillPath(homeDir);
    await writeFile(join(canonical, 'SKILL.md'), 'edited');

    const { receipt, report } = await removeSkill(options(first.receipt));

    assert.equal(report.action, 'conflict');
    assert.ok(receipt);
    assert.equal(await skillText(canonical), 'edited');
  });

  test('does not remove a replaced provider link', async () => {
    await mkdir(join(homeDir, '.claude'));
    const first = await installSkill(options());
    const linkPath = providerPath('.claude');
    await rm(linkPath);
    await symlink(sourceDir, linkPath);

    const { report } = await removeSkill(options(first.receipt));

    assert.equal(report.conflicts.length, 1);
    assert.equal(report.installed, false);
    assert.ok(await exists(linkPath));
    assert.equal(await exists(canonicalSkillPath(homeDir)), false);
  });
});

describe('inspectSkill', () => {
  test('reports missing, installed and edited states', async () => {
    assert.equal((await inspectSkill(options())).installed, false);
    const { receipt } = await installSkill(options());
    const installed = await inspectSkill(options(receipt));
    assert.equal(installed.installed, true);
    assert.deepEqual(installed.conflicts, []);
    await writeFile(join(canonicalSkillPath(homeDir), 'SKILL.md'), 'edited');
    assert.equal((await inspectSkill(options(receipt))).conflicts.length, 1);
  });

  test('rejects malformed receipts', () => {
    assert.equal(parseSkillReceipt(null), null);
    assert.equal(parseSkillReceipt({ path: 'x' }), null);
    assert.equal(
      parseSkillReceipt({
        path: 'x',
        hash: 'y',
        placements: [{ provider: 'claude', path: '/tmp/other', kind: 'link', target: 'x' }],
      }),
      null,
    );
  });
});
