import type { JsonValue } from './host.ts';

/**
 * The MCP protocol as the relay uses it. `shared/mcp-protocol.ts` only sits beside this file in
 * the editor build, so the relay takes that module as a dependency and its tests pass the
 * worker's copy.
 */

export type Json = JsonValue;
export type JsonObject = { [key: string]: Json };

export type DocumentSummary = {
  name: string;
  kind: string;
  current_page_id: string;
  current_page_name: string;
  pages: { id: string; name: string }[];
};

export type EditorState = {
  hash: string;
  size: number;
  pending: boolean;
  readOnly: boolean;
  document: DocumentSummary;
};

export type Chunk = { index: number; count: number; data: string };

export type EditorCommand =
  'tool' | 'undo' | 'redo' | 'activate_document' | 'agent_session_opened' | 'agent_session_closed';

export type JsxResult =
  { source: string; tree: Json; warnings: string[] } | { source: string; error: string };

export type Call = {
  command: EditorCommand;
  args: JsonObject;
  pageId?: string;
  jsx?: JsxResult[];
};

export type CallResult =
  { ok: true; result: Json; pageId?: string; pageName?: string } | { ok: false; error: string };

export type McpProtocol = {
  MCP_REQUESTS: { poll: string; state: string; reply: string; jsx: string; jsxMore: string };
  UPLOAD_CHUNK: number;
  POLL_HOLD_MS: number;
  encodePayload: (value: unknown) => Promise<string>;
  decodePayload: (text: string) => Promise<unknown>;
  splitPayload: (text: string, size: number) => Chunk[];
  createAssembler: () => {
    add: (id: string, chunk: Chunk) => string | undefined;
    drop: (id: string) => void;
  };
  sha256Hex: (bytes: Uint8Array) => Promise<string>;
};

const COMMANDS: ReadonlySet<string> = new Set<EditorCommand>([
  'tool',
  'undo',
  'redo',
  'activate_document',
  'agent_session_opened',
  'agent_session_closed',
]);

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isCommand = (value: unknown): value is EditorCommand =>
  typeof value === 'string' && COMMANDS.has(value);

export const isChunk = (value: unknown): value is Chunk =>
  isRecord(value) &&
  typeof value.index === 'number' &&
  typeof value.count === 'number' &&
  typeof value.data === 'string';

export const parseJsxResults = (value: unknown): JsxResult[] => {
  if (!Array.isArray(value)) throw new Error('Bad Design JSX results');
  return value.map((entry: unknown): JsxResult => {
    if (!isRecord(entry) || typeof entry.source !== 'string') {
      throw new Error('Bad Design JSX result');
    }
    const { source } = entry;
    if (typeof entry.error === 'string') return { source, error: entry.error };
    if (!('tree' in entry)) throw new Error('Bad Design JSX result');
    const warnings = Array.isArray(entry.warnings)
      ? entry.warnings.filter((warning: unknown): warning is string => typeof warning === 'string')
      : [];
    return { source, tree: entry.tree as Json, warnings };
  });
};

export const parseCall = (value: unknown): Call => {
  if (!isRecord(value)) throw new Error('Bad call');
  const { command, args, pageId, jsx } = value;
  if (!isCommand(command)) throw new Error(`Unknown command: ${String(command)}`);
  return {
    command,
    args: isRecord(args) ? (args as JsonObject) : {},
    ...(typeof pageId === 'string' && pageId ? { pageId } : {}),
    ...(jsx === undefined ? {} : { jsx: parseJsxResults(jsx) }),
  };
};

export type HeldBytes = { hash: string; size: number };

/** Hashes the latest bytes Orca holds. */
export const createHeldBytes = (
  sha256Hex: (bytes: Uint8Array) => Promise<string>,
): { set: (bytes: Uint8Array) => void; get: () => Promise<HeldBytes> } => {
  let latest: Promise<HeldBytes> | undefined;
  return {
    set: (bytes) => {
      const size = bytes.byteLength;
      latest = sha256Hex(bytes).then((hash) => ({ hash, size }));
      latest.catch(() => undefined);
    },
    get: async () => {
      for (;;) {
        const current = latest;
        if (!current) throw new Error('The document has not loaded');
        const held = await current;
        if (current === latest) return held;
      }
    },
  };
};
