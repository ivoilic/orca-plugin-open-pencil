# OpenPencil for Orca

An Orca plugin that embeds the OpenPencil editor for `.fig` files. The repository root is the
plugin folder Orca loads.

## Repo Structure
- Save documents and plans under _docs
- Do not create a new docs folder
- `build/` holds our source and tooling. Run pnpm commands from there.
- `build/src/` is copied into the OpenPencil checkout as `src/orca/` and compiled with the editor.
- `build/patches/` changes upstream files. The format is documented in `build/scripts/patches.ts`.
- `build/skill/` holds the Orca additions to the upstream agent skill.
- `build/mcp/` is the OpenPencil-facing MCP runtime. `node scripts/build-mcp.ts` bundles it into
  `worker/mcp-runtime.mjs`. Import only packages that `@open-pencil/mcp` installs.
- `worker/` is loaded by Orca directly as TypeScript, so it may import only `node:` builtins and
  relative files.
- `worker/mcp/` installs the runtime, routes MCP calls and relays them to editors.
- `worker/shared/` is copied into the editor as `src/orca/shared/`, so it must run in Node and the
  browser.
- `editor/`, `skills/open-pencil/`, `worker/mcp-runtime.mjs` and `THIRD_PARTY_NOTICES.txt` are
  generated and committed.
  Change their sources in `build/` and rerun `pnpm build`.

## Working on the editor
- Read upstream source in `~/.cache/openpencil-orca/upstream` (or `$OPENPENCIL_ORCA_CACHE/upstream`).
  Run `pnpm prepare:upstream` if it is missing. Keep that checkout outside the repo, since Orca
  counts every file in the plugin folder.
- Put behavior in `build/src/` and keep patches to small hooks into it.
- Keep `build/src/document-sync.ts` free of OpenPencil imports so its tests run in Node.
- The editor frame has no network, no downloads and no `eval` or `Function`. Load assets by
  relative URL and save files through `orca.files.saveAs`.
- Switching tabs unloads the frame without flushing, so send edits to Orca promptly and never
  dirty a document just by opening it.
- The whole plugin must stay under 50 MiB and 2,000 files. The editor already uses most of that
  budget, so check the build's size report after adding assets or dependencies.

## Upgrading OpenPencil
Update every field in `build/upstream.json`, `MCP_VERSION` in `worker/mcp/constants.ts` and the
version in the `mcpServers` entry of `orca-plugin.json`. Then run `pnpm build` and fix each patch
that no longer applies.

## Verifying
- `pnpm test` and `pnpm typecheck` in `build/`.
- `orca plugin validate .` and `orca plugin check .` from the root.
- `orca plugin shot . --editor <file.fig>` to see the editor in Orca.
- Test the skill installer and the MCP runtime against temporary directories.

## Design
Read `_docs/openpencil-orca-plugin-plan.md` before changing the architecture, document sync or
MCP editing or skill installation.
