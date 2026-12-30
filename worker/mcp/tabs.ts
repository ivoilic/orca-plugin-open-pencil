import { stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

import { type EditorState, type Json, isObject } from '../shared/mcp-protocol.ts';
import { MAX_RECENT_HASHES, MAX_REMEMBERED_TABS } from './constants.ts';
import { errorMessage } from './errors.ts';
import { diskHash, isFig } from './files.ts';
import { type WorkspaceHost, orderedWorkspaces, scanFigFiles, workspaceOf } from './workspaces.ts';

export type TabStorage = {
  read: () => Promise<unknown>;
  write: (value: Json) => Promise<void>;
};

export type TabMatcherOptions = {
  host: WorkspaceHost;
  storage: TabStorage;
  log?: (message: string) => void;
};

/** Remembers which file each tab shows and finds the file of a new tab by its content. */
export const createTabMatcher = ({ host, storage, log }: TabMatcherOptions) => {
  const tabs = new Map<string, string>();
  const recent = new Map<string, Set<string>>();
  let loading: Promise<void> | undefined;
  let saving: Promise<void> = Promise.resolve();

  const load = (): Promise<void> => {
    loading ??= storage.read().then(
      (value) => {
        if (!Array.isArray(value)) return;
        for (const entry of value.slice(-MAX_REMEMBERED_TABS)) {
          if (!isObject(entry)) continue;
          const { tabKey, path } = entry;
          if (typeof tabKey === 'string' && typeof path === 'string' && isAbsolute(path)) {
            if (isFig(path) && !tabs.has(tabKey)) tabs.set(tabKey, path);
          }
        }
      },
      (error: unknown) => log?.(`Could not read remembered tabs: ${errorMessage(error)}`),
    );
    return loading;
  };

  const save = (): void => {
    saving = saving
      .then(() => storage.write([...tabs].map(([tabKey, path]) => ({ tabKey, path }))))
      .catch((error: unknown) => log?.(`Could not remember tabs: ${errorMessage(error)}`));
  };

  const remember = async (tabKey: string, path: string): Promise<void> => {
    await load();
    tabs.delete(tabKey);
    tabs.set(tabKey, path);
    while (tabs.size > MAX_REMEMBERED_TABS) {
      const oldest = tabs.keys().next().value;
      if (oldest === undefined) break;
      tabs.delete(oldest);
    }
    save();
  };

  const forget = (tabKey: string): void => {
    if (tabs.delete(tabKey)) save();
  };

  const recall = async (tabKey: string): Promise<string | undefined> => {
    await load();
    const path = tabs.get(tabKey);
    if (!path) return undefined;
    const exists = await stat(path).then(
      (info) => info.isFile(),
      () => false,
    );
    if (!exists) {
      forget(tabKey);
      return undefined;
    }
    return path;
  };

  const noteHash = (path: string, hash: string): void => {
    const paths = recent.get(hash) ?? new Set<string>();
    paths.add(path);
    recent.delete(hash);
    recent.set(hash, paths);
    while (recent.size > MAX_RECENT_HASHES) {
      const oldest = recent.keys().next().value;
      if (oldest === undefined) break;
      recent.delete(oldest);
    }
  };

  const matches = async (
    path: string,
    state: Pick<EditorState, 'hash' | 'size'>,
  ): Promise<boolean> => {
    if (recent.get(state.hash)?.has(path)) return true;
    const info = await stat(path).catch(() => undefined);
    if (!info?.isFile() || info.size !== state.size) return false;
    return (await diskHash(path).catch(() => undefined)) === state.hash;
  };

  /** Files whose content is what the editor holds. */
  const find = async (
    state: Pick<EditorState, 'hash' | 'size'>,
    known: Iterable<string> = [],
  ): Promise<string[]> => {
    const workspaces = await orderedWorkspaces(host);
    const found = new Set<string>();
    const checked = new Set<string>();
    const consider = async (path: string): Promise<void> => {
      if (checked.has(path)) return;
      checked.add(path);
      if (await matches(path, state)) found.add(path);
    };
    for (const path of [...(recent.get(state.hash) ?? []), ...known]) {
      if (workspaceOf(workspaces, path)) await consider(path);
    }
    for (const file of await scanFigFiles(workspaces)) {
      if (file.size === state.size) await consider(file.path);
    }
    return [...found];
  };

  return {
    load,
    remember,
    forget,
    recall,
    noteHash,
    matches,
    find,
    flush: (): Promise<void> => saving,
  };
};

export type TabMatcher = ReturnType<typeof createTabMatcher>;
