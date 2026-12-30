import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

import {
  type Call,
  type DocumentSummary,
  type EditorCommand,
  type JsonObject,
  isObject,
  toJson,
} from '../shared/mcp-protocol.ts';
import { createBindings, isDirty } from './bindings.ts';
import { createConsent } from './consent.ts';
import {
  ATTACH_TIMEOUT_MS,
  BLANK_FIG,
  DISABLED_TOOLS,
  JSX_TOOLS,
  MAX_RECENT_DOCUMENTS,
} from './constants.ts';
import { type Editor, type EditorRelay, safeEvaluateJsx } from './editors.ts';
import { errorMessage, isMissing } from './errors.ts';
import {
  diskHash,
  documentNameOf,
  pathExists,
  readDiskFile,
  replaceFile,
  sha256,
  writeNewFile,
} from './files.ts';
import { createHeadlessCache } from './headless.ts';
import { createQueues } from './queue.ts';
import type {
  McpRuntime,
  PathRequest,
  RpcContext,
  RpcRequest,
  RpcResponse,
  RpcTarget,
} from './runtime-api.ts';
import { createSessions, readAgent } from './sessions.ts';
import { type TabStorage, createTabMatcher } from './tabs.ts';
import {
  type WorkspaceHost,
  localWorkspaces,
  relativeToWorkspace,
  scanFigFiles,
  workspaceOf,
} from './workspaces.ts';

export type RouterOptions = {
  runtime: McpRuntime;
  relay: EditorRelay;
  host: WorkspaceHost;
  storage: TabStorage;
  blankFig?: string;
  attachTimeoutMs?: number;
  headlessCacheSize?: number;
  log?: (message: string) => void;
};

type Doc = {
  id: string;
  path?: string;
  tabKey?: string;
  summary: DocumentSummary;
};

type Outcome = { result: unknown; pageId?: string; pageName?: string };

export const documentIdFor = (path: string): string => `fig-${sha256(path).slice(0, 16)}`;
export const tabDocumentId = (tabKey: string): string => `tab-${sha256(tabKey).slice(0, 16)}`;

const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

const jsonObject = (value: Record<string, unknown>): JsonObject => {
  const json = toJson(value);
  return isObject(json) ? (json as JsonObject) : {};
};

const commandArgs = (args: Record<string, unknown>): JsonObject => {
  const { document_id: _document, page_id: _page, ...rest } = args;
  return jsonObject(rest);
};

/** Finds `pageId` of `from` among the pages of `to`, whose IDs may have changed. */
export const remapPage = (
  pageId: string | undefined,
  from: DocumentSummary,
  to: DocumentSummary,
): string | undefined => {
  if (!pageId || to.pages.some((page) => page.id === pageId)) return pageId;
  const index = from.pages.findIndex((page) => page.id === pageId);
  const page = from.pages[index];
  if (!page) return pageId;
  const same = to.pages[index];
  if (same?.name === page.name) return same.id;
  const named = to.pages.filter((candidate) => candidate.name === page.name);
  return named.length === 1 ? named[0]?.id : pageId;
};

const unsavedError = (name: string): Error =>
  new Error(`"${name}" has unsaved changes. Ask the user to save the tab in Orca.`);

export const createRouter = (options: RouterOptions) => {
  const { runtime, relay, host, log } = options;
  const attachTimeoutMs = options.attachTimeoutMs ?? ATTACH_TIMEOUT_MS;
  const consent = createConsent(host);
  const sessions = createSessions();
  const queues = createQueues();
  const matcher = createTabMatcher({ host, storage: options.storage, log });
  const docs = new Map<string, Doc>();
  const aliases = new Map<string, string>();
  const dismissed = new WeakSet<Editor>();
  const seenBy = new Map<string, Set<Editor>>();

  let blankBytes: Promise<Uint8Array> | undefined;
  const blank = (): Promise<Uint8Array> => {
    blankBytes ??= readFile(options.blankFig ?? BLANK_FIG).then(
      (bytes) => new Uint8Array(bytes),
      (error: unknown) => {
        blankBytes = undefined;
        throw new Error(`The blank design is missing: ${errorMessage(error)}`);
      },
    );
    return blankBytes;
  };
  const headless = createHeadlessCache(runtime, blank, options.headlessCacheSize);

  const register = (path: string, summary: DocumentSummary): Doc => {
    const id = documentIdFor(path);
    const doc = docs.get(id) ?? { id, path, summary };
    doc.summary = summary;
    docs.set(id, doc);
    return doc;
  };

  const bindings = createBindings({
    relay,
    matcher,
    log,
    knownPaths: () => [...docs.values()].flatMap((doc) => (doc.path ? [doc.path] : [])),
    onBind: (editor, path) => {
      const temp = tabDocumentId(editor.tabKey);
      const id = documentIdFor(path);
      aliases.set(temp, id);
      sessions.rename(temp, id);
      if (!dismissed.has(editor)) register(path, editor.state.document);
      headless.drop(path);
    },
  });

  const unlisten = relay.listen({
    changed: (editor) => {
      const path = bindings.pathOf(editor);
      const doc = path ? docs.get(documentIdFor(path)) : undefined;
      if (doc) doc.summary = editor.state.document;
    },
  });
  bindings.start();

  const tabEditor = (tabKey: string): Editor | undefined =>
    relay.list().find((editor) => editor.tabKey === tabKey);

  const liveOf = (doc: Doc): Editor | undefined =>
    doc.path ? bindings.editorFor(doc.path) : doc.tabKey ? tabEditor(doc.tabKey) : undefined;

  const summaryOf = (doc: Doc): DocumentSummary => liveOf(doc)?.state.document ?? doc.summary;

  const nameOf = (doc: Doc): string => {
    const { name } = summaryOf(doc);
    if (doc.path && (!name || name === 'Untitled')) return documentNameOf(doc.path);
    return name || 'Untitled';
  };

  const allDocs = (): Doc[] => {
    const list = [...docs.values()];
    for (const editor of bindings.unmatched()) {
      if (dismissed.has(editor)) continue;
      list.push({
        id: tabDocumentId(editor.tabKey),
        tabKey: editor.tabKey,
        summary: editor.state.document,
      });
    }
    return list;
  };

  const findDoc = (id: string): Doc | undefined => {
    const resolved = aliases.get(id) ?? id;
    return allDocs().find((doc) => doc.id === resolved);
  };

  const targetOf = (doc: Doc, pageId?: string, pageName?: string): RpcTarget => {
    const summary = summaryOf(doc);
    const id = pageId ?? summary.current_page_id;
    const name =
      pageName ??
      summary.pages.find((page) => page.id === id)?.name ??
      (id === summary.current_page_id ? summary.current_page_name : '');
    return {
      documentId: doc.id,
      documentName: nameOf(doc),
      ...(doc.path ? { path: doc.path } : {}),
      pageId: id,
      pageName: name,
    };
  };

  const respond = (doc: Doc, outcome: Outcome): RpcResponse => ({
    ok: true,
    result: outcome.result,
    target: targetOf(doc, outcome.pageId, outcome.pageName),
  });

  const documentPath = async (tool: string, value: unknown): Promise<string> => {
    const path = str(value);
    if (!path) throw new Error(`${tool} needs the path of a .fig file`);
    return consent({ tool, access: 'write', path });
  };

  const sessionOf = (args: Record<string, unknown>): string | undefined => {
    const agent = readAgent(args.agent);
    return agent?.chat === undefined ? agent?.session : undefined;
  };

  const resolveDoc = async (args: Record<string, unknown>): Promise<Doc> => {
    await bindings.settled();
    const agent = readAgent(args.agent);
    const named = str(args.document_id);
    if (agent?.chat !== undefined && !named) {
      throw new Error(
        'The chat this agent works for is closed. Pass document_id from list_documents to work on an open document.',
      );
    }
    const session = sessionOf(args);
    if (session && agent?.resumes) sessions.resume(agent);
    let doc: Doc | undefined;
    if (named) {
      doc = findDoc(named);
      if (!doc) throw new Error(`Document "${named}" not found. Call list_documents.`);
    } else {
      const remembered = session ? sessions.get(session) : undefined;
      if (remembered === null) {
        throw new Error(
          'The previous session lost its document. Pass document_id from list_documents.',
        );
      }
      if (remembered) {
        doc = findDoc(remembered.documentId);
        if (!doc) {
          throw new Error(
            `The document this session worked on, "${remembered.documentName}", is closed. ` +
              'Pass document_id from list_documents to work on an open document.',
          );
        }
      } else {
        const open = allDocs();
        const live = open.filter((candidate) => liveOf(candidate));
        doc = live.length === 1 ? live[0] : open.length === 1 ? open[0] : undefined;
        if (!doc) {
          throw new Error(
            open.length > 0
              ? `Pass document_id to work on an open document: ${open
                  .map((candidate) => `${candidate.id} ("${nameOf(candidate)}")`)
                  .join(', ')}.`
              : 'No document is open. Open one with open_document or create one with create_document.',
          );
        }
      }
    }
    sessions.remember(session, { documentId: doc.id, documentName: nameOf(doc) });
    return doc;
  };

  /** Runs `task` on the document `args` names, one call per document at a time. */
  const onDoc = async (
    args: Record<string, unknown>,
    context: RpcContext,
    task: (doc: Doc) => Promise<Outcome>,
  ): Promise<RpcResponse> => {
    const first = await resolveDoc(args);
    return queues.run(first.id, context, async () => {
      const doc = findDoc(first.id);
      if (!doc) throw new Error(`Document "${first.id}" is closed`);
      if (doc.path) {
        await consent({ tool: 'open_document', access: 'write', path: doc.path });
        await bindings.settled();
        if (!bindings.editorFor(doc.path)) await bindings.claim(doc.path);
      }
      const outcome = await task(doc);
      return respond(doc, outcome);
    });
  };

  const forward = async (
    editor: Editor,
    command: EditorCommand,
    args: Record<string, unknown>,
    signal: AbortSignal,
    pageId?: string,
    jsx?: Call['jsx'],
  ): Promise<Outcome> => {
    const call: Call = { command, args: commandArgs(args) };
    if (pageId) call.pageId = pageId;
    if (jsx) call.jsx = jsx;
    const agent = readAgent(args.agent);
    if (agent) {
      const editors = seenBy.get(agent.session) ?? new Set<Editor>();
      editors.add(editor);
      seenBy.set(agent.session, editors);
    }
    const reply = await relay.call(editor, call, signal);
    if (!reply.ok) throw new Error(reply.error);
    return { result: reply.result, pageId: reply.pageId ?? pageId, pageName: reply.pageName };
  };

  const show = async (path: string, signal: AbortSignal): Promise<Editor> => {
    const workspace = workspaceOf(await localWorkspaces(host), path);
    if (!workspace) throw new Error(`${path} is not inside a local Orca workspace`);
    return bindings.expect(
      path,
      () => host.open(workspace.id, relativeToWorkspace(workspace, path)),
      attachTimeoutMs,
      signal,
    );
  };

  const readFig = async (path: string) => {
    try {
      return await readDiskFile(path);
    } catch (error) {
      if (isMissing(error)) throw new Error(`${path} does not exist`);
      throw error;
    }
  };

  const hiddenDirty = async (path: string): Promise<boolean> => {
    const last = bindings.lastState(path);
    if (!last || last.readOnly) return false;
    return isDirty(last, await diskHash(path));
  };

  const liveTool = async (
    doc: Doc,
    editor: Editor,
    name: string,
    toolArgs: Record<string, unknown>,
    args: Record<string, unknown>,
    signal: AbortSignal,
    previous: DocumentSummary,
  ): Promise<Outcome> => {
    if (editor.state.readOnly && runtime.changesDocument(name)) {
      throw new Error(`"${nameOf(doc)}" is read-only in Orca, so ${name} cannot change it`);
    }
    const source = toolArgs.jsx;
    const jsx =
      JSX_TOOLS.includes(name) && typeof source === 'string'
        ? [safeEvaluateJsx(runtime.evaluateJsx, source)]
        : undefined;
    const pageId = remapPage(str(args.page_id), previous, editor.state.document);
    const outcome = await forward(editor, 'tool', args, signal, pageId, jsx);
    doc.summary = editor.state.document;
    return outcome;
  };

  const headlessTool = async (
    doc: Doc,
    path: string,
    name: string,
    toolArgs: Record<string, unknown>,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<Outcome | Editor> => {
    if (args.scope === 'selection') {
      throw new Error('Selection-only calls need the design to be showing in an Orca tab');
    }
    const file = await readFig(path);
    return headless.use(
      path,
      async (entry) => {
        const previous = doc.summary;
        const loaded = entry.document.summary();
        const named = str(args.page_id);
        const carried = remapPage(previous.current_page_id, previous, loaded);
        const pageId = named
          ? remapPage(named, previous, loaded)
          : loaded.pages.some((page) => page.id === carried)
            ? carried
            : undefined;
        let outcome;
        try {
          outcome = await entry.document.run(name, toolArgs, pageId, signal);
        } catch (error) {
          if (runtime.changesDocument(name)) headless.drop(path);
          throw error;
        }
        // A failed edit may have left part of its change in the loaded document.
        if (!outcome.changed && runtime.changesDocument(name)) headless.drop(path);
        const attached = async (): Promise<Editor | undefined> => {
          await bindings.settled();
          return bindings.editorFor(path) ?? (await bindings.claim(path));
        };
        const editor = await attached();
        if (editor) {
          headless.drop(path);
          doc.summary = loaded;
          return editor;
        }
        if (outcome.changed) {
          try {
            const bytes = await entry.document.serialize();
            signal.throwIfAborted();
            let late: Editor | undefined;
            const replaced = await replaceFile(path, bytes, entry.mode, async () => {
              late = await attached();
              if (late) return false;
              if ((await diskHash(path)) !== entry.hash) {
                throw new Error(`${path} changed on disk during the call. Try again.`);
              }
              late = bindings.editorFor(path);
              return !late;
            });
            if (!replaced) {
              headless.drop(path);
              doc.summary = loaded;
              if (late) return late;
              throw new Error(`Could not write ${path}`);
            }
            matcher.noteHash(path, entry.hash);
            entry.hash = sha256(bytes);
            matcher.noteHash(path, entry.hash);
            bindings.forgetState(path);
          } catch (error) {
            headless.drop(path);
            throw error;
          }
        }
        const after = entry.document.summary();
        const kept =
          after.current_page_id === loaded.current_page_id
            ? after.pages.find((page) => page.id === carried)
            : undefined;
        doc.summary = kept
          ? { ...after, current_page_id: kept.id, current_page_name: kept.name }
          : after;
        return { result: outcome.result, pageId: outcome.pageId, pageName: outcome.pageName };
      },
      file,
    );
  };

  const tool = (args: Record<string, unknown>, context: RpcContext): Promise<RpcResponse> => {
    const name = str(args.name);
    if (!name) throw new Error('Missing "name" in args');
    if (DISABLED_TOOLS.includes(name)) throw new Error(`${name} is turned off in Orca`);
    const toolArgs = isObject(args.args) ? args.args : {};
    return onDoc(args, context, async (doc) => {
      const { signal } = context;
      const previous = doc.summary;
      let editor = liveOf(doc);
      if (!editor && doc.path) {
        if (await hiddenDirty(doc.path)) editor = await show(doc.path, signal);
        else {
          const result = await headlessTool(doc, doc.path, name, toolArgs, args, signal);
          if (!('panelId' in result)) return result;
          return liveTool(doc, result, name, toolArgs, args, signal, doc.summary);
        }
      }
      if (!editor) throw new Error(`"${nameOf(doc)}" is no longer showing in Orca`);
      return liveTool(doc, editor, name, toolArgs, args, signal, previous);
    });
  };

  const history = (
    command: 'undo' | 'redo',
    args: Record<string, unknown>,
    context: RpcContext,
  ): Promise<RpcResponse> =>
    onDoc(args, context, async (doc) => {
      const editor = liveOf(doc);
      if (!editor) {
        throw new Error(
          `${command} works only while "${nameOf(doc)}" is showing in an Orca tab. Use activate_document to show it.`,
        );
      }
      if (editor.state.readOnly) throw new Error(`"${nameOf(doc)}" is read-only in Orca`);
      const pageId = remapPage(str(args.page_id), doc.summary, editor.state.document);
      return forward(editor, command, args, context.signal, pageId);
    });

  const loadSummary = async (path: string): Promise<DocumentSummary> => {
    const editor = bindings.editorFor(path) ?? (await bindings.claim(path));
    if (editor) {
      dismissed.delete(editor);
      return editor.state.document;
    }
    const file = await readFig(path);
    const last = bindings.lastState(path);
    if (last && !last.readOnly && isDirty(last, file.hash)) return last.document;
    return headless.use(path, async (entry) => entry.document.summary(), file);
  };

  const openPath = async (
    path: string,
    args: Record<string, unknown>,
    context: RpcContext,
    result: unknown,
  ): Promise<RpcResponse> =>
    queues.run(documentIdFor(path), context, async () => {
      await bindings.settled();
      const doc = register(path, await loadSummary(path));
      sessions.remember(sessionOf(args), { documentId: doc.id, documentName: nameOf(doc) });
      return respond(doc, { result });
    });

  const openDocument = async (args: Record<string, unknown>, context: RpcContext) =>
    openPath(await documentPath('open_document', args.path), args, context, { opened: true });

  const createDocument = async (args: Record<string, unknown>, context: RpcContext) => {
    if (args.kind !== undefined && args.kind !== null && args.kind !== 'design') {
      throw new Error('Orca can create only design documents');
    }
    const path = await documentPath('create_document', args.path);
    if (await pathExists(path)) throw new Error(`${path} already exists`);
    const bytes = await blank();
    await writeNewFile(path, bytes);
    matcher.noteHash(path, sha256(bytes));
    bindings.forgetState(path);
    return openPath(path, args, context, { created: true });
  };

  const saveDocument = (args: Record<string, unknown>, context: RpcContext) =>
    onDoc(args, context, async (doc) => {
      const { path } = doc;
      if (!path) {
        throw new Error(
          `Orca could not tell which file "${nameOf(doc)}" is. Ask the user to save the tab in Orca.`,
        );
      }
      const file = await readFig(path);
      const editor = liveOf(doc);
      const state = editor?.state ?? bindings.lastState(path);
      if (state && !state.readOnly && isDirty(state, file.hash)) throw unsavedError(nameOf(doc));
      if (str(args.path)) {
        const destination = await documentPath('save_document', args.path);
        if (destination !== path) {
          if (await pathExists(destination)) throw new Error(`${destination} already exists`);
          await writeNewFile(destination, file.bytes);
        }
      }
      return { result: { saved: true } };
    });

  const closeDocument = (args: Record<string, unknown>, context: RpcContext) =>
    onDoc(args, context, async (doc) => {
      const editor = liveOf(doc);
      if (editor) dismissed.add(editor);
      docs.delete(doc.id);
      if (doc.path) headless.drop(doc.path);
      return { result: { closed: true } };
    });

  const activateDocument = (args: Record<string, unknown>, context: RpcContext) =>
    onDoc(args, context, async (doc) => {
      const previous = doc.summary;
      const editor = doc.path ? await show(doc.path, context.signal) : liveOf(doc);
      if (!editor) throw new Error(`"${nameOf(doc)}" is no longer showing in Orca`);
      const pageId = remapPage(str(args.page_id), previous, editor.state.document);
      const outcome = await forward(editor, 'activate_document', args, context.signal, pageId);
      doc.summary = editor.state.document;
      return { ...outcome, result: { activated: true } };
    });

  const listDocuments = async (): Promise<RpcResponse> => {
    await bindings.settled();
    const open = allDocs();
    const front = open
      .map((doc) => liveOf(doc))
      .filter((editor): editor is Editor => editor !== undefined)
      .sort((a, b) => b.attachedAt - a.attachedAt)[0];
    const documents = open.map((doc) => {
      const summary = summaryOf(doc);
      return {
        id: doc.id,
        name: nameOf(doc),
        kind: summary.kind || 'design',
        ...(doc.path ? { path: doc.path } : {}),
        active: front !== undefined && liveOf(doc) === front,
        current_page_id: summary.current_page_id,
        current_page_name: summary.current_page_name,
        pages: summary.pages,
      };
    });
    return { ok: true, result: { documents } };
  };

  const listRecent = async (): Promise<RpcResponse> => {
    const files = (await scanFigFiles(await localWorkspaces(host)))
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, MAX_RECENT_DOCUMENTS)
      .map((file) => ({
        path: file.path,
        name: basename(file.path),
        updated_at: new Date(file.mtimeMs).toISOString(),
      }));
    return { ok: true, result: { files } };
  };

  const tellEditors = (
    editors: Iterable<Editor>,
    command: 'agent_session_opened' | 'agent_session_closed',
    args: Record<string, unknown>,
  ): void => {
    for (const editor of editors) {
      if (!editor.alive) continue;
      relay
        .call(editor, { command, args: jsonObject(args) }, AbortSignal.timeout(10_000))
        .catch(() => undefined);
    }
  };

  const dispatch = async (
    { command, args }: RpcRequest,
    context: RpcContext,
  ): Promise<RpcResponse> => {
    switch (command) {
      case 'list_documents':
        return listDocuments();
      case 'list_recent_documents':
        return listRecent();
      case 'open_document':
        return openDocument(args, context);
      case 'create_document':
        return createDocument(args, context);
      case 'save_document':
        return saveDocument(args, context);
      case 'close_document':
        return closeDocument(args, context);
      case 'activate_document':
        return activateDocument(args, context);
      case 'tool':
        return tool(args, context);
      case 'undo':
      case 'redo':
        return history(command, args, context);
      case 'agent_session_opened':
        if (args.kind === 'acp') tellEditors(relay.list(), command, args);
        return { ok: true, result: null };
      case 'agent_session_closed': {
        const session = str(args.session);
        if (session) {
          sessions.forget(session, args.evicted === true, str(args.resumes));
          tellEditors(seenBy.get(session) ?? [], command, args);
          seenBy.delete(session);
        }
        return { ok: true, result: null };
      }
      case 'get_settings':
      case 'update_settings':
        throw new Error(`${command} is turned off in Orca`);
      default:
        throw new Error(`Unknown command: ${command}`);
    }
  };

  const handle = async (request: RpcRequest, context: RpcContext): Promise<RpcResponse> => {
    try {
      const args = isObject(request.args) ? request.args : {};
      return await dispatch({ command: request.command, args }, context);
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  };

  return {
    handle,
    consent: async (request: PathRequest): Promise<void> => {
      await consent(request);
    },
    close: async (): Promise<void> => {
      unlisten();
      bindings.close();
      headless.clear();
      docs.clear();
      seenBy.clear();
      await matcher.flush();
    },
  };
};

export type Router = ReturnType<typeof createRouter>;
