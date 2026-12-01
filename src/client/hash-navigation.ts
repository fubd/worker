function scrollToSection(id: string, behavior: ScrollBehavior): boolean {
  const section = document.getElementById(id);
  if (!section) return false;
  section.scrollIntoView({ behavior, block: 'start' });
  return true;
}

function replaceHash(id: string): void {
  const next = new URL(window.location.href);
  next.hash = id;
  window.history.replaceState(window.history.state, '', next);
  const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'auto'
    : 'smooth';
  scrollToSection(id, behavior);
}

export function installHashNavigation(): void {
  if (document.documentElement.dataset.hashNavigation === 'ready') return;
  window.addEventListener('hashchange', restoreLocationHash);
  document.addEventListener(
    'click',
    (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>('a[href^="#"]');
      const hash = anchor?.getAttribute('href')?.slice(1);
      if (!hash) return;
      event.preventDefault();
      replaceHash(hash);
    },
    { capture: true },
  );
  document.documentElement.dataset.hashNavigation = 'ready';
}

export function restoreLocationHash(): void {
  if (!window.location.hash) return;
  let id: string;
  try {
    id = decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return;
  }
  window.requestAnimationFrame(() => scrollToSection(id, 'auto'));
}
