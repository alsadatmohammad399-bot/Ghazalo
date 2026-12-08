import { useEffect, useRef } from 'react';

export function isLowEnd(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number };
  return (n.hardwareConcurrency || 8) <= 4 || (n.deviceMemory || 8) <= 2;
}

/** Runs a draw(ctx, t, W, H, low, px, py) loop on a fixed canvas: pauses when hidden, one still frame for reduced motion. */
export type DrawFn = (ctx: CanvasRenderingContext2D, t: number, W: number, H: number, low: boolean, px: number, py: number) => void;

export function useScene(draw: DrawFn, init?: (W: number, H: number, low: boolean) => void) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const low = isLowEnd();
    const still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const dpr = Math.min(window.devicePixelRatio || 1, low ? 1 : 1.5);
    let W = 0, H = 0, raf = 0, last = 0, px = 0, py = 0, tpx = 0, tpy = 0;
    const t0 = performance.now();
    const frameMs = low ? 1000 / 24 : 1000 / 40;
    const resize = () => {
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      init?.(W, H, low);
    };
    const frame = (now: number) => {
      px += (tpx - px) * 0.06; py += (tpy - py) * 0.06;
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, W, H);
      draw(ctx, (now - t0) / 1000, W, H, low, px, py);
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden || now - last < frameMs) return;
      last = now; frame(now);
    };
    const onMove = (e: PointerEvent) => { tpx = (e.clientX / (window.innerWidth || 1) - 0.5) * 2; tpy = (e.clientY / (window.innerHeight || 1) - 0.5) * 2; };
    const onScroll = () => { tpy = Math.max(-1, Math.min(1, (window.scrollY || 0) / 800)); };
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    if (still) frame(performance.now() + 1500); else raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}

export const sceneStyle: React.CSSProperties = { position: 'fixed', inset: 0, width: '100%', height: '100%', zIndex: -1, pointerEvents: 'none' };
