import { createDocumentGraph } from '@open-pencil/core';
import { getCanvasKit } from '@open-pencil/core/canvaskit';
import {
  FigmaAPI,
  type FigmaViewportHost,
  flushPendingComponentSync,
  flushPendingLayout,
  startPendingComponentSync,
} from '@open-pencil/core/figma-api';
import { BUILTIN_IO_FORMATS, IORegistry } from '@open-pencil/core/io';
import {
  figThumbnailPageId,
  pendingFigPageOfNode,
  populateAllFigPages,
  populateFigPage,
} from '@open-pencil/core/io/formats/fig';
import {
  createCanvasKitRasterCodec,
  headlessRenderNodes,
  measureDocumentText,
  measureTextHeadlessly,
} from '@open-pencil/core/io/formats/raster';
import { computeAllLayouts, sizeAutoResizingText } from '@open-pencil/core/layout';
import { prepareGraphFonts } from '@open-pencil/core/text';
import type { SceneGraph } from '@open-pencil/scene-graph';
import { collectSceneMutation } from '@open-pencil/scene-graph/mutation-impact';
import { readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { installSystemFonts } from 'upstream:cli/fonts/system';

type Renderer = Awaited<ReturnType<typeof measureTextHeadlessly>>;

const io = new IORegistry(BUILTIN_IO_FORMATS);

const isInside = (root: string, path: string): boolean => {
  const rest = relative(root, path);
  return rest !== '' && rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
};

/** Reads files a document names, only from the document's own folder. */
const folderReader =
  (filePath: string) =>
  async (path: string): Promise<Uint8Array | null> => {
    const folder = await realpath(dirname(filePath));
    const target = await realpath(resolve(folder, path)).catch(() => null);
    if (!target || !isInside(folder, target)) return null;
    return new Uint8Array(await readFile(target));
  };

const populatePage = (graph: SceneGraph, pageId: string): boolean => {
  const changed = populateFigPage(graph, pageId);
  if (changed) graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph, pageId));
  return changed;
};

export const loadPage = async (graph: SceneGraph, pageId: string): Promise<void> => {
  if (populatePage(graph, pageId)) await measureDocumentText(graph, [pageId]);
};

export const readGraph = async (bytes: Uint8Array, path: string): Promise<SceneGraph> => {
  installSystemFonts();
  // Pages lay out as they load, so the measurer has to be in place first.
  await measureTextHeadlessly();
  const read = folderReader(path);
  const { graph } = await io.readDocument({
    name: path,
    data: bytes,
    readAsset: read,
    readImport: read,
  });
  graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph));
  return graph;
};

export const prepareGraph = async (graph: SceneGraph): Promise<void> => {
  if (populateAllFigPages(graph)) graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph));
  await measureDocumentText(graph);
};

export const writeGraph = async (graph: SceneGraph, documentName: string): Promise<Uint8Array> => {
  flushPendingLayout(graph);
  const cover = figThumbnailPageId(graph.getPages());
  if (cover) await loadPage(graph, cover);
  const result = await io.writeDocument('fig', graph, { renderThumbnail: true, documentName });
  if (!(result.data instanceof Uint8Array)) throw new Error('The .fig writer returned no bytes');
  return result.data;
};

/** Writes an empty design, as the editor opens one in its light theme. */
export const writeBlankGraph = async (): Promise<Uint8Array> => {
  const result = await io.writeDocument('fig', createDocumentGraph('design', 'light'));
  if (!(result.data instanceof Uint8Array)) throw new Error('The .fig writer returned no bytes');
  return result.data;
};

/** Runs an edit, syncs instances and sizes the text it touched in the fonts that text needs. */
export const editGraph = async <T>(graph: SceneGraph, edit: () => T | Promise<T>): Promise<T> => {
  startPendingComponentSync(graph);
  const { result, impact } = await collectSceneMutation(graph, async () => {
    const value = await edit();
    flushPendingComponentSync(graph);
    return value;
  });
  const textIds = [...impact.changedNodeIds].filter((id) => graph.getNode(id)?.type === 'TEXT');
  if (textIds.length === 0) return result;
  try {
    await prepareGraphFonts(graph, textIds);
    for (const id of textIds) sizeAutoResizingText(graph, id);
  } catch (error) {
    // The edit already stands, so a font that fails to load does not fail it.
    console.warn('[openpencil-orca] Could not load fonts after an edit:', error);
  }
  return result;
};

let queue: Promise<unknown> = Promise.resolve();
let rendered: SceneGraph | undefined;

const resetRenderer = (renderer: Renderer): void => {
  // The process has one renderer, which keeps paths by layer id, and documents share ids.
  renderer.nodePaths.clear();
  renderer.invalidateAllPictures();
};

/** Runs headless work one at a time, since every document shares the process's renderer. */
export const exclusively = <T>(
  graph: SceneGraph | undefined,
  work: () => Promise<T>,
): Promise<T> => {
  const next = queue.then(async () => {
    if (graph && rendered !== graph) {
      resetRenderer(await measureTextHeadlessly());
      rendered = graph;
    }
    return work();
  });
  queue = next.catch(() => undefined);
  return next;
};

export const forgetGraph = (graph: SceneGraph): void => {
  if (rendered === graph) rendered = undefined;
};

export type HeadlessFigma = {
  /** An API for one call, whose waits stop when `signal` aborts. */
  forCall: (pageId: string, signal: AbortSignal) => FigmaAPI;
  /** Keeps the selection a call left. */
  keep: (figma: FigmaAPI) => void;
  dispose: () => void;
};

export const createHeadlessFigma = async (graph: SceneGraph): Promise<HeadlessFigma> => {
  const renderer = await measureTextHeadlessly();
  resetRenderer(renderer);
  rendered = graph;
  const codec = createCanvasKitRasterCodec(await getCanvasKit());
  const pages = {
    loadPage: (id: string) => loadPage(graph, id),
    pageOfNode: (id: string) => pendingFigPageOfNode(graph, id),
  };

  // This API tells the renderer about edits for as long as the document stays loaded.
  const host = new FigmaAPI(graph, pages);
  host.setRenderer(renderer);
  let selection: string[] = [];

  const viewport: FigmaViewportHost = {
    get: () => ({
      center: host.viewport.center,
      zoom: host.viewport.zoom,
      bounds: host.viewport.bounds,
    }),
    set: (_pageId, center, zoom) => {
      host.viewport.center = center;
      host.viewport.zoom = zoom;
    },
    fit: (_pageId, { x, y, width, height }) => {
      host.viewport.center = { x: x + width / 2, y: y + height / 2 };
    },
  };

  return {
    forCall: (pageId, signal) => {
      const figma = new FigmaAPI(graph, { ...pages, signal, viewport, renderer: () => renderer });
      figma.currentPage = figma.wrapNode(pageId);
      figma.currentPage.selection = selection.flatMap((id) => figma.getNodeById(id) ?? []);
      figma.exportImage = (nodeIds, options) =>
        headlessRenderNodes(graph, options.pageId ?? figma.currentPageId, nodeIds, options);
      figma.rasterCodec = codec;
      return figma;
    },
    keep: (figma) => {
      selection = figma.currentPage.selection.map((node) => node.id);
    },
    dispose: () => {
      host.setRenderer(null);
      selection = [];
      forgetGraph(graph);
    },
  };
};
