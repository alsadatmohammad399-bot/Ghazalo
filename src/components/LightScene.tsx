import React from 'react';
import { sceneStyle, useScene } from './sceneUtil';

/** Light luxury scene: ivory silk, pale gold light, thin gold ribbons and slow gold dust.
 *  No fire, nothing dark. Cheap to draw: a few gradients, a handful of curves and dots. */
const draw = (ctx: CanvasRenderingContext2D, t: number, W: number, H: number, low: boolean, px: number, py: number) => {
  ctx.fillStyle = '#FBF7EF';
  ctx.fillRect(0, 0, W, H);

  // pale gold bloom top-right
  const g = ctx.createRadialGradient(W * 0.8 - px * 20, -H * 0.05, 0, W * 0.8, 0, Math.max(W, H) * 1.1);
  g.addColorStop(0, 'rgba(243,226,186,.95)');
  g.addColorStop(0.5, 'rgba(250,245,235,.6)');
  g.addColorStop(1, 'rgba(251,247,239,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // warm blush bottom-left
  const g2 = ctx.createRadialGradient(W * 0.1 - px * 14, H * 0.95, 0, W * 0.1, H * 0.95, Math.max(W, H) * 0.9);
  g2.addColorStop(0, 'rgba(233,214,180,.5)');
  g2.addColorStop(1, 'rgba(251,247,239,0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);

  // thin gold silk ribbons
  const rib = low ? 3 : 5;
  for (let r = 0; r < rib; r++) {
    ctx.beginPath();
    const y0 = H * (0.16 + r * 0.19) - py * (10 + r * 5);
    for (let x = -10; x <= W + 10; x += 12) {
      const y =
        y0 +
        Math.sin(x * 0.009 + t * (0.22 + r * 0.05) + r * 1.6) * (30 + r * 7) +
        Math.sin(x * 0.021 - t * 0.16 + r) * 11;
      if (x === -10) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(190,155,80,${0.09 + (0.05 * (rib - r)) / rib})`;
    ctx.lineWidth = 1 + (r % 2) * 0.6;
    ctx.stroke();
  }

  // two wide soft gold arcs, top-right
  const cx = W * 0.86 - px * 26;
  const cy = H * 0.18 - py * 16;
  const R = Math.min(W, H) * 0.5;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(198,160,80,.16)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.72, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(198,160,80,.1)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // slow gold dust drifting up
  const n = low ? 14 : 30;
  for (let i = 0; i < n; i++) {
    const s = i * 7.7193;
    const rx = (((Math.sin(s) * 43758.5453) % 1) + 1) % 1;
    const ry = (((Math.cos(s) * 24634.6345) % 1) + 1) % 1;
    const x = rx * W + Math.sin(t * 0.3 + i) * 14 - px * 8 * (1 + (i % 3));
    const y = (((ry * H - t * (6 + (i % 5) * 3)) % (H + 40)) + H + 40) % (H + 40) - 20 + py * 6;
    const rad = 1.4 + (i % 4) * 0.9;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(196,158,74,${0.1 + 0.1 * Math.abs(Math.sin(t * 0.8 + i))})`;
    ctx.fill();
  }
};

export const LightScene: React.FC = () => {
  const ref = useScene(draw);
  return <canvas ref={ref} style={sceneStyle} aria-hidden="true" />;
};

export default LightScene;
