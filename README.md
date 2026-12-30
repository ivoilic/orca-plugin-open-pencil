# OpenPencil

Design and edit Figma (`.fig`) files right beside your code with [OpenPencil](https://openpencil.dev),
including auto layout, components, variables and live edits from your coding agents. This is an
unofficial community plugin, not affiliated with or endorsed by OpenPencil or Figma.

Requires the Orca desktop app, version 1.4.276 or later.

## Use

- Choose **New OpenPencil design** from the tab bar **+** menu or the command palette. Orca creates
  an `untitled.fig` file at the root of the active workspace.
- Open any existing `.fig` file to edit it in OpenPencil.
- Save with Cmd+S (Ctrl+S on Windows and Linux). Orca keeps the file, its unsaved state and outside
  changes. A thin banner at the top of the editor stays up while the tab has unsaved work.

## Agents

The plugin runs OpenPencil's MCP server, and Orca lists it as `openpencil` under **From plugins** in
Settings → MCP servers. Agents use it to inspect, export and edit `.fig` files in your workspaces.

- When the design is showing in a tab, edits happen in that editor. They appear right away, can be
  undone, and stay unsaved until you save the tab. Keep the design in a split beside the agent to
  work this way.
- When the design is closed or hidden and saved, edits are written to the file.
- When a hidden tab has unsaved edits, the plugin brings that tab forward and edits it there.

The first start downloads OpenPencil's MCP package into `~/.cache/openpencil-orca/mcp`. It needs
Node.js 22.12 or later and npm on your `PATH`. The status bar item shows whether the server is
running, and the **Run the MCP server** setting turns it off.

### Agent skill

The plugin includes OpenPencil's agent skill, adapted for Orca. Run **OpenPencil: Install agent
skill** from the command palette to add it to `~/.agents/skills` and link it for the coding agents
on this machine. It tells agents how to use the MCP server.

Run **OpenPencil: Remove agent skill** before uninstalling the plugin, because Orca does not remove
the skill for you. A skill with the same name that you installed yourself is left alone.

## Limits

- The editor runs offline. AI chat, collaboration, Cloud, stock photos, online icons and online
  fonts are unavailable.
- `.fig` tabs do not autosave, and unsaved edits are lost if Orca restarts.
- Files can be up to 64 MiB.
- Agents cannot save an open tab for you.
- The MCP server and agent skill work only on the machine running the Orca desktop app.

## Development

Build tooling lives in `build/` and uses pnpm with Node 22.18 or later.

```sh
cd build
pnpm install
pnpm build
pnpm test
```

`pnpm build` downloads the OpenPencil release pinned in `build/upstream.json` into
`~/.cache/openpencil-orca`, applies `build/patches/`, and writes `editor/`, `skills/open-pencil/`,
`worker/mcp-runtime.mjs` and `THIRD_PARTY_NOTICES.txt`. Set `OPENPENCIL_ORCA_CACHE` to use another cache directory.

To try the plugin, run `orca plugin dev watch .` from the repository root.

## License

MIT. Bundled software and fonts are listed in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
