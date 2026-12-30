import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'packages/design-jsx/src/render/index.ts',
  edits: [
    {
      find: `export function buildComponent(jsxString: string, warnings: string[] = []): React.ComponentType {
`,
      replace: `/** Design JSX the Orca worker evaluated, which \`src/orca/mcp-jsx.ts\` registers for a call. */
type OrcaJsxHook = (source: string, warnings: string[]) => () => unknown

export function buildComponent(jsxString: string, warnings: string[] = []): React.ComponentType {
  const orcaJsx = Reflect.get(globalThis, Symbol.for('orca.openpencil.design-jsx')) as
    | OrcaJsxHook
    | undefined
  if (orcaJsx) return orcaJsx(jsxString, warnings) as React.ComponentType
`,
    },
  ],
};
