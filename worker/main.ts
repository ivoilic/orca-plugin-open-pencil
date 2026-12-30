import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { OrcaWorkerApi } from 'orca/worker';

import {
  MCP_ENABLED_SETTING,
  MCP_STATUS_BAR_ID,
  MCP_STATUS_COMMAND,
  TABS_STORAGE_KEY,
} from './mcp/constants.ts';
import {
  type McpService,
  type McpStatus,
  createMcpService,
  describeStatus,
} from './mcp/service.ts';
import { createUnsavedWatch } from './mcp/unsaved.ts';
import type { SkillStatus } from './protocol.ts';
import { MCP_REQUESTS } from './shared/mcp-protocol.ts';
import {
  type SkillInstallerOptions,
  type SkillInstallerResult,
  type SkillReceipt,
  type SkillReport,
  inspectSkill,
  installSkill,
  parseSkillReceipt,
  refreshSkill,
  removeSkill,
} from './skill-installer.ts';
import { skillProviders } from './skill-providers.ts';

const RECEIPT_KEY = 'skill.receipt';
const SOURCE_DIR = fileURLToPath(new URL('../skills/open-pencil', import.meta.url));

type SkillOperation = (options: SkillInstallerOptions) => Promise<SkillInstallerResult>;

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const toStatus = (report: SkillReport): SkillStatus =>
  report.conflicts.length > 0
    ? { installed: report.installed, conflict: report.conflicts.join(' ') }
    : { installed: report.installed };

const providerNames = (ids: readonly string[]): string =>
  ids
    .map((id) => skillProviders.find((provider) => provider.id === id)?.displayName ?? id)
    .join(', ');

const describe = (report: SkillReport): string => {
  const linked =
    report.providers.length > 0 ? ` Linked for ${providerNames(report.providers)}.` : '';
  const summaries: Record<SkillReport['action'], string> = {
    installed: `Installed the OpenPencil agent skill in ${report.path}.${linked}`,
    updated: `Updated the OpenPencil agent skill in ${report.path}.${linked}`,
    unchanged: `The OpenPencil agent skill is already installed in ${report.path}.${linked}`,
    removed: 'Removed the OpenPencil agent skill.',
    skipped: 'The OpenPencil agent skill is not installed.',
    conflict: 'The OpenPencil agent skill was not fully changed.',
  };
  return [summaries[report.action], ...report.conflicts, ...report.errors].join(' ');
};

const STATUS_BAR = {
  starting: { text: 'MCP starting', icon: 'refresh', tone: 'neutral' },
  ready: { text: 'MCP ready', icon: 'layers', tone: 'success' },
  off: { text: 'MCP off', icon: 'layers', tone: 'neutral' },
  error: { text: 'MCP error', icon: 'error', tone: 'danger' },
} as const satisfies Record<McpStatus['state'], object>;

let stopMcp: (() => Promise<void>) | undefined;

export const deactivate = async (): Promise<void> => {
  const stop = stopMcp;
  stopMcp = undefined;
  await stop?.();
};

const startMcp = (orca: OrcaWorkerApi): void => {
  const log = (message: string): void => orca.log(message);
  const service: McpService = createMcpService({
    log,
    host: {
      list: async () => (await orca.host.call('workspace.list')).workspaces,
      focused: () => orca.host.call('workspace.readContext'),
      open: async (workspaceId, path) => {
        await orca.host.call('editor.open', { workspaceId, path });
      },
    },
    storage: {
      read: () => orca.storage.get(TABS_STORAGE_KEY),
      write: (value) => orca.storage.set(TABS_STORAGE_KEY, value),
    },
    onStatus: async (status) => {
      await orca.host.call('statusBar.update', {
        id: MCP_STATUS_BAR_ID,
        ...STATUS_BAR[status.state],
        tooltip: describeStatus(status).slice(0, 256),
      });
    },
  });

  const { relay } = service;
  const unsaved = createUnsavedWatch({
    relay,
    host: {
      list: async () => (await orca.host.call('workspace.list')).workspaces,
      focused: () => orca.host.call('workspace.readContext'),
      open: async (workspaceId, path) => {
        await orca.host.call('editor.open', { workspaceId, path });
      },
    },
    storage: {
      read: () => orca.storage.get(TABS_STORAGE_KEY),
      write: (value) => orca.storage.set(TABS_STORAGE_KEY, value),
    },
    log,
  });
  unsaved.start();
  orca.panels.handle(MCP_REQUESTS.poll, relay.poll);
  orca.panels.handle(MCP_REQUESTS.state, relay.state);
  orca.panels.handle(MCP_REQUESTS.reply, relay.reply);
  orca.panels.handle(MCP_REQUESTS.jsx, relay.jsx);
  orca.panels.handle(MCP_REQUESTS.jsxMore, relay.jsxMore);
  orca.commands.register(MCP_STATUS_COMMAND, () => service.report());

  let reads = 0;
  const follow = async (): Promise<void> => {
    const read = ++reads;
    let enabled = true;
    try {
      enabled = (await orca.settings.get(MCP_ENABLED_SETTING)) !== false;
    } catch (error) {
      log(`Could not read ${MCP_ENABLED_SETTING}: ${errorMessage(error)}`);
    }
    if (read === reads) void service.setEnabled(enabled);
  };

  const subscription = orca.settings.onDidChange(({ key }) => {
    if (key === MCP_ENABLED_SETTING) follow().catch((error: unknown) => log(errorMessage(error)));
  });
  stopMcp = async () => {
    reads++;
    subscription.dispose();
    unsaved.close();
    await service.dispose();
  };
  follow().catch((error: unknown) => log(`Could not start MCP: ${errorMessage(error)}`));
};

export default async (orca: OrcaWorkerApi) => {
  try {
    startMcp(orca);
  } catch (error) {
    orca.log(`Could not start MCP: ${errorMessage(error)}`);
  }

  const readReceipt = async (): Promise<SkillReceipt | null> => {
    const { value } = await orca.host.call('storage.get', { key: RECEIPT_KEY });
    return parseSkillReceipt(value);
  };

  const options = async (): Promise<SkillInstallerOptions> => ({
    homeDir: homedir(),
    sourceDir: SOURCE_DIR,
    env: process.env,
    platform: process.platform,
    receipt: await readReceipt(),
  });

  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task);
    queue = next.catch(() => undefined);
    return next;
  };

  const run = (operation: SkillOperation): Promise<SkillReport> =>
    serialize(async () => {
      const input = await options();
      const { receipt, report } = await operation(input);
      if (JSON.stringify(receipt) !== JSON.stringify(input.receipt)) {
        await orca.host.call('storage.set', { key: RECEIPT_KEY, value: receipt });
      }
      return report;
    });

  const notify = async (title: string, body: string): Promise<boolean> => {
    try {
      const { delivered } = await orca.host.call('notifications.show', { title, body });
      return delivered;
    } catch (error) {
      orca.log(`Could not show notification: ${errorMessage(error)}`);
      return false;
    }
  };

  const runAndNotify = async (
    operation: SkillOperation,
  ): Promise<{ report: SkillReport; delivered: boolean }> => {
    try {
      const report = await run(operation);
      const delivered = await notify('OpenPencil agent skill', describe(report));
      return { report, delivered };
    } catch (error) {
      orca.log(`OpenPencil agent skill failed: ${errorMessage(error)}`);
      await notify('OpenPencil agent skill failed', errorMessage(error));
      throw error;
    }
  };

  const command = (operation: SkillOperation) => async (): Promise<string | undefined> => {
    const { report, delivered } = await runAndNotify(operation);
    return delivered ? undefined : describe(report);
  };

  orca.commands.register('openpencil.installSkill', command(installSkill));
  orca.commands.register('openpencil.removeSkill', command(removeSkill));

  orca.panels.handle('skill.install', async () =>
    toStatus((await runAndNotify(installSkill)).report),
  );
  orca.panels.handle('skill.status', async () =>
    toStatus(await serialize(async () => inspectSkill(await options()))),
  );

  try {
    const report = await run(refreshSkill);
    if (report.action === 'updated' || report.conflicts.length > 0 || report.errors.length > 0) {
      orca.log(describe(report));
    }
  } catch (error) {
    orca.log(`Could not refresh the OpenPencil agent skill: ${errorMessage(error)}`);
  }
};
