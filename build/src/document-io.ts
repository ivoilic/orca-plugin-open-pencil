import { applyImportedDocument } from '@/app/document/io/imported-document';
import { captureReloadState, restoreReloadState } from '@/app/document/io/reload-state';
import { type EditorPreparationHandle, pageProgressUnit } from '@/app/editor/preparation/types';
import type { EditorStore } from '@/app/editor/session';
import { readFigBytes } from '@/app/tabs/open/fig';
import { emptyDocumentGraph } from '@/app/tabs/state';
import { resolveEditorProfile } from '@open-pencil/core';
import { exportFigFile, stopFigReaderWorker } from '@open-pencil/core/io/formats/fig';
import type { SceneGraph } from '@open-pencil/scene-graph';

import { errorText } from './files.ts';
import { type ViewState, findPage } from './view-state.ts';

const withPreparation = async (
  store: EditorStore,
  kind: 'document-open' | 'document-reload',
  run: (load: EditorPreparationHandle) => Promise<void>,
): Promise<void> => {
  const load = store.preparationController.begin({ kind, subject: store.state.documentName });
  try {
    await run(load);
    load.complete();
  } catch (error) {
    load.fail({ code: 'decode-failed', message: errorText(error), retryable: false });
    throw error;
  }
};

const read = async (
  store: EditorStore,
  bytes: Uint8Array,
  load: EditorPreparationHandle,
): Promise<SceneGraph> => {
  load.update({ phase: 'decoding', detail: store.state.documentName });
  return readFigBytes(bytes, store.state.documentName, load.signal);
};

const install = async (
  store: EditorStore,
  graph: SceneGraph,
  load: EditorPreparationHandle,
  onInstalled: () => void,
): Promise<void> => {
  load.update({ phase: 'materializing', detail: store.state.documentName });
  await applyImportedDocument(store, graph, load, { prepare: false });
  onInstalled();
};

const showPage = async (
  store: EditorStore,
  pageId: string,
  load: EditorPreparationHandle,
): Promise<void> => {
  const prepared = await store.preparePage(pageId, {
    signal: load.signal,
    onProgress: (progress) => load.update({ ...progress, unit: pageProgressUnit(progress.phase) }),
  });
  load.signal.throwIfAborted();
  if (!prepared) throw new Error('The document page could not be prepared');
  store.commitPageSwitch(prepared);
};

const firstPageId = (store: EditorStore): string =>
  store.graph.getPages()[0]?.id ?? store.graph.rootId;

/** Puts a `.fig` into the store and prepares the page it opens on. Parse failures throw. */
export const openDocument = (
  store: EditorStore,
  bytes: Uint8Array,
  view: ViewState | undefined,
  onInstalled: () => void,
): Promise<void> =>
  withPreparation(store, 'document-open', async (load) => {
    const graph = await read(store, bytes, load);
    await install(store, graph, load, onInstalled);
    store.state.showUI = resolveEditorProfile(store.state).panelsOpen;
    const pageId = (view && findPage(store.graph.getPages(), view)) ?? firstPageId(store);
    await showPage(store, pageId, load);
  });

/** Replaces the open document in place, keeping its page and viewport. */
export const reloadDocument = (
  store: EditorStore,
  bytes: Uint8Array,
  onInstalled: () => void,
): Promise<void> =>
  withPreparation(store, 'document-reload', async (load) => {
    const snapshot = captureReloadState(store.state);
    const pages = store.graph.getPages();
    const pageIndex = pages.findIndex((page) => page.id === snapshot.pageId);
    const pageName = pages[pageIndex]?.name ?? '';
    stopFigReaderWorker(store.graph);
    const graph =
      bytes.byteLength === 0 ? emptyDocumentGraph('design') : await read(store, bytes, load);
    await install(store, graph, load, onInstalled);
    const pageId = findPage(store.graph.getPages(), {
      pageId: snapshot.pageId,
      pageIndex,
      pageName,
    });
    await showPage(store, pageId ?? firstPageId(store), load);
    if (pageId) await restoreReloadState(store, store.state, { ...snapshot, pageId });
    else store.zoomToFit();
    store.requestRender();
  });

/** The document as OpenPencil's own save writes it. */
export const exportDocument = (store: EditorStore): Promise<Uint8Array> => {
  const renderer = store.renderer;
  return exportFigFile(store.graph, {
    ck: renderer?.ck,
    renderer: renderer ?? undefined,
    pageId: store.state.currentPageId,
    documentName: store.state.documentName,
  });
};
