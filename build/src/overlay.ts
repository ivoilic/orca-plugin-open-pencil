type Styles = Partial<CSSStyleDeclaration>;

const LAYER = '10000';

export const createElement = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  styles: Styles = {},
  text?: string,
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  Object.assign(element.style, styles);
  if (text !== undefined) element.textContent = text;
  return element;
};

export const createButton = (
  label: string,
  onClick: () => void,
  primary = true,
): HTMLButtonElement => {
  const button = createElement(
    'button',
    {
      padding: '6px 12px',
      border: primary ? 'none' : '1px solid var(--color-border, #3a3a3a)',
      borderRadius: '6px',
      background: primary ? 'var(--color-accent, #2563eb)' : 'transparent',
      color: primary ? 'var(--color-on-accent, #fff)' : 'inherit',
      font: 'inherit',
      cursor: 'pointer',
      flexShrink: '0',
      maxWidth: '320px',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    },
    label,
  );
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
};

let stack: HTMLElement | undefined;

const bannerStack = (): HTMLElement => {
  if (stack?.isConnected) return stack;
  stack = createElement('div', {
    position: 'fixed',
    right: '16px',
    bottom: '72px',
    zIndex: LAYER,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: '8px',
    pointerEvents: 'none',
  });
  document.body.append(stack);
  return stack;
};

/** A small floating panel in the bottom-right corner. Returns a function that removes it. */
export const showBanner = (children: HTMLElement[]): (() => void) => {
  const banner = createElement('div', {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px',
    maxWidth: 'min(480px, calc(100vw - 32px))',
    boxSizing: 'border-box',
    border: '1px solid var(--color-border, #3a3a3a)',
    borderRadius: '8px',
    background: 'var(--color-panel, #2a2a2a)',
    color: 'var(--color-surface, #f0f0f0)',
    boxShadow: '0 8px 24px rgb(0 0 0 / 0.25)',
    font: '13px/1.4 system-ui, sans-serif',
    pointerEvents: 'auto',
  });
  banner.setAttribute('role', 'status');
  // Keeps an open modal from treating a press here as a press outside it.
  banner.addEventListener('pointerdown', (event) => event.stopPropagation());
  banner.append(...children);
  bannerStack().append(banner);
  return () => banner.remove();
};

export const createBannerText = (text: string): HTMLElement =>
  createElement('span', { padding: '0 4px' }, text);

/** Covers the editor and keeps input away from it. Returns a function that removes it. */
export const showBlockingError = (title: string, detail: string): (() => void) => {
  const overlay = createElement('div', {
    position: 'fixed',
    inset: '0',
    zIndex: LAYER,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    padding: '32px',
    background: 'var(--color-canvas, #1e1e1e)',
    color: 'var(--color-surface, #f0f0f0)',
    font: '14px/1.5 system-ui, sans-serif',
    textAlign: 'center',
    pointerEvents: 'auto',
  });
  overlay.setAttribute('role', 'alert');
  overlay.append(
    createElement('strong', { fontSize: '16px' }, title),
    createElement(
      'span',
      { color: 'var(--color-muted, #a6a6a6)', maxWidth: '560px', overflowWrap: 'anywhere' },
      detail,
    ),
  );
  const app = document.getElementById('app');
  if (app) app.inert = true;
  const blockKeys = (event: KeyboardEvent): void => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'c') return;
    event.stopImmediatePropagation();
  };
  window.addEventListener('keydown', blockKeys, true);
  document.body.append(overlay);
  return () => {
    window.removeEventListener('keydown', blockKeys, true);
    if (app) app.inert = false;
    overlay.remove();
  };
};
