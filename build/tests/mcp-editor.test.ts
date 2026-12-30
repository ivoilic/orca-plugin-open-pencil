import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { decodeJsxTree, encodeJsxTree } from '../../worker/shared/jsx-codec.ts';
import * as protocol from '../../worker/shared/mcp-protocol.ts';
import { createDocumentSync } from '../src/document-sync.ts';
import type { JsonValue, PluginBridge, PluginRequestOptions } from '../src/host.ts';
import { JSX_HOOK, openJsxScope } from '../src/mcp-jsx.ts';
import { type CallContext, type Relay, type RelayOptions, startRelay } from '../src/mcp-relay.ts';
import { createHeldBytes, parseCall } from '../src/mcp-wire.ts';
import { parseTabKey, parseViewState, withTabKey } from '../src/view-state.ts';
import { mockEditorHost } from './orca-testing/orca-testing.mjs';

const { decodePayload, encodePayload, splitPayload } = protocol;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const waitFor = async (condition: () => boolean, timeoutMs = 2000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition');
    await sleep(2);
  }
};

const failure = (code: string, retryAfterMs?: number): Error =>
  Object.assign(new Error(code), { code, retryAfterMs });

type Sent = { name: string; input: Record<string, unknown>; options?: PluginRequestOptions };

const createWorker = () => {
  const sent: Sent[] = [];
  const queue: protocol.EditorMessage[] = [];
  let wake: (() => void) | undefined;
  const handlers = new Map<string, (input: Record<string, unknown>) => unknown>();
  const replies = protocol.createAssembler();
  const results = new Map<string, { result: unknown; state: unknown }>();

  const plugin: PluginBridge = {
    request: async <T>(name: string, input?: JsonValue, options?: PluginRequestOptions) => {
      const body = (input ?? {}) as Record<string, unknown>;
      sent.push({ name, input: body, options });
      const handler = handlers.get(name);
      if (handler) return (await handler(body)) as T;
      if (name === 'mcp.poll') {
        if (queue.length === 0) {
          await new Promise<void>((resolve, reject) => {
            wake = resolve;
            options?.signal?.addEventListener('abort', () => reject(failure('cancelled')), {
              once: true,
            });
          });
        }
        return { messages: queue.splice(0) } as T;
      }
      if (name === 'mcp.reply') {
        const id = String(body.id);
        const text = replies.add(id, body as unknown as protocol.Chunk);
        if (text !== undefined) {
          results.set(id, { result: await decodePayload(text), state: body.state });
        }
      }
      return null as T;
    },
  };

  const push = (...messages: protocol.EditorMessage[]): void => {
    queue.push(...messages);
    wake?.();
  };

  const call = async (id: string, payload: unknown, size = protocol.DOWNLOAD_CHUNK) => {
    const chunks = splitPayload(await encodePayload(payload), size);
    push(...chunks.map((chunk) => ({ type: 'call' as const, id, ...chunk })));
  };

  return { plugin, sent, handlers, results, push, call };
};

const baseState: protocol.EditorState = {
  hash: 'abc',
  size: 3,
  pending: false,
  readOnly: false,
  document: {
    name: 'Untitled',
    kind: 'design',
    current_page_id: '0:1',
    current_page_name: 'Page 1',
    pages: [{ id: '0:1', name: 'Page 1' }],
  },
};

let relay: Relay | undefined;
afterEach(() => {
  relay?.dispose();
  relay = undefined;
});

const setup = (overrides: Partial<RelayOptions> = {}) => {
  const worker = createWorker();
  const current = { state: baseState };
  const identities: { path: string; name: string }[] = [];
  const created = startRelay({
    plugin: worker.plugin,
    protocol,
    tabKey: 'tab-1',
    state: async () => current.state,
    execute: async (call) => ({ ok: true, result: call.args }),
    identify: (identity) => identities.push(identity),
    timing: {
      stateDebounceMs: 5,
      stateSpacingMs: 10,
      backoffMs: 5,
      maxBackoffMs: 20,
      rateLimitMs: 2,
      idlePollMs: 1,
    },
    ...overrides,
  });
  relay = created;
  return { worker, current, identities, relay: created };
};

test('the tab key is kept beside the view', () => {
  const view = { pageId: '1:1', pageIndex: 0, pageName: 'A', zoom: 1, center: { x: 0, y: 0 } };
  const stored = withTabKey(view, 'key');
  assert.equal(parseTabKey(stored), 'key');
  assert.deepEqual(parseViewState(stored), view);
  assert.equal(parseTabKey(withTabKey(undefined, 'only')), 'only');
  assert.equal(parseViewState(withTabKey(undefined, 'only')), undefined);
  assert.equal(parseTabKey(view), undefined);
  assert.equal(parseTabKey(null), undefined);
});

test('document sync reports the bytes Orca holds', async () => {
  const host = mockEditorHost({ bytes: new Uint8Array([1, 2]) }, { fileType: 'fig' });
  const held: number[][] = [];
  const sync = await createDocumentSync({
    orca: host.orca,
    exportDocument: async () => new Uint8Array([3]),
    replaceDocument: async () => {},
    delayMs: 5,
    onHeldBytes: (bytes) => held.push([...bytes]),
  });
  try {
    assert.deepEqual(held, [[1, 2]]);
    sync.markChanged();
    await sync.flush();
    assert.deepEqual(held, [[1, 2], [3]]);
    host.replace(new Uint8Array([4]));
    await waitFor(() => held.length === 3);
    assert.deepEqual(held[2], [4]);
  } finally {
    sync.dispose();
    host.dispose();
  }
});

test('held bytes report the latest hash and size', async () => {
  const held = createHeldBytes(protocol.sha256Hex);
  held.set(new Uint8Array([1]));
  const next = new Uint8Array([1, 2, 3]);
  held.set(next);
  assert.deepEqual(await held.get(), { hash: await protocol.sha256Hex(next), size: 3 });
});

test('parseCall rejects unknown commands', () => {
  assert.throws(() => parseCall({ command: 'eval', args: {} }), /Unknown command/);
  assert.deepEqual(parseCall({ command: 'undo' }), { command: 'undo', args: {} });
});

test('the relay polls, assembles chunked calls and replies with the latest state', async () => {
  const { worker, current } = setup({
    execute: async (call) => {
      current.state = { ...baseState, hash: 'after' };
      return { ok: true, result: call.args };
    },
  });
  await waitFor(() => worker.sent.length > 0);
  const [poll] = worker.sent;
  assert.equal(poll?.name, 'mcp.poll');
  assert.equal(typeof poll?.input.session, 'string');
  assert.deepEqual(poll?.input, {
    tabKey: 'tab-1',
    session: poll?.input.session,
    state: baseState,
  });
  assert.ok((poll?.options?.timeoutMs ?? 0) > protocol.POLL_HOLD_MS);

  await worker.call('c1', { command: 'tool', args: { name: 'get_node' } }, 8);
  await waitFor(() => worker.results.has('c1'));
  assert.deepEqual(worker.results.get('c1'), {
    result: { ok: true, result: { name: 'get_node' } },
    state: { ...baseState, hash: 'after' },
  });
});

test('large replies are split and only the last chunk carries state', async () => {
  const noise = Array.from({ length: 120_000 }, (_, i) => ((i * 7919) % 65521).toString(36));
  const random = crypto.getRandomValues(new Uint8Array(60_000));
  const big = `${noise.join('')}${Array.from(random, (b) => b.toString(16)).join('')}`;
  const { worker } = setup({ execute: async () => ({ ok: true, result: big }) });
  await worker.call('big', { command: 'undo', args: {} });
  await waitFor(() => worker.results.has('big'));
  const chunks = worker.sent.filter((sent) => sent.name === 'mcp.reply');
  assert.ok(chunks.length > 1);
  for (const chunk of chunks.slice(0, -1)) {
    assert.equal(chunk.input.state, undefined);
    assert.ok(String(chunk.input.data).length <= protocol.UPLOAD_CHUNK);
  }
  assert.deepEqual(chunks.at(-1)?.input.state, baseState);
});

test('cancel aborts a running call and drops one still arriving', async () => {
  const ran: string[] = [];
  let aborted = false;
  const { worker } = setup({
    execute: (call, { signal }) => {
      ran.push(String(call.args.id));
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          aborted = true;
          reject(signal.reason);
        });
      });
    },
  });
  await worker.call('a', { command: 'tool', args: { id: 'a' } });
  await waitFor(() => ran.length === 1);
  worker.push({ type: 'cancel', id: 'a' });
  await waitFor(() => aborted);
  await sleep(10);
  assert.equal(worker.results.has('a'), false);

  const chunks = splitPayload(await encodePayload({ command: 'tool', args: { id: 'b' } }), 8);
  const [first, ...rest] = chunks;
  assert.ok(first);
  worker.push(
    { type: 'call', id: 'b', ...first },
    { type: 'cancel', id: 'b' },
    ...rest.map((chunk) => ({ type: 'call' as const, id: 'b', ...chunk })),
  );
  await sleep(30);
  assert.deepEqual(ran, ['a']);
});

test('unsaved notices reach the editor', async () => {
  const notices: boolean[] = [];
  const { worker } = setup({ onUnsaved: (unsaved) => notices.push(unsaved) });
  worker.push({ type: 'unsaved', unsaved: true });
  await waitFor(() => notices.length === 1);
  worker.push({ type: 'unsaved', unsaved: false });
  await waitFor(() => notices.length === 2);
  assert.deepEqual(notices, [true, false]);
});

test('identity reaches the editor and state changes are debounced', async () => {
  const { worker, current, identities, relay } = setup();
  worker.push({ type: 'identity', path: '/w/a.fig', name: 'a' });
  await waitFor(() => identities.length === 1);
  current.state = { ...baseState, pending: true };
  relay.stateChanged();
  relay.stateChanged();
  relay.stateChanged();
  await waitFor(() => worker.sent.some((sent) => sent.name === 'mcp.state'));
  await sleep(30);
  const states = worker.sent.filter((sent) => sent.name === 'mcp.state');
  assert.equal(states.length, 1);
  assert.deepEqual(states[0]?.input, {
    tabKey: 'tab-1',
    session: worker.sent[0]?.input.session,
    state: current.state,
  });
});

test('the relay backs off after errors and retries rate-limited requests', async () => {
  const worker = createWorker();
  let polls = 0;
  worker.handlers.set('mcp.poll', () => {
    polls += 1;
    if (polls === 1) throw failure('unavailable');
    if (polls === 2) throw failure('rate_limited', 2);
    return { messages: [] };
  });
  setup({ plugin: worker.plugin });
  await waitFor(() => polls >= 3);
});

test('dispose aborts the waiting poll', async () => {
  const { worker, relay } = setup();
  await waitFor(() => worker.sent.length === 1);
  relay.dispose();
  assert.equal(worker.sent[0]?.options?.signal?.aborted, true);
  await sleep(20);
  assert.equal(worker.sent.length, 1);
});

test('fetchJsx uploads sources and collects every result chunk', async () => {
  const { worker } = setup({
    execute: async (_call, context: CallContext) => ({
      ok: true,
      result: await context.fetchJsx(['<Frame />']),
    }),
  });
  const results: protocol.JsxResult[] = [
    { source: '<Frame />', tree: encodeJsxTree({ type: 'frame' }), warnings: [] },
  ];
  const answer = splitPayload(await encodePayload(results), 10);
  const uploads = protocol.createAssembler();
  let asked: unknown;
  worker.handlers.set('mcp.jsx', async (input) => {
    const text = uploads.add(String(input.id), input as unknown as protocol.Chunk);
    if (text === undefined) return { result: null };
    asked = await decodePayload(text);
    return { result: answer[0] };
  });
  worker.handlers.set('mcp.jsxMore', (input) => ({ result: answer[Number(input.index)] }));
  await worker.call('j', { command: 'tool', args: {} });
  await waitFor(() => worker.results.has('j'));
  assert.deepEqual(asked, ['<Frame />']);
  assert.deepEqual(worker.results.get('j')?.result, { ok: true, result: results });
});

type Hook = (source: string, warnings: string[]) => () => unknown;
const hook = (): Hook | undefined => Reflect.get(globalThis, JSX_HOOK) as Hook | undefined;

test('a JSX scope serves evaluated trees and fails on missing ones', async () => {
  const tree = { type: 'frame', props: { w: 10 }, children: [] };
  const scope = openJsxScope(decodeJsxTree, [
    { source: 'a', tree: encodeJsxTree(tree), warnings: ['careful'] },
    { source: 'bad', error: 'Syntax error' },
  ]);
  try {
    const warnings: string[] = [];
    const component = hook()?.('a', warnings);
    assert.deepEqual(component?.(), tree);
    assert.notEqual(component?.(), component?.());
    assert.deepEqual(warnings, ['careful']);
    assert.throws(() => hook()?.('bad', []), /Syntax error/);
    assert.throws(() => hook()?.('missing', []), /Design JSX was not evaluated/);

    const missing = await scope.collect(() => {
      hook()?.('a', [])();
      hook()?.('bad', [])();
      hook()?.('b', [])();
      hook()?.('b', [])();
      hook()?.('c', [])();
    });
    assert.deepEqual(missing, ['b', 'c']);
    await assert.rejects(
      scope.require(missing, async () => [{ source: 'b', tree: null, warnings: [] }]),
      /Design JSX was not evaluated.*c/,
    );
    await scope.require(missing, async (sources) =>
      sources.map((source) => ({ source, tree: encodeJsxTree(tree), warnings: [] })),
    );
    assert.deepEqual(hook()?.('c', [])(), tree);
  } finally {
    scope.release();
  }
  assert.equal(hook(), undefined);
});
