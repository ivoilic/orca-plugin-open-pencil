import type { JsonValue, PluginBridge, PluginRequestOptions } from './host.ts';
import {
  type Call,
  type CallResult,
  type Chunk,
  type EditorState,
  type JsxResult,
  type McpProtocol,
  isChunk,
  isRecord,
  parseCall,
  parseJsxResults,
} from './mcp-wire.ts';

export type CallContext = {
  signal: AbortSignal;
  /** Has the worker evaluate Design JSX sources for this call. */
  fetchJsx: (sources: string[]) => Promise<JsxResult[]>;
};

export type RelayTiming = {
  stateDebounceMs: number;
  stateSpacingMs: number;
  backoffMs: number;
  maxBackoffMs: number;
  rateLimitMs: number;
  rateLimitRetries: number;
  /** The least time between polls that came back empty at once. */
  idlePollMs: number;
};

export type RelayOptions = {
  plugin: PluginBridge;
  protocol: McpProtocol;
  tabKey: string;
  state: () => Promise<EditorState>;
  execute: (call: Call, context: CallContext) => Promise<CallResult>;
  identify: (identity: { path: string; name: string }) => void;
  /** The worker says whether the tab has edits that are not on disk. */
  onUnsaved?: (unsaved: boolean) => void;
  timing?: Partial<RelayTiming>;
};

export type Relay = {
  /** Reports the state soon if it changed. */
  stateChanged: () => void;
  /** Cancels the calls running or waiting, as when the document is replaced. */
  abortCalls: (reason: string) => void;
  dispose: () => void;
};

const DEFAULT_TIMING: RelayTiming = {
  stateDebounceMs: 400,
  stateSpacingMs: 1_000,
  backoffMs: 1_000,
  maxBackoffMs: 30_000,
  rateLimitMs: 1_000,
  rateLimitRetries: 8,
  idlePollMs: 250,
};

const POLL_MARGIN_MS = 10_000;
const JSX_TIMEOUT_MS = 60_000;
const MAX_EARLY_CANCELS = 64;
const MAX_CHUNKS = 4096;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

const retryAfterOf = (error: unknown): number | undefined =>
  typeof error === 'object' &&
  error !== null &&
  'retryAfterMs' in error &&
  typeof error.retryAfterMs === 'number' &&
  error.retryAfterMs >= 0
    ? error.retryAfterMs
    : undefined;

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });

const chunkOf = (value: unknown): Chunk | undefined =>
  isRecord(value) && isChunk(value.result) ? value.result : undefined;

export const startRelay = (options: RelayOptions): Relay => {
  const { plugin, protocol, tabKey, state, execute, identify, onUnsaved } = options;
  const timing = { ...DEFAULT_TIMING, ...options.timing };
  const requests = protocol.MCP_REQUESTS;
  const session = crypto.randomUUID();
  const life = new AbortController();
  const { signal } = life;
  const assembler = protocol.createAssembler();
  const assembling = new Set<string>();
  const calls = new Map<string, AbortController>();
  const earlyCancels = new Set<string>();
  const cancelled = new Set<string>();
  let queue: Promise<void> = Promise.resolve();

  let registered = false;
  let reported: string | undefined;
  let stateTimer: ReturnType<typeof setTimeout> | undefined;
  let sendingState = false;
  let stateAgain = false;
  let lastStateAt = 0;

  const request = async (
    name: string,
    input: JsonValue,
    requestOptions: PluginRequestOptions = {},
  ): Promise<unknown> => {
    const own = requestOptions.signal ?? signal;
    for (let attempt = 0; ; attempt += 1) {
      own.throwIfAborted();
      try {
        return await plugin.request<unknown>(name, input, { ...requestOptions, signal: own });
      } catch (error) {
        if (codeOf(error) !== 'rate_limited' || attempt >= timing.rateLimitRetries) throw error;
        await sleep(retryAfterOf(error) ?? timing.rateLimitMs * (attempt + 1), own);
      }
    }
  };

  const upload = async (value: unknown): Promise<Chunk[]> =>
    protocol.splitPayload(await protocol.encodePayload(value), protocol.UPLOAD_CHUNK);

  const scheduleState = (): void => {
    if (signal.aborted || !registered) return;
    if (sendingState) {
      stateAgain = true;
      return;
    }
    if (stateTimer !== undefined) return;
    const wait = Math.max(timing.stateDebounceMs, lastStateAt + timing.stateSpacingMs - Date.now());
    stateTimer = setTimeout(() => {
      stateTimer = undefined;
      void sendState();
    }, wait);
  };

  const sendState = async (): Promise<void> => {
    sendingState = true;
    try {
      const next = await state();
      const text = JSON.stringify(next);
      if (signal.aborted || text === reported) return;
      reported = text;
      lastStateAt = Date.now();
      await request(requests.state, { tabKey, session, state: next });
    } catch (error) {
      if (signal.aborted) return;
      reported = undefined;
      console.warn('[orca] Could not report the editor state', error);
    } finally {
      sendingState = false;
      if (stateAgain) {
        stateAgain = false;
        scheduleState();
      }
    }
  };

  const fetchJsx = async (
    id: string,
    sources: string[],
    callSignal: AbortSignal,
  ): Promise<JsxResult[]> => {
    const own = AbortSignal.any([signal, callSignal]);
    const chunks = await upload(sources);
    let first: Chunk | undefined;
    for (const chunk of chunks) {
      const output = await request(
        requests.jsx,
        { id, ...chunk },
        { signal: own, timeoutMs: JSX_TIMEOUT_MS },
      );
      if (chunk.index === chunk.count - 1) first = chunkOf(output);
    }
    if (!first) throw new Error('The worker sent no Design JSX results');
    const parts = protocol.createAssembler();
    let text = parts.add(id, first);
    for (let index = first.index + 1; text === undefined && index < first.count; index += 1) {
      const next = chunkOf(await request(requests.jsxMore, { id, index }, { signal: own }));
      if (!next || next.index !== index) throw new Error('The worker sent a bad Design JSX chunk');
      text = parts.add(id, next);
    }
    if (text === undefined) throw new Error('The worker sent incomplete Design JSX results');
    return parseJsxResults(await protocol.decodePayload(text));
  };

  const reply = async (id: string, result: CallResult): Promise<void> => {
    let chunks = await upload(result);
    if (chunks.length > MAX_CHUNKS) {
      chunks = await upload({
        ok: false,
        error: 'The result is too large to send from the editor',
      });
    }
    for (const chunk of chunks) {
      if (cancelled.has(id)) return;
      if (chunk.index < chunk.count - 1) {
        await request(requests.reply, { id, ...chunk });
        continue;
      }
      const latest = await state();
      reported = JSON.stringify(latest);
      await request(requests.reply, { id, ...chunk, state: latest });
    }
  };

  const run = async (id: string, text: string, controller: AbortController): Promise<void> => {
    if (signal.aborted) return;
    let result: CallResult;
    try {
      controller.signal.throwIfAborted();
      const call = parseCall(await protocol.decodePayload(text));
      controller.signal.throwIfAborted();
      result = await execute(call, {
        signal: controller.signal,
        fetchJsx: (sources) => fetchJsx(id, sources, controller.signal),
      });
    } catch (error) {
      result = { ok: false, error: messageOf(error) };
    } finally {
      calls.delete(id);
    }
    try {
      // The worker has stopped waiting for a call it cancelled.
      if (signal.aborted || cancelled.has(id)) {
        scheduleState();
        return;
      }
      await reply(id, result);
    } catch (error) {
      if (!signal.aborted) console.warn('[orca] Could not answer an MCP call', error);
    } finally {
      cancelled.delete(id);
    }
  };

  const cancel = (id: string): void => {
    const controller = calls.get(id);
    if (controller) {
      cancelled.add(id);
      controller.abort(new Error('The call was cancelled'));
      return;
    }
    assembler.drop(id);
    assembling.delete(id);
    earlyCancels.add(id);
    if (earlyCancels.size > MAX_EARLY_CANCELS) {
      const oldest = earlyCancels.values().next();
      if (!oldest.done) earlyCancels.delete(oldest.value);
    }
  };

  const receive = (message: unknown): void => {
    if (!isRecord(message)) return;
    if (message.type === 'identity') {
      if (typeof message.path === 'string' && typeof message.name === 'string') {
        identify({ path: message.path, name: message.name });
        scheduleState();
      }
      return;
    }
    if (message.type === 'unsaved') {
      if (typeof message.unsaved === 'boolean') onUnsaved?.(message.unsaved);
      return;
    }
    const { id } = message;
    if (typeof id !== 'string') return;
    if (message.type === 'cancel') {
      cancel(id);
      return;
    }
    if (message.type !== 'call' || !isChunk(message) || earlyCancels.has(id) || calls.has(id)) {
      return;
    }
    let text: string | undefined;
    try {
      text = assembler.add(id, message);
    } catch (error) {
      assembler.drop(id);
      assembling.delete(id);
      throw error;
    }
    if (text === undefined) {
      assembling.add(id);
      return;
    }
    assembling.delete(id);
    const controller = new AbortController();
    calls.set(id, controller);
    const whole = text;
    queue = queue.then(() => run(id, whole, controller));
  };

  const poll = async (): Promise<void> => {
    let failures = 0;
    while (!signal.aborted) {
      const started = Date.now();
      try {
        const current = await state();
        if (signal.aborted) return;
        reported = JSON.stringify(current);
        registered = true;
        const output = await request(
          requests.poll,
          { tabKey, session, state: current },
          { timeoutMs: protocol.POLL_HOLD_MS + POLL_MARGIN_MS },
        );
        if (signal.aborted) return;
        if (!isRecord(output) || !Array.isArray(output.messages)) {
          throw new Error('The worker sent a bad poll answer');
        }
        failures = 0;
        for (const message of output.messages) {
          try {
            receive(message);
          } catch (error) {
            console.warn('[orca] Could not take an MCP message', error);
          }
        }
        if (output.messages.length === 0) {
          const spent = Date.now() - started;
          if (spent < timing.idlePollMs) await sleep(timing.idlePollMs - spent, signal);
        }
      } catch (error) {
        if (signal.aborted) return;
        registered = false;
        failures += 1;
        if (failures === 1) console.warn('[orca] The MCP relay could not reach the worker', error);
        const delay = Math.min(timing.maxBackoffMs, timing.backoffMs * 2 ** (failures - 1));
        await sleep(delay, signal);
      }
    }
  };

  void poll();

  return {
    stateChanged: scheduleState,
    abortCalls: (reason) => {
      for (const controller of calls.values()) controller.abort(new Error(reason));
    },
    dispose: () => {
      if (signal.aborted) return;
      life.abort();
      clearTimeout(stateTimer);
      stateTimer = undefined;
      for (const controller of calls.values()) controller.abort(new Error('The editor closed'));
      calls.clear();
      for (const id of assembling) assembler.drop(id);
      assembling.clear();
    },
  };
};
