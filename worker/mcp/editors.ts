import { randomUUID } from 'node:crypto';

import {
  type Call,
  type CallResult,
  type Chunk,
  DOWNLOAD_CHUNK,
  type EditorMessage,
  type EditorState,
  type JsxOutput,
  type JsxResult,
  POLL_HOLD_MS,
  type PollOutput,
  createAssembler,
  encodePayload,
  isObject,
  splitPayload,
  toJson,
} from '../shared/mcp-protocol.ts';
import { POLL_GRACE_MS } from './constants.ts';
import { errorMessage, invalidParams, unavailable } from './errors.ts';
import {
  decodeUpload,
  parseJsxInput,
  parseJsxMoreInput,
  parsePollInput,
  parseReplyInput,
} from './payload.ts';

export type PanelContext = {
  panel: { id: string; surface: 'panel' | 'editor'; contributionId: string };
  signal: AbortSignal;
};

export type Editor = {
  readonly panelId: string;
  readonly tabKey: string;
  readonly state: EditorState;
  readonly attachedAt: number;
  readonly alive: boolean;
};

export type EditorListener = {
  attached?: (editor: Editor) => void;
  changed?: (editor: Editor) => void;
  detached?: (editor: Editor) => void;
};

export type EditorRelayOptions = {
  evaluateJsx: () => ((source: string) => JsxResult) | undefined;
  holdMs?: number;
  graceMs?: number;
  log?: (message: string) => void;
};

type PendingCall = {
  frame: Frame;
  sent: boolean;
  settle: (outcome: { result: CallResult } | { error: Error }) => void;
};

type Frame = {
  panelId: string;
  tabKey: string;
  session: string | undefined;
  state: EditorState;
  attachedAt: number;
  alive: boolean;
  queue: EditorMessage[];
  waiter?: (messages: EditorMessage[]) => void;
  grace?: ReturnType<typeof setTimeout>;
  replies: ReturnType<typeof createAssembler>;
  jsxUploads: ReturnType<typeof createAssembler>;
  jsxUploading: Set<string>;
  jsxResults: Map<string, Chunk[]>;
};

const MAX_JSX_REQUESTS = 8;
const MAX_RETIRED = 64;
const MAX_JSX_SOURCES = 1_000;
const MESSAGE_OVERHEAD = 256;

const messageSize = (message: EditorMessage): number =>
  MESSAGE_OVERHEAD + (message.type === 'call' ? message.data.length : 0);

const parseCallResult = (value: unknown): CallResult => {
  if (!isObject(value)) throw invalidParams('Bad call result');
  if (value.ok === false) {
    return {
      ok: false,
      error: typeof value.error === 'string' ? value.error : 'The editor failed',
    };
  }
  if (value.ok !== true) throw invalidParams('Bad call result');
  const result: CallResult = { ok: true, result: toJson(value.result) };
  if (typeof value.pageId === 'string') result.pageId = value.pageId;
  if (typeof value.pageName === 'string') result.pageName = value.pageName;
  return result;
};

export const safeEvaluateJsx = (
  evaluate: (source: string) => JsxResult,
  source: string,
): JsxResult => {
  try {
    return evaluate(source);
  } catch (error) {
    return { source, error: errorMessage(error) };
  }
};

export const createEditorRelay = (options: EditorRelayOptions) => {
  const holdMs = options.holdMs ?? POLL_HOLD_MS;
  const graceMs = options.graceMs ?? POLL_GRACE_MS;
  const frames = new Map<string, Frame>();
  const retired = new Set<string>();
  const calls = new Map<string, PendingCall>();
  const listeners = new Set<EditorListener>();
  let closed = false;

  const emit = (event: keyof EditorListener, frame: Frame): void => {
    for (const listener of listeners) {
      try {
        listener[event]?.(frame);
      } catch (error) {
        options.log?.(`MCP editor listener failed: ${errorMessage(error)}`);
      }
    }
  };

  const checkPanel = (context: PanelContext): string => {
    if (context.panel.surface !== 'editor') throw invalidParams('Only editors may use MCP relay');
    return context.panel.id;
  };

  const detach = (frame: Frame): void => {
    if (!frame.alive) return;
    frame.alive = false;
    clearTimeout(frame.grace);
    frame.queue = [];
    if (frames.get(frame.panelId) === frame) frames.delete(frame.panelId);
    frame.waiter?.([]);
    for (const call of [...calls.values()]) {
      if (call.frame === frame) {
        call.settle({ error: new Error('The editor tab was closed or hidden during the call') });
      }
    }
    emit('detached', frame);
  };

  const startGrace = (frame: Frame): void => {
    clearTimeout(frame.grace);
    if (!frame.alive || frame.waiter) return;
    frame.grace = setTimeout(() => detach(frame), graceMs);
    frame.grace.unref?.();
  };

  const update = (frame: Frame, state: EditorState): void => {
    frame.state = state;
    emit('changed', frame);
  };

  const attach = (
    panelId: string,
    tabKey: string,
    session: string | undefined,
    state: EditorState,
  ): Frame => {
    const existing = frames.get(panelId);
    if (existing?.tabKey === tabKey && existing.session === session) {
      update(existing, state);
      return existing;
    }
    if (existing) {
      if (existing.session !== undefined && existing.session !== session) {
        retired.add(existing.session);
        if (retired.size > MAX_RETIRED) {
          const oldest = retired.values().next().value;
          if (oldest !== undefined) retired.delete(oldest);
        }
      }
      detach(existing);
    }
    for (const other of [...frames.values()]) if (other.tabKey === tabKey) detach(other);
    const frame: Frame = {
      panelId,
      tabKey,
      session,
      state,
      attachedAt: Date.now(),
      alive: true,
      queue: [],
      replies: createAssembler(),
      jsxUploads: createAssembler(),
      jsxUploading: new Set(),
      jsxResults: new Map(),
    };
    frames.set(panelId, frame);
    emit('attached', frame);
    return frame;
  };

  const take = (frame: Frame): EditorMessage[] => {
    const batch: EditorMessage[] = [];
    let size = 0;
    while (frame.queue.length > 0) {
      const next = frame.queue[0];
      if (!next) break;
      const cost = messageSize(next);
      if (batch.length > 0 && size + cost > DOWNLOAD_CHUNK + 64 * 1024) break;
      frame.queue.shift();
      size += cost;
      batch.push(next);
      if (next.type === 'call') {
        const call = calls.get(next.id);
        if (call) call.sent = true;
      }
    }
    return batch;
  };

  const send = (frame: Frame, ...messages: EditorMessage[]): void => {
    if (!frame.alive) return;
    frame.queue.push(...messages);
    if (frame.waiter) frame.waiter(take(frame));
  };

  const poll = async (input: unknown, context: PanelContext): Promise<PollOutput> => {
    const panelId = checkPanel(context);
    const { tabKey, session, state } = parsePollInput(input);
    if (closed || context.signal.aborted) return { messages: [] };
    if (session !== undefined && retired.has(session)) return { messages: [] };
    const frame = attach(panelId, tabKey, session, state);
    clearTimeout(frame.grace);
    frame.waiter?.([]);
    clearTimeout(frame.grace);
    if (frame.queue.length > 0) {
      const messages = take(frame);
      startGrace(frame);
      return { messages };
    }
    const messages = await new Promise<EditorMessage[]>((resolve) => {
      const finish = (answer: EditorMessage[]): void => {
        clearTimeout(timer);
        context.signal.removeEventListener('abort', onAbort);
        if (frame.waiter === finish) frame.waiter = undefined;
        startGrace(frame);
        resolve(answer);
      };
      const onAbort = (): void => {
        detach(frame);
        finish([]);
      };
      const timer = setTimeout(() => finish([]), holdMs);
      frame.waiter = finish;
      context.signal.addEventListener('abort', onAbort, { once: true });
    });
    return { messages };
  };

  const state = (input: unknown, context: PanelContext): null => {
    const panelId = checkPanel(context);
    const parsed = parsePollInput(input);
    const frame = frames.get(panelId);
    if (frame?.tabKey === parsed.tabKey && frame.session === parsed.session) {
      update(frame, parsed.state);
      startGrace(frame);
    }
    return null;
  };

  const reply = async (input: unknown, context: PanelContext): Promise<null> => {
    const panelId = checkPanel(context);
    const parsed = parseReplyInput(input);
    const frame = frames.get(panelId);
    if (!frame) return null;
    if (parsed.state) update(frame, parsed.state);
    startGrace(frame);
    const call = calls.get(parsed.id);
    if (!call || call.frame !== frame) return null;
    let payload: string | undefined;
    try {
      payload = frame.replies.add(parsed.id, parsed);
    } catch (error) {
      frame.replies.drop(parsed.id);
      call.settle({ error: new Error('The editor sent a broken reply') });
      throw invalidParams(errorMessage(error));
    }
    if (payload === undefined) return null;
    try {
      call.settle({ result: parseCallResult(await decodeUpload(payload)) });
    } catch (error) {
      call.settle({ error: new Error('The editor sent a broken reply') });
      throw error;
    }
    return null;
  };

  const jsx = async (input: unknown, context: PanelContext): Promise<JsxOutput> => {
    const panelId = checkPanel(context);
    const parsed = parseJsxInput(input);
    const frame = frames.get(panelId);
    if (!frame) throw unavailable('This editor is not registered');
    startGrace(frame);
    const evaluate = options.evaluateJsx();
    if (!evaluate) throw unavailable('The OpenPencil MCP server is not running');
    if (!frame.jsxUploading.has(parsed.id) && frame.jsxUploading.size >= MAX_JSX_REQUESTS) {
      const oldest = frame.jsxUploading.values().next().value;
      if (oldest !== undefined) {
        frame.jsxUploads.drop(oldest);
        frame.jsxUploading.delete(oldest);
      }
    }
    frame.jsxUploading.add(parsed.id);
    let payload: string | undefined;
    try {
      payload = frame.jsxUploads.add(parsed.id, parsed);
    } catch (error) {
      frame.jsxUploads.drop(parsed.id);
      frame.jsxUploading.delete(parsed.id);
      throw invalidParams(errorMessage(error));
    }
    if (payload === undefined) return { result: null };
    frame.jsxUploading.delete(parsed.id);
    const sources = await decodeUpload(payload);
    if (
      !Array.isArray(sources) ||
      sources.length > MAX_JSX_SOURCES ||
      !sources.every((source): source is string => typeof source === 'string')
    ) {
      throw invalidParams('JSX sources must be a list of strings');
    }
    const results = sources.map((source) => safeEvaluateJsx(evaluate, source));
    const chunks = splitPayload(await encodePayload(results), DOWNLOAD_CHUNK);
    if (chunks.length > 1) {
      frame.jsxResults.set(parsed.id, chunks);
      while (frame.jsxResults.size > MAX_JSX_REQUESTS) {
        const oldest = frame.jsxResults.keys().next().value;
        if (oldest === undefined) break;
        frame.jsxResults.delete(oldest);
      }
    }
    return { result: chunks[0] ?? null };
  };

  const jsxMore = (input: unknown, context: PanelContext): JsxOutput => {
    const panelId = checkPanel(context);
    const { id, index } = parseJsxMoreInput(input);
    const frame = frames.get(panelId);
    const chunks = frame?.jsxResults.get(id);
    const chunk = chunks?.[index];
    if (!frame || !chunks || !chunk) throw invalidParams(`No JSX result chunk ${index} for ${id}`);
    startGrace(frame);
    if (index === chunks.length - 1) frame.jsxResults.delete(id);
    return { result: chunk };
  };

  const frameOf = (editor: Editor): Frame => {
    const frame = frames.get(editor.panelId);
    if (!frame || frame !== editor) throw new Error('The editor tab is no longer open');
    return frame;
  };

  const call = async (editor: Editor, body: Call, signal: AbortSignal): Promise<CallResult> => {
    signal.throwIfAborted();
    const frame = frameOf(editor);
    const chunks = splitPayload(await encodePayload(body), DOWNLOAD_CHUNK);
    signal.throwIfAborted();
    frameOf(editor);
    const id = randomUUID();
    return new Promise<CallResult>((resolve, reject) => {
      const dropQueued = (): void => {
        frame.queue = frame.queue.filter((message) => message.type !== 'call' || message.id !== id);
      };
      const pending: PendingCall = {
        frame,
        sent: false,
        settle: (outcome) => {
          if (!calls.delete(id)) return;
          signal.removeEventListener('abort', onAbort);
          frame.replies.drop(id);
          dropQueued();
          if ('error' in outcome) reject(outcome.error);
          else resolve(outcome.result);
        },
      };
      const onAbort = (): void => {
        const { sent } = pending;
        const reason: unknown = signal.reason;
        pending.settle({
          error: reason instanceof Error ? reason : new Error('The call was cancelled'),
        });
        if (sent) send(frame, { type: 'cancel', id });
      };
      calls.set(id, pending);
      signal.addEventListener('abort', onAbort, { once: true });
      send(frame, ...chunks.map((chunk): EditorMessage => ({ type: 'call', id, ...chunk })));
    });
  };

  const identify = (editor: Editor, path: string, name: string): void => {
    const frame = frames.get(editor.panelId);
    if (frame === editor) send(frame, { type: 'identity', path, name });
  };

  const unsaved = (editor: Editor, dirty: boolean): void => {
    const frame = frames.get(editor.panelId);
    if (frame === editor) send(frame, { type: 'unsaved', unsaved: dirty });
  };

  return {
    poll,
    state,
    reply,
    jsx,
    jsxMore,
    call,
    identify,
    unsaved,
    list: (): Editor[] => [...frames.values()],
    listen: (listener: EditorListener): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: (): void => {
      closed = true;
      for (const frame of [...frames.values()]) detach(frame);
      listeners.clear();
    },
  };
};

export type EditorRelay = ReturnType<typeof createEditorRelay>;
