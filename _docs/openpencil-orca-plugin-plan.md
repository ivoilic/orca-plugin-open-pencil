# OpenPencil for Orca: plan

An Orca plugin that opens the OpenPencil design editor in a regular workspace tab. Users start a
design from the tab bar **+** menu, next to browser and terminal, or by opening a `.fig` file. The
plugin also ships OpenPencil's agent skill and MCP server, so agents in Orca can inspect, export
and edit those designs, live in the open editor when it is showing.

Sources: [Orca plugin authoring](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md),
[manifest](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-manifest.md),
[host API](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-host-api.md),
[OpenPencil docs](https://openpencil.dev/llms.txt), and OpenPencil `v0.19.0` source.

## 1. Approach

Orca has no contribution point for a free-standing tab. Its two UI surfaces are sidebar panels and
custom editors, and a custom editor always belongs to a file. The plugin therefore pairs a custom
editor with a new-file entry:

| User action | Orca mechanism |
| --- | --- |
| **+** menu → New OpenPencil design | `contributes.newFiles` creates an empty `untitled.fig` at the workspace root |
| Open an existing `.fig` file | `contributes.customEditors` with `contentKind: "bytes"` and `frame: "isolated"` |
| Save | Orca owns the buffer, dirty state and the save shortcut |

The editor itself is the full OpenPencil web app, built from a pinned upstream release and shipped
inside the plugin. A small in-page bridge connects it to `window.orca.document`.

Why this route:

- **Full app over the Vue SDK.** `@open-pencil/vue` is headless. Using it would mean rebuilding the
  toolbar, layers, properties and menus.
- **Bundled over hosted.** Plugin frames have no network, so the app and its WASM must be local files.
- **In-page bridge over `@open-pencil/embed`.** The embed protocol only accepts an `http:` or `https:`
  parent origin, while plugin frames run on `orca-plugin-frame://`. Only the `entry` page gets the
  editor API, and the protocol's boolean `edited` event is too coarse for continuous sync.
- **Editor first, worker for agents.** The editor itself needs no capabilities. A trusted worker
  hosts the MCP server (section 7) and installs the agent skill until Orca ships its `skills`
  contribution point (section 6).

## 2. Constraints that shape the design

| Constraint | Consequence |
| --- | --- |
| Plugin folder: 50 MiB and 2,000 files | Measure the OpenPencil build early and strip unused features. Keep the upstream checkout outside the repo. |
| Scripts up to 10 MiB, WASM up to 16 MiB | CanvasKit WASM is 9.5 MiB in `v0.19.0`. Fail the build on any oversized file. |
| CSP allows WASM but refuses `eval` and `Function` | Find and patch string evaluation, as Orca's Excalidraw plugin did. |
| No network | AI chat, collaboration, Cloud, stock photos, online icons and online fonts are unavailable in v1. |
| No downloads or File System Access | Route exports through `orca.files.saveAs`. |
| Tab switch unloads the editor frame at once | Push edits to Orca promptly and restore the viewport with `setViewState`. |
| `session()` encode is synchronous; flush waits 1 s | `.fig` export is async, so keep serialized bytes ready. |
| Bytes documents: 64 MiB cap, no autosave, unsaved bytes lost on restart | Document this in the README. |
| New-file templates are UTF-8 only | Create an empty file and treat zero bytes as a blank design. |
| Isolated frame | Desktop Orca only. |
| `contributes.mcpServers` | Orca 1.4.276 or later. |
| Orca merges outside changes only for text documents | Agents edit through MCP, so an open design is changed in place. |
| The editor frame never learns its file path | The worker matches tabs to files by content hash and remembers the match. |
| Frame to worker: 64 KiB per request, 120 per 10 s; answers up to 1 MiB | MCP traffic between worker and editor is encoded and chunked. |
| Plugins cannot save an Orca tab | Live agent edits stay in the tab until the user saves. |

## 3. Repository layout

```text
orca-plugin.json            Manifest
README.md
LICENSE
THIRD_PARTY_NOTICES.txt     Generated from the bundled packages and fonts
_docs/                      Plans and notes
editor/                     Generated, committed output that Orca loads
  index.html
  assets/                   JS chunks, CSS, WASM, fonts
skills/open-pencil/         Generated agent skill: upstream files plus an Orca section
worker/                     Trusted worker: skill installer and MCP router
  mcp/                      MCP runtime install, document routing and editor relay
  mcp-runtime.mjs           Generated OpenPencil-facing runtime, loaded from the cache
images/                     Plugin and tab icons, cover, screenshots
build/                      Our source and tooling (pnpm)
  package.json
  prettier.mjs
  upstream.json             Pinned OpenPencil tag and commit
  patches/                  Small patches applied to the upstream checkout
  scripts/                  Fetch, patch, build, size checks, notices
  src/                      Bridge code compiled into the OpenPencil build
  skill/                    Orca-specific additions to the upstream skill
  mcp/                      Source of the runtime that drives OpenPencil's MCP server and core
  tests/
```

`orca-plugin.json` stays at the root so the repo installs directly from its Git URL. The build
checks out OpenPencil into a user cache directory outside the repo, because a clone inside the
plugin folder counts toward the size limits.

## 4. Build pipeline

1. Fetch the pinned OpenPencil commit into the cache directory.
2. Apply `build/patches/` and copy `build/src/` into the checkout as `src/orca/`.
3. Run `bun install` and build the workspace packages the editor needs. The HTML engine and `.fig`
   packages compile Rust to WASM. Prefer reusing the published npm WASM for the same version when
   that works, and fall back to a Rust toolchain.
4. Run Vite with an `orca` build mode:
   - `base: './'` so assets load from `/editor/index.html`
   - only the editor page, with the PWA service worker disabled
   - `VITE_OPENPENCIL_CLOUD=off`
   - no source maps, and drop `public/` extras such as `demo.fig` and the OAuth pages
5. Copy the output to `editor/`, write `THIRD_PARTY_NOTICES.txt`, and check file count, total size,
   per-file limits and leftover `eval` or `Function` calls.
6. Copy upstream `skills/open-pencil/` into `skills/open-pencil/` and apply the Orca additions from
   `build/skill/`.
7. Bundle `build/mcp/` into `worker/mcp-runtime.mjs`, leaving the `@open-pencil/*` packages as
   imports.

Patches stay minimal and fail the build when they no longer apply, so an upstream bump shows what
needs attention. Where an upstream hook would be cleaner, propose it to OpenPencil.

## 5. Runtime integration

### Startup

- The page asks Orca for the document immediately, before the heavy app loads. `orca plugin shot`
  treats a missing request within 5 seconds as an error.
- Replace `createWebHistory()` with memory history so the router starts at `/`.
- Skip Home, onboarding, campaigns, AI setup, MCP runtime, WebMCP and recovery prompts.
- Open the Orca document in a single OpenPencil tab. Hide OpenPencil's own tab bar and the
  New/Open/Close document actions, since each Orca tab holds one file.
- An empty file opens a blank design. A file that fails to parse shows an error and never writes.

### Document sync

`build/src/document-sync.ts` wraps `orca.document.session()` and has no OpenPencil imports, so it
can be tested in Node with `mockEditorHost`.

- **Load:** hand the bytes to OpenPencil's open path and record that revision as the baseline.
  Loading, layout and font substitution must not dirty the tab.
- **Edit:** watch OpenPencil's content revision (`src/app/document/io/changes.ts`). Serialize with
  `exportFigFile` shortly after edits settle, keep one export in flight, and pass the resulting
  bytes to `doc.change()`. Drop results that finish after a newer replacement.
- **Save:** register an `editor.flush` handler ahead of the session so a pending export is sent
  before Orca writes. If an export cannot finish within the 1-second window, send it as soon as it
  is done, which leaves the tab dirty.
- **Tab switch:** confirm in the spike whether Orca flushes before unloading. If it does not, keep
  the export delay short and show that the latest edit is still syncing.
- **Outside changes:** `onReplace` reloads the document and keeps the current page and viewport.
  v1 has no merge, so Orca's Reload/Overwrite banner handles conflicts. Agent edits go through MCP
  (section 7) to avoid this path.
- **Read-only:** open in OpenPencil's read-only mode and never call `change`.
- **OpenPencil's Save:** send the current bytes to Orca. Orca's own save shortcut writes to disk.
  Save As becomes an export copy through `orca.files.saveAs`.

### Host integration

| OpenPencil behavior | Orca behavior |
| --- | --- |
| `downloadBlob` and File System Access | `orca.files.saveAs`, with a follow-up Save button when an export outlasts the click |
| External links | `orca.shell.openExternal` |
| Theme `auto` | Follows Orca's light/dark theme; an explicit choice still wins |
| Language | Defaults to `orca.locale` |
| Viewport | Page, pan and zoom stored with `orca.document.setViewState` |
| Clipboard | Verify copy and paste; add an in-frame fallback if writes are refused |
| Keyboard | Check for clashes with Orca shortcuts, especially Cmd+S, Cmd+W and Cmd+K |

### Offline features

Hide or disable AI chat, collaboration, storage integrations, stock photos, Open from URL and online
icons. Turn online font providers off by default. Bundled fonts (Inter, Caveat, Noto Naskh Arabic)
keep working, and missing fonts fall back as OpenPencil already does.

## 6. Agent skill

OpenPencil ships one skill, [`skills/open-pencil`](https://github.com/open-pencil/open-pencil/tree/v0.19.0/skills/open-pencil):
a `SKILL.md` with references for the CLI, scripting, design authoring and MCP setup. It is about
65 KiB and MIT licensed.

### Delivery

Orca cannot install skills from a plugin yet. `contributes.skills` is reserved and must stay empty,
and `orca skills install` only installs Orca's own skills. The request is tracked in
[stablyai/orca#32573](https://github.com/stablyai/orca/issues/32573).

Until that lands, a trusted worker installs the skill when the user asks for it:

- **OpenPencil: Install agent skill** copies `skills/open-pencil/` to `~/.agents/skills/open-pencil`
  and links it into the skill folders of the agents found on this machine, such as
  `~/.claude/skills` and `~/.cursor/skills`. The folder list follows Orca's
  `skill-install-providers.ts`.
- **OpenPencil: Remove agent skill** deletes those copies and links.
- The editor shows a one-time prompt offering the install, which calls the same worker handler
  through `plugin.request`.
- A receipt in `storage` records what the plugin placed and its content hash. When the plugin
  updates, the worker refreshes copies that still match the receipt.
- An existing `open-pencil` skill the plugin did not place, or a copy the user edited, is left
  alone and reported as a conflict.
- Results are shown with `notifications.show`.

The worker finds the bundled files relative to `import.meta.url`. Installation is local to the
desktop machine, so agents on SSH, WSL or paired hosts do not get it. Orca gives a plugin no
uninstall hook, so the README tells users to run the remove command first.

Once Orca defines `contributes.skills`, declare the same folder there and retire the worker
installer. The worker stays for the MCP server.

### Content for Orca

The upstream skill assumes the OpenPencil desktop app. The build adds an **In Orca** section at the
top of `SKILL.md` and adjusts the setup lines:

- Use the `openpencil` MCP server that Orca offers to agents. It is the same tool set as the
  OpenPencil desktop app, so the upstream MCP guidance applies.
- Start with `open_document` and the absolute path of a `.fig` file in an Orca workspace, or
  `create_document` with a path for a new design.
- When the design is showing in an Orca tab, edits appear live and can be undone. They stay unsaved
  until the user saves the tab. When the design is not showing, edits are written to the file.
- Do not edit `.fig` files directly or with the CLI while the MCP server is available.
- Page and layer IDs can change when a design moves between the editor and headless editing, so
  look them up again after that.

The remaining upstream guidance stays as is, so each OpenPencil upgrade brings the matching
authoring reference.

## 7. MCP editing

Orca cannot merge outside changes into a bytes document, and writing a `.fig` file from outside
reloads the editor or conflicts with unsaved edits. Agents therefore edit through OpenPencil's MCP
tools, and the worker decides where each call runs.

### Server

- The worker installs the pinned `@open-pencil/mcp` package into a user cache directory on first
  use. That package brings `@open-pencil/core`, which a second bundled copy would push past the
  50 MiB limit.
- The worker copies `worker/mcp-runtime.mjs` into that cache and loads it. The runtime starts
  OpenPencil's MCP server with a generated token and registers the worker as its app.
- The manifest offers the stock stdio bridge to agents with `contributes.mcpServers`. A dedicated
  `OPENPENCIL_MCP_PORT` keeps it apart from an installed OpenPencil desktop app.
- A status bar item keeps the worker running and shows the server's state. A plugin setting turns
  the server off.
- File tools reach only `.fig` designs and export files inside local Orca workspaces. `eval` and
  the settings tools are off.

### Routing

The worker keeps a registry of designs by file path, each with a stable `document_id`.

| State of the design | Where the call runs |
| --- | --- |
| Showing in an Orca tab | In that editor, through OpenPencil's automation handlers, as an undoable agent edit |
| Closed, or hidden and saved | Headlessly in the worker, which writes the file back |
| Hidden with unsaved edits | The worker brings the tab forward with `editor.open` and runs the call live |

- `open_document` and `create_document` add a design to the registry without taking focus.
  `activate_document` shows it in Orca.
- Calls for one design run one at a time. A headless write checks that the file is unchanged and
  that no editor has opened it meanwhile.
- Headless designs stay loaded between calls so their IDs hold.
- `save_document` succeeds when the file on disk matches the design. Otherwise it tells the agent
  to ask the user to save the tab.

### Editor relay

- Each editor registers with the worker and waits for calls with a long-polling `plugin.request`.
  The request's abort tells the worker the frame is gone.
- Payloads travel as encoded JSON text, split into chunks that fit the bridge limits.
- The editor reports the hash of the bytes Orca holds. A hash that differs from the file on disk
  means unsaved edits.
- A tab key kept in view state lets the worker recognize the same tab after it reloads. New tabs
  are matched to a file by content hash.
- The frame refuses `Function`, which Design JSX uses. The worker evaluates the JSX of `render`,
  `replace_node` and diff calls into a tree and sends that tree along, and the editor renders it.

## 8. Manifest sketch

```json
{
  "manifestVersion": 2,
  "id": "openpencil",
  "name": "OpenPencil for Orca",
  "version": "0.1.0",
  "execution": "trusted-worker",
  "main": "worker/main.ts",
  "pluginApi": 1,
  "license": "MIT",
  "engines": { "orca": ">=1.4.276" },
  "contributes": {
    "customEditors": [
      {
        "id": "openpencil",
        "title": "OpenPencil",
        "extensions": [".fig"],
        "entry": "editor/index.html",
        "priority": "default",
        "contentKind": "bytes",
        "frame": "isolated"
      }
    ],
    "newFiles": [{ "id": "design", "title": "New OpenPencil design", "extension": ".fig" }],
    "commands": [
      { "id": "openpencil.installSkill", "title": "OpenPencil: Install agent skill" },
      { "id": "openpencil.removeSkill", "title": "OpenPencil: Remove agent skill" },
      { "id": "openpencil.mcpStatus", "title": "OpenPencil: Show MCP server status" }
    ],
    "mcpServers": [
      {
        "name": "openpencil",
        "command": "npx",
        "args": ["-y", "-p", "@open-pencil/mcp@0.19.0", "openpencil-mcp"],
        "env": { "OPENPENCIL_MCP_PORT": "17600" }
      }
    ],
    "statusBarItems": [{ "id": "mcp", "icon": "layers", "command": "openpencil.mcpStatus" }],
    "settings": [{ "key": "mcp.enabled", "title": "Run the MCP server", "type": "boolean", "default": true }]
  },
  "capabilities": [
    { "kind": "storage:own" },
    { "kind": "settings:own" },
    { "kind": "notifications:show" },
    { "kind": "workspace:read" },
    { "kind": "workspace:write" }
  ]
}
```

## 9. Phases

### Phase 0: feasibility spike

Build `v0.19.0` with relative paths and no PWA, then load it in a bare custom editor.

- Measure output size and file count against the 50 MiB and 2,000-file limits.
- List CSP violations, blocked requests and runtime errors.
- Measure cold start time, since every tab switch reloads the frame.
- Measure `.fig` export time on small and large files.
- Check whether Orca flushes on tab switch and whether an empty `untitled.fig` opens as bytes.

Exit: the canvas renders in Orca and the size fits, or there is a concrete trimming list.

### Phase 1: scaffold

Set up `build/` with pnpm, TypeScript, the preferred Prettier config, the upstream pin, the patch
step and the size checks. Add the manifest and icons.

### Phase 2: open and edit

Implement the startup changes, the bridge and document sync. Verify that opening a file leaves it
clean, that edits save and reopen, and that switching tabs keeps both edits and viewport.

### Phase 3: polish

Add exports, links, theme, locale, clipboard and keyboard handling, and remove offline-only dead
ends. Add README, third-party notices, cover and screenshots.

### Phase 4: agent skill

Bundle the skill with its Orca section, add the worker and its install and remove commands, and
confirm that agents launched in Orca pick it up.

### Phase 5: MCP editing

Host the MCP server in the worker, relay calls to the open editor, fall back to headless editing,
and point the skill at MCP.

### Phase 6: release

Run `orca plugin validate .` and `orca plugin check .`, tag a version and list the plugin.

## 10. Later phases

These are out of scope for v1.

- **More formats.** `.jam` and `.deck` can be saved in place. `.pen` and `.sketch` only import, so
  they would open as viewers that export a `.fig` copy.
- **Fonts and online assets.** The worker could fetch fonts or system fonts on request and
  cache them in IndexedDB.
- **Merge.** A node-level three-way merge for concurrent agent edits, if it fits in the 1-second
  window.

## 11. Testing

- Unit tests for document sync with `mockEditorHost`: clean load, edit, flush, outside change,
  conflict, read-only and stale exports.
- `orca plugin validate .` and `orca plugin check .` in CI, plus a rebuild that confirms `editor/`
  matches the source.
- `orca plugin shot . --editor <fixture.fig> --act ...` for rendering and basic interaction.
- Unit tests for the skill installer against a temporary home directory: install, update, remove,
  conflicts and user edits.
- Unit tests for MCP routing with a fake editor and headless runner: live, headless, hidden dirty,
  tab matching, chunking and disconnects.
- An end-to-end check of the MCP runtime against a temporary `.fig` file.
- Manual pass in Orca: **+** menu creation, save and reopen, tab switching, outside file change,
  export, theme change and clipboard.

## 12. Risks and open questions

- **Skill installation is a stopgap.** It raises the plugin to `trusted-worker`, needs a user
  action, covers only this machine and leaves the skill behind on uninstall.

- **Bundle size.** Startup JS alone is about 3.4 MiB gzipped, on top of CanvasKit and the HTML
  engine. The full output size is unknown until the spike.
- **Reload cost.** Rebuilding the editor on every tab switch may feel slow. Orca only offers
  `whenHidden: "keep"` for sidebar panels.
- **Upstream churn.** OpenPencil is pre-1.0, so each upgrade may need patch updates.
- **Branding.** Orca's listing policy forbids implying that OpenPencil made or endorses the plugin.
  Use our own icon and describe it as an unofficial integration.
- **Source availability.** The policy allows bundled output when the source is in the repository.
  Confirm that a pinned upstream commit plus our patches is acceptable before listing.
- **File placement.** The **+** menu writes `untitled.fig` into the workspace root right away. An
  untouched file stays empty on disk.
- **MCP needs Node and a download.** The runtime and the stdio bridge need Node.js 22.12 or later
  and npm on `PATH`, and the first start downloads OpenPencil's packages.
- **Live edits need a visible editor.** Orca unloads hidden tabs, so live editing works best with
  the design in a split beside the agent.
- **Workspace access.** `workspace:write` is broader than the `editor.open` call it is used for.
- **Design JSX runs code.** OpenPencil evaluates Design JSX as JavaScript, and the worker does that
  evaluation for live edits.
