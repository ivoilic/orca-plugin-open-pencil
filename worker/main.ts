import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { OrcaWorkerApi } from 'orca/worker';

import type { SkillStatus } from './protocol.ts';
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

export default async (orca: OrcaWorkerApi) => {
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
