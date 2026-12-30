import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/settings/SettingsDialog.vue',
  edits: [
    {
      find: `import IconBell from '~icons/lucide/bell'
`,
      replace: '',
    },
    {
      find: `import IconBlocks from '~icons/lucide/blocks'
`,
      replace: '',
    },
    {
      find: `import IconBookOpen from '~icons/lucide/book-open'
`,
      replace: '',
    },
    {
      find: `import IconChartNoAxesCombined from '~icons/lucide/chart-no-axes-combined'
`,
      replace: '',
    },
    {
      find: `import IconCloud from '~icons/lucide/cloud'
`,
      replace: '',
    },
    {
      find: `import IconDatabase from '~icons/lucide/database'
`,
      replace: '',
    },
    {
      find: `import IconMessageSquareText from '~icons/lucide/message-square-text'
`,
      replace: '',
    },
    {
      find: `import IconPlug from '~icons/lucide/plug'
`,
      replace: '',
    },
    {
      find: `import IconShield from '~icons/lucide/shield'
`,
      replace: '',
    },
    {
      find: `import IconSlidersHorizontal from '~icons/lucide/sliders-horizontal'
`,
      replace: '',
    },
    {
      find: `import IconSparkles from '~icons/lucide/sparkles'
`,
      replace: '',
    },
    {
      find: `import { CLOUD_INCLUDED } from '@/app/cloud/integration'
`,
      replace: '',
    },
    {
      find: `import CampaignNoteHost from '@/components/campaigns/CampaignNoteHost.vue'
`,
      replace: '',
    },
    {
      find: `import { CloudSettingsSection } from '@/components/cloud/integration'
`,
      replace: '',
    },
    {
      find: `import ChatSettingsSection from '@/components/settings/chat/ChatSettingsSection.vue'
`,
      replace: '',
    },
    {
      find: `import MCPWorkspacePanel from '@/components/settings/mcp/MCPWorkspacePanel.vue'
import MediaSettingsPanel from '@/components/settings/media/MediaSettingsPanel.vue'
import ModelsPanel from '@/components/settings/models/ModelsPanel.vue'
import NotificationSettingsSection from '@/components/settings/notifications/NotificationSettingsSection.vue'
import PrivacySettingsPanel from '@/components/settings/privacy/PrivacySettingsPanel.vue'
import PromptsSettingsPanel from '@/components/settings/prompts/PromptsSettingsPanel.vue'
import SkillsSettingsPanel from '@/components/settings/skills/SkillsSettingsPanel.vue'
import StorageSettingsPanel from '@/components/settings/storage/StorageSettingsPanel.vue'
import ToolAccessSettingsPanel from '@/components/settings/tool-access/ToolAccessSettingsPanel.vue'
import UsageSettingsPanel from '@/components/settings/usage/UsageSettingsPanel.vue'
`,
      replace: '',
    },
    {
      find: `      { value: 'storage', label: settings.value.storage, icon: IconDatabase },
      { value: 'notifications', label: settings.value.notifications, icon: IconBell },
      ...(CLOUD_INCLUDED
        ? [{ value: 'cloud' as const, label: settings.value.cloud, icon: IconCloud }]
        : [])
    ]
  },
  {
    label: settings.value.groupAI,
    sections: [
      { value: 'ai', label: settings.value.models, icon: IconSparkles },
      { value: 'tools', label: settings.value.toolAccess, icon: IconSlidersHorizontal },
      { value: 'skills', label: settings.value.skills, icon: IconBookOpen },
      { value: 'prompts', label: settings.value.prompts, icon: IconMessageSquareText },
      { value: 'services', label: settings.value.integrations, icon: IconBlocks },
      { value: 'mcp', label: settings.value.mcp, icon: IconPlug },
      { value: 'usage', label: settings.value.usage, icon: IconChartNoAxesCombined }
    ]
  },
  {
    label: settings.value.groupDataAndPrivacy,
    sections: [
      { value: 'privacy', label: settings.value.privacy, icon: IconShield },
      { value: 'diagnostics', label: settings.value.diagnostics, icon: IconActivity }
`,
      replace: `      { value: 'diagnostics', label: settings.value.diagnostics, icon: IconActivity }
`,
    },
    {
      find: `      <AppTabsContent value="storage" as-child>
        <StorageSettingsPanel />
      </AppTabsContent>
      <AppTabsContent value="notifications" as-child>
        <SettingsPage><NotificationSettingsSection /></SettingsPage>
      </AppTabsContent>
      <AppTabsContent v-if="CLOUD_INCLUDED" value="cloud" as-child>
        <CloudSettingsSection />
      </AppTabsContent>
      <AppTabsContent value="ai" as-child>
        <section class="flex min-h-0 min-w-0 flex-1 flex-col" data-test-id="settings-ai-panel">
          <ModelsPanel>
            <template #campaign><CampaignNoteHost placement="settings-models" /></template>
            <ChatSettingsSection />
          </ModelsPanel>
        </section>
      </AppTabsContent>
      <AppTabsContent value="tools" as-child>
        <ToolAccessSettingsPanel target="ai" />
      </AppTabsContent>
      <AppTabsContent value="skills" as-child>
        <SkillsSettingsPanel />
      </AppTabsContent>
      <AppTabsContent value="prompts" as-child>
        <PromptsSettingsPanel />
      </AppTabsContent>
      <AppTabsContent value="services" as-child>
        <MediaSettingsPanel>
          <template #campaign><CampaignNoteHost placement="settings-integrations" /></template>
        </MediaSettingsPanel>
      </AppTabsContent>
      <AppTabsContent value="mcp" as-child>
        <MCPWorkspacePanel />
      </AppTabsContent>
      <AppTabsContent value="usage" as-child>
        <SettingsPage>
          <UsageSettingsPanel>
            <template #campaign><CampaignNoteHost placement="settings-usage" /></template>
          </UsageSettingsPanel>
        </SettingsPage>
      </AppTabsContent>
      <AppTabsContent value="privacy" as-child>
        <SettingsPage><PrivacySettingsPanel /></SettingsPage>
      </AppTabsContent>
`,
      replace: '',
    },
  ],
};
