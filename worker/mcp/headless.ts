import { HEADLESS_CACHE_SIZE } from './constants.ts';
import { type DiskFile, readDiskFile } from './files.ts';
import type { HeadlessDocument, McpRuntime } from './runtime-api.ts';

export type LoadedDocument = {
  path: string;
  document: HeadlessDocument;
  /** The hash of the file on disk this document matches. */
  hash: string;
  mode: number;
};

export const createHeadlessCache = (
  runtime: Pick<McpRuntime, 'loadDocument'>,
  blank: () => Promise<Uint8Array>,
  limit = HEADLESS_CACHE_SIZE,
) => {
  const entries = new Map<string, LoadedDocument>();
  const busy = new Map<string, LoadedDocument>();

  const drop = (path: string): void => {
    const entry = entries.get(path);
    if (!entry) return;
    entries.delete(path);
    if (busy.get(path) !== entry) entry.document.dispose();
  };

  const evict = (): void => {
    for (const path of entries.keys()) {
      if (entries.size <= limit) break;
      if (!busy.has(path)) drop(path);
    }
  };

  const load = async (path: string, file?: DiskFile): Promise<LoadedDocument> => {
    const disk = file ?? (await readDiskFile(path));
    const cached = entries.get(path);
    if (cached?.hash === disk.hash) {
      entries.delete(path);
      entries.set(path, cached);
      return cached;
    }
    drop(path);
    const bytes = disk.bytes.byteLength === 0 ? await blank() : disk.bytes;
    const document = await runtime.loadDocument(bytes, path);
    const entry = { path, document, hash: disk.hash, mode: disk.mode };
    entries.set(path, entry);
    return entry;
  };

  /** Lends the document for `path` to `use`, keeping it loaded meanwhile. */
  const use = async <T>(
    path: string,
    task: (entry: LoadedDocument) => Promise<T>,
    file?: DiskFile,
  ): Promise<T> => {
    const entry = await load(path, file);
    busy.set(path, entry);
    try {
      return await task(entry);
    } finally {
      busy.delete(path);
      if (entries.get(path) !== entry) entry.document.dispose();
      evict();
    }
  };

  return {
    use,
    drop,
    peek: (path: string): LoadedDocument | undefined => entries.get(path),
    clear: (): void => {
      for (const path of [...entries.keys()]) drop(path);
    },
  };
};

export type HeadlessCache = ReturnType<typeof createHeadlessCache>;
