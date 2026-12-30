import type { EditorState } from '../shared/mcp-protocol.ts';
import type { Editor, EditorRelay } from './editors.ts';
import { errorMessage } from './errors.ts';
import { documentNameOf } from './files.ts';
import type { TabMatcher } from './tabs.ts';

export type TabState = EditorState;

type Binding = {
  editor: Editor;
  path?: string;
  candidates: string[];
  matching: Promise<void>;
};

export type BindingsOptions = {
  relay: EditorRelay;
  matcher: TabMatcher;
  knownPaths: () => Iterable<string>;
  onBind: (editor: Editor, path: string) => void;
  log?: (message: string) => void;
};

export const isDirty = (state: TabState, disk: string | undefined): boolean =>
  state.pending || state.hash !== disk;

/** Ties live editors to files and keeps the last state of each file's tab. */
export const createBindings = ({ relay, matcher, knownPaths, onBind, log }: BindingsOptions) => {
  const bindings = new Map<Editor, Binding>();
  const last = new Map<string, TabState>();
  const expected = new Map<string, number>();
  const waiters = new Set<() => void>();

  const notify = (): void => {
    for (const waiter of [...waiters]) waiter();
  };

  const record = (binding: Binding): void => {
    if (binding.path) last.set(binding.path, binding.editor.state);
  };

  const editorFor = (path: string): Editor | undefined => {
    let found: Editor | undefined;
    for (const binding of bindings.values()) {
      if (binding.path === path && binding.editor.alive) {
        if (!found || binding.editor.attachedAt >= found.attachedAt) found = binding.editor;
      }
    }
    return found;
  };

  const bind = (editor: Editor, path: string): void => {
    const binding = bindings.get(editor);
    if (!binding || !editor.alive) return;
    binding.path = path;
    binding.candidates = [];
    record(binding);
    void matcher.remember(editor.tabKey, path);
    relay.identify(editor, path, documentNameOf(path));
    onBind(editor, path);
    notify();
  };

  const expectedFor = async (editor: Editor): Promise<string | undefined> => {
    for (const path of expected.keys()) {
      if (editorFor(path)) continue;
      const previous = last.get(path);
      if (previous?.hash === editor.state.hash || (await matcher.matches(path, editor.state))) {
        return path;
      }
    }
    return undefined;
  };

  const match = async (binding: Binding): Promise<void> => {
    const { editor } = binding;
    const known = await matcher.recall(editor.tabKey);
    if (binding.path || !editor.alive) return;
    if (known) return bind(editor, known);
    const awaited = await expectedFor(editor);
    if (binding.path || !editor.alive) return;
    if (awaited) return bind(editor, awaited);
    const found = await matcher.find(editor.state, knownPaths());
    if (binding.path || !editor.alive) return;
    const [only] = found;
    if (found.length === 1 && only) return bind(editor, only);
    binding.candidates = found;
  };

  const attach = (editor: Editor): void => {
    if (bindings.has(editor)) return;
    const binding: Binding = { editor, candidates: [], matching: Promise.resolve() };
    bindings.set(editor, binding);
    binding.matching = match(binding)
      .catch((error: unknown) => log?.(`Could not match an editor tab: ${errorMessage(error)}`))
      .finally(notify);
  };

  const unlisten = relay.listen({
    attached: attach,
    changed: (editor) => {
      const binding = bindings.get(editor);
      if (binding) record(binding);
    },
    detached: (editor) => {
      const binding = bindings.get(editor);
      if (!binding) return;
      record(binding);
      bindings.delete(editor);
      notify();
    },
  });

  const unbound = (): Binding[] => [...bindings.values()].filter((binding) => !binding.path);

  /** Binds an unmatched editor that holds `path`'s content. */
  const claim = async (path: string): Promise<Editor | undefined> => {
    const current = editorFor(path);
    if (current) return current;
    for (const binding of unbound()) {
      const fits =
        binding.candidates.includes(path) || (await matcher.matches(path, binding.editor.state));
      if (fits && !binding.path && binding.editor.alive) {
        bind(binding.editor, path);
        return binding.editor;
      }
    }
    return editorFor(path);
  };

  const settled = async (): Promise<void> => {
    await Promise.all([...bindings.values()].map((binding) => binding.matching));
  };

  const waitFor = (path: string, timeoutMs: number, signal: AbortSignal): Promise<Editor> =>
    new Promise((resolve, reject) => {
      const done = (): void => {
        clearTimeout(timer);
        waiters.delete(check);
        signal.removeEventListener('abort', onAbort);
      };
      const check = (): void => {
        const editor = editorFor(path);
        if (!editor) return;
        done();
        resolve(editor);
      };
      const onAbort = (): void => {
        done();
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        done();
        reject(new Error(`Orca did not show ${path} in time. Open it in an Orca tab and retry.`));
      }, timeoutMs);
      waiters.add(check);
      signal.addEventListener('abort', onAbort, { once: true });
      if (signal.aborted) onAbort();
      else check();
    });

  /** Runs `open` and waits for the editor of `path` to attach. */
  const expect = async (
    path: string,
    open: () => Promise<void>,
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<Editor> => {
    expected.set(path, (expected.get(path) ?? 0) + 1);
    try {
      for (const binding of unbound()) {
        if (binding.candidates.includes(path)) {
          bind(binding.editor, path);
          break;
        }
      }
      await open();
      await claim(path);
      return await waitFor(path, timeoutMs, signal);
    } finally {
      const count = (expected.get(path) ?? 1) - 1;
      if (count > 0) expected.set(path, count);
      else expected.delete(path);
    }
  };

  return {
    start: (): void => {
      for (const editor of relay.list()) attach(editor);
    },
    editorFor,
    pathOf: (editor: Editor): string | undefined => bindings.get(editor)?.path,
    lastState: (path: string): TabState | undefined => last.get(path),
    forgetState: (path: string): void => {
      last.delete(path);
    },
    unmatched: (): Editor[] => unbound().map((binding) => binding.editor),
    claim,
    settled,
    expect,
    close: (): void => {
      unlisten();
      bindings.clear();
      last.clear();
      notify();
    },
  };
};

export type Bindings = ReturnType<typeof createBindings>;
