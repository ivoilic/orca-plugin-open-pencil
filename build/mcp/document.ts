import { stopFigReaderWorker } from '@open-pencil/core/io/formats/fig';
import { type ToolDef, toolChangesDocument, toolFailure } from '@open-pencil/core/tools';
import type { SceneNode } from '@open-pencil/scene-graph';
import { basename, extname } from 'node:path';

import type { McpRuntime } from '../../worker/mcp/runtime-api.ts';
import {
  createHeadlessFigma,
  editGraph,
  exclusively,
  forgetGraph,
  loadPage,
  prepareGraph,
  readGraph,
  writeBlankGraph,
  writeGraph,
} from './headless.ts';
import { MCP_TOOLS } from './tools.ts';

const isToolError = (result: unknown): boolean =>
  typeof result === 'object' && result !== null && 'error' in result;

export const createBlankDocument: McpRuntime['createBlankDocument'] = () =>
  exclusively(undefined, writeBlankGraph);

export const loadDocument: McpRuntime['loadDocument'] = (bytes, path) =>
  exclusively(undefined, async () => {
    const name = basename(path, extname(path)) || basename(path);
    const graph = await readGraph(new Uint8Array(bytes), path);
    const release = (): void => {
      stopFigReaderWorker(graph);
      forgetGraph(graph);
    };

    const findPage = (id: string): SceneNode | undefined =>
      graph.getPages().find((page) => page.id === id);

    const firstPage = (): SceneNode => {
      const page = graph.getPages()[0];
      if (!page) throw new Error('Document has no pages.');
      return page;
    };

    let figmaHost: Awaited<ReturnType<typeof createHeadlessFigma>>;
    let currentPageId: string;
    try {
      currentPageId = firstPage().id;
      await prepareGraph(graph);
      figmaHost = await createHeadlessFigma(graph);
    } catch (error) {
      release();
      throw error;
    }

    let disposed = false;
    const assertOpen = (): void => {
      if (disposed) throw new Error(`${path} is no longer loaded`);
    };
    const currentPage = (): SceneNode => findPage(currentPageId) ?? firstPage();

    const execute = async (
      def: ToolDef,
      args: Record<string, unknown>,
      page: SceneNode,
      signal: AbortSignal,
    ): Promise<unknown> => {
      const figma = figmaHost.forCall(page.id, signal);
      try {
        // `execute` parses the arguments itself, as it does for the app's tool runner.
        try {
          await def.loadFonts(figma, args);
        } catch (error) {
          signal.throwIfAborted();
          return toolFailure(error);
        }
        signal.throwIfAborted();
        if (!def.mutates) return await def.execute(figma, args);
        return await editGraph(graph, () => def.execute(figma, args));
      } finally {
        figmaHost.keep(figma);
        if (figma.currentPageId !== page.id && findPage(figma.currentPageId)) {
          currentPageId = figma.currentPageId;
        }
      }
    };

    return {
      summary: () => {
        const page = findPage(currentPageId) ?? graph.getPages()[0];
        return {
          name,
          kind: graph.documentKind,
          current_page_id: page?.id ?? graph.rootId,
          current_page_name: page?.name ?? '',
          pages: graph.getPages().map(({ id, name: pageName }) => ({ id, name: pageName })),
        };
      },
      run: (tool, args, pageId, signal) =>
        exclusively(graph, async () => {
          assertOpen();
          signal.throwIfAborted();
          const def = MCP_TOOLS.get(tool);
          if (!def) throw new Error(`Unknown tool: ${tool}`);
          const page = pageId ? findPage(pageId) : currentPage();
          if (!page) throw new Error(`Page "${pageId}" not found in document "${name}"`);
          await loadPage(graph, page.id);
          const result = await execute(def, args, page, signal);
          return {
            result,
            pageId: page.id,
            pageName: page.name,
            changed: toolChangesDocument(def) && !isToolError(result),
          };
        }),
      serialize: () =>
        exclusively(graph, async () => {
          assertOpen();
          return writeGraph(graph, name);
        }),
      dispose: () => {
        if (disposed) return;
        disposed = true;
        figmaHost.dispose();
        release();
      },
    };
  });
