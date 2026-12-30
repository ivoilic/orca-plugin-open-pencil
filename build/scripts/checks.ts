import { readFile, readdir, stat } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';

import { log } from './process.ts';

const MIB = 1024 * 1024;

export const LIMITS = {
  files: 2000,
  totalBytes: 50 * MIB,
  scriptBytes: 10 * MIB,
  wasmBytes: 16 * MIB,
};

/** Set to true, or pass `--fail-on-eval`, to fail the build on `Function(` or `eval(`. */
export const FAIL_ON_EVAL = false;

const IGNORED = new Set(['node_modules', '.git', '.orca']);
const SCRIPT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.html', '.htm']);
// `Function(` covers `new Function(` too. Member calls such as SkSL's `shader.eval(` are skipped.
const EVAL_PATTERN =
  /(?<![\w$.\\])(?:new\s+)?Function\s*\((?!\?)|(?<![\w$.\\])eval\s*\(|\b(?:window|globalThis|self)\.(?:eval|Function)\s*\(|\(0,\s*eval\)\s*\(/g;
const CONTEXT_CHARS = 80;

export type PluginFile = { path: string; bytes: number };

export const listFiles = async (root: string, dir = root): Promise<PluginFile[]> => {
  const files: PluginFile[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (IGNORED.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(root, path)));
    else if (entry.isFile())
      files.push({ path: relative(root, path), bytes: (await stat(path)).size });
  }
  return files;
};

export const formatBytes = (bytes: number): string => `${(bytes / MIB).toFixed(2)} MiB`;

const totalBytes = (files: PluginFile[]): number =>
  files.reduce((sum, file) => sum + file.bytes, 0);

const findEval = async (editorDir: string, files: PluginFile[]): Promise<number> => {
  let count = 0;
  for (const file of files) {
    if (!SCRIPT_EXTENSIONS.has(extname(file.path))) continue;
    const text = await readFile(join(editorDir, file.path), 'utf8');
    for (const match of text.matchAll(EVAL_PATTERN)) {
      count += 1;
      const start = Math.max(0, match.index - CONTEXT_CHARS);
      const end = match.index + match[0].length + CONTEXT_CHARS;
      const context = text.slice(start, end).replace(/\s+/g, ' ');
      console.warn(
        `[openpencil-orca] eval finding in editor/${file.path}@${match.index}: ${context}`,
      );
    }
  }
  return count;
};

export const checkOutput = async (
  repoDir: string,
  editorDir: string,
  failOnEval: boolean,
): Promise<void> => {
  const editor = await listFiles(editorDir);
  const repo = await listFiles(repoDir);
  const problems: string[] = [];

  log(`Editor output: ${editor.length} files, ${formatBytes(totalBytes(editor))}`);
  log(`Plugin folder: ${repo.length} files, ${formatBytes(totalBytes(repo))}`);

  if (repo.length >= LIMITS.files) problems.push(`${repo.length} files (limit < ${LIMITS.files})`);
  if (totalBytes(repo) >= LIMITS.totalBytes) {
    problems.push(
      `${formatBytes(totalBytes(repo))} total (limit < ${formatBytes(LIMITS.totalBytes)})`,
    );
  }
  for (const file of repo) {
    const extension = extname(file.path).toLowerCase();
    const limit =
      extension === '.wasm'
        ? LIMITS.wasmBytes
        : SCRIPT_EXTENSIONS.has(extension)
          ? LIMITS.scriptBytes
          : undefined;
    if (limit !== undefined && file.bytes > limit) {
      problems.push(`${file.path} is ${formatBytes(file.bytes)} (limit ${formatBytes(limit)})`);
    }
  }

  const largest = editor.toSorted((a, b) => b.bytes - a.bytes).slice(0, 15);
  for (const file of largest) log(`  ${formatBytes(file.bytes).padStart(10)}  ${file.path}`);

  const evals = await findEval(editorDir, editor);
  log(`${evals} Function(/eval( occurrence(s) in the editor output`);
  if (evals > 0 && failOnEval) problems.push(`${evals} dynamic evaluation call(s)`);

  if (problems.length > 0) throw new Error(`Output checks failed:\n- ${problems.join('\n- ')}`);
};
