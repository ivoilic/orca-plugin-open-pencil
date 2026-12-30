import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { buildMcp } from './build-mcp.ts';
import { FAIL_ON_EVAL, checkOutput } from './checks.ts';
import { type BuildContext, createContext, isRecord } from './context.ts';
import { buildEditor, copyBridge, publishEditor } from './editor.ts';
import { convertBundledFonts } from './fonts.ts';
import { writeNotices } from './notices.ts';
import { buildPackages } from './packages.ts';
import { applyPatches } from './patches.ts';
import { setUpUpstream } from './prepare-upstream.ts';
import { exists, log, main } from './process.ts';

/**
 * Optional skill hook. When `build/scripts/build-skill.ts` exists, the build calls its
 * `buildSkill` export after the editor is written:
 *
 * ```ts
 * export const buildSkill = async (ctx: { upstreamDir: string; repoDir: string; version: string }) => void
 * ```
 */
export type SkillContext = { upstreamDir: string; repoDir: string; version: string };

const runSkillHook = async (ctx: BuildContext): Promise<void> => {
  const hook = join(ctx.buildDir, 'scripts', 'build-skill.ts');
  if (!(await exists(hook))) return;
  const module: unknown = await import(pathToFileURL(hook).href);
  if (!isRecord(module) || typeof module.buildSkill !== 'function') {
    throw new Error('scripts/build-skill.ts must export a `buildSkill` function');
  }
  const skillContext: SkillContext = {
    upstreamDir: ctx.upstreamDir,
    repoDir: ctx.repoDir,
    version: ctx.upstream.version,
  };
  log('Running the skill build hook');
  await module.buildSkill(skillContext);
};

export const build = async (): Promise<void> => {
  const ctx = await createContext();
  const bun = await setUpUpstream(ctx);
  const patchHash = await applyPatches(ctx);
  await convertBundledFonts(ctx);
  await copyBridge(ctx);
  await buildPackages(ctx, bun, patchHash);
  await buildMcp(ctx, bun);
  await buildEditor(ctx, bun);
  const editorDir = await publishEditor(ctx);
  await writeNotices(ctx);
  await runSkillHook(ctx);
  await checkOutput(
    ctx.repoDir,
    editorDir,
    FAIL_ON_EVAL || process.argv.includes('--fail-on-eval'),
  );
  log('Build complete');
};

main(build);
