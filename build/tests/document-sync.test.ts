import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import {
  type DocumentSync,
  type DocumentSyncOptions,
  type OrcaDocumentHost,
  type OrcaDocumentSessionOptions,
  createDocumentSync,
} from '../src/document-sync.ts';
import { type MockEditorHost, mockEditorHost } from './orca-testing/orca-testing.mjs';

const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const waitFor = async (condition: () => boolean, timeoutMs = 1000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition');
    await sleep(2);
  }
};

const deferred = <T>() => {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const errorCode = (error: unknown): unknown =>
  error instanceof Error && 'code' in error ? error.code : undefined;

let host: MockEditorHost | undefined;
let sync: DocumentSync | undefined;

afterEach(() => {
  sync?.dispose();
  host?.dispose();
  sync = undefined;
  host = undefined;
});

const setup = async (
  options: Partial<DocumentSyncOptions> & { file?: Uint8Array; readOnly?: boolean } = {},
) => {
  const { file = bytes(1, 2, 3), readOnly = false, ...overrides } = options;
  const editorHost = mockEditorHost({ bytes: file }, { readOnly, fileType: 'fig' });
  host = editorHost;
  const state = {
    content: file,
    exports: 0,
    replaced: [] as Uint8Array[],
    errors: [] as unknown[],
    pending: [] as boolean[],
  };
  const created = await createDocumentSync({
    orca: editorHost.orca,
    exportDocument: async () => {
      state.exports += 1;
      return state.content;
    },
    replaceDocument: async (next) => {
      state.replaced.push(next);
      state.content = next;
    },
    delayMs: 10,
    flushBudgetMs: 500,
    onError: (error) => state.errors.push(error),
    onPendingChange: (value) => state.pending.push(value),
    ...overrides,
  });
  sync = created;
  return { host: editorHost, sync: created, state };
};

test('clean load sends no edit', async () => {
  const { host, sync, state } = await setup();
  assert.deepEqual(sync.initialBytes, bytes(1, 2, 3));
  assert.equal(sync.isEmpty, false);
  assert.equal(sync.readOnly, false);
  await host.flush();
  await sync.flush();
  await sleep(20);
  assert.equal(state.exports, 0);
  assert.equal(host.edits.length, 0);
  assert.deepEqual(state.pending, []);
});

test('an empty file is reported as empty and stays untouched', async () => {
  const { host, sync } = await setup({ file: bytes() });
  assert.equal(sync.isEmpty, true);
  assert.equal(sync.initialBytes.byteLength, 0);
  await host.flush();
  assert.equal(host.edits.length, 0);
});

test('edits during an initial load are ignored', async () => {
  const load = deferred<void>();
  const { host, sync, state } = await setup({ loadDocument: () => load.promise });
  sync.markChanged();
  load.resolve();
  await sleep(20);
  assert.equal(state.exports, 0);
  assert.equal(host.edits.length, 0);
});

test('an edit is delivered after the delay in a standalone ArrayBuffer', async () => {
  const backing = bytes(9, 4, 5, 9);
  const { host, sync, state } = await setup({ exportDocument: async () => backing.subarray(1, 3) });
  sync.markChanged();
  assert.deepEqual(state.pending, [true]);
  assert.equal(host.edits.length, 0);
  await waitFor(() => state.pending.at(-1) === false);
  assert.equal(host.edits.length, 1);
  const content = host.edits[0]?.content;
  assert.ok(content?.kind === 'bytes');
  assert.equal(content.bytes.byteLength, 2);
  assert.deepEqual(host.bytes, bytes(4, 5));
  assert.deepEqual(state.pending, [true, false]);
});

test('exported bytes are copied before they reach the session', async () => {
  const editorHost = mockEditorHost({ bytes: bytes(1) });
  host = editorHost;
  const exported = bytes(2, 3);
  const encoded: ArrayBuffer[] = [];
  const orca: OrcaDocumentHost = {
    on: (event, handler) => editorHost.orca.on(event, handler),
    document: {
      session: <T>(options: OrcaDocumentSessionOptions<T>) =>
        editorHost.orca.document.session<T>({
          ...options,
          encode: (value) => {
            const content = options.encode(value);
            if (content.kind === 'bytes') encoded.push(content.bytes);
            return content;
          },
        }),
    },
  };
  sync = await createDocumentSync({
    orca,
    exportDocument: async () => exported,
    replaceDocument: async () => {},
  });
  sync.markChanged();
  await sync.flush();
  assert.equal(encoded.length, 1);
  assert.ok(encoded[0] instanceof ArrayBuffer);
  assert.notEqual(encoded[0], exported.buffer);
  assert.deepEqual(new Uint8Array(encoded[0]), bytes(2, 3));
});

test('edits coalesce and only one export runs at a time', async () => {
  const gates: ReturnType<typeof deferred<Uint8Array>>[] = [];
  let active = 0;
  let maxActive = 0;
  const { host, sync } = await setup({
    exportDocument: async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      const gate = deferred<Uint8Array>();
      gates.push(gate);
      try {
        return await gate.promise;
      } finally {
        active -= 1;
      }
    },
  });
  sync.markChanged();
  sync.markChanged();
  sync.markChanged();
  await waitFor(() => gates.length === 1);
  sync.markChanged();
  sync.markChanged();
  await sleep(30);
  assert.equal(gates.length, 1);
  gates[0]?.resolve(bytes(10));
  await waitFor(() => gates.length === 2);
  gates[1]?.resolve(bytes(11));
  await waitFor(() => host.edits.length === 2);
  await sleep(20);
  assert.equal(gates.length, 2);
  assert.equal(maxActive, 1);
  assert.deepEqual(host.bytes, bytes(11));
});

test('the editor.flush handler is registered before the session', async () => {
  const editorHost = mockEditorHost({ bytes: bytes(1) });
  host = editorHost;
  const calls: string[] = [];
  const orca: OrcaDocumentHost = {
    on: (event, handler) => {
      calls.push(event);
      return editorHost.orca.on(event, handler);
    },
    document: {
      session: <T>(options: OrcaDocumentSessionOptions<T>) => {
        calls.push('session');
        return editorHost.orca.document.session(options);
      },
    },
  };
  sync = await createDocumentSync({
    orca,
    exportDocument: async () => bytes(2),
    replaceDocument: async () => {},
  });
  assert.deepEqual(calls, ['editor.flush', 'session']);
});

test('a save flushes a pending edit immediately', async () => {
  const { host, sync, state } = await setup({ delayMs: 10_000 });
  state.content = bytes(7);
  sync.markChanged();
  await host.flush();
  assert.equal(host.edits.length, 1);
  assert.deepEqual(host.bytes, bytes(7));
  assert.deepEqual(state.pending, [true, false]);
});

test('a flush also exports an edit made during an in-flight export', async () => {
  const first = deferred<Uint8Array>();
  let calls = 0;
  const { host, sync } = await setup({
    exportDocument: () => {
      calls += 1;
      return calls === 1 ? first.promise : Promise.resolve(bytes(2));
    },
  });
  sync.markChanged();
  await waitFor(() => calls === 1);
  sync.markChanged();
  const flushed = sync.flush();
  first.resolve(bytes(1));
  await flushed;
  assert.equal(calls, 2);
  assert.deepEqual(host.bytes, bytes(2));
});

test('a slow export outlives the flush budget and is delivered later', async () => {
  const gate = deferred<Uint8Array>();
  const { host, sync, state } = await setup({
    delayMs: 10_000,
    flushBudgetMs: 20,
    exportDocument: () => gate.promise,
  });
  sync.markChanged();
  await host.flush();
  assert.equal(host.edits.length, 0);
  assert.deepEqual(state.pending, [true]);
  gate.resolve(bytes(8));
  await waitFor(() => host.edits.length === 1);
  assert.deepEqual(host.bytes, bytes(8));
  await waitFor(() => state.pending.at(-1) === false);
});

test('an outside change replaces the document without sending an edit', async () => {
  const replaced: Uint8Array[] = [];
  const load = deferred<void>();
  const { host, sync, state } = await setup({
    replaceDocument: async (next) => {
      replaced.push(next);
      await load.promise;
    },
  });
  host.replace(bytes(5, 6));
  await waitFor(() => replaced.length === 1);
  assert.deepEqual(replaced[0], bytes(5, 6));
  sync.markChanged();
  load.resolve();
  await sleep(30);
  await host.flush();
  assert.equal(state.exports, 0);
  assert.equal(host.edits.length, 0);
  assert.deepEqual(state.pending, []);
});

test('an export that finishes after a replacement is discarded', async () => {
  const gate = deferred<Uint8Array>();
  let calls = 0;
  const { host, sync, state } = await setup({
    exportDocument: () => {
      calls += 1;
      return gate.promise;
    },
  });
  sync.markChanged();
  await waitFor(() => calls === 1);
  host.replace(bytes(42));
  await waitFor(() => state.replaced.length === 1);
  gate.resolve(bytes(99));
  await sleep(30);
  assert.equal(host.edits.length, 0);
  assert.deepEqual(host.bytes, bytes(42));
  assert.deepEqual(state.pending, [true, false]);
});

test('a conflict loads the outside document and reports the refusal', async () => {
  const { host, sync, state } = await setup({ delayMs: 10_000 });
  host.conflictNext(bytes(50));
  state.content = bytes(60);
  sync.markChanged();
  await sync.flush();
  assert.deepEqual(
    host.edits.map((edit) => edit.refused),
    ['conflict'],
  );
  assert.deepEqual(state.replaced, [bytes(50)]);
  assert.deepEqual(host.bytes, bytes(50));
  assert.deepEqual(state.errors.map(errorCode), ['conflict']);
  assert.deepEqual(state.pending, [true, false]);
});

test('a conflict without an outside document keeps the edit pending', async () => {
  const { host, sync, state } = await setup({ delayMs: 10_000 });
  host.conflictNext();
  state.content = bytes(61);
  sync.markChanged();
  await sync.flush();
  assert.deepEqual(state.errors.map(errorCode), ['conflict']);
  assert.deepEqual(state.pending, [true]);
  await sync.flush();
  assert.equal(state.exports, 1);
  assert.deepEqual(host.bytes, bytes(61));
  assert.deepEqual(state.pending, [true, false]);
});

test('a too_large refusal is reported', async () => {
  const { sync, state } = await setup({
    delayMs: 10_000,
    flushBudgetMs: 5000,
    exportDocument: async () => new Uint8Array(64 * 1024 * 1024 + 1),
  });
  sync.markChanged();
  await sync.flush();
  assert.deepEqual(state.errors.map(errorCode), ['too_large']);
  assert.deepEqual(state.pending, [true]);
});

test('a read-only document never exports or changes', async () => {
  const { host, sync, state } = await setup({ readOnly: true });
  assert.equal(sync.readOnly, true);
  sync.markChanged();
  await sync.flush();
  await host.flush();
  await sleep(20);
  assert.equal(state.exports, 0);
  assert.equal(host.edits.length, 0);
  assert.deepEqual(state.pending, []);
});

test('an export error is reported and the edit stays pending', async () => {
  const failure = new Error('export failed');
  let calls = 0;
  const { host, sync, state } = await setup({
    exportDocument: async () => {
      calls += 1;
      if (calls === 1) throw failure;
      return bytes(3);
    },
  });
  sync.markChanged();
  await waitFor(() => state.errors.length === 1);
  await sleep(30);
  assert.equal(calls, 1);
  assert.deepEqual(state.errors, [failure]);
  assert.deepEqual(state.pending, [true]);
  assert.equal(host.edits.length, 0);
  await sync.flush();
  assert.deepEqual(host.bytes, bytes(3));
  assert.deepEqual(state.pending, [true, false]);
});

test('a failed replacement blocks writes until a later replacement succeeds', async () => {
  const failure = new Error('cannot parse');
  let fail = true;
  const { host, sync, state } = await setup({
    replaceDocument: async () => {
      if (fail) throw failure;
    },
  });
  host.replace(bytes(20));
  await waitFor(() => state.errors.length === 1);
  sync.markChanged();
  await sync.flush();
  assert.equal(state.exports, 0);
  fail = false;
  host.replace(bytes(21));
  await sleep(10);
  state.content = bytes(22);
  sync.markChanged();
  await sync.flush();
  assert.deepEqual(host.bytes, bytes(22));
});

test('dispose drops pending work', async () => {
  const { host, sync, state } = await setup();
  sync.markChanged();
  sync.dispose();
  await sleep(30);
  await host.flush();
  assert.equal(state.exports, 0);
  assert.equal(host.edits.length, 0);
  assert.deepEqual(state.pending, [true, false]);
});
