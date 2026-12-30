export type SkillProvider = {
  id: string;
  displayName: string;
  /** Segments of the agent's home folder below the user's home. Skills live in `<home>/skills`. */
  homeSegments: readonly string[];
  /** Env var that relocates the agent's home folder. */
  homeEnv?: string;
};

/**
 * Agents that need their own global skill placement, from Orca's
 * `src/shared/skills/installation/skill-install-providers.ts`. Agents with no global segments
 * read `~/.agents/skills` directly and are left out.
 */
export const skillProviders: readonly SkillProvider[] = [
  {
    id: 'claude',
    displayName: 'Claude Code',
    homeSegments: ['.claude'],
    homeEnv: 'CLAUDE_CONFIG_DIR',
  },
  { id: 'cursor', displayName: 'Cursor', homeSegments: ['.cursor'] },
  { id: 'continue', displayName: 'Continue', homeSegments: ['.continue'] },
  { id: 'trae', displayName: 'Trae', homeSegments: ['.trae-cn'] },
  { id: 'grok', displayName: 'Grok', homeSegments: ['.grok'], homeEnv: 'GROK_HOME' },
  { id: 'aug', displayName: 'Augment', homeSegments: ['.augment'] },
  { id: 'zcode', displayName: 'ZCode', homeSegments: ['.zcode'] },
  {
    id: 'codebuddy',
    displayName: 'CodeBuddy',
    homeSegments: ['.codebuddy'],
    homeEnv: 'CODEBUDDY_CONFIG_DIR',
  },
  { id: 'kiro', displayName: 'Kiro', homeSegments: ['.kiro'], homeEnv: 'KIRO_HOME' },
  { id: 'antigravity', displayName: 'Antigravity', homeSegments: ['.gemini', 'config'] },
  {
    id: 'openclaude',
    displayName: 'OpenClaude',
    homeSegments: ['.openclaude'],
    homeEnv: 'OPENCLAUDE_CONFIG_DIR',
  },
];
