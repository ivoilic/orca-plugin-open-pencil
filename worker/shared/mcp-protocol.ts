/**
 * Messages between the worker's MCP router and an editor frame. The editor build copies this
 * folder into `src/orca/shared/`, so it must run in both Node and the browser.
 */

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

/** What an editor shows, as `list_documents` reports it. */
export type DocumentSummary = {
  name: string;
  kind: string;
  current_page_id: string;
  current_page_name: string;
  pages: { id: string; name: string }[];
};

export type EditorState = {
  /** SHA-256, in hex, of the bytes Orca holds for the tab. */
  hash: string;
  size: number;
  /** Edits made in the editor that have not reached Orca yet. */
  pending: boolean;
  readOnly: boolean;
  document: DocumentSummary;
};

/** One piece of an encoded payload. */
export type Chunk = { index: number; count: number; data: string };

export type EditorMessage =
  | ({ type: 'call'; id: string } & Chunk)
  | { type: 'cancel'; id: string }
  /** The file the worker matched this tab to. */
  | { type: 'identity'; path: string; name: string }
  /** Whether Orca's tab holds edits that are not on disk. */
  | { type: 'unsaved'; unsaved: boolean };

/** `mcp.poll`: waits for messages. The first poll of a frame registers it. */
export type PollInput = {
  tabKey: string;
  /** Names one load of the frame, since a reloaded frame may keep its panel id. */
  session?: string;
  state: EditorState;
};
export type PollOutput = { messages: EditorMessage[] };

/** `mcp.state`: reports a change while a poll is waiting. */
export type StateInput = PollInput;

/** `mcp.reply`: one chunk of an encoded `CallResult`. */
export type ReplyInput = { id: string; state?: EditorState } & Chunk;

/** `mcp.jsx`: one chunk of an encoded `string[]` of Design JSX sources. */
export type JsxInput = { id: string } & Chunk;
/** The last chunk answers with the first chunk of encoded `JsxResult[]`. */
export type JsxOutput = { result: Chunk | null };
/** `mcp.jsxMore`: later chunks of that answer. */
export type JsxMoreInput = { id: string; index: number };

export type EditorCommand =
  'tool' | 'undo' | 'redo' | 'activate_document' | 'agent_session_opened' | 'agent_session_closed';

/** The decoded payload of a `call`. */
export type Call = {
  command: EditorCommand;
  args: JsonObject;
  pageId?: string;
  /** Design JSX the worker already evaluated for this call. */
  jsx?: JsxResult[];
};

export type CallResult =
  { ok: true; result: Json; pageId?: string; pageName?: string } | { ok: false; error: string };

export type JsxResult =
  { source: string; tree: Json; warnings: string[] } | { source: string; error: string };

export const MCP_REQUESTS = {
  poll: 'mcp.poll',
  state: 'mcp.state',
  reply: 'mcp.reply',
  jsx: 'mcp.jsx',
  jsxMore: 'mcp.jsxMore',
} as const;

/** Characters per chunk from the frame to the worker, whose requests stop at 64 KiB. */
export const UPLOAD_CHUNK = 48 * 1024;
/** Characters per chunk from the worker to the frame, whose answers stop at 1 MiB. */
export const DOWNLOAD_CHUNK = 512 * 1024;
/** How long the worker holds a poll before answering with nothing. */
export const POLL_HOLD_MS = 25_000;

const COMPRESS_FROM = 8 * 1024;

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

const pipe = async (
  bytes: Uint8Array<ArrayBuffer>,
  transform: CompressionStream | DecompressionStream,
): Promise<Uint8Array> => {
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

/** Encodes a value as text that is safe to split and cheap to carry as a JSON string. */
export const encodePayload = async (value: unknown): Promise<string> => {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  if (bytes.length < COMPRESS_FROM) return `b${toBase64(bytes)}`;
  return `z${toBase64(await pipe(bytes, new CompressionStream('gzip')))}`;
};

export const decodePayload = async (text: string): Promise<unknown> => {
  const body = fromBase64(text.slice(1));
  const kind = text[0];
  if (kind !== 'b' && kind !== 'z') throw new Error('Unknown payload encoding');
  const bytes = kind === 'z' ? await pipe(body, new DecompressionStream('gzip')) : body;
  return JSON.parse(new TextDecoder().decode(bytes));
};

export const splitPayload = (text: string, size: number): Chunk[] => {
  const count = Math.max(1, Math.ceil(text.length / size));
  return Array.from({ length: count }, (_, index) => ({
    index,
    count,
    data: text.slice(index * size, (index + 1) * size),
  }));
};

/** Collects chunks by id and returns the whole text once every chunk is in. */
export const createAssembler = (): {
  add: (id: string, chunk: Chunk) => string | undefined;
  drop: (id: string) => void;
} => {
  const parts = new Map<string, { count: number; data: Map<number, string> }>();
  return {
    add: (id, { index, count, data }) => {
      if (!Number.isInteger(count) || count < 1 || count > 4096) throw new Error('Bad chunk');
      if (!Number.isInteger(index) || index < 0 || index >= count) throw new Error('Bad chunk');
      const entry = parts.get(id) ?? { count, data: new Map<number, string>() };
      if (entry.count !== count) throw new Error('Bad chunk');
      entry.data.set(index, data);
      if (entry.data.size < count) {
        parts.set(id, entry);
        return undefined;
      }
      parts.delete(id);
      return Array.from({ length: count }, (_, i) => entry.data.get(i) ?? '').join('');
    },
    drop: (id) => {
      parts.delete(id);
    },
  };
};

export const sha256Hex = async (bytes: Uint8Array): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Drops what JSON cannot carry, such as `undefined` fields. */
export const toJson = (value: unknown): Json =>
  value === undefined ? null : (JSON.parse(JSON.stringify(value)) as Json);
