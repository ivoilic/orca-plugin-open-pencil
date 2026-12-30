import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/main.ts',
  edits: [
    {
      find: "import { reportBootFailure, runSupportGate } from '@/app/shell/support/gate'\n",
      replace:
        "import { reportBootFailure, runSupportGate } from '@/app/shell/support/gate'\nimport { requestDocument } from '@/orca/early.ts'\n",
    },
    {
      find: 'async function start(): Promise<void> {\n  if (!(await runSupportGate())) return\n  try {\n',
      replace:
        'async function start(): Promise<void> {\n  const documentRequested = requestDocument()\n  documentRequested.catch(() => undefined)\n  if (!(await runSupportGate())) return\n  try {\n    await documentRequested\n',
    },
  ],
};
