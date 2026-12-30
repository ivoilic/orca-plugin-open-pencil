import assert from 'node:assert/strict';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { createConsent } from '../../worker/mcp/consent.ts';
import { DISABLED_TOOLS, MCP_PORT, MCP_VERSION } from '../../worker/mcp/constants.ts';
import { sha256 } from '../../worker/mcp/files.ts';
import { type RunCommand, defaultCacheDir, loadMcpRuntime } from '../../worker/mcp/install.ts';
import type { McpRuntime, ServerOptions } from '../../worker/mcp/runtime-api.ts';
import { type McpStatus, createMcpService } from '../../worker/mcp/service.ts';
import {
  type WorkspaceHost,
  type WorkspaceRow,
  isLocalWorkspace,
  mcpRoots,
  orderedWorkspaces,
} from '../../worker/mcp/workspaces.ts';

let root = '';
let workspace = '';

const row = (path: string, id = 'w1', hostId: string | null = 'local'): WorkspaceRow => ({
  id,
  name: id,
  path,
  branch: null,
  hostId,
});

const hostOf = (rows: WorkspaceRow[], focused?: string): WorkspaceHost => ({
  list: async () => rows,
  focused: async () =>
    focused ? { workspaceId: focused, branch: '', displayName: focused } : null,
  open: async () => undefined,
});

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'mcp-service-')));
  workspace = join(root, 'ws');
  await mkdir(workspace);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('install', () => {
  const fakeInstall =
    (seen: string[][]): RunCommand =>
    async (command, args, { cwd }) => {
      seen.push([command, ...args]);
      const dir = join(cwd, 'node_modules', '@open-pencil', 'mcp');
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'package.json'), JSON.stringify({ version: MCP_VERSION }));
    };

  const runtimeSource = async (): Promise<string> => {
    const path = join(root, 'mcp-runtime.mjs');
    await writeFile(
      path,
      ['startServer', 'createBlankDocument', 'loadDocument', 'evaluateJsx', 'changesDocument']
        .map((name) => `export const ${name} = () => undefined;`)
        .join('\n'),
    );
    return path;
  };

  test('installs once into the cache and loads a hashed runtime', async () => {
    const seen: string[][] = [];
    const options = {
      cacheDir: join(root, 'cache'),
      runtimeSource: await runtimeSource(),
      findCommand: async (name: string) => `/bin/${name}`,
      run: fakeInstall(seen),
    };
    const runtime = await loadMcpRuntime(options);
    assert.equal(typeof runtime.startServer, 'function');
    await loadMcpRuntime(options);
    assert.deepEqual(seen, [
      ['/bin/npm', 'install', '--ignore-scripts', '--no-audit', '--no-fund'],
    ]);
    assert.deepEqual(await readdir(join(root, 'cache', 'mcp')), [MCP_VERSION]);
    const files = await readdir(join(root, 'cache', 'mcp', MCP_VERSION));
    assert.ok(files.some((file) => /^mcp-runtime-[0-9a-f]{16}\.mjs$/.test(file)));
  });

  test('falls back to pnpm and explains a missing package manager', async () => {
    const seen: string[][] = [];
    const source = await runtimeSource();
    await loadMcpRuntime({
      cacheDir: join(root, 'one'),
      runtimeSource: source,
      findCommand: async (name) => (name === 'pnpm' ? '/bin/pnpm' : undefined),
      run: fakeInstall(seen),
    });
    assert.equal(seen[0]?.[0], '/bin/pnpm');
    await assert.rejects(
      loadMcpRuntime({
        cacheDir: join(root, 'two'),
        runtimeSource: source,
        findCommand: async () => undefined,
      }),
      /needs npm or pnpm/,
    );
  });

  test('cleans up a failed install', async () => {
    await assert.rejects(
      loadMcpRuntime({
        cacheDir: join(root, 'cache'),
        runtimeSource: await runtimeSource(),
        findCommand: async () => '/bin/npm',
        run: async () => {
          throw new Error('offline');
        },
      }),
      /offline/,
    );
    assert.deepEqual(await readdir(join(root, 'cache', 'mcp')), []);
  });

  test('picks a cache folder for each platform', () => {
    assert.equal(
      defaultCacheDir({}, 'darwin', '/home/me'),
      join('/home/me', '.cache', 'openpencil-orca'),
    );
    assert.equal(
      defaultCacheDir({ LOCALAPPDATA: 'C:\\L' }, 'win32', 'C:\\me'),
      join('C:\\L', 'openpencil-orca'),
    );
  });
});

describe('workspaces and consent', () => {
  test('keeps local workspaces and puts the focused one first', async () => {
    const other = join(root, 'other');
    await mkdir(other);
    const host = hostOf([row(workspace), row(other, 'w2', null), row(root, 'w3', 'ssh:box')], 'w2');
    assert.deepEqual(
      (await orderedWorkspaces(host)).map((entry) => entry.id),
      ['w2', 'w1'],
    );
    assert.equal(isLocalWorkspace(row('\\\\wsl$\\Ubuntu\\home')), false);
    assert.equal(isLocalWorkspace(row('//wsl.localhost/Ubuntu/home')), false);
    assert.deepEqual(await mcpRoots(workspace, [{ id: 'w2', path: other }]), [workspace, other]);
  });

  test('allows only suitable files inside workspaces', async () => {
    const consent = createConsent(hostOf([row(workspace)]));
    const at = (name: string): string => join(workspace, name);
    await consent({ tool: 'open_document', access: 'write', path: at('a.fig') });
    await consent({
      tool: 'export_image',
      access: 'write',
      path: at('out/a.png'),
      mimeType: 'image/png',
    });
    await consent({ tool: 'export_svg', access: 'write', path: at('a.svg') });
    await consent({ tool: 'set_image_fill', access: 'read', path: at('a.jpg') });

    const refuse = (request: Parameters<typeof consent>[0], pattern: RegExp) =>
      assert.rejects(consent(request), pattern);
    await refuse(
      { tool: 'open_document', access: 'write', path: join(root, 'a.fig') },
      /workspace/,
    );
    await refuse({ tool: 'open_document', access: 'write', path: at('a.pen') }, /\.fig/);
    await refuse({ tool: 'export_svg', access: 'write', path: at('a.fig') }, /\.fig/);
    await refuse(
      { tool: 'export_image', access: 'write', path: at('a.js'), mimeType: 'image/png' },
      /\.png/,
    );
    await refuse({ tool: 'get_jsx', access: 'write', path: at('package.json') }, /\.jsx/);
    await refuse({ tool: 'create_document', access: 'write', path: at('.git/a.fig') }, /\.git/);
    await symlink(root, join(workspace, 'escape'));
    await refuse(
      { tool: 'create_document', access: 'write', path: at('escape/a.fig') },
      /workspace/,
    );
  });
});

describe('service', () => {
  test('starts, stops, retries and keeps answering polls', async () => {
    const statuses: McpStatus['state'][] = [];
    let fail = true;
    let closed = 0;
    let server: ServerOptions | undefined;
    const runtime: McpRuntime = {
      startServer: async (options) => {
        server = options;
        return {
          close: async () => {
            closed++;
          },
        };
      },
      createBlankDocument: async () => {
        throw new Error('unused');
      },
      loadDocument: async () => {
        throw new Error('unused');
      },
      evaluateJsx: (source) => ({ source, tree: null, warnings: [] }),
      changesDocument: () => false,
    };
    const service = createMcpService({
      host: hostOf([row(workspace)]),
      storage: { read: async () => null, write: async () => undefined },
      onStatus: (status) => {
        statuses.push(status.state);
      },
      loadRuntime: async () => {
        if (fail) throw new Error('no npm');
        return runtime;
      },
      home: root,
      holdMs: 20,
    });

    await service.setEnabled(false);
    const poll = await service.relay.poll(
      {
        tabKey: 't',
        state: {
          hash: sha256('x'),
          size: 1,
          pending: false,
          readOnly: false,
          document: {
            name: 'x',
            kind: 'design',
            current_page_id: 'p',
            current_page_name: 'P',
            pages: [],
          },
        },
      },
      {
        panel: { id: 'p', surface: 'editor', contributionId: 'openpencil' },
        signal: new AbortController().signal,
      },
    );
    assert.deepEqual(poll, { messages: [] });

    await service.setEnabled(true);
    assert.equal(service.status().state, 'error');
    fail = false;
    assert.match(service.report(), /no npm.*Retrying/);
    await service.setEnabled(true);
    assert.equal(service.status().state, 'ready');
    assert.equal(server?.port, MCP_PORT);
    assert.deepEqual(server?.roots, [root]);
    assert.deepEqual(server?.disabledTools, DISABLED_TOOLS);
    await service.setEnabled(false);
    assert.equal(closed, 1);
    await service.setEnabled(true);
    await service.dispose();
    assert.equal(closed, 2);
    assert.deepEqual(statuses.slice(0, 2), ['off', 'starting']);
  });

  test('the manifest matches the MCP constants', async () => {
    const manifest = JSON.parse(
      await readFile(new URL('../../orca-plugin.json', import.meta.url), 'utf8'),
    ) as { contributes: { mcpServers: { args: string[]; env: Record<string, string> }[] } };
    const [entry] = manifest.contributes.mcpServers;
    assert.ok(entry?.args.includes(`@open-pencil/mcp@${MCP_VERSION}`));
    assert.equal(entry?.env.OPENPENCIL_MCP_PORT, String(MCP_PORT));
    const upstream = JSON.parse(
      await readFile(new URL('../upstream.json', import.meta.url), 'utf8'),
    ) as { version: string };
    assert.equal(MCP_VERSION, upstream.version);
  });
});
