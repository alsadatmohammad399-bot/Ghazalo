/**
 * Boot recovery for phones that keep an old cached copy of the app, or that lose the
 * network while the app is starting.
 *
 * Three failure modes leave a visitor stuck on the loading screen forever:
 *  1. A lazy chunk (or the entry chunk) fails to load because the deploy replaced the
 *     hashed file names. Vite fires `vite:preloadError` on window for that.
 *  2. A service worker keeps serving an old bundle, so the running code never matches
 *     the deployed one.
 *  3. The loading screen stays mounted because a startup promise never settles.
 *
 * Each path triggers at most one clean recovery per tab session: drop the service
 * worker and caches, then reload. The guards make a reload loop impossible.
 */

const LOADER_KEY = 'gz_boot_loader_recovered';
const SW_KEY = 'gz_boot_sw_reloaded';

function readFlag(key: string): boolean {
  try {
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function setFlag(key: string): void {
  try {
    sessionStorage.setItem(key, '1');
  } catch {
    /* storage blocked: skip the guard rather than crash */
  }
}

/** True when an error came from a bundle chunk the deploy already replaced. */
export function isChunkLoadError(message: string): boolean {
  const m = (message || '').toLowerCase();
  return (
    m.includes('failed to fetch dynamically imported module') ||
    m.includes('error loading dynamically imported module') ||
    m.includes('importing a module script failed') ||
    m.includes('chunkloaderror') ||
    m.includes('loading chunk')
  );
}

/** Drop every service worker and cache, then reload once per tab session. */
export async function hardReloadOnce(): Promise<void> {
  await hardReload(LOADER_KEY);
}

/** Drop every service worker and cache, then reload once. */
async function hardReload(key: string): Promise<void> {
  if (readFlag(key)) return;
  setFlag(key);
  try {
    const regs = await navigator.serviceWorker?.getRegistrations?.();
    await Promise.all((regs || []).map((r) => r.unregister()));
  } catch {
    /* ignore */
  }
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    /* ignore */
  }
  try {
    window.location.reload();
  } catch {
    /* ignore */
  }
}

export function installBootRecovery(): void {
  // 1. A chunk failed to load: the deployed build no longer has this file.
  window.addEventListener('vite:preloadError', () => {
    void hardReload(LOADER_KEY);
  });

  // 2. A new service worker took over while this page still runs old code.
  try {
    if ('serviceWorker' in navigator) {
      let hadController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) {
          // First install: this page already runs the current build.
          hadController = true;
          return;
        }
        if (readFlag(SW_KEY)) return;
        setFlag(SW_KEY);
        try {
          window.location.reload();
        } catch {
          /* ignore */
        }
      });
      // Ask for a fresh worker as soon as the app boots, instead of waiting for the
      // browser's own update check.
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.update().catch(() => undefined))))
        .catch(() => undefined);
    }
  } catch {
    /* ignore */
  }

  // 3. The loading screen is still on screen after 20s: the startup never finished.
  const armLoaderWatchdog = () => {
    window.setTimeout(() => {
      if (document.querySelector('[data-gz-boot-loader]')) {
        void hardReload(LOADER_KEY);
      }
    }, 20000);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', armLoaderWatchdog, { once: true });
  } else {
    armLoaderWatchdog();
  }
}
