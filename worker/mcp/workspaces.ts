import { readdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, parse, relative, sep } from 'node:path';

import { SCAN_MAX_DEPTH, SCAN_MAX_ENTRIES, SCAN_MAX_FILES } from './constants.ts';
import { isFig, isInside } from './files.ts';

export type WorkspaceRow = {
  id: string;
  name: string;
  path: string;
  branch: string | null;
  hostId: string | null;
};

export type FocusedWorkspace = { workspaceId?: string; branch: string; displayName: string };

export type WorkspaceHost = {
  list: () => Promise<readonly WorkspaceRow[]>;
  focused: () => Promise<FocusedWorkspace | null>;
  open: (workspaceId: string, relativePath: string) => Promise<void>;
};

export type Workspace = { id: string; path: string };

export type FigFile = { path: string; size: number; mtimeMs: number };

export const isWslPath = (path: string): boolean =>
  /^[\\/]{2}(\?[\\/]UNC[\\/])?(wsl\$|wsl\.localhost)([\\/]|$)/i.test(path);

export const isLocalWorkspace = (row: WorkspaceRow): boolean =>
  (row.hostId === 'local' || row.hostId === null) &&
  !isWslPath(row.path) &&
  isAbsolute(row.path) &&
  // On Windows a POSIX path such as `/home/me` names a WSL folder.
  !(process.platform === 'win32' && row.path.startsWith('/') && !row.path.startsWith('//'));

export const localWorkspaces = async (host: WorkspaceHost): Promise<Workspace[]> => {
  const rows = (await host.list()).filter(isLocalWorkspace);
  const found = await Promise.all(
    rows.map(async (row): Promise<Workspace | undefined> => {
      try {
        const path = await realpath(row.path);
        if (path === parse(path).root || isWslPath(path)) return undefined;
        return (await stat(path)).isDirectory() ? { id: row.id, path } : undefined;
      } catch {
        return undefined;
      }
    }),
  );
  return found.filter((workspace): workspace is Workspace => workspace !== undefined);
};

/** Local workspaces, the focused one first. */
export const orderedWorkspaces = async (host: WorkspaceHost): Promise<Workspace[]> => {
  const [rows, focus] = await Promise.all([host.list(), host.focused().catch(() => null)]);
  const workspaces = await localWorkspaces({ ...host, list: async () => rows });
  if (!focus) return workspaces;
  const focusedRow =
    rows.find((row) => row.id === focus.workspaceId) ??
    rows.find(
      (row) =>
        isLocalWorkspace(row) &&
        row.name === focus.displayName &&
        (row.branch ?? '') === (focus.branch ?? ''),
    );
  const index = workspaces.findIndex((workspace) => workspace.id === focusedRow?.id);
  if (index <= 0) return workspaces;
  const [focused] = workspaces.splice(index, 1);
  return focused ? [focused, ...workspaces] : workspaces;
};

export const workspaceOf = (
  workspaces: readonly Workspace[],
  path: string,
): Workspace | undefined =>
  workspaces
    .filter((workspace) => isInside(workspace.path, path))
    .sort((a, b) => b.path.length - a.path.length)[0];

export const relativeToWorkspace = (workspace: Workspace, path: string): string =>
  relative(workspace.path, path).split(sep).join('/');

export type ScanLimits = { maxDepth?: number; maxEntries?: number; maxFiles?: number };

/** `.fig` files below the workspaces, breadth first and in the order given. */
export const scanFigFiles = async (
  workspaces: readonly Workspace[],
  limits: ScanLimits = {},
): Promise<FigFile[]> => {
  const maxDepth = limits.maxDepth ?? SCAN_MAX_DEPTH;
  let entriesLeft = limits.maxEntries ?? SCAN_MAX_ENTRIES;
  const maxFiles = limits.maxFiles ?? SCAN_MAX_FILES;
  const files: FigFile[] = [];
  const visited = new Set<string>();

  for (const workspace of workspaces) {
    let level = [workspace.path];
    for (let depth = 0; depth <= maxDepth && level.length > 0; depth++) {
      const next: string[] = [];
      for (const dir of level) {
        if (visited.has(dir)) continue;
        visited.add(dir);
        const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
          if (entriesLeft-- <= 0 || files.length >= maxFiles) return files;
          const path = join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
            next.push(path);
          } else if (entry.isFile() && isFig(entry.name)) {
            const info = await stat(path).catch(() => undefined);
            if (info) files.push({ path, size: info.size, mtimeMs: info.mtimeMs });
          }
        }
      }
      level = next;
    }
  }
  return files;
};

export const mcpRoots = async (
  home: string,
  workspaces: readonly Workspace[],
): Promise<string[]> => {
  const roots = [await realpath(home)];
  for (const { path } of workspaces) {
    if (!roots.some((root) => isInside(root, path))) roots.push(path);
  }
  return roots;
};
