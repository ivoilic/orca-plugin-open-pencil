import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { createEditorRelay } from '../../worker/mcp/editors.ts';
import { sha256 } from '../../worker/mcp/files.ts';
import { createUnsavedWatch } from '../../worker/mcp/unsaved.ts';
import type { WorkspaceRow } from '../../worker/mcp/workspaces.ts';
import type { EditorMessage, EditorState } from '../../worker/shared/mcp-protocol.ts';

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

const stateOf = (content: string, extra: Partial<EditorState> = {}): EditorState => ({
  hash: sha256(bytesOf(content)),
  size: bytesOf(content).byteLength,
  pending: false,
  readOnly: false,
  document: {
    name: 'design',
    kind: 'design',
    current_page_id: '1:1',
    current_page_name: 'Page 1',
    pages: [{ id: '1:1', name: 'Page 1' }],
  },
  ...extra,
});

const until = async (check: () => boolean): Promise<void> => {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await delay(5);
  }
  throw new Error('Timed out waiting');
};

let root = '';
let close: (() => void) | undefined;

afterEach(async () => {
  close?.();
  close = undefined;
  if (root) await rm(root, { recursive: true, force: true });
  root = '';
});

test('reports unsaved edits and clears the banner after the file is saved', async () => {
  root = await mkdtemp(join(tmpdir(), 'op-unsaved-'));
  const path = join(root, 'design.fig');
  await writeFile(path, 'saved');
  const row: WorkspaceRow = {
    id: 'w1',
    name: 'w1',
    path: root,
    branch: null,
    hostId: 'local',
  };
  const relay = createEditorRelay({ evaluateJsx: () => undefined, holdMs: 50, graceMs: 200 });
  const watch = createUnsavedWatch({
    relay,
    host: {
      list: async () => [row],
      focused: async () => ({ workspaceId: 'w1', branch: '', displayName: 'w1' }),
      open: async () => undefined,
    },
    storage: { read: async () => [], write: async () => undefined },
    pollMs: 20,
  });
  watch.start();

  const messages: EditorMessage[] = [];
  const life = new AbortController();
  const context = {
    panel: { id: 'p1', surface: 'editor' as const, contributionId: 'openpencil' },
    signal: life.signal,
  };
  let state = stateOf('saved');
  const loop = async (): Promise<void> => {
    while (!life.signal.aborted) {
      const output = await relay.poll({ tabKey: 'tab-1', session: 's1', state }, context);
      messages.push(...output.messages);
    }
  };
  void loop();
  close = () => {
    life.abort();
    watch.close();
    relay.close();
  };

  await until(() => messages.some((message) => message.type === 'unsaved'));
  assert.deepEqual(
    messages.filter((message) => message.type === 'unsaved'),
    [{ type: 'unsaved', unsaved: false }],
  );

  state = stateOf('edited');
  await until(() => messages.some((message) => message.type === 'unsaved' && message.unsaved));
  assert.equal(messages.filter((message) => message.type === 'unsaved').at(-1)?.unsaved, true);

  await writeFile(path, 'edited');
  await until(() => {
    const last = messages.filter((message) => message.type === 'unsaved').at(-1);
    return last?.type === 'unsaved' && last.unsaved === false;
  });
});
