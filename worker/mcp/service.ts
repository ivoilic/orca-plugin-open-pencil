import { homedir } from 'node:os';

import { DISABLED_TOOLS, MCP_PORT, MCP_VERSION } from './constants.ts';
import { createEditorRelay } from './editors.ts';
import { errorMessage } from './errors.ts';
import { loadMcpRuntime } from './install.ts';
import { type Router, createRouter } from './router.ts';
import type { McpRuntime, McpServer } from './runtime-api.ts';
import type { TabStorage } from './tabs.ts';
import { type WorkspaceHost, localWorkspaces, mcpRoots } from './workspaces.ts';

export type McpStatus =
  { state: 'off' } | { state: 'starting' } | { state: 'ready' } | { state: 'error'; error: string };

export type McpServiceOptions = {
  host: WorkspaceHost;
  storage: TabStorage;
  onStatus: (status: McpStatus) => void | Promise<void>;
  log?: (message: string) => void;
  loadRuntime?: (signal: AbortSignal) => Promise<McpRuntime>;
  home?: string;
  blankFig?: string;
  holdMs?: number;
  graceMs?: number;
};

type Running = { server: McpServer; router: Router; runtime: McpRuntime };

export const describeStatus = (status: McpStatus): string => {
  switch (status.state) {
    case 'off':
      return 'The OpenPencil MCP server is off. Turn it on in the plugin settings.';
    case 'starting':
      return `The OpenPencil MCP server is starting (OpenPencil ${MCP_VERSION}).`;
    case 'ready':
      return `The OpenPencil MCP server is ready on port ${MCP_PORT}.`;
    case 'error':
      return `The OpenPencil MCP server failed: ${status.error}`;
  }
};

export const createMcpService = (options: McpServiceOptions) => {
  const log = options.log ?? ((): void => undefined);
  let status: McpStatus = { state: 'off' };
  let running: Running | undefined;
  let runtime: Promise<McpRuntime> | undefined;
  let wanted: boolean | undefined;
  let disposed = false;
  let generation = 0;
  const abort = new AbortController();
  let chain: Promise<void> = Promise.resolve();

  const relay = createEditorRelay({
    evaluateJsx: () => running?.runtime.evaluateJsx,
    holdMs: options.holdMs,
    graceMs: options.graceMs,
    log,
  });

  const setStatus = (next: McpStatus): void => {
    status = next;
    Promise.resolve()
      .then(() => options.onStatus(next))
      .catch((error: unknown) => log(`Could not show MCP status: ${errorMessage(error)}`));
  };

  const getRuntime = (): Promise<McpRuntime> => {
    const load = options.loadRuntime ?? ((signal: AbortSignal) => loadMcpRuntime({ signal }));
    runtime ??= load(abort.signal).catch((error: unknown) => {
      runtime = undefined;
      throw error;
    });
    return runtime;
  };

  const stop = async (): Promise<void> => {
    const current = running;
    running = undefined;
    if (!current) return;
    await current.server.close().catch((error: unknown) => {
      log(`Could not close the MCP server: ${errorMessage(error)}`);
    });
    await current.router.close().catch((error: unknown) => {
      log(`Could not close the MCP router: ${errorMessage(error)}`);
    });
  };

  const start = async (mine: number): Promise<void> => {
    if (running || mine !== generation || disposed) return;
    setStatus({ state: 'starting' });
    let router: Router | undefined;
    try {
      const loaded = await getRuntime();
      if (mine !== generation || disposed) return;
      const roots = await mcpRoots(options.home ?? homedir(), await localWorkspaces(options.host));
      router = createRouter({
        runtime: loaded,
        relay,
        host: options.host,
        storage: options.storage,
        blankFig: options.blankFig,
        log,
      });
      const server = await loaded.startServer({
        port: MCP_PORT,
        roots,
        disabledTools: [...DISABLED_TOOLS],
        consent: router.consent,
        handle: router.handle,
      });
      running = { server, router, runtime: loaded };
      if (mine !== generation || disposed) {
        await stop();
        return;
      }
      setStatus({ state: 'ready' });
    } catch (error) {
      await router?.close().catch(() => undefined);
      if (mine !== generation || disposed) return;
      log(`OpenPencil MCP server failed: ${errorMessage(error)}`);
      setStatus({ state: 'error', error: errorMessage(error) });
    }
  };

  const schedule = (task: () => Promise<void>): Promise<void> => {
    chain = chain.then(task).catch((error: unknown) => log(errorMessage(error)));
    return chain;
  };

  const setEnabled = (enabled: boolean): Promise<void> => {
    if (disposed) return chain;
    if (enabled === wanted && status.state !== 'error') return chain;
    wanted = enabled;
    const mine = ++generation;
    if (enabled) {
      setStatus({ state: 'starting' });
      return schedule(() => start(mine));
    }
    setStatus({ state: 'off' });
    return schedule(stop);
  };

  return {
    relay,
    setEnabled,
    status: (): McpStatus => status,
    /** Reports the status, starting again after an error. */
    report: (): string => {
      const current = status;
      if (current.state === 'error' && wanted) {
        void setEnabled(true);
        return `${describeStatus(current)} Retrying now.`;
      }
      return describeStatus(current);
    },
    dispose: async (): Promise<void> => {
      disposed = true;
      generation++;
      abort.abort();
      relay.close();
      await stop();
    },
  };
};

export type McpService = ReturnType<typeof createMcpService>;
