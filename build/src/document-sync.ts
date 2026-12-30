export type OrcaDisposable = { dispose(): void };

export type OrcaEditorContent =
  { kind: 'text'; text: string } | { kind: 'bytes'; bytes: ArrayBuffer };

export type OrcaDocumentSession<T> = {
  readonly value: T;
  readonly readOnly: boolean;
  change(next: T): void;
  flush(): Promise<void>;
  onReplace(handler: (value: T) => void): OrcaDisposable;
  dispose(): void;
};

export type OrcaDocumentSessionOptions<T> = {
  decode: (content: OrcaEditorContent) => T;
  encode: (value: T) => OrcaEditorContent;
  debounceMs?: number;
};

/** The part of `window.orca` that document sync uses. */
export type OrcaDocumentHost = {
  on(event: 'editor.flush', handler: (payload: undefined) => unknown): OrcaDisposable;
  readonly document?: {
    session<T>(options: OrcaDocumentSessionOptions<T>): Promise<OrcaDocumentSession<T>>;
  };
};

export type DocumentSyncOptions = {
  orca: OrcaDocumentHost;
  /** Serializes the current editor state. */
  exportDocument: () => Promise<Uint8Array>;
  /** Loads an outside change into the editor. */
  replaceDocument: (bytes: Uint8Array) => Promise<void>;
  /**
   * Optional initial load. While it runs, `markChanged` is ignored and outside changes wait
   * for it to finish. `createDocumentSync` resolves without waiting for it.
   */
  loadDocument?: (bytes: Uint8Array) => Promise<void>;
  /** Debounce before exporting, in milliseconds. */
  delayMs?: number;
  /** How long a flush waits for an export before returning, in milliseconds. */
  flushBudgetMs?: number;
  onError?: (error: unknown) => void;
  onPendingChange?: (pending: boolean) => void;
  /** Reports the bytes Orca holds: the initial ones, each outside change and each delivered export. */
  onHeldBytes?: (bytes: Uint8Array) => void;
};

export type DocumentSync = {
  readonly initialBytes: Uint8Array;
  /** True for a zero-length file. */
  readonly isEmpty: boolean;
  readonly readOnly: boolean;
  /** Reports a user edit in the editor. */
  markChanged: () => void;
  /** Exports pending edits now and waits up to `flushBudgetMs`. */
  flush: () => Promise<void>;
  dispose: () => void;
};

const DEFAULT_DELAY_MS = 150;
const DEFAULT_FLUSH_BUDGET_MS = 800;

// Orca calls decode again after every accepted edit, so this only unwraps the buffer.
const decode = (content: OrcaEditorContent): ArrayBuffer => {
  if (content.kind !== 'bytes') {
    throw new TypeError(`Expected a bytes document, received ${content.kind}`);
  }
  return content.bytes;
};

const encode = (bytes: ArrayBuffer): OrcaEditorContent => ({ kind: 'bytes', bytes });

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
};

const toBytes = (buffer: ArrayBuffer): Uint8Array => new Uint8Array(buffer.slice(0));

export const createDocumentSync = async (options: DocumentSyncOptions): Promise<DocumentSync> => {
  const {
    orca,
    exportDocument,
    replaceDocument,
    loadDocument,
    delayMs = DEFAULT_DELAY_MS,
    flushBudgetMs = DEFAULT_FLUSH_BUDGET_MS,
    onError,
    onPendingChange,
    onHeldBytes,
  } = options;

  const documentApi = orca.document;
  if (!documentApi) {
    throw new Error('Orca document API is unavailable');
  }

  let handleFlush: () => Promise<void> = async () => {};
  const flushSubscription = orca.on('editor.flush', () => handleFlush());

  let doc: OrcaDocumentSession<ArrayBuffer>;
  try {
    doc = await documentApi.session<ArrayBuffer>({ decode, encode, debounceMs: 0 });
  } catch (error) {
    flushSubscription.dispose();
    throw error;
  }

  const initialBytes = toBytes(doc.value);

  let disposed = false;
  let dirty = false;
  let undelivered = false;
  let exporting = false;
  let pending = false;
  let generation = 0;
  let failures = 0;
  let flushing = 0;
  let replacing = false;
  let blocked = false;
  let queuedReplacement: ArrayBuffer | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let exported: Uint8Array | undefined;

  const report = (error: unknown): void => {
    try {
      onError?.(error);
    } catch (callbackError) {
      console.error(callbackError);
    }
  };

  const held = (bytes: Uint8Array): void => {
    try {
      onHeldBytes?.(bytes);
    } catch (error) {
      report(error);
    }
  };

  const updatePending = (): void => {
    const next = !disposed && (dirty || undelivered || exporting);
    if (next === pending) return;
    pending = next;
    try {
      onPendingChange?.(next);
    } catch (error) {
      report(error);
    }
  };

  const clearTimer = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const canSync = (): boolean => !disposed && !replacing && !blocked && !doc.readOnly;

  const isCurrent = (started: number): boolean => !disposed && started === generation;

  const deliver = async (started: number): Promise<boolean> => {
    try {
      await doc.flush();
      if (isCurrent(started)) {
        undelivered = false;
        if (exported) held(exported);
        exported = undefined;
      }
      return true;
    } catch (error) {
      if (disposed) return false;
      report(error);
      if (!isCurrent(started)) return true;
      failures += 1;
      return false;
    }
  };

  const exportOnce = async (): Promise<boolean> => {
    const started = generation;
    dirty = false;
    exporting = true;
    let bytes: Uint8Array;
    try {
      bytes = await exportDocument();
    } catch (error) {
      if (!isCurrent(started)) return true;
      exporting = false;
      const editedMeanwhile = dirty;
      dirty = true;
      failures += 1;
      report(error);
      if (editedMeanwhile && flushing === 0 && timer === undefined) schedule();
      return false;
    }
    if (!isCurrent(started)) return true;
    exporting = false;
    if (!canSync()) return false;
    doc.change(toArrayBuffer(bytes));
    exported = bytes;
    undelivered = true;
    const delivered = await deliver(started);
    if (!delivered && dirty && flushing === 0 && timer === undefined) schedule();
    return delivered;
  };

  const run = async (): Promise<void> => {
    while (canSync()) {
      if (dirty) {
        if (timer !== undefined && flushing === 0) return;
        if (!(await exportOnce())) return;
      } else if (undelivered) {
        if (!(await deliver(generation))) return;
      } else {
        return;
      }
    }
  };

  const start = (): Promise<void> => {
    running ??= (async () => {
      await Promise.resolve();
      try {
        await run();
      } finally {
        running = undefined;
        updatePending();
      }
    })();
    return running;
  };

  const schedule = (): void => {
    clearTimer();
    timer = setTimeout(() => {
      timer = undefined;
      if (canSync()) void start();
    }, delayMs);
  };

  const markChanged = (): void => {
    if (!canSync()) return;
    dirty = true;
    updatePending();
    if (flushing > 0 && running) return;
    schedule();
  };

  const drain = async (): Promise<void> => {
    const failuresBefore = failures;
    flushing += 1;
    try {
      clearTimer();
      if (running) await running;
      if (failures === failuresBefore && canSync() && (dirty || undelivered)) {
        clearTimer();
        await start();
      }
    } finally {
      flushing -= 1;
      if (
        flushing === 0 &&
        dirty &&
        !running &&
        timer === undefined &&
        failures === failuresBefore &&
        canSync()
      ) {
        schedule();
      }
    }
  };

  const flush = async (): Promise<void> => {
    if (disposed || doc.readOnly) return;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const budget = new Promise<void>((resolve) => {
      timeout = setTimeout(resolve, flushBudgetMs);
    });
    try {
      await Promise.race([drain(), budget]);
    } finally {
      clearTimeout(timeout);
    }
  };

  const applyLoads = async (
    first: Uint8Array,
    loader: (bytes: Uint8Array) => Promise<void>,
  ): Promise<void> => {
    replacing = true;
    let bytes: Uint8Array | undefined = first;
    let load = loader;
    while (bytes && !disposed) {
      try {
        await load(bytes);
        blocked = false;
      } catch (error) {
        // The editor may still show the previous document, so it must not be written back.
        blocked = true;
        if (!disposed) report(error);
      }
      bytes = queuedReplacement ? toBytes(queuedReplacement) : undefined;
      queuedReplacement = undefined;
      load = replaceDocument;
    }
    replacing = false;
  };

  const replaceSubscription = doc.onReplace((next) => {
    if (disposed) return;
    generation += 1;
    dirty = false;
    undelivered = false;
    exported = undefined;
    exporting = false;
    clearTimer();
    if (onHeldBytes) held(new Uint8Array(next));
    updatePending();
    if (replacing) {
      queuedReplacement = next;
      return;
    }
    void applyLoads(toBytes(next), replaceDocument);
  });

  handleFlush = flush;
  held(initialBytes);

  if (loadDocument) {
    void applyLoads(initialBytes.slice(), loadDocument);
  }

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    clearTimer();
    queuedReplacement = undefined;
    flushSubscription.dispose();
    replaceSubscription.dispose();
    doc.dispose();
    updatePending();
  };

  return {
    initialBytes,
    isEmpty: initialBytes.byteLength === 0,
    get readOnly() {
      return doc.readOnly;
    },
    markChanged,
    flush,
    dispose,
  };
};
