import type { OrcaDisposable, OrcaDocumentHost } from './document-sync.ts';

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export type ColorScheme = 'light' | 'dark';

export type SaveAsOptions = {
  suggestedName?: string;
  mimeType?: string;
  data: string | ArrayBuffer | ArrayBufferView;
};

export type PluginRequestOptions = { signal?: AbortSignal; timeoutMs?: number };

export type PluginBridge = {
  request<T>(name: string, input?: JsonValue, options?: PluginRequestOptions): Promise<T>;
  on?(event: string, handler: (payload: JsonValue) => void): OrcaDisposable;
};

export type OrcaHost = OrcaDocumentHost & {
  on(event: 'editor.flush', handler: (payload: undefined) => unknown): OrcaDisposable;
  on(event: 'theme', handler: (payload: { colorScheme: ColorScheme }) => unknown): OrcaDisposable;
  readonly locale: string;
  readonly plugin: PluginBridge;
  readonly shell?: {
    openExternal(url: string): Promise<{ opened: boolean }>;
  };
  readonly files?: {
    saveAs(options: SaveAsOptions): Promise<{ status: 'saved' | 'cancelled' }>;
  };
  readonly document?: NonNullable<OrcaDocumentHost['document']> & {
    get(): Promise<unknown>;
    getViewState?: () => JsonValue;
    setViewState?: (state: JsonValue) => void;
  };
};

export const getHost = (): OrcaHost | undefined =>
  (globalThis as typeof globalThis & { orca?: OrcaHost }).orca;

export const hostColorScheme = (): ColorScheme =>
  document.documentElement.classList.contains('dark') ? 'dark' : 'light';
