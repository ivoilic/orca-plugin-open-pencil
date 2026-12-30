export type SetupPatch = {
  file: string;
  find: string;
  replace: string;
};

/** Upstream install and setup lines, rewritten to the OpenPencil version the plugin bundles. */
export const setupPatches: readonly SetupPatch[] = [
  {
    file: 'SKILL.md',
    find: 'Install with `bun add -g @open-pencil/cli` for the CLI and `bun add -g @open-pencil/mcp` for the MCP server, which the desktop app also starts for external clients.',
    replace:
      'Run the CLI with `npx -y -p @open-pencil/cli@{{version}} openpencil`, or install it with `bun add -g @open-pencil/cli@{{version}}`. Install the MCP server with `bun add -g @open-pencil/mcp@{{version}}`; the desktop app also starts it for external clients.',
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
