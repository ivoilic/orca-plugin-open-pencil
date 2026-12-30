import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/app/donation/index.ts',
  edits: [
    {
      find: `import { recordCampaignAction } from '@/app/campaigns'
import { openExternalLink } from '@/app/shell/ui'
import { trackUsage } from '@/app/telemetry'

import { DONATION_URL } from './url'

export { DONATION_URL }
`,
      replace: `/** The plugin never asks for or links to donations. */
export const DONATION_URL: string | null = null
`,
    },
    {
      find: `export function donate(source: DonationSource): void {
  if (!DONATION_URL) return
  recordCampaignAction('donation')
  trackUsage({ name: 'donate_clicked', source })
  void openExternalLink(DONATION_URL)
}`,
      replace: 'export function donate(_source: DonationSource): void {}',
    },
  ],
};
