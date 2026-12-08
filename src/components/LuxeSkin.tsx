import React, { useEffect } from 'react';
import { LightScene } from './LightScene';

/** Preview skin for owner pages (login, signup, wizard, dashboard): ivory + gold, light and calm.
 *  Only mounted when the preview flag is on. Removing the flag restores the normal look. */
const A = (s: string) => `[class*="${s}"]`;
const rules: string[] = [];
const add = (sels: string[], css: string) => rules.push(`${sels.map((s) => `html.lxs ${s}`).join(',')}{${css}}`);

// page + surfaces: warm white glass over the ivory scene
add([A('bg-[#F6FBF7]'), A('bg-[#0F1712]'), A('bg-[#F0FDF4]'), '.auth-skin'], 'background:transparent!important');
add(
  [A('bg-[#FFFFFF]'), A('bg-[#18231C]'), '.bg-white', '.sf-card', '.sf-inp', '.sf-chip', '.glass-surface', '.auth-panel'],
  'background:rgba(255,255,255,.8)!important;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border-color:rgba(198,160,80,.28)!important;color:#231E15'
);
add([A('bg-[#DCFCE7]'), A('bg-[#173323]'), A('bg-[#FEF9C3]'), '.sf-btn-mint'],
  'background:rgba(198,160,80,.13)!important;border-color:rgba(198,160,80,.32)!important;color:#6B4E12!important');
// borders
add([A('border-[#2C3D32]'), A('border-[#CFE3D5]'), A('border-[#E3EFE6]'), A('border-[#86EFAC]'), A('border-[#FACC15]')],
  'border-color:rgba(198,160,80,.26)!important');
add([A('bg-[#CFE3D5]'), A('bg-[#2C3D32]')], 'background:rgba(198,160,80,.2)!important');
// green accents -> deep gold
add([A('text-[#15803D]'), A('text-[#BBF7D0]'), A('text-[#14532D]'), A('text-[#86EFAC]'), A('text-[#4ADE80]')],
  'color:#8A6A1C!important');
// primary buttons and active chips: animated gold
add(
  [A('bg-[#15803D]'), '.sf-btn-primary', '.sf-chip-on', A('bg-[#FACC15]'), '.sf-btn-yellow'],
  'background:linear-gradient(110deg,#b8860b,#f0d78c,#d4af37,#f7e6ae,#b8860b)!important;background-size:260% 100%!important;animation:lxBtn 6s linear infinite,lxGlow 3.2s ease-in-out infinite;border-color:transparent!important;color:#2A1E05!important'
);
add([A('bg-[#15803D]') + ' *', '.sf-btn-primary *'], 'color:#2A1E05!important');
add(['.sf-inp:focus', 'input:focus'], 'border-color:#c8a24a!important;outline:none;box-shadow:0 0 0 3px rgba(198,160,80,.18)');
add(['input', 'textarea', 'select'], 'background:rgba(255,255,255,.92)!important;color:#231E15!important;border-color:rgba(198,160,80,.28)!important');
add(['a'], 'text-decoration-color:rgba(176,138,64,.6)');

const CSS = `
html.lxs{background:#FBF7EF!important;color-scheme:light}
html.lxs body{background:transparent!important;color:#231E15}
html.lxs .rounded-\\[28px\\],html.lxs .rounded-\\[24px\\]{box-shadow:0 18px 50px rgba(120,90,30,.10),0 0 0 1px rgba(198,160,80,.14)}
html.lxs .auth-skin svg[aria-hidden]{opacity:0}
html.lxs [class*="bg-white/90"]{background:rgba(255,255,255,.9)!important;border:1px solid rgba(198,160,80,.28);color:#231E15!important}
/* dashboard template preview bar: navy -> ivory */
html.lxs [class*="bg-[#0E1526]"]{background:rgba(255,255,255,.92)!important;color:#231E15!important;border-color:rgba(198,160,80,.32)!important}
html.lxs [class*="bg-[#1B2540]"]{background:rgba(255,255,255,.85)!important;color:#231E15!important;border-color:rgba(198,160,80,.32)!important}
html.lxs [class*="text-[#F5F1E8]"]{color:#231E15!important}
html.lxs [class*="text-[#C9A35B]"]{color:#8A6A1C!important}
@keyframes lxBtn{to{background-position:-260% 0}}
@keyframes lxGlow{0%,100%{box-shadow:0 6px 18px rgba(184,134,11,.22)}50%{box-shadow:0 10px 30px rgba(212,175,55,.42)}}
@keyframes lxMq{to{transform:translateX(-50%)}}
html.lxs button,html.lxs a[class*="rounded"]{transition:transform .15s}
html.lxs button:active{transform:scale(.96)}
/* menu layout (headings + two columns) is owned by StorefrontPage so the menu route gets it too */
@media(prefers-reduced-motion:reduce){html.lxs *{animation:none!important}}
html.lxs h1,html.lxs h2{letter-spacing:-.01em}
${rules.join('\n')}
`;

export const LuxeSkin: React.FC = () => {
  useEffect(() => {
    const el = document.documentElement;
    el.classList.add('lxs');
    return () => { el.classList.remove('lxs'); };
  }, []);
  return (
    <>
      <style>{CSS}</style>
      <LightScene />
    </>
  );
};

export default LuxeSkin;
