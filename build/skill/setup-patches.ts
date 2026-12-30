export type SetupPatch = {
  file: string;
  find: string;
  replace: string;
};

/** Upstream install and setup lines, rewritten for the MCP server the plugin runs. */
export const setupPatches: readonly SetupPatch[] = [
  {
    file: 'SKILL.md',
    find: 'Install with `bun add -g @open-pencil/cli` for the CLI and `bun add -g @open-pencil/mcp` for the MCP server, which the desktop app also starts for external clients.',
    replace:
      'In Orca the plugin runs the MCP server, so nothing needs installing. Outside Orca, install the CLI with `bun add -g @open-pencil/cli@{{version}}` and the MCP server with `bun add -g @open-pencil/mcp@{{version}}`.',
  },
  {
    file: 'references/mcp-setup.md',
    find: '# MCP server setup\n',
    replace:
      '# MCP server setup\n\nIn Orca, the OpenPencil for Orca plugin runs this server and Orca offers it to agents as `openpencil`. The steps below are for the separate OpenPencil desktop app.\n',
  },
  {
    file: 'references/mcp-setup.md',
    find: '"args": ["-p", "@open-pencil/mcp", "openpencil-mcp"]',
    replace: '"args": ["-p", "@open-pencil/mcp@{{version}}", "openpencil-mcp"]',
  },
  {
    file: 'references/mcp-setup.md',
    find: '# or: bunx -p @open-pencil/mcp openpencil-mcp-http',
    replace: '# or: bunx -p @open-pencil/mcp@{{version}} openpencil-mcp-http',
  },
];
