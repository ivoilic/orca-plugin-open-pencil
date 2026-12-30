## In Orca

This copy of the skill comes with the OpenPencil for Orca plugin, which bundles OpenPencil {{version}}. When the user edits designs in Orca, work on saved `.fig` files with the headless CLI. App mode and MCP reach only the separate OpenPencil desktop app, so always pass a file path.

Run the CLI at that version. No global install is needed. Wherever this skill says `openpencil`, use this command:

```bash
npx -y -p @open-pencil/cli@{{version}} openpencil info design.fig
# or with pnpm
pnpm dlx --package @open-pencil/cli@{{version}} openpencil info design.fig
```

Call MCP tools headlessly with `tool call`. Pass `--write` to save changes to the file, or `--output` to write a new one. Without either, changes are discarded.

```bash
openpencil tool list
openpencil tool describe create_page
openpencil tool call create_page design.fig --args '{"name":"Icons"}' --write
openpencil eval design.fig -c 'figma.createFrame()' --write
```

Document tools such as `list_documents`, `open_document` and `create_document` are not available through `tool call`. The file argument selects the document, and `--page` or `--page-id` selects the page.

- The CLI sees only saved content. `.fig` tabs in Orca do not autosave, so ask the user to save before you read a design they are editing.
- Writing a `.fig` file reloads it in an open editor. If that tab has unsaved edits, Orca asks the user which version to keep.
- To start a new design, copy [`blank.fig`](blank.fig) from this skill's folder to the new path. The CLI has no headless create command. An `untitled.fig` from Orca's **+** menu is empty on disk until it is saved, and the CLI cannot read it; replace it with a copy of `blank.fig` only when it has zero bytes and the user has no unsaved edits in it.
