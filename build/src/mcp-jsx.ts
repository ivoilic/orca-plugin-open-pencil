import type { JsxResult } from './mcp-wire.ts';

/** Where `buildComponent` looks for Design JSX the worker evaluated. */
export const JSX_HOOK = Symbol.for('orca.openpencil.design-jsx');

type JsxComponent = () => unknown;
type JsxHook = (source: string, warnings: string[]) => JsxComponent;

export type JsxScope = {
  has: (source: string) => boolean;
  add: (results: readonly JsxResult[]) => void;
  /**
   * Runs `plan`, which must change nothing, and returns the sources it asked for that this scope
   * lacks. Missing sources yield an empty frame meanwhile, so planning reaches every source.
   */
  collect: (plan: () => unknown) => Promise<string[]>;
  /** Fetches the sources this scope lacks and fails if any stay missing. */
  require: (
    sources: readonly string[],
    fetch: (sources: string[]) => Promise<JsxResult[]>,
  ) => Promise<void>;
  /** The first source the call asked for and did not find. */
  missed: () => Error | undefined;
  release: () => void;
};

const PREVIEW_CHARS = 120;
/** The worker takes at most 1,000 sources in one request. */
const FETCH_BATCH = 1_000;

const missingError = (source: string): Error => {
  const preview = source.length > PREVIEW_CHARS ? `${source.slice(0, PREVIEW_CHARS)}…` : source;
  return new Error(
    `Design JSX was not evaluated for this call, and the Orca editor cannot evaluate it: ${preview}`,
  );
};

const placeholder = (): unknown => ({ type: 'frame', props: {}, children: [] });

export const openJsxScope = (
  decode: (encoded: unknown) => unknown,
  initial: readonly JsxResult[] = [],
): JsxScope => {
  const results = new Map<string, JsxResult>();
  let missing: Set<string> | undefined;
  let missed: Error | undefined;

  const add = (entries: readonly JsxResult[]): void => {
    for (const entry of entries) results.set(entry.source, entry);
  };
  add(initial);

  const hook: JsxHook = (source, warnings) => {
    const entry = results.get(source);
    if (missing) {
      if (!entry) missing.add(source);
      if (!entry || 'error' in entry) return placeholder;
      return () => decode(entry.tree);
    }
    if (!entry) {
      const error = missingError(source);
      missed ??= error;
      throw error;
    }
    if ('error' in entry) throw new Error(entry.error);
    warnings.push(...entry.warnings);
    return () => decode(entry.tree);
  };

  Reflect.set(globalThis, JSX_HOOK, hook);

  return {
    has: (source) => results.has(source),
    add,
    collect: async (plan) => {
      const found = new Set<string>();
      missing = found;
      try {
        await plan();
      } catch {
        // The real call reports what planning could not do.
      } finally {
        missing = undefined;
      }
      return [...found];
    },
    require: async (sources, fetch) => {
      const wanted = [...new Set(sources)].filter((source) => !results.has(source));
      if (wanted.length === 0) return;
      for (let start = 0; start < wanted.length; start += FETCH_BATCH) {
        add(await fetch(wanted.slice(start, start + FETCH_BATCH)));
      }
      const absent = wanted.find((source) => !results.has(source));
      if (absent !== undefined) throw missingError(absent);
    },
    missed: () => missed,
    release: () => {
      if (Reflect.get(globalThis, JSX_HOOK) === hook) Reflect.deleteProperty(globalThis, JSX_HOOK);
    },
  };
};
