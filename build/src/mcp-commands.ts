import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory';
import { createAutomationCommandHandlers } from '@/app/automation/bridge/handlers';
import { limitToSelection } from '@/app/automation/bridge/selection-scope';
import {
  type AutomationTarget,
  prepareAutomationTarget,
  stripAutomationTargetArgs,
} from '@/app/automation/bridge/target';
import type { EditorStore } from '@/app/editor/session';
import { getTabForStore } from '@/app/tabs';
import { ALL_TOOLS, isToolExposed, toolChangesDocument } from '@open-pencil/core/tools';

import { openJsxScope } from './mcp-jsx.ts';
import type { CallContext } from './mcp-relay.ts';
import { decodeJsxTree } from './shared/jsx-codec.ts';
import { type Call, type CallResult, isObject, toJson } from './shared/mcp-protocol.ts';

export type CommandHost = {
  store: EditorStore;
  tabKey: string;
  path: () => string | undefined;
  /** Throws while the document is loading or blocked. */
  assertReady: () => void;
  flush: () => Promise<void>;
};

const PATCH_TOOLS: ReadonlySet<string> = new Set(['apply_patch', 'preview_patch']);
const JSX_TOOLS: ReadonlySet<string> = new Set(['render', 'replace_node']);

const toResult = (response: unknown): CallResult => {
  if (!isObject(response)) return { ok: true, result: toJson(response) };
  if (response.ok === false) {
    return { ok: false, error: typeof response.error === 'string' ? response.error : 'Failed' };
  }
  const target = isObject(response.target) ? response.target : {};
  return {
    ok: true,
    result: toJson(response.result),
    ...(typeof target.pageId === 'string' ? { pageId: target.pageId } : {}),
    ...(typeof target.pageName === 'string' ? { pageName: target.pageName } : {}),
  };
};

export const createCommands = (host: CommandHost) => {
  const { store, tabKey } = host;
  const handlers = createAutomationCommandHandlers(makeFigmaFromStore);

  const targetFor = (call: Call): AutomationTarget => {
    const pageId = call.pageId ?? store.state.currentPageId;
    const page = store.graph.getPages().find((candidate) => candidate.id === pageId);
    if (!page) throw new Error(`Page "${pageId}" not found in "${store.state.documentName}"`);
    const path = host.path();
    return {
      store,
      documentId: getTabForStore(store)?.id ?? tabKey,
      documentName: store.state.documentName,
      ...(path ? { path } : {}),
      pageId,
      pageName: page.name,
    };
  };

  return async (call: Call, { signal, fetchJsx }: CallContext): Promise<CallResult> => {
    host.assertReady();
    if (call.command === 'agent_session_opened' || call.command === 'agent_session_closed') {
      return toResult(await handlers.handleRequest(store, call.command, call.args, signal));
    }

    const target = targetFor(call);
    const args = stripAutomationTargetArgs(call.args);
    const tool =
      call.command === 'tool'
        ? ALL_TOOLS.find((def) => def.name === args.name && isToolExposed(def, 'mcp'))
        : undefined;
    const mutates =
      call.command === 'undo' || call.command === 'redo' || (!!tool && toolChangesDocument(tool));
    if (mutates && store.state.hostRestrictions.readOnly) {
      throw new Error("Can't edit the document in read-only mode");
    }

    const graph = store.graph;
    const before = store.documentRevision();
    const jsx = openJsxScope(decodeJsxTree, call.jsx);
    try {
      const toolArgs = isObject(args.args) ? args.args : {};
      if (tool && PATCH_TOOLS.has(tool.name)) {
        await prepareAutomationTarget(target, signal);
        host.assertReady();
        const missing = await jsx.collect(() => {
          const scoped =
            args.scope === 'selection' ? limitToSelection(store, tool.name, toolArgs) : toolArgs;
          const planned = tool.name === 'apply_patch' ? { ...scoped, dryRun: true } : scoped;
          return tool.execute(makeFigmaFromStore(store, target.pageId, signal), planned);
        });
        await jsx.require(missing, fetchJsx);
      } else if (tool && JSX_TOOLS.has(tool.name) && typeof toolArgs.jsx === 'string') {
        await jsx.require([toolArgs.jsx], fetchJsx);
      }
      signal.throwIfAborted();
      host.assertReady();
      if (store.graph !== graph) throw new Error('The document was replaced');
      const result = toResult(
        await handlers.handleTargetCommand(target, call.command, args, signal),
      );
      // Patch planning turns a missing source into one of its own failures.
      const missed = jsx.missed();
      if (missed && result.ok && isObject(result.result) && 'error' in result.result) {
        throw missed;
      }
      return result;
    } finally {
      jsx.release();
      if (store.graph === graph && (mutates || store.documentRevision() !== before)) {
        try {
          await host.flush();
        } catch (error) {
          console.warn('[orca] Could not sync an agent edit to Orca', error);
        }
      }
    }
  };
};
