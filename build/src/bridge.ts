import type { DocumentKeeper } from '@/app/document/io/types';
import type { EditorStore } from '@/app/editor/session';
import { commitFocusedField } from '@/app/shell/menu/save-actions';
import { toast } from '@/app/shell/ui';
import { watch } from 'vue';

import { createChangeTracker } from './change-tracker.ts';
import { exportDocument, openDocument, reloadDocument } from './document-io.ts';
import { type DocumentSync, createDocumentSync } from './document-sync.ts';
import { errorText } from './files.ts';
import { getHost } from './host.ts';
import { interceptExternalLinks } from './links.ts';
import { createMcpEditor } from './mcp-editor.ts';
import { showBlockingError } from './overlay.ts';
import { offerSkillInstall } from './skill-prompt.ts';
import { createUnsavedBanner } from './unsaved-banner.ts';
import { createViewportSync } from './viewport.ts';

const KEEPER_WAIT_MS = 10_000;

const preventFileNavigation = (): (() => void) => {
  const prevent = (event: DragEvent): void => {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
  };
  window.addEventListener('dragover', prevent);
  window.addEventListener('drop', prevent);
  return () => {
    window.removeEventListener('dragover', prevent);
    window.removeEventListener('drop', prevent);
  };
};

/** Connects `store` to the Orca document. Returns a function that disconnects it. */
export const startBridge = (store: EditorStore): (() => void) => {
  const cleanups: (() => void)[] = [interceptExternalLinks(), preventFileNavigation()];
  let disposed = false;
  let hideError: (() => void) | undefined;

  const clearError = (): void => {
    hideError?.();
    hideError = undefined;
  };
  const block = (error: unknown): void => {
    if (disposed) return;
    clearError();
    store.setReadOnly(true);
    hideError = showBlockingError('This design could not be opened', errorText(error));
  };
  const report = (error: unknown): void => {
    console.error('[orca]', error);
    if (disposed || hideError) return;
    toast.error(errorText(error));
  };
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    clearError();
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  };

  const orca = getHost();
  const documentApi = orca?.document;
  if (!orca || !documentApi) {
    block(new Error('The Orca document API is unavailable'));
    return dispose;
  }

  const tracker = createChangeTracker();
  const viewport = createViewportSync(store, documentApi);
  const banner = createUnsavedBanner();
  cleanups.push(viewport.dispose, banner.dispose);
  let sync: DocumentSync | undefined;
  let loading = true;
  let pending = false;
  let exportedRevision = store.documentRevision();
  let lastError: unknown;

  const keep = async (): Promise<void> => {
    if (!sync || loading || hideError) throw new Error('The document is not ready to save');
    if (store.documentRevision() !== exportedRevision && store.hasUnsavedDocumentEdits()) {
      tracker.shouldSync(true);
      sync.markChanged();
    }
    lastError = undefined;
    await sync.flush();
    const deadline = Date.now() + KEEPER_WAIT_MS;
    while (pending && !disposed && lastError === undefined && Date.now() < deadline) {
      await sync.flush();
      if (pending) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (lastError !== undefined) throw lastError;
    if (pending && !disposed) throw new Error('The design is still syncing to Orca.');
  };
  const keeper: DocumentKeeper = { keep };

  const mcp = createMcpEditor({
    store,
    plugin: orca.plugin,
    tabKey: viewport.tabKey,
    unavailable: () => {
      if (hideError) return 'The design could not be opened in the Orca editor';
      if (loading || !sync) return 'The design is still loading in the Orca editor';
      return undefined;
    },
    pending: () => pending,
    readOnly: () => (sync?.readOnly ?? false) || store.state.hostRestrictions.readOnly,
    flush: keep,
    onUnsaved: banner.setUnsaved,
  });
  cleanups.push(mcp.dispose);

  const attach = (): void => {
    store.setKeptDocumentSource(keeper);
    tracker.reset();
    exportedRevision = store.documentRevision();
  };

  let viewportStarted = false;
  const startViewport = (fit: boolean): void => {
    if (viewportStarted || disposed) return;
    viewportStarted = true;
    viewport.start(fit).catch((error: unknown) => {
      if (!disposed) report(error);
    });
    cleanups.push(offerSkillInstall());
  };

  const settle = (): void => {
    if (disposed) return;
    clearError();
    store.setReadOnly(sync?.readOnly ?? false);
    loading = false;
    if (sync) mcp.start();
    mcp.changed();
    if (store.hasUnsavedDocumentEdits() && tracker.shouldSync(true)) {
      // Sync ignores changes until the loader returns.
      queueMicrotask(() => sync?.markChanged());
    }
  };

  const loadDocument = async (bytes: Uint8Array): Promise<void> => {
    loading = true;
    try {
      if (bytes.byteLength === 0) attach();
      else await openDocument(store, bytes, viewport.initial, attach);
    } catch (error) {
      block(error);
      throw error;
    }
    settle();
    startViewport(bytes.byteLength > 0);
  };

  const replaceDocument = async (bytes: Uint8Array): Promise<void> => {
    loading = true;
    mcp.replacing();
    if (viewportStarted) viewport.pause();
    try {
      await reloadDocument(store, bytes, attach);
    } catch (error) {
      // Sync stays blocked until a later replacement loads, so the editor must not take edits.
      block(error);
      throw error;
    }
    settle();
    if (viewportStarted) viewport.resume();
    else startViewport(true);
  };

  const stopWatching = watch(
    () => store.documentRevision(),
    () => {
      if (loading || !sync) return;
      if (tracker.shouldSync(store.hasUnsavedDocumentEdits())) sync.markChanged();
    },
    { flush: 'sync' },
  );
  cleanups.push(stopWatching);

  createDocumentSync({
    orca: {
      document: documentApi,
      on: (event, handler) =>
        orca.on(event, (payload) => {
          if (!loading) commitFocusedField();
          return handler(payload);
        }),
    },
    loadDocument,
    replaceDocument,
    exportDocument: async () => {
      const revision = store.documentRevision();
      const bytes = await exportDocument(store);
      exportedRevision = revision;
      return bytes;
    },
    onError: (error) => {
      lastError = error;
      report(error);
    },
    onPendingChange: (next) => {
      pending = next;
      banner.setPending(next);
      mcp.changed();
    },
    onHeldBytes: mcp.heldBytes,
  }).then((created) => {
    if (disposed) {
      created.dispose();
      return;
    }
    sync = created;
    if (created.readOnly) store.setReadOnly(true);
    cleanups.push(created.dispose);
    if (!loading) mcp.start();
  }, block);

  return dispose;
};
