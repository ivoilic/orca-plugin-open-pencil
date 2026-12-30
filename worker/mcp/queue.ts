import type { RpcContext } from './runtime-api.ts';

/** Runs calls for one key one at a time, in arrival order. */
export const createQueues = () => {
  const tails = new Map<string, Promise<void>>();

  const run = async <T>(key: string, context: RpcContext, task: () => Promise<T>): Promise<T> => {
    const { signal } = context;
    signal.throwIfAborted();
    context.turn('queued');
    const previous = tails.get(key) ?? Promise.resolve();
    let release = (): void => undefined;
    const mine = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => mine);
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const onAbort = (): void => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
        void previous.then(() => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        });
      });
      signal.throwIfAborted();
      context.turn('started');
      return await task();
    } finally {
      release();
    }
  };

  return { run };
};
