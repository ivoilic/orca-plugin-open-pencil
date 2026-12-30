import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/settings/fonts/FontSettingsPanel.vue',
  edits: [
    { find: "import { isTauri } from '@/app/tauri/env'\n", replace: '' },
    {
      find: '/** The desktop app reads the system fonts and keeps fallback packs on disk. */\nconst desktop = isTauri()\n',
      replace: '',
    },
    {
      find: `import { DEFAULT_ONLINE_FONTS } from '@/app/editor/fonts'
`,
      replace: '',
    },
    {
      find: `import { keepsDownloadedFonts } from '@/app/editor/fonts/cache'
`,
      replace: '',
    },
    {
      find: `import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
`,
      replace: '',
    },
    {
      find: `const keepsDownloads = keepsDownloadedFonts()
`,
      replace: '',
    },
    {
      find: `import { computed, onMounted } from 'vue'

import {
  DEFAULT_WEB_FONT_PROVIDER_SETTINGS,
  WEB_FONT_PROVIDER_IDS,
  WEB_FONT_PROVIDER_LABELS
} from '@open-pencil/core/text'
import type { WebFontProviderId } from '@open-pencil/core/text'
`,
      replace: `import { onMounted } from 'vue'

`,
    },
    {
      find: `const {
  accessState,
  accessStateLabel,
  busyAction,
  cacheCount,
  cacheSize,
  cacheUpdatedLabel,
  canRequestLocalFonts,
  status,
  onlineFontsEnabled,
  fontProviderSettings,
  clearCache,
  fontsKept,
  keepFonts,
  downloadFallbacks,
  refreshSummary,
  requestAccess,
  setFontProviderEnabled,
  setOnlineFontsEnabled
} = useFontSettings()

const online = computed(() => onlineFontsEnabled.value)
const providerEnabled = (provider: WebFontProviderId) => fontProviderSettings.value[provider]

`,
      replace: `const {
  accessState,
  accessStateLabel,
  busyAction,
  canRequestLocalFonts,
  status,
  refreshSummary,
  requestAccess
} = useFontSettings()

`,
    },
    {
      find: '          desktop ? fonts.settingsDesktopDescription : fonts.settingsBrowserDescription',
      replace: '          fonts.localFonts',
    },
    {
      find: `      <SettingsSection>
        <template #title>{{ fonts.onlineFontProviders }}</template>
        <template #description>{{ fonts.downloadMissingWebFonts }}</template>
        <SettingsGroup>
          <SettingsRow
            as="label"
            :label="fonts.onlineFonts"
            :modified="online !== DEFAULT_ONLINE_FONTS"
            :reset-disabled="busyAction !== null"
            @reset="setOnlineFontsEnabled(DEFAULT_ONLINE_FONTS)"
          >
            <AppSwitch
              :model-value="online"
              :label="fonts.onlineFonts"
              :disabled="busyAction !== null"
              @update:model-value="setOnlineFontsEnabled"
            />
          </SettingsRow>
          <SettingsRow
            v-for="provider in WEB_FONT_PROVIDER_IDS"
            :key="provider"
            as="label"
            :label="WEB_FONT_PROVIDER_LABELS[provider]"
            :modified="providerEnabled(provider) !== DEFAULT_WEB_FONT_PROVIDER_SETTINGS[provider]"
            :reset-disabled="busyAction !== null || !online"
            @reset="setFontProviderEnabled(provider, DEFAULT_WEB_FONT_PROVIDER_SETTINGS[provider])"
          >
            <AppSwitch
              :model-value="providerEnabled(provider)"
              :label="WEB_FONT_PROVIDER_LABELS[provider]"
              :disabled="busyAction !== null || !online"
              @update:model-value="setFontProviderEnabled(provider, $event)"
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection v-if="keepsDownloads">
        <template #title>{{ fonts.downloadedCache }}</template>
        <SettingsGroup>
          <SettingsRow
            :label="\`\${fonts.cachedFontCount(cacheCount)} · \${cacheSize}\`"
            :description="desktop ? \`\${common.lastUpdated}: \${cacheUpdatedLabel}\` : undefined"
          >
            <span class="flex gap-2">
              <AppButton
                variant="outline"
                data-test-id="font-settings-refresh-cache"
                :disabled="busyAction !== null"
                @click="refreshSummary"
              >
                {{ common.refresh }}
              </AppButton>
              <AppButton
                variant="outline"
                data-test-id="font-settings-clear-cache"
                :loading="busyAction === 'clear'"
                :disabled="busyAction !== null || cacheCount === 0"
                @click="clearCache"
              >
                {{ fonts.clearCache }}
              </AppButton>
            </span>
          </SettingsRow>
          <SettingsRow
            v-if="fontsKept !== null"
            :label="fonts.keepDownloadedFonts"
            :description="fonts.keepDownloadedFontsDescription"
          >
            <span v-if="fontsKept" class="text-xs text-muted">{{ fonts.downloadedFontsKept }}</span>
            <AppButton
              v-else
              variant="outline"
              data-test-id="font-settings-keep-fonts"
              :loading="busyAction === 'keep'"
              :disabled="busyAction !== null"
              @click="keepFonts"
            >
              {{ fonts.keep }}
            </AppButton>
          </SettingsRow>
          <SettingsRow
            v-if="desktop"
            :label="fonts.fallbackPacks"
            :description="fonts.downloadFallbackPacksDescription"
          >
            <AppButton
              variant="outline"
              data-test-id="font-settings-download-fallbacks"
              :loading="busyAction === 'download'"
              :disabled="busyAction !== null"
              @click="downloadFallbacks"
            >
              {{ common.download }}
            </AppButton>
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

`,
      replace: '',
    },
  ],
};
