import React from 'react';
import { sceneStyle, useScene } from './sceneUtil';

/** Restaurant-kitchen scene: rolling flames, rising embers, heat glow and floating gold cloche / chef hat / pot. Canvas 2D, no library. */
interface Ember { x: number; y: number; v: number; s: number; p: number }
let embers: Ember[] = [];

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function cloche(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, rot: number, a: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s); ctx.globalAlpha = a;
  const g = ctx.createLinearGradient(-40, -40, 40, 20);
  g.addColorStop(0, '#f6dd8e'); g.addColorStop(0.5, '#d4af37'); g.addColorStop(1, '#6e4f12');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, 40, Math.PI, 0); ctx.closePath(); ctx.fill();
  ctx.fillRect(-52, 2, 104, 7); // plate
  ctx.beginPath(); ctx.arc(0, -43, 5, 0, Math.PI * 2); ctx.fill(); // knob
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, 30, Math.PI * 1.15, Math.PI * 1.5); ctx.stroke();
  ctx.restore();
}
function chefHat(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, rot: number, a: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s); ctx.globalAlpha = a;
  const g = ctx.createLinearGradient(-30, -40, 30, 30);
  g.addColorStop(0, '#fff3c9'); g.addColorStop(0.55, '#d4af37'); g.addColorStop(1, '#7a5714');
  ctx.fillStyle = g;
  [[-20, -18, 17], [0, -26, 20], [20, -18, 17]].forEach(([cx, cy, r]) => { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); });
  ctx.fillRect(-30, -14, 60, 34);
  ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(-30, 12, 60, 5);
  ctx.restore();
}
function pot(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, rot: number, a: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s); ctx.globalAlpha = a;
  const g = ctx.createLinearGradient(-35, -20, 35, 30);
  g.addColorStop(0, '#f6dd8e'); g.addColorStop(0.5, '#c79a2a'); g.addColorStop(1, '#5e4310');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(-34, -16); ctx.lineTo(34, -16); ctx.lineTo(28, 26); ctx.quadraticCurveTo(0, 34, -28, 26); ctx.closePath(); ctx.fill();
  ctx.fillRect(-40, -22, 80, 7); ctx.fillRect(34, -12, 20, 5); ctx.fillRect(-54, -12, 20, 5);
  ctx.restore();
}

const draw = (ctx: CanvasRenderingContext2D, t: number, W: number, H: number, low: boolean, px: number, py: number) => {
  const unit = Math.min(W, H);
  // floating kitchen props (behind the flames)
  const props = [
    { f: cloche, x: 0.8, y: 0.2, s: unit / 330, r: -0.25, a: 0.5 },
    { f: chefHat, x: 0.16, y: 0.36, s: unit / 400, r: 0.3, a: 0.42 },
    { f: pot, x: 0.84, y: 0.58, s: unit / 520, r: 0.2, a: 0.38 },
  ].slice(0, low ? 2 : 3);
  props.forEach((p, i) => {
    p.f(ctx, p.x * W - px * 18 + Math.sin(t * 0.5 + i * 2) * 6, p.y * H - py * 12 + Math.sin(t * 0.7 + i) * 10, p.s, p.r + Math.sin(t * 0.4 + i) * 0.12, p.a);
  });
  // heat glow
  const hg = ctx.createRadialGradient(W / 2, H, 0, W / 2, H, H * 0.75);
  hg.addColorStop(0, 'rgba(255,110,20,.38)'); hg.addColorStop(0.5, 'rgba(200,50,10,.14)'); hg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hg; ctx.fillRect(0, 0, W, H);
  // flames: additive layers
  ctx.globalCompositeOperation = 'lighter';
  const layers = low ? 2 : 3, tongues = low ? 5 : 8;
  for (let L = 0; L < layers; L++) {
    const base = H * (0.2 + L * 0.05) * (W < 500 ? 1 : 0.8);
    for (let i = 0; i < tongues; i++) {
      const cx = ((i + 0.5) / tongues) * W + Math.sin(t * 0.6 + i * 1.7 + L) * 14;
      const hh = base * (0.65 + 0.35 * Math.sin(t * (1.6 + L * 0.4) + i * 2.3 + L * 1.1) ** 2) * (1 - L * 0.12);
      const w = (W / tongues) * (0.85 - L * 0.1);
      const sway = Math.sin(t * 1.3 + i * 1.9 + L * 2) * w * 0.35;
      const g = ctx.createLinearGradient(0, H, 0, H - hh);
      g.addColorStop(0, L === layers - 1 ? 'rgba(255,225,130,.55)' : 'rgba(255,150,40,.5)');
      g.addColorStop(0.45, 'rgba(255,90,15,.32)');
      g.addColorStop(1, 'rgba(180,20,5,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.6, H + 4);
      ctx.quadraticCurveTo(cx - w * 0.45 + sway * 0.4, H - hh * 0.55, cx + sway, H - hh);
      ctx.quadraticCurveTo(cx + w * 0.45 + sway * 0.4, H - hh * 0.55, cx + w * 0.6, H + 4);
      ctx.closePath(); ctx.fill();
    }
  }
  // embers
  const n = low ? 16 : 36;
  if (embers.length !== n) embers = Array.from({ length: n }, () => ({ x: Math.random(), y: rnd(0.4, 1.1), v: rnd(0.04, 0.12), s: rnd(1, 2.6), p: Math.random() * 6 }));
  for (const e of embers) {
    const y = ((e.y - t * e.v) % 1.1 + 1.1) % 1.1;
    const x = e.x * W + Math.sin(t * 0.9 + e.p) * 16;
    const a = Math.min(1, y * 1.6) * (0.5 + 0.5 * Math.sin(t * 3 + e.p));
    ctx.fillStyle = `rgba(255,${150 + Math.round(70 * Math.sin(e.p) ** 2)},60,${a * 0.9})`;
    ctx.beginPath(); ctx.arc(x, y * H, e.s, 0, Math.PI * 2); ctx.fill();
  }
};

export const FireScene: React.FC<{ dim?: number }> = ({ dim = 1 }) => {
  const ref = useScene((ctx, t, W, H, low, px, py) => {
    ctx.globalAlpha = dim;
    draw(ctx, t, W, H, low, px, py);
    ctx.globalAlpha = 1;
  });
  return <canvas ref={ref} style={sceneStyle} aria-hidden="true" />;
};
