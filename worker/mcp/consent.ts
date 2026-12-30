import { extname, relative } from 'node:path';

import { DOCUMENT_TOOLS } from './constants.ts';
import { canonicalPath, isFig, isInGitDir } from './files.ts';
import type { PathRequest } from './runtime-api.ts';
import { type WorkspaceHost, localWorkspaces, workspaceOf } from './workspaces.ts';

const MIME_EXTENSIONS: Record<string, readonly string[]> = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
  'image/gif': ['.gif'],
  'image/svg+xml': ['.svg'],
  'application/pdf': ['.pdf'],
  'application/json': ['.json'],
  'text/plain': ['.txt'],
};

const TOOL_EXTENSIONS: Record<string, readonly string[]> = {
  export_svg: ['.svg'],
  export_pdf: ['.pdf'],
  export_image: ['.png', '.jpg', '.jpeg', '.webp'],
  get_jsx: ['.jsx', '.tsx', '.txt'],
};

const IMAGE_INPUTS = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];

const exportExtensions = ({ tool, mimeType }: PathRequest): readonly string[] => {
  if (mimeType) return MIME_EXTENSIONS[mimeType.split(';')[0]?.trim().toLowerCase() ?? ''] ?? [];
  return TOOL_EXTENSIONS[tool] ?? [];
};

/** Allows files inside a local Orca workspace and returns the canonical path. */
export const createConsent = (host: WorkspaceHost) => {
  const check = async (request: PathRequest): Promise<string> => {
    const path = await canonicalPath(request.path);
    const workspace = workspaceOf(await localWorkspaces(host), path);
    if (!workspace || workspace.path === path) {
      throw new Error(`${request.path} is not inside a local Orca workspace`);
    }
    const extension = extname(path).toLowerCase();
    if (request.access === 'write' && isInGitDir(relative(workspace.path, path))) {
      throw new Error(`Refusing to write inside .git: ${request.path}`);
    }
    if (DOCUMENT_TOOLS.includes(request.tool)) {
      if (!isFig(path)) throw new Error(`${request.tool} works only with .fig files`);
      return path;
    }
    if (request.access === 'read') {
      if (request.tool === 'set_image_fill' && !IMAGE_INPUTS.includes(extension)) {
        throw new Error(`set_image_fill reads only image files: ${IMAGE_INPUTS.join(', ')}`);
      }
      return path;
    }
    if (isFig(path)) throw new Error(`${request.tool} cannot overwrite a .fig file`);
    const allowed = exportExtensions(request);
    if (allowed.length === 0) {
      throw new Error(`${request.tool} cannot write ${request.mimeType ?? 'this kind of file'}`);
    }
    if (!allowed.includes(extension)) {
      throw new Error(`${request.tool} writes only ${allowed.join(' or ')} files here`);
    }
    return path;
  };
  return check;
};

export type Consent = ReturnType<typeof createConsent>;
