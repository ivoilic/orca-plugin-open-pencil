import { createBindings, isDirty } from './bindings.ts';
import type { Editor, EditorRelay } from './editors.ts';
import { errorMessage } from './errors.ts';
import { diskHash } from './files.ts';
import { type TabStorage, createTabMatcher } from './tabs.ts';
import type { WorkspaceHost } from './workspaces.ts';

const DISK_POLL_MS = 500;

export type UnsavedWatchOptions = {
  relay: EditorRelay;
  host: WorkspaceHost;
  storage: TabStorage;
  log?: (message: string) => void;
  pollMs?: number;
};

/** Tells each editor whether its tab is unsaved, including after the user saves. */
export const createUnsavedWatch = ({
  relay,
  host,
  storage,
  log,
  pollMs = DISK_POLL_MS,
}: UnsavedWatchOptions) => {
  const matcher = createTabMatcher({ host, storage, log });
  const reported = new Map<Editor, boolean>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  const report = (editor: Editor, dirty: boolean): void => {
    if (reported.get(editor) === dirty) return;
    reported.set(editor, dirty);
    relay.unsaved(editor, dirty);
  };

  const syncTimer = (): void => {
    const watching = [...reported.values()].some(Boolean);
    if (watching && timer === undefined) {
      timer = setInterval(() => {
        for (const editor of relay.list()) void refresh(editor);
      }, pollMs);
      timer.unref?.();
    } else if (!watching && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };

  const refresh = async (editor: Editor): Promise<void> => {
    if (closed || !editor.alive) return;
    const path = bindings.pathOf(editor);
    if (!path) return;
    const disk = await diskHash(path).catch((error: unknown) => {
      log?.(`Could not read ${path} for the unsaved banner: ${errorMessage(error)}`);
      return undefined;
    });
    if (closed || !editor.alive || bindings.pathOf(editor) !== path) return;
    report(editor, isDirty(editor.state, disk));
    syncTimer();
  };

  const bindings = createBindings({
    relay,
    matcher,
    log,
    knownPaths: () => [],
    onBind: (editor) => {
      void refresh(editor);
    },
  });

  const follow = async (editor: Editor): Promise<void> => {
    await bindings.settled();
    if (!editor.alive || closed) return;
    if (!bindings.pathOf(editor)) {
      const found = await matcher.find(editor.state);
      const [only] = found;
      if (found.length === 1 && only) await bindings.claim(only);
    }
    await refresh(editor);
  };

  const unlisten = relay.listen({
    attached: (editor) => {
      void follow(editor);
    },
    changed: (editor) => {
      void follow(editor);
    },
    detached: (editor) => {
      reported.delete(editor);
      syncTimer();
    },
  });

  return {
    start: (): void => {
      bindings.start();
      for (const editor of relay.list()) void follow(editor);
    },
    close: (): void => {
      closed = true;
      unlisten();
      bindings.close();
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
      reported.clear();
    },
  };
};
