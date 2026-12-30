import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/settings/general/GeneralSettingsPanel.vue',
  edits: [
    {
      find: `import { recoveryEnabled, setRecoveryEnabled } from '@/app/document/recovery/preferences'
`,
      replace: '',
    },
    {
      find: `import { DEFAULT_RECENT_FILES_LIMIT } from '@/app/recent-files/limit'
`,
      replace: '',
    },
    {
      find: `import { recentFilesAvailable, recentFilesLimit } from '@/app/recent-files/preferences'
`,
      replace: '',
    },
    {
      find: `import { RECENT_FILES_LIMIT_MIN, RECENT_FILES_LIMIT_MAX } from '@/app/recent-files/schema'
`,
      replace: '',
    },
    {
      find: `import { DEFAULT_WARM_TABS } from '@/app/tabs/warm/limit'
`,
      replace: '',
    },
    {
      find: `import { warmTabs } from '@/app/tabs/warm/preference'
`,
      replace: '',
    },
    {
      find: `import { WARM_TABS_MAX, WARM_TABS_MIN } from '@/app/tabs/warm/schema'
`,
      replace: '',
    },
    {
      find: `import CredentialSettingsSection from '@/components/settings/credentials/CredentialSettingsSection.vue'
`,
      replace: '',
    },
    {
      find: `import CacheSettingsSection from '@/components/settings/general/CacheSettingsSection.vue'
`,
      replace: '',
    },
    {
      find: `import SupportSettingsSection from '@/components/settings/general/SupportSettingsSection.vue'
`,
      replace: '',
    },
    {
      find: `import UpdatesSettingsSection from '@/components/settings/general/UpdatesSettingsSection.vue'
`,
      replace: '',
    },
    {
      find: `import PresetNumberField from '@/components/ui/input/PresetNumberField.vue'
`,
      replace: '',
    },
    {
      find: `const recovery = useMessages('recovery')
`,
      replace: '',
    },
    {
      find: `const defaultRecovery = DEFAULT_APP_PREFERENCES.recovery.enabled
`,
      replace: '',
    },
    {
      find: `const showRecentFiles = recentFilesAvailable()
const recentFilesPresets = [10, 25, 50, 100]
const recentFilesRangeMessage = computed(() =>
  settings.value.recentFilesLimitRange({ min: RECENT_FILES_LIMIT_MIN, max: RECENT_FILES_LIMIT_MAX })
)

const warmTabsPresets = [0, 3, 5, 10]
const warmTabsRangeMessage = computed(() =>
  settings.value.warmTabsRange({ min: WARM_TABS_MIN, max: WARM_TABS_MAX })
)

`,
      replace: '',
    },
    {
      find: `const preserveUnsavedWork = computed({
  get: () => recoveryEnabled.value,
  set: setRecoveryEnabled
})
`,
      replace: '',
    },
    {
      find: `
    <SettingsSection>
      <template #title>{{ recovery.settingsTitle }}</template>

      <SettingsGroup>
        <SettingsRow
          as="label"
          :label="recovery.preserveUnsavedWork"
          :description="recovery.preserveUnsavedWorkDescription"
          :modified="preserveUnsavedWork !== defaultRecovery"
          @reset="preserveUnsavedWork = defaultRecovery"
        >
          <AppSwitch
            v-model="preserveUnsavedWork"
            :label="recovery.preserveUnsavedWork"
            data-test-id="settings-recovery-enabled"
          />
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>

    <SettingsSection v-if="showRecentFiles">
      <template #title>{{ settings.recentFiles }}</template>
      <template #description>{{ settings.recentFilesDescription }}</template>
      <SettingsGroup>
        <SettingsRow
          :label="settings.recentFilesLimit"
          class="max-sm:flex-col max-sm:items-stretch"
          :modified="recentFilesLimit !== DEFAULT_RECENT_FILES_LIMIT"
          @reset="recentFilesLimit = DEFAULT_RECENT_FILES_LIMIT"
        >
          <PresetNumberField
            v-model:number="recentFilesLimit"
            :presets="recentFilesPresets"
            :min="RECENT_FILES_LIMIT_MIN"
            :max="RECENT_FILES_LIMIT_MAX"
            :label="settings.recentFilesLimit"
            :custom-label="settings.recentFilesLimitCustom"
            :range-message="recentFilesRangeMessage"
          />
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>

    <SettingsSection>
      <template #title>{{ settings.tabs }}</template>
      <template #description>{{ settings.tabsDescription }}</template>
      <SettingsGroup>
        <SettingsRow
          :label="settings.warmTabs"
          class="max-sm:flex-col max-sm:items-stretch"
          :modified="warmTabs !== DEFAULT_WARM_TABS"
          @reset="warmTabs = DEFAULT_WARM_TABS"
        >
          <PresetNumberField
            v-model:number="warmTabs"
            :presets="warmTabsPresets"
            :min="WARM_TABS_MIN"
            :max="WARM_TABS_MAX"
            :label="settings.warmTabs"
            :custom-label="settings.warmTabsCustom"
            :range-message="warmTabsRangeMessage"
          />
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>

    <UpdatesSettingsSection />

    <CacheSettingsSection />

    <CredentialSettingsSection />

    <SupportSettingsSection />
`,
      replace: '',
    },
  ],
};
