import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { isRecord, readString } from './context.ts';
import { exists, log, run } from './process.ts';

const REGISTRY = 'https://registry.npmjs.org';

const fetchOk = async (url: string): Promise<Response> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`GET ${url} failed with ${response.status}`);
  return response;
};

export const download = async (
  url: string,
  file: string,
  verify: (bytes: Buffer) => boolean,
): Promise<void> => {
  if ((await exists(file)) && verify(await readFile(file))) return;
  log(`Downloading ${url}`);
  const bytes = Buffer.from(await (await fetchOk(url)).arrayBuffer());
  if (!verify(bytes)) throw new Error(`Checksum mismatch for ${url}`);
  await mkdir(dirname(file), { recursive: true });
  const partial = `${file}.partial`;
  await writeFile(partial, bytes);
  await rename(partial, file);
};

export const sha256 = (bytes: Buffer | string): string =>
  createHash('sha256').update(bytes).digest('hex');

export const matchesIntegrity = (bytes: Buffer, integrity: string): boolean =>
  integrity.split(/\s+/).some((entry) => {
    const [algorithm, digest] = entry.split('-', 2);
    if (!algorithm || !digest || !['sha256', 'sha384', 'sha512'].includes(algorithm)) {
      return false;
    }
    return createHash(algorithm).update(bytes).digest('base64') === digest;
  });

export const extract = async (tarball: string, target: string): Promise<void> => {
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  await run('tar', ['-xzf', tarball, '-C', target, '--strip-components=1']);
};

/** Downloads an npm package tarball, verifies its registry integrity and extracts it. */
export const fetchNpmPackage = async (
  downloadsDir: string,
  name: string,
  version: string,
): Promise<string> => {
  const metadata: unknown = await (
    await fetchOk(`${REGISTRY}/${name.replace('/', '%2f')}/${version}`)
  ).json();
  if (!isRecord(metadata) || !isRecord(metadata.dist)) {
    throw new Error(`No registry metadata for ${name}@${version}`);
  }
  const integrity = readString(metadata.dist, 'integrity');
  const url = readString(metadata.dist, 'tarball');
  const base = join(downloadsDir, `${name.replace(/^@/, '').replace('/', '-')}-${version}`);
  await download(url, `${base}.tgz`, (bytes) => matchesIntegrity(bytes, integrity));
  await extract(`${base}.tgz`, base);
  return base;
};
