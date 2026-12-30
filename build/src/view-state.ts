import type { JsonValue } from './host.ts';

export type ViewState = {
  pageId: string;
  /** A `.fig` read gives pages new IDs, so the page is also found by its place and name. */
  pageIndex: number;
  pageName: string;
  zoom: number;
  /** The world point at the centre of the canvas. */
  center: { x: number; y: number };
};

export type PageRef = { id: string; name: string };

const isObject = (value: JsonValue | undefined): value is { [key: string]: JsonValue } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: JsonValue | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export const parseViewState = (value: JsonValue | undefined): ViewState | undefined => {
  if (!isObject(value)) return undefined;
  const { pageId, pageIndex, pageName, zoom, center } = value;
  if (typeof pageId !== 'string' || !isFiniteNumber(zoom) || zoom <= 0) return undefined;
  if (!isObject(center) || !isFiniteNumber(center.x) || !isFiniteNumber(center.y)) {
    return undefined;
  }
  return {
    pageId,
    pageIndex: isFiniteNumber(pageIndex) && Number.isInteger(pageIndex) ? pageIndex : -1,
    pageName: typeof pageName === 'string' ? pageName : '',
    zoom,
    center: { x: center.x, y: center.y },
  };
};

/** The key that names this Orca tab across reloads, kept beside the view. */
export const parseTabKey = (value: JsonValue | undefined): string | undefined => {
  if (!isObject(value)) return undefined;
  const { tabKey } = value;
  return typeof tabKey === 'string' && tabKey.length > 0 ? tabKey : undefined;
};

export const withTabKey = (view: ViewState | undefined, tabKey: string): JsonValue => ({
  ...view,
  tabKey,
});

/** Finds the page `ref` described in a freshly read document. */
export const findPage = (
  pages: readonly PageRef[],
  ref: Pick<ViewState, 'pageId' | 'pageIndex' | 'pageName'>,
): string | undefined => {
  const byId = pages.find((page) => page.id === ref.pageId);
  if (byId) return byId.id;
  const atIndex = ref.pageIndex >= 0 ? pages[ref.pageIndex] : undefined;
  if (atIndex && atIndex.name === ref.pageName) return atIndex.id;
  const named = ref.pageName ? pages.filter((page) => page.name === ref.pageName) : [];
  if (named.length === 1) return named[0]?.id;
  return atIndex?.id;
};

export const sameViewState = (a: ViewState | undefined, b: ViewState): boolean =>
  a !== undefined &&
  a.pageId === b.pageId &&
  a.pageIndex === b.pageIndex &&
  a.pageName === b.pageName &&
  a.zoom === b.zoom &&
  a.center.x === b.center.x &&
  a.center.y === b.center.y;
