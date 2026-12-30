import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { BuildContext } from './context.ts';
import { UPSTREAM_NOTICES } from './editor.ts';
import { exists, log } from './process.ts';

const read = async (file: string): Promise<string> => (await readFile(file, 'utf8')).trim();

const section = (title: string, body: string): string =>
  `${title}\n${'='.repeat(title.length)}\n\n${body}`;

export const writeNotices = async (ctx: BuildContext): Promise<void> => {
  const upstream = (path: string): string => join(ctx.upstreamDir, path);
  const { repository, tag, commit } = ctx.upstream;

  const sections = [
    section(
      `OpenPencil ${tag}`,
      `https://github.com/${repository}/tree/${commit}\n\n${await read(upstream('LICENSE'))}`,
    ),
    section('Bundled packages', await read(join(ctx.outDir, UPSTREAM_NOTICES))),
  ];

  const engine = upstream('packages/html-engine/wasm/THIRD-PARTY-NOTICES.md');
  if (await exists(engine)) sections.push(section('HTML engine WebAssembly', await read(engine)));
  else log('Warning: no Rust notices found for the HTML engine WebAssembly');

  const assets = upstream('packages/core/assets');
  for (const file of (await readdir(assets)).filter((name) => name.endsWith('-OFL.txt')).sort()) {
    sections.push(
      section(`Font license: ${file.replace('-OFL.txt', '')}`, await read(join(assets, file))),
    );
  }

  const mermaid = upstream('packages/mermaid/src/upstream/MERMAID-LICENSE.txt');
  if (await exists(mermaid)) sections.push(section('Mermaid', await read(mermaid)));

  const target = join(ctx.repoDir, 'THIRD_PARTY_NOTICES.txt');
  await writeFile(target, `${sections.join('\n\n\n')}\n`);
  log(`Wrote ${target}`);
};
