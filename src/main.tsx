import {createRoot} from 'react-dom/client';
import { restoreSessionFromBackups } from './utils/storeRegistry';
import { installBootRecovery } from './utils/bootRecovery';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Never leave a phone stuck on the loading screen: chunk-load failures, a stale service
// worker, or a startup promise that never settles all trigger one clean reload.
installBootRecovery();

(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};
const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

registerSW({
  immediate: true,
});

// A phone that keeps an old cached copy of the app: /api/health reports the id of the deployment
// that is live right now, and every boot records it. If the live id is not the one this browser
// recorded, the page is running a stale cached bundle: drop the service worker and caches, then
// reload once.
(async () => {
  try {
    if (sessionStorage.getItem('gz_fresh_reload') === 'done') return;
    const res = await fetch(`/api/health?t=${Date.now()}`, { cache: 'no-store' });
    const data = (await res.json().catch(() => null)) as { build?: string } | null;
    const live = String(data?.build || '');
    if (!live) return;
    const seen = localStorage.getItem('gz_build_id') || '';
    if (!seen) {
      localStorage.setItem('gz_build_id', live);
      return;
    }
    if (seen === live) return;
    // One reload attempt per build id, so a later deploy can still update this same tab.
    if (sessionStorage.getItem('gz_fresh_reload') === live) return;
    localStorage.setItem('gz_build_id', live);
    sessionStorage.setItem('gz_fresh_reload', live);
    const regs = await navigator.serviceWorker?.getRegistrations?.();
    await Promise.all((regs || []).map((r) => r.unregister()));
    if ('caches' in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
    window.location.reload();
  } catch {
    // never block the app
  }
})();

// When a newer service worker takes over an already-open page, reload so the page actually runs
// the new bundle instead of the one it booted with.
try {
  const hadController = Boolean(navigator.serviceWorker?.controller);
  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    if (!hadController) return;
    if (sessionStorage.getItem('gz_cc_reload')) return;
    sessionStorage.setItem('gz_cc_reload', '1');
    window.location.reload();
  });
} catch {
  // ignore
}

void restoreSessionFromBackups().finally(() => {
  createRoot(document.getElementById('root')!).render(<App />);
});

// Ask the browser to keep the saved owner session (login) even under storage pressure.
try { void navigator.storage?.persist?.(); } catch { /* ignore */ }
