import type { Patch } from '../scripts/patches.ts';

const SERVICES = [
  '@/app/code/live-preview',
  '@/app/collab/agent-preview',
  '@/app/demo/document',
  '@/app/editor/icons/provider',
  '@/app/editor/vectorize',
  '@/app/libraries/notice',
  '@/app/shell/updater/check',
  '@/app/storage/save-to/session',
  '@/app/telemetry',
];

const alias = (find: string): string =>
  `    { find: /^${find.replace(/[./]/g, '\\$&')}$/, replacement: services },`;

export const patch: Patch = {
  file: 'vite/aliases.ts',
  edits: [
    {
      find: 'export function createOpenPencilAliases(',
      replace: `/** Services an offline Orca plugin frame has no use for, replaced by \`src/orca/trim.ts\`. */
function orcaTrimAliases(rootDir: string) {
  const services = resolve(rootDir, 'src/orca/trim.ts')
  return [
${SERVICES.map(alias).join('\n')}
  ]
}

export function createOpenPencilAliases(`,
    },
    {
      find: '...(options.cloud === false ? cloudOffAliases(rootDir) : []),',
      replace:
        '...(options.cloud === false ? [...cloudOffAliases(rootDir), ...orcaTrimAliases(rootDir)] : []),',
    },
  ],
};
