import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';

import {
  type Chunk,
  type DocumentSummary,
  type EditorState,
  type JsxInput,
  type JsxMoreInput,
  type PollInput,
  type ReplyInput,
  UPLOAD_CHUNK,
  isObject,
} from '../shared/mcp-protocol.ts';
import { invalidParams } from './errors.ts';

const gunzipAsync = promisify(gunzip);
const MAX_DECODED_BYTES = 128 * 1024 * 1024;
const MAX_ID = 256;

const record = (value: unknown, what: string): Record<string, unknown> => {
  if (!isObject(value)) throw invalidParams(`${what} must be an object`);
  return value;
};

const text = (value: unknown, what: string, max = 4096): string => {
  if (typeof value !== 'string' || value.length > max) throw invalidParams(`Bad ${what}`);
  return value;
};

export const parseId = (value: unknown, what: string): string => {
  const id = text(value, what, MAX_ID);
  if (id.length === 0) throw invalidParams(`Bad ${what}`);
  return id;
};

const flag = (value: unknown, what: string): boolean => {
  if (typeof value !== 'boolean') throw invalidParams(`Bad ${what}`);
  return value;
};

const integer = (value: unknown, what: string, min: number, max: number): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw invalidParams(`Bad ${what}`);
  }
  return value;
};

const parseSummary = (value: unknown): DocumentSummary => {
  const summary = record(value, 'document');
  if (!Array.isArray(summary.pages) || summary.pages.length > 10_000) {
    throw invalidParams('Bad pages');
  }
  return {
    name: text(summary.name, 'document name'),
    kind: text(summary.kind, 'document kind', 64),
    current_page_id: text(summary.current_page_id, 'current page'),
    current_page_name: text(summary.current_page_name, 'current page name'),
    pages: summary.pages.map((page: unknown) => {
      const entry = record(page, 'page');
      return { id: text(entry.id, 'page id'), name: text(entry.name, 'page name') };
    }),
  };
};

export const parseEditorState = (value: unknown): EditorState => {
  const state = record(value, 'state');
  const hash = text(state.hash, 'hash', 64).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash)) throw invalidParams('Bad hash');
  return {
    hash,
    size: integer(state.size, 'size', 0, Number.MAX_SAFE_INTEGER),
    pending: flag(state.pending, 'pending'),
    readOnly: flag(state.readOnly, 'readOnly'),
    document: parseSummary(state.document),
  };
};

export const parsePollInput = (value: unknown): PollInput => {
  const input = record(value, 'input');
  const parsed: PollInput = {
    tabKey: parseId(input.tabKey, 'tabKey'),
    state: parseEditorState(input.state),
  };
  if (input.session !== undefined) parsed.session = parseId(input.session, 'session');
  return parsed;
};

const parseChunk = (input: Record<string, unknown>): Chunk => {
  const count = integer(input.count, 'count', 1, 4096);
  const index = integer(input.index, 'index', 0, count - 1);
  const data = text(input.data, 'data', UPLOAD_CHUNK);
  if (!/^[A-Za-z0-9+/=]*$/.test(data)) throw invalidParams('Bad data');
  return { index, count, data };
};

export const parseReplyInput = (value: unknown): ReplyInput => {
  const input = record(value, 'input');
  const reply: ReplyInput = { id: parseId(input.id, 'id'), ...parseChunk(input) };
  if (input.state !== undefined && input.state !== null)
    reply.state = parseEditorState(input.state);
  return reply;
};

export const parseJsxInput = (value: unknown): JsxInput => {
  const input = record(value, 'input');
  return { id: parseId(input.id, 'id'), ...parseChunk(input) };
};

export const parseJsxMoreInput = (value: unknown): JsxMoreInput => {
  const input = record(value, 'input');
  return { id: parseId(input.id, 'id'), index: integer(input.index, 'index', 0, 4095) };
};

/** `decodePayload` with a cap on what a compressed payload may expand to. */
export const decodeUpload = async (payload: string): Promise<unknown> => {
  try {
    const kind = payload[0];
    if (kind !== 'b' && kind !== 'z') throw new Error('Unknown payload encoding');
    const body = Buffer.from(payload.slice(1), 'base64');
    const bytes =
      kind === 'z' ? await gunzipAsync(body, { maxOutputLength: MAX_DECODED_BYTES }) : body;
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    throw invalidParams('Could not decode the payload');
  }
};
