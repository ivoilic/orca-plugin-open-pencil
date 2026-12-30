import { getHost } from './host.ts';

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** The address Orca may open for `href`, or undefined for an in-page or unsupported link. */
export const externalLinkTarget = (href: string, base: string): string | undefined => {
  let url: URL;
  let page: URL;
  try {
    page = new URL(base);
    url = new URL(href, page);
  } catch {
    return undefined;
  }
  if (!EXTERNAL_PROTOCOLS.has(url.protocol)) return undefined;
  if (url.protocol !== 'mailto:' && url.origin === page.origin) return undefined;
  return url.href;
};

export const openExternal = async (url: string): Promise<void> => {
  const target = externalLinkTarget(url, window.location.href);
  const shell = getHost()?.shell;
  if (!target || !shell) return;
  try {
    await shell.openExternal(target);
  } catch (error) {
    console.warn('[orca] Could not open link', error);
  }
};

const anchorOf = (event: Event): HTMLAnchorElement | SVGAElement | undefined =>
  event
    .composedPath()
    .find(
      (item): item is HTMLAnchorElement | SVGAElement =>
        item instanceof HTMLAnchorElement || item instanceof SVGAElement,
    );

const hrefOf = (anchor: HTMLAnchorElement | SVGAElement): string | null =>
  anchor.getAttribute('href') ?? anchor.getAttribute('xlink:href');

/** Sends clicks on external anchors to Orca, after the anchor's own handlers. */
export const interceptExternalLinks = (): (() => void) => {
  const handle = (event: MouseEvent): void => {
    if (event.defaultPrevented) return;
    if (event.type === 'auxclick' && event.button !== 1) return;
    const anchor = anchorOf(event);
    if (!anchor || anchor.hasAttribute('download')) return;
    const href = hrefOf(anchor);
    if (!href || href.startsWith('#')) return;
    const target = externalLinkTarget(href, window.location.href);
    if (!target) return;
    event.preventDefault();
    void openExternal(target);
  };
  window.addEventListener('click', handle);
  window.addEventListener('auxclick', handle);
  return () => {
    window.removeEventListener('click', handle);
    window.removeEventListener('auxclick', handle);
  };
};
