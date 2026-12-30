import {
  ALL_TOOLS,
  type ToolDef,
  isToolExposed,
  toolChangesDocument,
} from '@open-pencil/core/tools';

import type { McpRuntime } from '../../worker/mcp/runtime-api.ts';

export const MCP_TOOLS: ReadonlyMap<string, ToolDef> = new Map(
  ALL_TOOLS.filter((tool) => isToolExposed(tool, 'mcp')).map((tool) => [tool.name, tool]),
);

export const changesDocument: McpRuntime['changesDocument'] = (tool) => {
  const def = MCP_TOOLS.get(tool);
  return def !== undefined && toolChangesDocument(def);
};
