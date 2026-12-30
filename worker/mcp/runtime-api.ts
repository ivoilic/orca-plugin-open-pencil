import type { DocumentSummary, JsxResult } from '../shared/mcp-protocol.ts';

/** A command OpenPencil's MCP server sends its app. */
export type RpcRequest = { command: string; args: Record<string, unknown> };

export type RpcTarget = {
  documentId: string;
  documentName: string;
  path?: string;
  pageId: string;
  pageName: string;
};

export type RpcResponse =
  { ok: true; result: unknown; target?: RpcTarget } | { ok: false; error: string };

export type RpcContext = {
  signal: AbortSignal;
  /** Tells the server the call waits for its turn, or has started. */
  turn: (state: 'queued' | 'started') => void;
};

export type PathRequest = {
  tool: string;
  access: 'read' | 'write';
  path: string;
  mimeType?: string;
};

export type ServerOptions = {
  /** Names the discovery file the stdio bridge looks for. */
  port: number;
  roots: string[];
  disabledTools: string[];
  /** Throws to refuse a file a tool names. */
  consent: (request: PathRequest) => Promise<void>;
  handle: (request: RpcRequest, context: RpcContext) => Promise<RpcResponse>;
};

export type McpServer = { close: () => Promise<void> };

export type HeadlessDocument = {
  summary: () => DocumentSummary;
  /** Runs an MCP tool on a page and returns its result. */
  run: (
    name: string,
    args: Record<string, unknown>,
    pageId: string | undefined,
    signal: AbortSignal,
  ) => Promise<{ result: unknown; pageId: string; pageName: string; changed: boolean }>;
  serialize: () => Promise<Uint8Array>;
  dispose: () => void;
};

/** What `worker/mcp-runtime.mjs` exports. */
export type McpRuntime = {
  startServer: (options: ServerOptions) => Promise<McpServer>;
  /** Writes an empty design as `.fig` bytes. */
  createBlankDocument: () => Promise<Uint8Array>;
  loadDocument: (bytes: Uint8Array, path: string) => Promise<HeadlessDocument>;
  evaluateJsx: (source: string) => JsxResult;
  /** Whether an MCP tool changes the document. */
  changesDocument: (tool: string) => boolean;
};
