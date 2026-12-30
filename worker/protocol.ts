import type {
  JsxInput,
  JsxMoreInput,
  JsxOutput,
  PollInput,
  PollOutput,
  ReplyInput,
  StateInput,
} from './shared/mcp-protocol.ts';

export type SkillStatus = {
  installed: boolean;
  conflict?: string;
};

declare module 'orca' {
  interface PluginRequests {
    /** Installs the OpenPencil agent skill for this machine's agents. */
    'skill.install': { output: SkillStatus };
    /** Whether the plugin's agent skill is installed. */
    'skill.status': { output: SkillStatus };
    /** Registers an editor and waits for MCP calls. */
    'mcp.poll': { input: PollInput; output: PollOutput };
    /** Reports an editor's state between polls. */
    'mcp.state': { input: StateInput };
    /** One chunk of an editor's answer to an MCP call. */
    'mcp.reply': { input: ReplyInput };
    /** One chunk of Design JSX sources for the worker to evaluate. */
    'mcp.jsx': { input: JsxInput; output: JsxOutput };
    /** A later chunk of evaluated Design JSX. */
    'mcp.jsxMore': { input: JsxMoreInput; output: JsxOutput };
  }
}
