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
  }
}
