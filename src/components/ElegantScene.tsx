import React from 'react';
import { sceneStyle, useScene } from './sceneUtil';

/** Dashboard scene: slow luminous gold ribbons, soft bokeh and one thin orbit ring with parallax. Calm and expensive, light to draw. */
const draw = (ctx: CanvasRenderingContext2D, t: number, W: number, H: number, low: boolean, px: number, py: number) => {
  // deep vignette glow
  const g = ctx.createRadialGradient(W * 0.75 - px * 24, H * 0.12, 0, W * 0.75, H * 0.12, Math.max(W, H) * 0.8);
  g.addColorStop(0, 'rgba(212,175,55,.22)'); g.addColorStop(0.5, 'rgba(120,80,20,.08)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'lighter';
  // ribbons
  const rib = low ? 3 : 5;
  for (let r = 0; r < rib; r++) {
    ctx.beginPath();
    const y0 = H * (0.2 + r * 0.17) - py * (8 + r * 4);
    for (let x = -10; x <= W + 10; x += 10) {
      const y = y0 + Math.sin(x * 0.011 + t * (0.35 + r * 0.07) + r * 1.8) * (26 + r * 6) + Math.sin(x * 0.027 - t * 0.25 + r) * 10;
      if (x === -10) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(246,221,142,${0.10 + 0.05 * (rib - r) / rib})`; ctx.lineWidth = 1.2 + (r % 2); ctx.stroke();
  }
  // orbit ring
  const cx = W * 0.82 - px * 30, cy = H * 0.3 - py * 20, R = Math.min(W, H) * 0.55;
  for (let k = 0; k < 2; k++) {
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const x = Math.cos(a), y = Math.sin(a) * 0.35, ar = t * 0.12 + k * 1.1, ca = Math.cos(ar), sa = Math.sin(ar);
      const X = cx + (x * ca - y * sa) * R, Y = cy + (x * sa + y * ca) * R;
      if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
    }
    ctx.strokeStyle = `rgba(212,175,55,${0.2 - k * 0.07})`; ctx.lineWidth = 1; ctx.stroke();
  }
  // bokeh
  const n = low ? 8 : 16;
  for (let i = 0; i < n; i++) {
    const s = i * 12.9898;
    const x = ((Math.sin(s) * 43758.5453) % 1 + 1) % 1 * W + Math.sin(t * 0.2 + i) * 20 - px * 10 * (1 + (i % 3));
    const y = (((Math.cos(s) * 24634.6345) % 1 + 1) % 1 * H - t * (3 + (i % 4)) + H * 2) % H;
    const rad = 8 + (i % 5) * 7;
    const bg = ctx.createRadialGradient(x, y, 0, x, y, rad);
    bg.addColorStop(0, `rgba(246,221,142,${0.12 + 0.06 * Math.sin(t + i)})`); bg.addColorStop(1, 'rgba(246,221,142,0)');
    ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
  }
};

export const ElegantScene: React.FC = () => {
  const ref = useScene(draw);
  return <canvas ref={ref} style={sceneStyle} aria-hidden="true" />;
};
