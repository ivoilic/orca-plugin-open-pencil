import type { EditorStore } from '@/app/editor/session';
import { screenCenterInWorld } from '@open-pencil/core/geometry';
import { nextShownFrame } from '@open-pencil/vue/shared/frame';
import { watch } from 'vue';

import type { OrcaHost } from './host.ts';
import {
  type ViewState,
  findPage,
  parseTabKey,
  parseViewState,
  sameViewState,
  withTabKey,
} from './view-state.ts';

type DocumentApi = NonNullable<OrcaHost['document']>;

export type ViewportSync = {
  readonly initial: ViewState | undefined;
  /** Names this tab to the worker, the same after every reload. */
  readonly tabKey: string;
  /** Places the view once the canvas is ready, then keeps it in Orca. */
  start: (fit: boolean) => Promise<void>;
  /** Holds off saving while a document is replaced. */
  pause: () => void;
  resume: () => void;
  dispose: () => void;
};

export const createViewportSync = (store: EditorStore, documentApi: DocumentApi): ViewportSync => {
  const stored = documentApi.getViewState?.();
  const initial = parseViewState(stored);
  const storedKey = parseTabKey(stored);
  const tabKey = storedKey ?? crypto.randomUUID();
  const abort = new AbortController();
  let last = initial;
  let active = false;
  let paused = false;
  let replaced = false;
  let stop: (() => void) | undefined;

  const capture = (): ViewState | undefined => {
    const { width, height } = store.getViewportSize();
    const { zoom, currentPageId } = store.state;
    if (width <= 0 || height <= 0 || !(zoom > 0) || !Number.isFinite(zoom)) return undefined;
    const center = screenCenterInWorld(store.state, width, height);
    if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) return undefined;
    const pages = store.graph.getPages();
    const pageIndex = pages.findIndex((page) => page.id === currentPageId);
    const page = pages[pageIndex];
    if (!page) return undefined;
    return {
      pageId: currentPageId,
      pageIndex,
      pageName: page.name,
      zoom,
      center: { x: center.x, y: center.y },
    };
  };

  const keep = (view: ViewState | undefined): void => {
    try {
      documentApi.setViewState?.(withTabKey(view, tabKey));
    } catch (error) {
      console.warn('[orca] Could not keep the view', error);
    }
  };
  if (!storedKey) keep(initial);

  const save = (): void => {
    if (!active || paused || abort.signal.aborted) return;
    const view = capture();
    if (!view || sameViewState(last, view)) return;
    last = view;
    keep(view);
  };

  const start = async (fit: boolean): Promise<void> => {
    await store.canvasReady;
    if (abort.signal.aborted) return;
    await nextShownFrame({ signal: abort.signal });
    const pageId = initial && findPage(store.graph.getPages(), initial);
    if (initial && pageId && !replaced) {
      if (store.state.currentPageId !== pageId) await store.switchPage(pageId);
      if (store.state.currentPageId === pageId && !replaced) {
        store.centerOn(initial.center.x, initial.center.y, initial.zoom);
      }
    } else if (fit && !replaced) {
      store.zoomToFit();
    }
    if (abort.signal.aborted) return;
    active = true;
    stop = watch(
      () => [store.state.currentPageId, store.state.zoom, store.state.panX, store.state.panY],
      save,
    );
    save();
  };

  return {
    initial,
    tabKey,
    start,
    pause: () => {
      paused = true;
      replaced = true;
    },
    resume: () => {
      paused = false;
      save();
    },
    dispose: () => {
      abort.abort();
      stop?.();
    },
  };
};
