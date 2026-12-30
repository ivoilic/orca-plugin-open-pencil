import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { isObject } from '../shared/mcp-protocol.ts';
import { MCP_PACKAGE, MCP_VERSION, RUNTIME_SOURCE } from './constants.ts';
import { errorCode, errorMessage } from './errors.ts';
import { pathExists, renameWithRetry, sha256 } from './files.ts';
import type { McpRuntime } from './runtime-api.ts';

export type PackageManager = 'npm' | 'pnpm';

export type RunCommand = (
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; signal?: AbortSignal },
) => Promise<void>;

export type InstallOptions = {
  cacheDir?: string;
  version?: string;
  runtimeSource?: string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  findCommand?: (name: PackageManager) => Promise<string | undefined>;
  run?: RunCommand;
};

const INSTALL_TIMEOUT_MS = 10 * 60_000;
const MARKER = '.installed';

export const defaultCacheDir = (
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): string => {
  if (env.OPENPENCIL_ORCA_CACHE) return resolve(env.OPENPENCIL_ORCA_CACHE);
  if (platform === 'win32') {
    return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'openpencil-orca');
  }
  return join(env.XDG_CACHE_HOME || join(home, '.cache'), 'openpencil-orca');
};

const pathKey = (env: NodeJS.ProcessEnv): string =>
  Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';

/** Desktop apps often start with a short PATH, so the usual Node folders are searched too. */
const searchDirs = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] => {
  const dirs = (env[pathKey(env)] ?? '').split(platform === 'win32' ? ';' : delimiter);
  const home = env.HOME || env.USERPROFILE || homedir();
  const extra =
    platform === 'win32'
      ? [
          join(env.ProgramFiles || 'C:\\Program Files', 'nodejs'),
          join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'npm'),
          join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'pnpm'),
        ]
      : [
          '/opt/homebrew/bin',
          '/usr/local/bin',
          '/usr/bin',
          join(home, '.volta', 'bin'),
          join(home, '.local', 'share', 'pnpm'),
          join(home, 'Library', 'pnpm'),
        ];
  return [...dirs, dirname(process.execPath), ...extra].filter((dir) => dir.length > 0);
};

export const findOnPath = async (
  name: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): Promise<string | undefined> => {
  const names = platform === 'win32' ? [`${name}.cmd`, `${name}.exe`] : [name];
  for (const dir of searchDirs(env, platform)) {
    for (const file of names) {
      const candidate = join(dir, file);
      const mode = platform === 'win32' ? constants.F_OK : constants.X_OK;
      const found = await access(candidate, mode).then(
        () => true,
        () => false,
      );
      if (found) return candidate;
    }
  }
  return undefined;
};

const runCommand =
  (platform: NodeJS.Platform): RunCommand =>
  (command, args, { cwd, env, signal }) =>
    new Promise((done, fail) => {
      const options = { cwd, env, signal, timeout: INSTALL_TIMEOUT_MS, windowsHide: true };
      // Node cannot start a `.cmd` shim without a shell. Every argument here is fixed.
      const child =
        platform === 'win32' && /\.(cmd|bat)$/i.test(command)
          ? spawn(
              env.ComSpec || 'cmd.exe',
              ['/d', '/s', '/c', `"${[command, ...args].map((arg) => `"${arg}"`).join(' ')}"`],
              {
                ...options,
                windowsVerbatimArguments: true,
              },
            )
          : spawn(command, args, options);
      let output = '';
      const collect = (chunk: Buffer): void => {
        output = (output + chunk.toString()).slice(-4000);
      };
      child.stdout?.on('data', collect);
      child.stderr?.on('data', collect);
      child.stdin?.end();
      child.on('error', fail);
      child.on('close', (code) => {
        if (code === 0) done();
        else fail(new Error(`${command} exited with ${code ?? 'a signal'}: ${output.trim()}`));
      });
    });

const installArgs = (manager: PackageManager): string[] =>
  manager === 'npm'
    ? ['install', '--ignore-scripts', '--no-audit', '--no-fund']
    : [
        'install',
        '--ignore-scripts',
        '--ignore-workspace',
        '--config.node-linker=hoisted',
        '--config.reporter=append-only',
      ];

const packageDir = (dir: string): string => join(dir, 'node_modules', ...MCP_PACKAGE.split('/'));

const installedVersion = async (dir: string): Promise<string | undefined> => {
  try {
    const manifest: unknown = JSON.parse(
      await readFile(join(packageDir(dir), 'package.json'), 'utf8'),
    );
    return isObject(manifest) && typeof manifest.version === 'string'
      ? manifest.version
      : undefined;
  } catch {
    return undefined;
  }
};

const isInstalled = async (dir: string, version: string): Promise<boolean> =>
  (await pathExists(join(dir, MARKER))) && (await installedVersion(dir)) === version;

/** Installs the pinned MCP package into the user cache once and returns its folder. */
export const installMcpPackage = async (options: InstallOptions = {}): Promise<string> => {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const version = options.version ?? MCP_VERSION;
  const root = join(options.cacheDir ?? defaultCacheDir(env, platform), 'mcp');
  const target = join(root, version);
  if (await isInstalled(target, version)) return target;

  const find = options.findCommand ?? ((name: PackageManager) => findOnPath(name, env, platform));
  const run = options.run ?? runCommand(platform);
  let manager: PackageManager = 'npm';
  let command = await find('npm');
  if (!command) {
    manager = 'pnpm';
    command = await find('pnpm');
  }
  if (!command) {
    throw new Error(
      `The OpenPencil MCP server needs npm or pnpm to install ${MCP_PACKAGE}. Install Node.js 22.12 or later and try again.`,
    );
  }

  await mkdir(root, { recursive: true });
  const staging = await mkdtemp(join(root, `.staging-${version}-`));
  try {
    const manifest = {
      name: 'openpencil-orca-mcp',
      private: true,
      type: 'module',
      dependencies: { [MCP_PACKAGE]: version },
    };
    await writeFile(join(staging, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    const key = pathKey(env);
    const separator = platform === 'win32' ? ';' : delimiter;
    const childEnv: NodeJS.ProcessEnv = {
      ...env,
      [key]: [dirname(command), env[key]].filter(Boolean).join(separator),
      npm_config_update_notifier: 'false',
    };
    // Electron's own Node would otherwise run npm's scripts as Electron.
    delete childEnv.ELECTRON_RUN_AS_NODE;
    delete childEnv.NODE_OPTIONS;
    try {
      await run(command, installArgs(manager), {
        cwd: staging,
        env: childEnv,
        signal: options.signal,
      });
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        throw new Error(
          `Could not start ${manager} at ${command}. Check that Node.js is installed.`,
        );
      }
      throw new Error(`Could not install ${MCP_PACKAGE}@${version}: ${errorMessage(error)}`);
    }
    const got = await installedVersion(staging);
    if (got !== version) {
      throw new Error(`Installing ${MCP_PACKAGE} gave ${got ?? 'nothing'} instead of ${version}`);
    }
    await writeFile(join(staging, MARKER), version);
    if (await isInstalled(target, version)) return target;
    await rm(target, { recursive: true, force: true });
    try {
      await renameWithRetry(staging, target);
    } catch (error) {
      if (!(await isInstalled(target, version))) throw error;
    }
    return target;
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
  }
};

const RUNTIME_EXPORTS = [
  'startServer',
  'createBlankDocument',
  'loadDocument',
  'evaluateJsx',
  'changesDocument',
];

const isRuntime = (value: unknown): value is McpRuntime =>
  isObject(value) && RUNTIME_EXPORTS.every((name) => typeof value[name] === 'function');

/** Copies the runtime beside the installed packages under a name that follows its content. */
export const placeRuntime = async (
  dir: string,
  source: string = RUNTIME_SOURCE,
): Promise<string> => {
  const bytes = await readFile(source).catch((error: unknown) => {
    throw new Error(`The MCP runtime is missing at ${source}: ${errorMessage(error)}`);
  });
  const name = `mcp-runtime-${sha256(bytes).slice(0, 16)}.mjs`;
  const path = join(dir, name);
  if (!(await pathExists(path))) {
    const temp = `${path}.${process.pid}.tmp`;
    await writeFile(temp, bytes);
    await renameWithRetry(temp, path);
  }
  for (const entry of await readdir(dir)) {
    if (entry !== name && /^mcp-runtime-[0-9a-f]+\.mjs$/.test(entry)) {
      await rm(join(dir, entry), { force: true }).catch(() => undefined);
    }
  }
  return path;
};

export const loadMcpRuntime = async (options: InstallOptions = {}): Promise<McpRuntime> => {
  const source = options.runtimeSource ?? RUNTIME_SOURCE;
  if (!(await pathExists(source))) throw new Error(`The MCP runtime is missing at ${source}`);
  const dir = await installMcpPackage(options);
  const path = await placeRuntime(dir, source);
  const loaded: unknown = await import(pathToFileURL(path).href);
  if (!isRuntime(loaded)) throw new Error(`The MCP runtime at ${path} lacks expected exports`);
  return loaded;
};
