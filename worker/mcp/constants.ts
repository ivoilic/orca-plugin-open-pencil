import { fileURLToPath } from 'node:url';

export const MCP_PACKAGE = '@open-pencil/mcp';
export const MCP_VERSION = '0.19.0';
export const MCP_PORT = 47619;

export const MCP_ENABLED_SETTING = 'mcp.enabled';
export const MCP_STATUS_BAR_ID = 'mcp';
export const MCP_STATUS_COMMAND = 'openpencil.mcpStatus';
export const TABS_STORAGE_KEY = 'mcp.tabs';

export const RUNTIME_SOURCE = fileURLToPath(new URL('../mcp-runtime.mjs', import.meta.url));
export const BLANK_FIG = fileURLToPath(new URL('./blank.fig', import.meta.url));

/** How long an editor counts as present between two polls. */
export const POLL_GRACE_MS = 5_000;
/** How long to wait for an editor Orca was asked to open; MCP calls time out after 20 s. */
export const ATTACH_TIMEOUT_MS = 12_000;

export const HEADLESS_CACHE_SIZE = 4;
export const MAX_REMEMBERED_TABS = 200;
export const MAX_RECENT_HASHES = 64;
export const MAX_RECENT_DOCUMENTS = 20;

export const SCAN_MAX_DEPTH = 8;
export const SCAN_MAX_ENTRIES = 20_000;
export const SCAN_MAX_FILES = 1_000;

/** The largest `.fig` Orca opens. */
export const MAX_FIG_BYTES = 64 * 1024 * 1024;

export const DOCUMENT_TOOLS: readonly string[] = [
  'open_document',
  'create_document',
  'save_document',
  'close_document',
];

export const JSX_TOOLS: readonly string[] = ['render', 'replace_node'];

/** Tools that need settings, code evaluation, the network or a model Orca does not offer. */
export const DISABLED_TOOLS: readonly string[] = [
  'get_settings',
  'update_settings',
  'eval',
  'search_web',
  'search_stock_photos',
  'place_stock_photos',
  'generate_image',
  'generate_vector',
  'get_icons',
  'search_icons',
  'insert_icon',
  'import_web_page',
];
