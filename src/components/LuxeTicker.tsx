import React, { useEffect } from 'react';

/** Moving ticker for the very first screen a visitor lands on (landing page + login screen).
 *  Owned by the page, not the route: the app swaps screens without always changing the URL,
 *  so a route check would leak the ticker onto other pages. */
const MQ = [
  '✨ منيو مطعمك بشكل فاخر',
  '📱 منيو بالصور والأسعار',
  '💬 طلبات على واتساب بدون عمولة',
  '⭐ 48 ساعة مجاناً بكل المميزات',
  '🧾 كاشير ومخزون',
  '🔗 لينك وQR جاهزين في دقيقة',
];

const CSS = `
html.lxs-mq body{padding-top:30px}
.lx-mq{position:fixed;top:0;left:0;right:0;height:30px;z-index:60;overflow:hidden;direction:ltr;display:flex;align-items:center}
.lx-mq div{display:flex;white-space:nowrap;animation:lxMq 26s linear infinite;will-change:transform}
.lx-mq span{padding:0 20px;font-weight:800;font-size:12px;direction:rtl}
html.lxs-mq header[class*="sticky"]{top:30px}
.lx-mq.luxe{background:linear-gradient(90deg,#fffaf0,#fdf1d8,#fffaf0);border-bottom:1px solid rgba(198,160,80,.45);box-shadow:0 2px 14px rgba(160,120,40,.08)}
.lx-mq.luxe span{color:#7A5A12}
.lx-mq.brand{background:linear-gradient(90deg,#0B3B22,#14532D,#0B3B22);border-bottom:1px solid rgba(255,255,255,.14);box-shadow:0 2px 14px rgba(6,40,22,.28)}
.lx-mq.brand span{color:#F0FBF3}
@keyframes lxMq{to{transform:translateX(-50%)}}
@media(prefers-reduced-motion:reduce){.lx-mq div{animation:none}}
`;

export const LuxeTicker: React.FC<{ variant?: 'luxe' | 'brand' }> = ({ variant = 'luxe' }) => {
  useEffect(() => {
    const el = document.documentElement;
    el.classList.add('lxs-mq');
    return () => el.classList.remove('lxs-mq');
  }, []);
  return (
    <>
      <style>{CSS}</style>
      <div className={`lx-mq ${variant}`} aria-hidden="true">
        <div>{[...MQ, ...MQ, ...MQ, ...MQ].map((m, i) => <span key={i}>{m}</span>)}</div>
      </div>
    </>
  );
};

export default LuxeTicker;
