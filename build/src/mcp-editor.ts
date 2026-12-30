import { documentNameFromFigPath } from '@/app/document/io/names';
import type { EditorStore } from '@/app/editor/session';
import { watch } from 'vue';

import type { PluginBridge } from './host.ts';
import type { createCommands } from './mcp-commands.ts';
import { type Relay, startRelay } from './mcp-relay.ts';
import { createHeldBytes } from './mcp-wire.ts';
import * as protocol from './shared/mcp-protocol.ts';

export type McpEditorOptions = {
  store: EditorStore;
  plugin: PluginBridge;
  tabKey: string;
  /** Why calls cannot run now, if they cannot. */
  unavailable: () => string | undefined;
  pending: () => boolean;
  readOnly: () => boolean;
  flush: () => Promise<void>;
  onUnsaved?: (unsaved: boolean) => void;
};

export type McpEditor = {
  heldBytes: (bytes: Uint8Array) => void;
  /** Starts the relay once the document has loaded. */
  start: () => void;
  changed: () => void;
  replacing: () => void;
  dispose: () => void;
};

const shownName = (name: string, path: string): string | undefined => {
  const given = name.trim();
  if (given) return given;
  return path ? documentNameFromFigPath(path) : undefined;
};

export const createMcpEditor = (options: McpEditorOptions): McpEditor => {
  const { store, plugin, tabKey, unavailable } = options;
  let relay: Relay | undefined;
  let path: string | undefined;
  let stopWatching: (() => void) | undefined;
  let disposed = false;
  const held = createHeldBytes(protocol.sha256Hex);

  const state = async (): Promise<protocol.EditorState> => {
    const { hash, size } = await held.get();
    const { documentName, documentKind, currentPageId } = store.state;
    return {
      hash,
      size,
      pending: options.pending(),
      readOnly: options.readOnly(),
      document: {
        name: documentName,
        kind: documentKind,
        current_page_id: currentPageId,
        current_page_name: store.graph.getNode(currentPageId)?.name ?? '',
        pages: store.graph.getPages().map((page) => ({ id: page.id, name: page.name })),
      },
    };
  };

  const assertReady = (): void => {
    const reason = disposed ? 'The editor closed' : unavailable();
    if (reason) throw new Error(reason);
  };

  let commands: Promise<ReturnType<typeof createCommands>> | undefined;
  const loadCommands = () => {
    commands ??= import('./mcp-commands.ts').then((module) =>
      module.createCommands({
        store,
        tabKey,
        path: () => path,
        assertReady,
        flush: options.flush,
      }),
    );
    commands.catch(() => {
      commands = undefined;
    });
    return commands;
  };

  const changed = (): void => relay?.stateChanged();

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    window.removeEventListener('pagehide', dispose);
    stopWatching?.();
    relay?.dispose();
    relay = undefined;
  };

  return {
    heldBytes: (bytes) => {
      held.set(bytes);
      changed();
    },
    start: () => {
      if (relay || disposed) return;
      relay = startRelay({
        plugin,
        protocol,
        tabKey,
        state,
        execute: async (call, context) => {
          assertReady();
          const run = await loadCommands();
          context.signal.throwIfAborted();
          return run(call, context);
        },
        identify: (identity) => {
          path = identity.path || undefined;
          const name = shownName(identity.name, identity.path);
          // Set directly: renaming through the store may count as an edit.
          if (name && store.state.documentName !== name) store.state.documentName = name;
        },
        onUnsaved: options.onUnsaved,
      });
      stopWatching = watch(
        () => [
          store.documentRevision(),
          store.state.currentPageId,
          store.state.documentName,
          store.state.documentKind,
          store.state.hostRestrictions.readOnly,
        ],
        changed,
      );
      window.addEventListener('pagehide', dispose);
    },
    changed,
    replacing: () => relay?.abortCalls('The document was replaced'),
    dispose,
  };
};
