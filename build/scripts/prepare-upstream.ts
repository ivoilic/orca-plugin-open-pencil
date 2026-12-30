import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { type Bun, ensureBun } from './bun.ts';
import { type BuildContext, createContext } from './context.ts';
import { sha256 } from './download.ts';
import { buildPackages, installUpstream } from './packages.ts';
import { restorePatches } from './patches.ts';
import { main } from './process.ts';
import { fetchUpstream } from './upstream.ts';

export const setUpUpstream = async (ctx: BuildContext): Promise<Bun> => {
  await fetchUpstream(ctx);
  const bun = await ensureBun(ctx);
  await restorePatches(ctx);
  await installUpstream(ctx, bun);
  return bun;
};

export const prepareUpstream = async (ctx: BuildContext): Promise<void> => {
  const bun = await setUpUpstream(ctx);
  await buildPackages(ctx, bun, sha256(JSON.stringify([])));
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(async () => prepareUpstream(await createContext()));
}
