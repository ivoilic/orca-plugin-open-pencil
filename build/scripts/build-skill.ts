import { copyFile, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { setupPatches } from '../skill/setup-patches.ts';

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/;
const TITLE = /^# OpenPencil[ \t]*\r?\n/m;

const fillVersion = (text: string, version: string): string =>
  text.replaceAll('{{version}}', version);

const replaceOnce = (text: string, find: string, replace: string, file: string): string => {
  const index = text.indexOf(find);
  if (index === -1) throw new Error(`buildSkill: anchor not found in ${file}: ${find}`);
  if (text.indexOf(find, index + find.length) !== -1) {
    throw new Error(`buildSkill: anchor is ambiguous in ${file}: ${find}`);
  }
  return text.slice(0, index) + replace + text.slice(index + find.length);
};

const insertSection = (skill: string, section: string): string => {
  const frontmatter = FRONTMATTER.exec(skill);
  if (!frontmatter || !/^name:\s*open-pencil\s*$/m.test(frontmatter[1] ?? '')) {
    throw new Error('buildSkill: SKILL.md has no valid open-pencil frontmatter');
  }
  const header = frontmatter[0];
  const body = skill.slice(header.length);
  const title = TITLE.exec(body);
  if (!title) throw new Error('buildSkill: anchor not found in SKILL.md: # OpenPencil');
  const end = title.index + title[0].length;
  const rest = body.slice(end).replace(/^(\r?\n)+/, '');
  return `${header}${body.slice(0, end)}\n${section.trim()}\n\n## Modes and setup\n\n${rest}`;
};

export const buildSkill = async (ctx: {
  upstreamDir: string;
  repoDir: string;
  version: string;
}): Promise<void> => {
  const version = ctx.version.trim().replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`buildSkill: invalid version "${ctx.version}"`);
  }

  const source = join(ctx.upstreamDir, 'skills', 'open-pencil');
  const additions = join(ctx.repoDir, 'build', 'skill');
  const skillsDir = join(ctx.repoDir, 'skills');
  const target = join(skillsDir, 'open-pencil');

  const section = fillVersion(await readFile(join(additions, 'in-orca.md'), 'utf8'), version);
  const edited = new Map<string, string>();
  edited.set('SKILL.md', insertSection(await readFile(join(source, 'SKILL.md'), 'utf8'), section));
  for (const patch of setupPatches) {
    const text = edited.get(patch.file) ?? (await readFile(join(source, patch.file), 'utf8'));
    const replacement = fillVersion(patch.replace, version);
    edited.set(patch.file, replaceOnce(text, patch.find, replacement, patch.file));
  }

  await mkdir(skillsDir, { recursive: true });
  const staging = await mkdtemp(join(skillsDir, '.open-pencil-'));
  try {
    const staged = join(staging, 'open-pencil');
    await cp(source, staged, { recursive: true });
    for (const [file, text] of edited) await writeFile(join(staged, file), text);
    await copyFile(join(additions, 'blank.fig'), join(staged, 'blank.fig'));
    await rm(target, { recursive: true, force: true });
    await rename(staged, target);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
};
