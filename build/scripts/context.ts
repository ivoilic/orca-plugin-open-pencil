import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type UpstreamPin = {
  repository: string;
  tag: string;
  version: string;
  commit: string;
  sha256: string;
  bun: string;
};

export type BuildContext = {
  repoDir: string;
  buildDir: string;
  cacheDir: string;
  upstreamDir: string;
  downloadsDir: string;
  tarball: string;
  outDir: string;
  upstream: UpstreamPin;
};

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const readString = (record: Record<string, unknown>, key: string): string => {
  const value = record[key];
  if (typeof value !== 'string' || value === '') {
    throw new Error(`Expected a non-empty string for "${key}"`);
  }
  return value;
};

export const readJson = async (file: string): Promise<Record<string, unknown>> => {
  const value: unknown = JSON.parse(await readFile(file, 'utf8'));
  if (!isRecord(value)) throw new Error(`${file} is not a JSON object`);
  return value;
};

const readPin = async (file: string): Promise<UpstreamPin> => {
  const pin = await readJson(file);
  return {
    repository: readString(pin, 'repository'),
    tag: readString(pin, 'tag'),
    version: readString(pin, 'version'),
    commit: readString(pin, 'commit'),
    sha256: readString(pin, 'sha256'),
    bun: readString(pin, 'bun'),
  };
};

export const createContext = async (): Promise<BuildContext> => {
  const buildDir = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
  const repoDir = resolve(buildDir, '..');
  const cacheDir = resolve(
    process.env.OPENPENCIL_ORCA_CACHE || join(homedir(), '.cache', 'openpencil-orca'),
  );
  const fromRepo = relative(repoDir, cacheDir);
  if (!fromRepo.startsWith('..') && !isAbsolute(fromRepo)) {
    throw new Error(`The cache directory must be outside the repo: ${cacheDir}`);
  }
  const upstream = await readPin(join(buildDir, 'upstream.json'));
  const downloadsDir = join(cacheDir, 'downloads');
  return {
    repoDir,
    buildDir,
    cacheDir,
    upstreamDir: join(cacheDir, 'upstream'),
    downloadsDir,
    tarball: join(downloadsDir, `open-pencil-${upstream.commit}.tar.gz`),
    outDir: join(cacheDir, 'out', 'editor'),
    upstream,
  };
};
