## In Orca

This copy of the skill comes with the OpenPencil for Orca plugin, which bundles OpenPencil {{version}}. The plugin runs OpenPencil's MCP server, and Orca offers it to agents as `openpencil`. Use its tools for everything you do with `.fig` files in Orca. The MCP workflow below applies as written.

1. Open a design with `open_document { path }`, using the absolute path of a `.fig` file inside an Orca workspace. Start a new one with `create_document { path }`. `list_documents` shows the designs already open.
2. Inspect and edit with the MCP tools, passing `document_id` and `page_id`.
3. Finish with `save_document`.

Where an edit goes depends on the design's tab:

- **Showing in Orca:** the edit runs in that editor. You see the user's unsaved work, the change appears at once, and `undo` steps back your changes. The edit stays unsaved until the user saves the tab, so when `save_document` says so, ask the user to save.
- **Closed, or hidden and saved:** the edit is written to the file right away.
- **Hidden with unsaved edits:** Orca brings that tab forward and applies the edit there.

`open_document` leaves the user's tabs alone. Call `activate_document { document_id }` when the user should see the design.

- Page and layer IDs can change when a design moves between the editor and the file. If an ID stops resolving, read the tree again.
- Leave `.fig` files to the MCP tools. Writing one directly or with the CLI reloads an open editor or conflicts with the user's unsaved edits.
- `eval`, the settings tools, and tools that need the network, such as icons, stock photos, image generation and `import_web_page`, are off in Orca.
- `close_document` only releases the design for agents. The user's Orca tab stays open.
- If the `openpencil` tools are missing, ask the user to turn on the `openpencil` server under **From plugins** in Orca's Settings → MCP servers, and to check the OpenPencil item in Orca's status bar.
