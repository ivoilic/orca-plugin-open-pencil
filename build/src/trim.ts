import type {
  AppMenuActionItem,
  AppMenuEntry,
  AppMenuGroupSchema,
} from '@/app/shell/menu/schema/types';
import type { IconProvider } from '@open-pencil/core/icons';
import type { IconMatcher } from '@open-pencil/core/icons/match';

/** Menu entries Orca owns or that cannot work in an offline plugin frame. */
export const HIDDEN_MENU_IDS: ReadonlySet<string> = new Set([
  'new',
  'new-board',
  'new-tab',
  'open',
  'open-url',
  'open-recent',
  'save-to',
  'save-version',
  'version-history',
  'autosave',
  'close',
  'previous-tab',
  'next-tab',
  'toggle-ai',
  'insert-icon',
  'view-multiplayer-cursors',
  'open-tour',
  'check-updates',
  'report-problem',
  'support-openpencil',
  'quit',
]);

/** Menu entries that stay visible while Orca handles their shortcut. */
const HOST_SHORTCUT_IDS: ReadonlySet<string> = new Set(['save']);

/** Orca takes Mod+K for its own search before the plugin frame sees it. */
export const COMMAND_PALETTE_SHORTCUT = 'Mod+Shift+P';

export const isHiddenMenuId = (id: string): boolean => HIDDEN_MENU_IDS.has(id);

/** Whether the editor leaves this menu entry's shortcut unbound. */
export const isUnboundMenuShortcut = (id: string): boolean =>
  isHiddenMenuId(id) || HOST_SHORTCUT_IDS.has(id);

const trimEntries = (entries: readonly AppMenuEntry[]): AppMenuEntry[] =>
  entries.flatMap((entry): AppMenuEntry[] => {
    if (entry.type === 'separator') return [entry];
    if (isHiddenMenuId(entry.id)) return [];
    return [entry.sub ? { ...entry, sub: trimEntries(entry.sub) } : entry];
  });

export const trimMenu = (groups: readonly AppMenuGroupSchema[]): AppMenuGroupSchema[] =>
  groups.map((group) => ({ ...group, items: trimEntries(group.items) }));

export const trimMenuItems = (items: readonly AppMenuActionItem[]): AppMenuActionItem[] =>
  items.filter((item) => !isHiddenMenuId(item.id));

/** Settings pages that still do something offline. */
const SETTINGS_SECTIONS: ReadonlySet<string> = new Set([
  'general',
  'editor',
  'fonts',
  'diagnostics',
]);

export const isHiddenSettingsSection = (section: string): boolean =>
  !SETTINGS_SECTIONS.has(section);

// Stand-ins for the modules `vite/aliases.ts` redirects here.

const noop = (): void => undefined;
const resolved = (): Promise<void> => Promise.resolve();

export const shareAgentPreviews = (): (() => void) => noop;
export const watchLibraryUpdatesOnOpen = (): (() => void) => noop;
export const openTourFromMenu = noop;
export const checkForAppUpdate = resolved;
export const openSaveTo = resolved;
export const canVectorizeImageNode = (): boolean => false;
export const vectorizeImageNode = resolved;
export const trackDocumentFormat = noop;

export const appIcons: IconProvider = {
  search: () => Promise.resolve({ icons: [], total: 0, collections: {} }),
  icons: () => Promise.resolve(new Map()),
  previews: () => Promise.resolve(new Map()),
  collections: () => Promise.resolve([]),
  browse: () => Promise.resolve([]),
};
export const importIconMatcher = (): IconMatcher | undefined => undefined;

type LivePreviewFailure = { ok: false; error: string };
const livePreviewOff = (): LivePreviewFailure => ({
  ok: false,
  error: 'Design JSX live preview is unavailable',
});
export const createDesignJSXEditSession = livePreviewOff;
export const previewDesignJSX = (): Promise<LivePreviewFailure> =>
  Promise.resolve(livePreviewOff());
export const reapplyCanvasEdits = noop;
export const resetDesignJSXPreview = noop;
