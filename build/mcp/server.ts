import {
  type AutomationMessage,
  type AutomationRequest,
  automationMessageTextSchema,
} from '@open-pencil/collab/automation';
import { type ServerHandle, startServer as startOpenPencilServer } from '@open-pencil/mcp';
import { errorMessage } from '@open-pencil/std/errors';
import { randomHex } from '@open-pencil/std/random';
import { safeParse } from 'valibot';
import { type RawData, WebSocket } from 'ws';

import type { McpRuntime, RpcResponse, ServerOptions } from '../../worker/mcp/runtime-api.ts';
import { isObject } from '../../worker/shared/mcp-protocol.ts';

const REGISTER_TIMEOUT_MS = 10_000;
const RECONNECT_DELAY_MS = 1_000;

const textOf = (data: RawData): string => {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  return data.toString('utf8');
};

/** Connects to `server` as its app and resolves once the server has registered it. */
const connectApp = (
  server: ServerHandle,
  token: string,
  handle: ServerOptions['handle'],
): Promise<WebSocket> =>
  new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${server.httpPort}`);
    const running = new Map<string, AbortController>();
    let asked = false;
    let registered = false;

    const fail = (error: Error): void => {
      if (registered) return;
      clearTimeout(timer);
      socket.terminate();
      reject(error);
    };
    const timer = setTimeout(
      () => fail(new Error('The MCP server did not register the app in time')),
      REGISTER_TIMEOUT_MS,
    );

    const send = (message: AutomationMessage): void => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    };

    const confirm = (): void => {
      if (registered) return;
      registered = true;
      clearTimeout(timer);
      resolve(socket);
    };

    const answer = async ({ id, command, args }: AutomationRequest): Promise<void> => {
      const controller = new AbortController();
      running.set(id, controller);
      const turn = (state: 'queued' | 'started'): void => {
        if (running.get(id) === controller) send({ type: state, id });
      };
      try {
        const response: RpcResponse = await handle(
          { command, args: isObject(args) ? args : {} },
          { signal: controller.signal, turn },
        );
        send({ ...response, type: 'response', id });
      } catch (error) {
        send({ type: 'response', id, ok: false, error: errorMessage(error) });
      } finally {
        if (running.get(id) === controller) running.delete(id);
      }
    };

    socket.on('message', (data) => {
      const parsed = safeParse(automationMessageTextSchema, textOf(data));
      if (!parsed.success) return;
      const message = parsed.output;
      switch (message.type) {
        case 'register':
          // The server invites a new client to register, then repeats the prompt once it has.
          if (!asked) {
            asked = true;
            send({ type: 'register', token });
          } else confirm();
          break;
        case 'request':
          confirm();
          void answer(message);
          break;
        case 'cancel':
          running.get(message.id)?.abort(new Error('The MCP call was cancelled'));
          break;
        default:
          break;
      }
    });

    socket.on('error', (error) => fail(error));
    socket.on('close', (code) => {
      for (const controller of running.values()) {
        controller.abort(new Error('The MCP connection closed before the call finished'));
      }
      running.clear();
      fail(new Error(`The MCP server closed the app connection (${code})`));
    });
  });

const closeSocket = (socket: WebSocket): Promise<void> =>
  new Promise((resolve) => {
    if (socket.readyState === WebSocket.CLOSED) {
      resolve();
      return;
    }
    const timer = setTimeout(() => socket.terminate(), 1_000);
    socket.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.close(1000);
  });

export const startServer: McpRuntime['startServer'] = async (options) => {
  const authToken = randomHex(16);
  const server = await startOpenPencilServer({
    withTcp: true,
    httpPort: options.port,
    mcpRoots: options.roots,
    disabledTools: options.disabledTools,
    pathConsent: options.consent,
    enableEval: false,
    authToken,
  });

  let closing: Promise<void> | undefined;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let socket: WebSocket;

  const watch = (current: WebSocket): void => {
    current.once('close', () => {
      if (!closing) scheduleReconnect();
    });
  };

  const scheduleReconnect = (): void => {
    reconnect = setTimeout(() => {
      connectApp(server, authToken, options.handle).then(
        (next) => {
          if (closing) {
            next.terminate();
            return;
          }
          socket = next;
          watch(next);
        },
        () => {
          if (!closing) scheduleReconnect();
        },
      );
    }, RECONNECT_DELAY_MS);
    reconnect.unref();
  };

  try {
    socket = await connectApp(server, authToken, options.handle);
  } catch (error) {
    await server.close().catch(() => undefined);
    throw error;
  }
  watch(socket);

  return {
    close: () => {
      closing ??= (async () => {
        clearTimeout(reconnect);
        await closeSocket(socket);
        await server.close();
      })();
      return closing;
    },
  };
};
