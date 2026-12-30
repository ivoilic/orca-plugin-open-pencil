import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createChangeTracker } from '../src/change-tracker.ts';
import { errorCode, errorText, saveFile } from '../src/files.ts';
import { externalLinkTarget } from '../src/links.ts';
import { findPage, parseViewState, sameViewState } from '../src/view-state.ts';

const view = {
  pageId: '1:1',
  pageIndex: 1,
  pageName: 'Flows',
  zoom: 2,
  center: { x: 10, y: -20 },
};

test('parseViewState accepts a stored view and rejects malformed ones', () => {
  assert.deepEqual(parseViewState(view), view);
  assert.equal(parseViewState(null), undefined);
  assert.equal(parseViewState({ ...view, zoom: 0 }), undefined);
  assert.equal(parseViewState({ ...view, center: { x: 1 } }), undefined);
  assert.equal(parseViewState({ pageId: 'a', zoom: 1, center: { x: 0, y: 0 } })?.pageIndex, -1);
});

test('findPage falls back to place and name when IDs change', () => {
  const pages = [
    { id: '9:1', name: 'Cover' },
    { id: '9:2', name: 'Flows' },
  ];
  assert.equal(findPage(pages, view), '9:2');
  assert.equal(findPage(pages, { ...view, pageIndex: 0 }), '9:2');
  assert.equal(findPage(pages, { ...view, pageName: 'Gone' }), '9:2');
  assert.equal(findPage(pages, { ...view, pageId: '9:1' }), '9:1');
  assert.equal(findPage(pages, { pageId: 'x', pageIndex: 5, pageName: 'Gone' }), undefined);
});

test('sameViewState compares every field', () => {
  assert.equal(sameViewState(view, { ...view, center: { ...view.center } }), true);
  assert.equal(sameViewState(view, { ...view, zoom: 3 }), false);
  assert.equal(sameViewState(undefined, view), false);
});

test('change tracker keeps syncing after the first edit', () => {
  const tracker = createChangeTracker();
  assert.equal(tracker.shouldSync(false), false);
  assert.equal(tracker.shouldSync(true), true);
  assert.equal(tracker.shouldSync(false), true);
  tracker.reset();
  assert.equal(tracker.shouldSync(false), false);
});

test('externalLinkTarget only passes web and mail links', () => {
  const base = 'orca-plugin-frame://plugin/editor/index.html';
  assert.equal(externalLinkTarget('https://openpencil.dev', base), 'https://openpencil.dev/');
  assert.equal(externalLinkTarget('mailto:a@b.c', base), 'mailto:a@b.c');
  assert.equal(externalLinkTarget('#top', base), undefined);
  assert.equal(externalLinkTarget('javascript:alert(1)', base), undefined);
  assert.equal(externalLinkTarget('/docs', 'https://example.com/app'), undefined);
});

test('saveFile sends a copy of the bytes to Orca', async () => {
  const calls: { suggestedName?: string; mimeType?: string; data: unknown }[] = [];
  const scope = globalThis as typeof globalThis & { orca?: unknown };
  scope.orca = {
    files: {
      saveAs: async (options: (typeof calls)[number]) => {
        calls.push(options);
        return { status: 'saved' };
      },
    },
  };
  try {
    const bytes = new Uint8Array([0, 1, 2, 3]).subarray(1, 3);
    assert.equal(await saveFile(bytes, 'a.png', 'image/png'), 'saved');
    assert.equal(calls[0]?.suggestedName, 'a.png');
    assert.equal(calls[0]?.mimeType, 'image/png');
    assert.deepEqual([...new Uint8Array(calls[0]?.data as ArrayBuffer)], [1, 2]);
  } finally {
    delete scope.orca;
  }
  const error = Object.assign(new Error('nope'), { code: 'not_permitted' });
  assert.equal(errorCode(error), 'not_permitted');
  assert.equal(errorText(error), 'nope');
});
