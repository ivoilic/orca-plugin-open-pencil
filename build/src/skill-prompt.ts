import { errorText } from './files.ts';
import { getHost } from './host.ts';
import { createBannerText, createButton, showBanner } from './overlay.ts';

export const SKILL_PROMPT_KEY = 'openpencil-orca:skill-prompt-shown';

type SkillStatus = { installed: boolean; conflict?: string };

const parseStatus = (value: unknown): SkillStatus | undefined => {
  if (typeof value !== 'object' || value === null || !('installed' in value)) return undefined;
  if (typeof value.installed !== 'boolean') return undefined;
  const conflict = 'conflict' in value && typeof value.conflict === 'string' ? value.conflict : '';
  return conflict ? { installed: value.installed, conflict } : { installed: value.installed };
};

const storage = (): Storage | undefined => {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
};

/** Offers once per install to set up the agent skill. Returns a function that hides the offer. */
export const offerSkillInstall = (): (() => void) => {
  let disposed = false;
  let remove: (() => void) | undefined;

  const run = async (): Promise<void> => {
    const plugin = getHost()?.plugin;
    const store = storage();
    if (!plugin || !store || store.getItem(SKILL_PROMPT_KEY)) return;
    const status = parseStatus(await plugin.request<unknown>('skill.status'));
    if (!status || disposed || store.getItem(SKILL_PROMPT_KEY)) return;
    store.setItem(SKILL_PROMPT_KEY, '1');
    if (status.installed || status.conflict) return;

    const text = createBannerText('Install the OpenPencil agent skill for your coding agents?');
    const dismiss = createButton('Not now', () => remove?.(), false);
    const install = createButton('Install', () => {
      install.disabled = true;
      dismiss.disabled = true;
      text.textContent = 'Installing the OpenPencil agent skill…';
      plugin.request<unknown>('skill.install').then(
        (result) => {
          const outcome = parseStatus(result);
          if (outcome?.installed && !outcome.conflict) {
            remove?.();
            return;
          }
          fail(outcome?.conflict ?? 'The agent skill could not be installed.');
        },
        (error: unknown) => fail(`Could not install the agent skill: ${errorText(error)}`),
      );
    });
    const fail = (message: string): void => {
      text.textContent = message;
      install.remove();
      dismiss.disabled = false;
      dismiss.textContent = 'Dismiss';
    };
    remove = showBanner([text, install, dismiss]);
  };

  run().catch(() => undefined);
  return () => {
    disposed = true;
    remove?.();
  };
};
