import { buildComponent, createElement, resolveToTree } from '@open-pencil/design-jsx';
import { errorMessage, hasErrorCode } from '@open-pencil/std/errors';
import { Script } from 'node:vm';

import type { McpRuntime } from '../../worker/mcp/runtime-api.ts';
import { encodeJsxTree } from '../../worker/shared/jsx-codec.ts';

/** Stays well inside the 20 seconds an MCP call may take. */
const JSX_TIMEOUT_MS = 5_000;

const SLOT = Symbol.for('openpencil-orca.jsx');
// Running in this realm keeps the tree's objects plain, as the codec needs.
const runner = new Script(`globalThis[Symbol.for('openpencil-orca.jsx')]()`);

const withTimeout = <T>(evaluate: () => T): T => {
  let outcome: { value: T } | undefined;
  Reflect.set(globalThis, SLOT, () => {
    Reflect.deleteProperty(globalThis, SLOT);
    outcome = { value: evaluate() };
  });
  try {
    runner.runInThisContext({ timeout: JSX_TIMEOUT_MS });
  } catch (error) {
    if (hasErrorCode(error, 'ERR_SCRIPT_EXECUTION_TIMEOUT')) {
      throw new Error(`Design JSX took longer than ${JSX_TIMEOUT_MS / 1000} seconds to evaluate`);
    }
    throw error;
  } finally {
    Reflect.deleteProperty(globalThis, SLOT);
  }
  if (!outcome) throw new Error('Design JSX did not evaluate');
  return outcome.value;
};

export const evaluateJsx: McpRuntime['evaluateJsx'] = (source) => {
  try {
    return withTimeout(() => {
      const warnings: string[] = [];
      const tree = resolveToTree(createElement(buildComponent(source, warnings), null));
      // A null tree is left for the editor's caller to report in its own words.
      return { source, tree: encodeJsxTree(tree), warnings: [...new Set(warnings)] };
    });
  } catch (error) {
    return { source, error: errorMessage(error) };
  }
};
