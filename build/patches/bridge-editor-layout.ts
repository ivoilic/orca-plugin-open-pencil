import type { Patch } from '../scripts/patches.ts';

const removed = [
  "import { useRouter } from 'vue-router'\n",
  "import { useMessages } from '@open-pencil/vue/i18n'\n",
  `import { watchCloudAISetup } from '@/app/ai/providers/openpencil/setup'
import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { createAutomationCommandHandlers } from '@/app/automation/bridge/handlers'
import { startCloud } from '@/app/cloud/integration'
`,
  "import { useDocumentCloseProtection } from '@/app/document/close/use'\n",
  "import { offerCrashReports } from '@/app/reports/crash'\n",
  `import {
  forgetFrozenSession,
  rememberFrozenSession,
  restoreDiscardedSession
} from '@/app/shell/memory/discard'
`,
  `import { useRestartApprovals } from '@/app/shell/updater/approvals'
import { scheduleStartupUpdateCheck } from '@/app/shell/updater/check'
import { useWebUpdates } from '@/app/shell/updater/web'
import { openSaveTo } from '@/app/storage/save-to/session'
import { kickSyncEngine } from '@/app/storage/sync'
`,
  `import CampaignPromptHost from '@/components/campaigns/CampaignPromptHost.vue'
import { CloudHosts } from '@/components/cloud/integration'
import OpenURLDialog from '@/components/document/open-url/OpenURLDialog.vue'
`,
  `import ReportDialogHost from '@/components/reports/ReportDialogHost.vue'
import SaveToHost from '@/components/save-to/SaveToHost.vue'
import AISetupDialog from '@/components/settings/ai-setup/AISetupDialog.vue'
`,
  "import UsageStatsPrompt from '@/components/sharing/UsageStatsPrompt.vue'\n",
  "import VoiceCallAudio from '@/components/voice-call/VoiceCallAudio.vue'\n",
  `const updates = useMessages('updates')
const router = useRouter()

`,
  '  <AISetupDialog />\n  <SaveToHost />\n  <CloudHosts />\n',
  '  <OpenURLDialog />\n',
  '  <UsageStatsPrompt />\n  <CampaignPromptHost />\n  <ReportDialogHost />\n',
  '  <VoiceCallAudio />\n',
];

export const patch: Patch = {
  file: 'src/views/EditorLayout.vue',
  edits: [
    ...removed.map((find) => ({ find, replace: '' })),
    {
      find: "import { onMounted, onScopeDispose, onUnmounted, watch } from 'vue'",
      replace: "import { onMounted, onScopeDispose, watch } from 'vue'",
    },
    {
      find: "import { endRecoverySession, startRecoverySession } from '@/app/document/recovery/session'",
      replace: "import { setRecoveryRuntimeOverride } from '@/app/document/recovery/preferences'",
    },
    {
      find: "import { activeTab, documentStores, prepareForReload } from '@/app/tabs'",
      replace: "import { activeTab, documentStores } from '@/app/tabs'",
    },
    {
      find: `useDocumentCloseProtection()
useAutosaveFeedback()
useRestartApprovals()
useWebUpdates()
startRecoverySession()
`,
      replace: `useAutosaveFeedback()
setRecoveryRuntimeOverride(false)
`,
    },
    {
      find: `// A page in the back may be frozen and then discarded without being told. Unsaved edits are
// copied for recovery as it is hidden, while the copy can still finish; a frozen page's storage
// callbacks may never run. At the freeze itself only what runs at once is left: what can be
// rebuilt goes, so the page weighs less, and the tab remembers this session to reopen.
useEventListener(document, 'visibilitychange', () => {
  if (document.visibilityState === 'hidden') void prepareForReload()
})
useEventListener(document, 'freeze', () => {
  releaseRebuildableMemory(documentStores())
  rememberFrozenSession()
})
useEventListener(document, 'resume', forgetFrozenSession)
// A page the browser discarded comes back with the unsaved work it froze with.
void restoreDiscardedSession().catch((error: unknown) => {
  console.warn('[Memory] Could not reopen the work of a discarded page', error)
})
useEventListener(window, 'pagehide', () => {
  // A field still being typed in, such as a slide's notes, writes what it shows first.
  commitFocusedField()
  void prepareForReload()
  endRecoverySession()
})
// A page restored from the back/forward cache runs on in the session it had.
useEventListener(window, 'pageshow', (event) => {
  if (event.persisted) startRecoverySession()
})

onMounted(() => {
  toast.setupGlobalErrorHandler()
  void offerCrashReports()
  void scheduleStartupUpdateCheck(updates)
  void kickSyncEngine()
  onUnmounted(
    startCloud({
      leaveLinkAddress: () => router.isReady().then(() => router.replace('/')),
      saveTo: (store, serverId) => openSaveTo(store, { profileId: serverId }),
      handleAutomationRequest: createAutomationCommandHandlers(makeFigmaFromStore).handleRequest
    })
  )
  // Signing in to a Cloud plan with AI sets the models up, so nobody has to choose one.
  onUnmounted(watchCloudAISetup())
})
`,
      replace: `useEventListener(document, 'freeze', () => {
  releaseRebuildableMemory(documentStores())
})
useEventListener(window, 'pagehide', () => {
  // A field still being typed in, such as a slide's notes, writes what it shows first.
  commitFocusedField()
})

onMounted(() => {
  toast.setupGlobalErrorHandler()
})
`,
    },
  ],
};
