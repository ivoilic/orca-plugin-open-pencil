import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import {
  type EditorRelay,
  type PanelContext,
  createEditorRelay,
} from '../../worker/mcp/editors.ts';
import { sha256 } from '../../worker/mcp/files.ts';
import {
  type Router,
  createRouter,
  documentIdFor,
  tabDocumentId,
} from '../../worker/mcp/router.ts';
import type { HeadlessDocument, McpRuntime, RpcResponse } from '../../worker/mcp/runtime-api.ts';
import type { WorkspaceRow } from '../../worker/mcp/workspaces.ts';
import {
  type Call,
  type CallResult,
  type Chunk,
  DOWNLOAD_CHUNK,
  type DocumentSummary,
  type EditorMessage,
  type EditorState,
  type Json,
  type JsxResult,
  UPLOAD_CHUNK,
  createAssembler,
  decodePayload,
  encodePayload,
  isObject,
  splitPayload,
} from '../../worker/shared/mcp-protocol.ts';

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);
const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const summary = (name: string, prefix = 'p'): DocumentSummary => ({
  name,
  kind: 'design',
  current_page_id: `${prefix}1`,
  current_page_name: 'One',
  pages: [
    { id: `${prefix}1`, name: 'One' },
    { id: `${prefix}2`, name: 'Two' },
  ],
});

const stateOf = (content: string, extra: Partial<EditorState> = {}): EditorState => ({
  hash: sha256(bytesOf(content)),
  size: bytesOf(content).byteLength,
  pending: false,
  readOnly: false,
  document: summary('Untitled', 'e'),
  ...extra,
});

const until = async (check: () => boolean): Promise<void> => {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await delay(5);
  }
  throw new Error('Timed out waiting');
};

type FakeRuntime = McpRuntime & {
  loads: string[];
  runs: { name: string; pageId: string | undefined }[];
  disposed: number;
  during?: () => Promise<void>;
};

const fakeRuntime = (): FakeRuntime => {
  const runtime: FakeRuntime = {
    loads: [],
    runs: [],
    disposed: 0,
    startServer: async () => ({ close: async () => undefined }),
    evaluateJsx: (source): JsxResult => ({ source, tree: { source }, warnings: [] }),
    changesDocument: (tool) => tool !== 'get_node',
    createBlankDocument: async () => bytesOf('blank'),
    loadDocument: async (bytes, path): Promise<HeadlessDocument> => {
      let content = textOf(bytes);
      runtime.loads.push(content);
      let disposed = false;
      return {
        summary: () => summary(path.split('/').pop() ?? path),
        run: async (name, _args, pageId) => {
          assert.equal(disposed, false);
          runtime.runs.push({ name, pageId });
          await runtime.during?.();
          assert.equal(disposed, false);
          const changed = runtime.changesDocument(name);
          if (changed) content += `+${name}`;
          return { result: { content }, pageId: pageId ?? 'p1', pageName: 'One', changed };
        },
        serialize: async () => bytesOf(content),
        dispose: () => {
          disposed = true;
          runtime.disposed++;
        },
      };
    },
  };
  return runtime;
};

type FakeEditor = {
  context: () => PanelContext;
  state: EditorState;
  calls: Call[];
  messages: EditorMessage[];
  identity: () => string | undefined;
  answer: (call: Call) => Promise<CallResult | undefined>;
  close: () => void;
};

const fakeEditor = (relay: EditorRelay, tabKey: string, state: EditorState): FakeEditor => {
  const panel = {
    id: `panel-${randomBytes(4).toString('hex')}`,
    surface: 'editor' as const,
    contributionId: 'openpencil',
  };
  const life = new AbortController();
  const assembler = createAssembler();
  const editor: FakeEditor = {
    context: () => ({ panel, signal: life.signal }),
    state,
    calls: [],
    messages: [],
    identity: () => {
      const found = editor.messages.findLast((message) => message.type === 'identity');
      return found?.type === 'identity' ? found.path : undefined;
    },
    answer: async (call) => ({
      ok: true,
      result: { live: call.command },
      pageId: call.pageId ?? 'e1',
    }),
    close: () => life.abort(),
  };
  const loop = async (): Promise<void> => {
    while (!life.signal.aborted) {
      const { messages } = await relay.poll({ tabKey, state: editor.state }, editor.context());
      for (const message of messages) {
        editor.messages.push(message);
        if (message.type !== 'call') continue;
        const text = assembler.add(message.id, message);
        if (text === undefined) continue;
        const call = (await decodePayload(text)) as Call;
        editor.calls.push(call);
        void (async () => {
          const result = await editor.answer(call);
          if (!result) return;
          const chunks = splitPayload(await encodePayload(result), UPLOAD_CHUNK);
          for (const chunk of chunks) {
            await relay.reply({ id: message.id, ...chunk, state: editor.state }, editor.context());
          }
        })();
      }
    }
  };
  void loop();
  return editor;
};

let root = '';
let workspace = '';
let runtime: FakeRuntime;
let relay: EditorRelay;
let router: Router;
let stored: unknown;
let opened: { workspaceId: string; path: string }[];
let onOpen: ((path: string) => void) | undefined;
let editors: FakeEditor[];

const row = (path: string, id = 'w1'): WorkspaceRow => ({
  id,
  name: id,
  path,
  branch: null,
  hostId: 'local',
});

const startRouter = (): Router =>
  createRouter({
    runtime,
    relay,
    host: {
      list: async () => [row(workspace)],
      focused: async () => ({ workspaceId: 'w1', branch: '', displayName: 'w1' }),
      open: async (workspaceId, path) => {
        opened.push({ workspaceId, path });
        onOpen?.(path);
      },
    },
    storage: {
      read: async () => stored,
      write: async (value: Json) => {
        stored = value;
      },
    },
    attachTimeoutMs: 1_000,
  });

const fig = async (name: string, content: string): Promise<string> => {
  const path = join(workspace, name);
  await writeFile(path, content);
  return path;
};

const attach = (tabKey: string, state: EditorState): FakeEditor => {
  const editor = fakeEditor(relay, tabKey, state);
  editors.push(editor);
  return editor;
};

const rpc = (
  command: string,
  args: Record<string, unknown> = {},
  signal: AbortSignal = new AbortController().signal,
  turns: string[] = [],
): Promise<RpcResponse> =>
  router.handle({ command, args }, { signal, turn: (state) => turns.push(state) });

const ok = (response: RpcResponse) => {
  if (!response.ok) assert.fail(response.error);
  return response;
};

const failed = (response: RpcResponse, pattern: RegExp): void => {
  if (response.ok) assert.fail('Expected an error');
  assert.match(response.error, pattern);
};

const agent = (session: string, resumes?: string) => ({
  session,
  kind: 'mcp',
  ...(resumes ? { resumes } : {}),
});

const tool = (
  name: string,
  extra: Record<string, unknown> = {},
  args: Record<string, unknown> = {},
) => rpc('tool', { name, args, ...extra });

const listed = async (): Promise<Record<string, unknown>[]> => {
  const { result } = ok(await rpc('list_documents'));
  assert.ok(isObject(result) && Array.isArray(result.documents));
  return result.documents.filter(isObject);
};

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'mcp-router-')));
  workspace = join(root, 'ws');
  await mkdir(workspace);
  await writeFile(join(root, 'outside.fig'), 'outside');
  runtime = fakeRuntime();
  relay = createEditorRelay({ evaluateJsx: () => runtime.evaluateJsx, holdMs: 50, graceMs: 200 });
  stored = null;
  opened = [];
  onOpen = undefined;
  editors = [];
  router = startRouter();
});

afterEach(async () => {
  for (const editor of editors) editor.close();
  await router.close();
  relay.close();
  await rm(root, { recursive: true, force: true });
});

describe('documents', () => {
  test('open_document registers without focusing and keeps a stable id', async () => {
    const path = await fig('a.fig', 'A');
    const { target } = ok(await rpc('open_document', { path }));
    assert.deepEqual(target, {
      documentId: documentIdFor(path),
      documentName: 'a.fig',
      path,
      pageId: 'p1',
      pageName: 'One',
    });
    assert.equal(opened.length, 0);
    assert.deepEqual(
      (await listed()).map((doc) => doc.id),
      [documentIdFor(path)],
    );
    ok(await rpc('close_document', { document_id: documentIdFor(path) }));
    assert.equal((await listed()).length, 0);
  });

  test('create_document writes a blank design once', async () => {
    const path = join(workspace, 'new', 'b.fig');
    ok(await rpc('create_document', { path }));
    assert.equal(await readFile(path, 'utf8'), 'blank');
    failed(await rpc('create_document', { path }), /already exists/);
    failed(await rpc('create_document', {}), /needs the path/);
    failed(
      await rpc('create_document', { path: join(workspace, 'c.fig'), kind: 'board' }),
      /design/,
    );
    failed(await rpc('open_document', { path: join(root, 'outside.fig') }), /workspace/);
  });

  test('list_recent_documents lists workspace designs', async () => {
    const path = await fig('a.fig', 'A');
    await mkdir(join(workspace, 'node_modules'));
    await fig('node_modules/skip.fig', 'S');
    await mkdir(join(workspace, '.hidden'));
    await fig('.hidden/skip.fig', 'S');
    const { result } = ok(await rpc('list_recent_documents'));
    assert.ok(isObject(result) && Array.isArray(result.files));
    assert.deepEqual(
      result.files.map((file: unknown) => (isObject(file) ? file.path : undefined)),
      [path],
    );
  });

  test('settings and network tools are off', async () => {
    failed(await rpc('get_settings'), /turned off/);
    failed(await rpc('update_settings'), /turned off/);
    failed(await tool('search_web'), /turned off/);
  });
});

describe('headless', () => {
  test('writes changes back and reuses the loaded document', async () => {
    const path = await fig('a.fig', 'A');
    ok(await rpc('open_document', { path, agent: agent('s1') }));
    const turns: string[] = [];
    ok(await rpc('tool', { name: 'set_fill', args: {}, agent: agent('s1') }, undefined, turns));
    assert.deepEqual(turns, ['queued', 'started']);
    ok(await tool('set_fill', { agent: agent('s1') }));
    assert.equal(await readFile(path, 'utf8'), 'A+set_fill+set_fill');
    assert.deepEqual(runtime.loads, ['A']);
    assert.deepEqual(await readdir(workspace), ['a.fig']);

    await writeFile(path, 'B');
    ok(await tool('get_node', { agent: agent('s1') }));
    assert.deepEqual(runtime.loads, ['A', 'B']);
  });

  test('loads an empty file as the blank design', async () => {
    const path = await fig('empty.fig', '');
    ok(await rpc('open_document', { path }));
    assert.deepEqual(runtime.loads, ['blank']);
  });

  test('refuses to overwrite a file changed during the call', async () => {
    const path = await fig('a.fig', 'A');
    ok(await rpc('open_document', { path }));
    runtime.during = () => writeFile(path, 'other');
    failed(await tool('set_fill'), /changed on disk/);
    assert.equal(await readFile(path, 'utf8'), 'other');
    assert.deepEqual(await readdir(workspace), ['a.fig']);
  });

  test('reruns live when an editor attaches during the call', async () => {
    const path = await fig('a.fig', 'A');
    ok(await rpc('open_document', { path }));
    let editor: FakeEditor | undefined;
    runtime.during = async () => {
      editor = attach('t1', stateOf('A'));
    };
    const { result, target } = ok(await tool('set_fill', { page_id: 'p2' }));
    assert.deepEqual(result, { live: 'tool' });
    assert.equal(editor?.calls[0]?.pageId, 'e2');
    assert.equal(target?.pageId, 'e2');
    assert.equal(await readFile(path, 'utf8'), 'A');
  });

  test('runs calls for one document one at a time', async () => {
    const path = await fig('a.fig', 'A');
    ok(await rpc('open_document', { path }));
    let active = 0;
    let most = 0;
    runtime.during = async () => {
      most = Math.max(most, ++active);
      await delay(10);
      active--;
    };
    await Promise.all([tool('set_fill'), tool('set_fill'), tool('set_fill')]);
    assert.equal(most, 1);
    assert.equal(await readFile(path, 'utf8'), 'A+set_fill+set_fill+set_fill');
  });

  test('save_document copies to a new path only, and undo needs a live editor', async () => {
    const path = await fig('a.fig', 'A');
    ok(await rpc('open_document', { path }));
    ok(await rpc('save_document'));
    const copy = join(workspace, 'copy.fig');
    ok(await rpc('save_document', { path: copy }));
    assert.equal(await readFile(copy, 'utf8'), 'A');
    failed(await rpc('save_document', { path: copy }), /already exists/);
    failed(await rpc('undo'), /showing in an Orca tab/);
  });
});

describe('live editors', () => {
  test('matches a tab by content and forwards tools with JSX', async () => {
    const path = await fig('a.fig', 'A');
    const editor = attach('t1', stateOf('A'));
    await until(() => editor.identity() === path);
    const [doc] = await listed();
    assert.equal(doc?.id, documentIdFor(path));
    assert.equal(doc?.active, true);
    const { target } = ok(
      await tool('render', { agent: agent('s1'), page_id: 'e2' }, { jsx: '<Frame />' }),
    );
    assert.equal(target?.path, path);
    const call = editor.calls[0];
    assert.equal(call?.command, 'tool');
    assert.equal(call?.args.name, 'render');
    assert.equal(call?.args.page_id, undefined);
    assert.equal(call?.pageId, 'e2');
    assert.deepEqual(call?.jsx, [
      { source: '<Frame />', tree: { source: '<Frame />' }, warnings: [] },
    ]);
    assert.equal(runtime.loads.length, 0);
    ok(await rpc('undo', { agent: agent('s1') }));
    ok(await rpc('agent_session_closed', { session: 's1', evicted: false }));
    await until(() => editor.calls.some((entry) => entry.command === 'agent_session_closed'));
  });

  test('remembers a tab across reloads and restarts', async () => {
    const path = await fig('a.fig', 'A');
    const first = attach('t1', stateOf('A'));
    await until(() => first.identity() === path);
    first.close();
    await router.close();
    assert.deepEqual(stored, [{ tabKey: 't1', path }]);
    router = startRouter();
    const second = attach('t1', stateOf('edited'));
    await until(() => second.identity() === path);
  });

  test('leaves ambiguous tabs unmatched until an agent opens one', async () => {
    const a = await fig('a.fig', 'same');
    await fig('b.fig', 'same');
    const editor = attach('t1', stateOf('same'));
    const [doc] = await listed();
    assert.equal(doc?.id, tabDocumentId('t1'));
    assert.equal(doc?.path, undefined);
    ok(await tool('set_fill', { document_id: tabDocumentId('t1'), agent: agent('s1') }));
    assert.equal(editor.calls.length, 1);
    ok(await rpc('open_document', { path: a }));
    await until(() => editor.identity() === a);
    const { target } = ok(await tool('get_node', { agent: agent('s1') }));
    assert.equal(target?.documentId, documentIdFor(a));
  });

  test('matches a tab holding bytes a headless edit replaced', async () => {
    const path = await fig('a.fig', 'A');
    ok(await rpc('open_document', { path }));
    ok(await tool('set_fill'));
    const editor = attach('t1', stateOf('A'));
    await until(() => editor.identity() === path);
  });

  test('refuses edits on read-only editors', async () => {
    const path = await fig('a.fig', 'A');
    const editor = attach('t1', stateOf('A', { readOnly: true }));
    await until(() => editor.identity() === path);
    failed(await tool('set_fill'), /read-only/);
    ok(await tool('get_node'));
  });

  test('brings a hidden dirty tab forward', async () => {
    await mkdir(join(workspace, 'dir'));
    const path = await fig('dir/a.fig', 'A');
    const editor = attach('t1', stateOf('A'));
    await until(() => editor.identity() === path);
    editor.state = stateOf('A2');
    relay.state({ tabKey: 't1', state: editor.state }, editor.context());
    failed(await rpc('save_document'), /save the tab in Orca/);
    editor.close();
    await until(() => relay.list().length === 0);
    let again: FakeEditor | undefined;
    onOpen = () => {
      again = attach('t1', stateOf('A2'));
    };
    const { result } = ok(await tool('set_fill', { document_id: documentIdFor(path) }));
    assert.deepEqual(result, { live: 'tool' });
    assert.deepEqual(opened, [{ workspaceId: 'w1', path: 'dir/a.fig' }]);
    assert.equal(again?.calls.length, 1);
  });

  test('edits a hidden saved tab headlessly, more than once', async () => {
    const path = await fig('a.fig', 'A');
    const editor = attach('t1', stateOf('A'));
    await until(() => editor.identity() === path);
    editor.close();
    await until(() => relay.list().length === 0);
    ok(await tool('set_fill', { document_id: documentIdFor(path) }));
    ok(await tool('set_fill', { document_id: documentIdFor(path) }));
    assert.equal(opened.length, 0);
    assert.equal(await readFile(path, 'utf8'), 'A+set_fill+set_fill');
  });

  test('activate_document opens the tab and forwards the page', async () => {
    const path = await fig('a.fig', 'same');
    await fig('b.fig', 'same');
    ok(await rpc('open_document', { path }));
    let editor: FakeEditor | undefined;
    onOpen = () => {
      editor = attach('t9', stateOf('same'));
    };
    const { target } = ok(
      await rpc('activate_document', { document_id: documentIdFor(path), page_id: 'p2' }),
    );
    assert.equal(editor?.calls[0]?.command, 'activate_document');
    assert.equal(editor?.calls[0]?.pageId, 'e2');
    assert.equal(target?.pageId, 'e2');
  });

  test('cancels a live call and fails calls of a closed editor', async () => {
    const path = await fig('a.fig', 'A');
    const editor = attach('t1', stateOf('A'));
    await until(() => editor.identity() === path);
    editor.answer = async () => undefined;
    const controller = new AbortController();
    const pending = rpc('tool', { name: 'get_node', args: {} }, controller.signal);
    await until(() => editor.calls.length === 1);
    controller.abort(new Error('cancelled'));
    failed(await pending, /cancelled/);
    await until(() => editor.messages.some((message) => message.type === 'cancel'));

    const lost = tool('get_node');
    await until(() => editor.calls.length === 2);
    editor.close();
    failed(await lost, /closed or hidden/);
  });
});

describe('sessions', () => {
  test('remembers each session document and resumes evicted sessions', async () => {
    const a = await fig('a.fig', 'A');
    const b = await fig('b.fig', 'B');
    ok(await rpc('open_document', { path: a, agent: agent('s1') }));
    ok(await rpc('open_document', { path: b, agent: agent('s2') }));
    assert.equal(ok(await tool('get_node', { agent: agent('s1') })).target?.path, a);
    ok(await rpc('agent_session_closed', { session: 's1', evicted: true }));
    assert.equal(ok(await tool('get_node', { agent: agent('s3', 's1') })).target?.path, a);
    failed(await tool('get_node', { agent: agent('s4', 'gone') }), /lost its document/);
    failed(await tool('get_node', { agent: agent('s5') }), /Pass document_id/);
    ok(await rpc('close_document', { document_id: documentIdFor(b) }));
    failed(await tool('get_node', { agent: agent('s2') }), /is closed/);
  });
});

describe('relay', () => {
  test('chunks large calls and replies', async () => {
    const editor = attach('t1', stateOf('A'));
    const big = randomBytes(900 * 1024).toString('base64');
    editor.answer = async () => ({ ok: true, result: { big } });
    const [live] = relay.list();
    assert.ok(live);
    const result = await relay.call(
      live,
      { command: 'tool', args: { name: 'x', args: { big } } },
      new AbortController().signal,
    );
    assert.deepEqual(result, { ok: true, result: { big } });
    const chunks = editor.messages.filter((message) => message.type === 'call');
    assert.ok(chunks.length > 1);
    for (const chunk of chunks)
      assert.ok(chunk.type === 'call' && chunk.data.length <= DOWNLOAD_CHUNK);
  });

  test('evaluates JSX and returns it in chunks', async () => {
    const editor = attach('t1', stateOf('A'));
    runtime.evaluateJsx = (source) => ({
      source,
      tree: randomBytes(600 * 1024).toString('base64'),
      warnings: [],
    });
    const [upload] = splitPayload(await encodePayload(['<A />']), UPLOAD_CHUNK);
    assert.ok(upload);
    const { result } = await relay.jsx({ id: 'j', ...upload }, editor.context());
    assert.ok(result && result.count > 1);
    const parts: Chunk[] = [result];
    for (let index = 1; index < result.count; index++) {
      const next = relay.jsxMore({ id: 'j', index }, editor.context()).result;
      assert.ok(next);
      parts.push(next);
    }
    const decoded = await decodePayload(parts.map((part) => part.data).join(''));
    assert.ok(Array.isArray(decoded) && isObject(decoded[0]) && decoded[0].source === '<A />');
  });

  test('replaces a reloaded frame that keeps its panel id', async () => {
    const context: PanelContext = {
      panel: { id: 'p', surface: 'editor', contributionId: 'openpencil' },
      signal: new AbortController().signal,
    };
    const poll = (session: string) =>
      relay.poll({ tabKey: 't', session, state: stateOf('A') }, context);
    const stale = poll('one');
    const [first] = relay.list();
    const fresh = poll('two');
    const [second] = relay.list();
    assert.equal(first?.alive, false);
    assert.ok(second && second !== first);
    assert.deepEqual(await stale, { messages: [] });
    relay.identify(second, '/w/a.fig', 'a');
    assert.deepEqual(await fresh, {
      messages: [{ type: 'identity', path: '/w/a.fig', name: 'a' }],
    });
    assert.deepEqual(await poll('one'), { messages: [] });
    assert.equal(relay.list()[0], second);
  });

  test('drops an editor that stops polling and rejects bad input', async () => {
    const context: PanelContext = {
      panel: { id: 'p', surface: 'editor', contributionId: 'openpencil' },
      signal: new AbortController().signal,
    };
    await assert.rejects(relay.poll({ tabKey: 't', state: {} }, context), /Bad hash/);
    await assert.rejects(
      relay.reply({ id: 'x', index: 2, count: 1, data: '' }, context),
      /Bad index/,
    );
    await assert.rejects(
      relay.poll(
        { tabKey: 't', state: stateOf('A') },
        { ...context, panel: { ...context.panel, surface: 'panel' } },
      ),
      /Only editors/,
    );
    await relay.poll({ tabKey: 't', state: stateOf('A') }, context);
    assert.equal(relay.list().length, 1);
    await until(() => relay.list().length === 0);
  });
});
