const BANNER_ID = 'orca-unsaved-banner';
const STYLE_ID = 'orca-unsaved-layout';

const saveChord = (): string => (/Mac|iPhone|iPad|iPod/.test(navigator.platform) ? '⌘S' : 'Ctrl+S');

const ensureLayout = (): void => {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    html, body { height: 100%; }
    body { display: flex; flex-direction: column; }
    #app { flex: 1 1 auto; min-height: 0; overflow: hidden; }
    [data-test-id='editor-root'] { height: 100% !important; width: 100% !important; }
  `;
  document.head.append(style);
};

export type UnsavedBanner = {
  setPending: (pending: boolean) => void;
  setUnsaved: (unsaved: boolean) => void;
  dispose: () => void;
};

/** Thin top strip for unsaved work, sitting above the editor chrome. */
export const createUnsavedBanner = (): UnsavedBanner => {
  ensureLayout();
  let pending = false;
  let unsaved = false;
  let banner: HTMLElement | undefined;

  const paint = (): void => {
    const show = pending || unsaved;
    if (!show) {
      banner?.remove();
      banner = undefined;
      return;
    }
    if (!banner) {
      banner = document.createElement('div');
      banner.id = BANNER_ID;
      banner.setAttribute('role', 'status');
      banner.style.cssText = [
        'box-sizing:border-box',
        'display:flex',
        'align-items:center',
        'flex:0 0 auto',
        'padding:8px 16px',
        'border-bottom:1px solid rgb(59 130 246 / 0.35)',
        'background:rgb(37 99 235 / 0.28)',
        'color:var(--color-surface, var(--orca-foreground, #f5f5f5))',
        'font:500 12px/1.4 system-ui, sans-serif',
      ].join(';');
      const text = document.createElement('span');
      text.style.minWidth = '0';
      banner.append(text);
      document.body.prepend(banner);
    }
    const text = banner.querySelector('span');
    if (text) text.textContent = `This design has unsaved changes. Save with ${saveChord()}.`;
  };

  return {
    setPending: (next) => {
      pending = next;
      paint();
    },
    setUnsaved: (next) => {
      unsaved = next;
      paint();
    },
    dispose: () => {
      pending = false;
      unsaved = false;
      paint();
      document.getElementById(STYLE_ID)?.remove();
    },
  };
};
