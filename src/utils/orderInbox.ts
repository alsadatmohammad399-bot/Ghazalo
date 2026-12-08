import type { Order, OrderStatus } from '../types';
import { ownerFetch } from './storeRegistry';

/** Customer side: send an order made from a shared menu link to the restaurant's inbox. */
export async function postPublicOrder(shopId: string, order: Order, keepalive = false): Promise<boolean> {
  try {
    const r = await fetch(`/api/orders/${encodeURIComponent(shopId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(order),
      ...(keepalive ? { keepalive: true } : {}),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** Customer side: the customer tapped the WhatsApp send button, so the order becomes a real (new) order. */
export async function confirmOrderWhatsappSent(shopId: string, orderId: string): Promise<boolean> {
  try {
    const r = await fetch(`/api/orders/${encodeURIComponent(shopId)}/${encodeURIComponent(orderId)}/wa-sent`, { method: 'POST' });
    return r.ok;
  } catch {
    return false;
  }
}

/** Customer side: attach the Vodafone Cash transfer reference and/or screenshot to the held order. */
export async function postPaymentProof(shopId: string, orderId: string, ref: string, imageB64?: string): Promise<{ ok: boolean; proof?: string }> {
  try {
    const r = await fetch(`/api/orders/${encodeURIComponent(shopId)}/${encodeURIComponent(orderId)}/payment-proof`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref, contentType: 'image/jpeg', data: imageB64 || '' }),
    });
    if (!r.ok) return { ok: false };
    const j = (await r.json()) as { proof?: string };
    return { ok: true, proof: j.proof };
  } catch {
    return { ok: false };
  }
}

/** Restaurant side: cheap check that only returns a counter. */
export async function fetchOrderSeq(shopId: string): Promise<number | null> {
  const res = await ownerFetch(`/api/orders/${encodeURIComponent(shopId)}?seqOnly=1`);
  if (!res.ok) return null;
  try {
    const j = (await res.response.json()) as { seq?: number };
    return typeof j.seq === 'number' ? j.seq : null;
  } catch {
    return null;
  }
}

export async function fetchInboxOrders(
  shopId: string
): Promise<{ orders: Order[]; seq: number; resetAt: number } | null> {
  const res = await ownerFetch(`/api/orders/${encodeURIComponent(shopId)}`);
  if (!res.ok) return null;
  try {
    const j = (await res.response.json()) as { orders?: Order[]; seq?: number; resetAt?: number };
    return {
      orders: Array.isArray(j.orders) ? j.orders : [],
      seq: Number(j.seq || 0),
      resetAt: Number(j.resetAt || 0),
    };
  } catch {
    return null;
  }
}

/** Restaurant side: record a cashier (POS) sale in the server inbox so every device sees it. */
export async function postPosOrder(shopId: string, order: Order): Promise<boolean> {
  const res = await ownerFetch(`/api/orders/${encodeURIComponent(shopId)}/pos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(order),
  });
  return res.ok;
}

export async function pushOrderStatus(shopId: string, orderId: string, status: OrderStatus): Promise<void> {
  // Local state is already updated; the next poll reconciles if this fails.
  await ownerFetch(`/api/orders/${encodeURIComponent(shopId)}/${encodeURIComponent(orderId)}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

// ---- Order alert sound -------------------------------------------------
// Browsers block audio until the user touches the page once. We keep ONE shared
// AudioContext, unlock it on the first tap/click/key, and expose its state so the
// dashboard can show a visible "sound on" indicator.
let sharedCtx: AudioContext | null = null;
let soundReady = false;
const soundListeners = new Set<() => void>();

function emitSound() {
  soundListeners.forEach((fn) => fn());
}

export function subscribeSoundState(fn: () => void): () => void {
  soundListeners.add(fn);
  return () => {
    soundListeners.delete(fn);
  };
}

export function isSoundReady(): boolean {
  return soundReady;
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedCtx) return sharedCtx;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    sharedCtx = new Ctx();
  } catch {
    return null;
  }
  sharedCtx.onstatechange = () => {
    const ok = sharedCtx?.state === 'running';
    if (ok !== soundReady) {
      soundReady = ok;
      emitSound();
    }
  };
  return sharedCtx;
}

/** Call from a user gesture. Resumes the audio engine and plays a silent tick to fully unlock iOS. */
export function unlockOrderSound(): void {
  const ctx = getCtx();
  if (!ctx) return;
  const finish = () => {
    try {
      const b = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }
    const ok = ctx.state === 'running';
    if (ok !== soundReady) {
      soundReady = ok;
      emitSound();
    }
  };
  if (ctx.state === 'running') finish();
  else void ctx.resume().then(finish, finish);
}

if (typeof window !== 'undefined') {
  const arm = () => {
    unlockOrderSound();
    if (soundReady) {
      ['pointerdown', 'touchend', 'click', 'keydown'].forEach((e) => window.removeEventListener(e, arm, true));
    }
  };
  ['pointerdown', 'touchend', 'click', 'keydown'].forEach((e) => window.addEventListener(e, arm, true));
}

/** Loud, clear 3-note chime (twice) plus vibration. Safe to call anytime; silent only if the browser still blocks audio. */
export function playOrderBeep(): void {
  // Browsers keep audio locked until the first tap. If it is still locked, at least flash the tab title.
  try {
    if (!soundReady && typeof document !== 'undefined') {
      const base = document.title;
      const msgs = ['🔔 طلب جديد!', base];
      let i = 0;
      const t = window.setInterval(() => {
        document.title = msgs[i++ % 2];
        if (i > 20) { window.clearInterval(t); document.title = base; }
      }, 800);
      const stop = () => { window.clearInterval(t); document.title = base; window.removeEventListener('pointerdown', stop, true); };
      window.addEventListener('pointerdown', stop, true);
    }
  } catch {
    // best effort
  }
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([250, 120, 250, 120, 400]);
    }
  } catch {
    // vibration is best effort
  }
  try {
    const ctx = getCtx();
    if (!ctx) return;
    const run = () => {
      const master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
      const notes = [880, 1109, 1319];
      [0, 0.9].forEach((offset) => {
        notes.forEach((f, i) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.type = 'triangle';
          o.frequency.value = f;
          o.connect(g);
          g.connect(master);
          const t = ctx.currentTime + offset + i * 0.22;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.9, t + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
          o.start(t);
          o.stop(t + 0.32);
        });
      });
    };
    if (ctx.state === 'running') run();
    else void ctx.resume().then(run, () => undefined);
  } catch {
    // sound is best effort
  }
}
