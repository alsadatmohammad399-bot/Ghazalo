import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { DemoRestaurantRecord } from '../types';
import { SofrtekLogo } from '../components/BrandLogo';
import { AuthFormPanel, type AuthSuccessMeta } from '../components/AuthFormPanel';
import { LuxeTicker } from '../components/LuxeTicker';
import { luxePreviewFlag } from '../utils/luxeFlag';

interface AuthPageProps {
  initialMode: 'signup' | 'login';
  onBack: () => void;
  onAuthComplete: (draftMeta: AuthSuccessMeta) => void;
  onStoreLoginSuccess?: (payload: {
    storeSlug: string;
    shopId: string;
    token: string;
    record?: DemoRestaurantRecord | null;
  }) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  initialMode,
  onBack,
  onAuthComplete,
  onStoreLoginSuccess,
}) => {
  const [mode, setMode] = useState<'signup' | 'login'>(initialMode);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const isLogin = mode === 'login';
  return (
    <div dir="rtl" className="auth-skin min-h-screen bg-[#F6FBF7] dark:bg-[#0F1712] text-[#14201A] dark:text-[#E8F2EB] flex flex-col">
      {isLogin && <LuxeTicker variant={luxePreviewFlag() ? 'luxe' : 'brand'} />}
      <main className="flex-1 w-full max-w-[460px] mx-auto flex flex-col">
        <div className="relative">
          <AuthHeroArt tall={isLogin} />
          <div className="absolute top-4 inset-x-4 flex items-center justify-between">
            <button
              type="button"
              onClick={onBack}
              aria-label="الرئيسية"
              className="w-10 h-10 rounded-full bg-white/90 text-[#14532D] flex items-center justify-center shadow-md active:scale-95"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <div className="rounded-2xl bg-white/90 px-2.5 py-1 shadow-md">
              <SofrtekLogo />
            </div>
          </div>
        </div>

        <div className="relative z-10 -mt-7 px-4 pb-8">
          <div className="auth-panel rounded-[28px] bg-white dark:bg-[#18231C] p-5 sm:p-6 space-y-4 shadow-[0_10px_30px_rgba(20,83,45,0.12)] border border-[#E3EFE6] dark:border-[#2C3D32]">
            <AuthFormPanel
              mode={mode}
              onModeChange={setMode}
              onAuthComplete={onAuthComplete}
              onStoreLoginSuccess={onStoreLoginSuccess}
            />
          </div>
        </div>
      </main>
    </div>
  );
};

/** Drawn hero (no photo, no text): deep green with soft leaves, plates and cutlery lines. */
const AuthHeroArt: React.FC<{ tall: boolean }> = ({ tall }) => {
  const leaf = (x: number, y: number, r: number, s: number, o: number, c = '#86EFAC') => (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} opacity={o}>
      <path d="M0 0 C 30 -40 80 -40 110 0 C 80 40 30 40 0 0 Z" fill={c} />
      <path d="M0 0 L 105 0" stroke="#14532D" strokeWidth="3" opacity="0.45" />
    </g>
  );
  const h = tall ? 250 : 190;
  return (
    <svg viewBox={`0 0 400 ${h}`} className="w-full block" style={{ height: h }} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="authHeroG" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0F3D22" />
          <stop offset="0.6" stopColor="#15803D" />
          <stop offset="1" stopColor="#1B9A4C" />
        </linearGradient>
      </defs>
      <rect width="400" height={h} fill="url(#authHeroG)" />
      <circle cx="320" cy="60" r="95" fill="#FACC15" opacity="0.16" />
      <circle cx="70" cy={h - 70} r="80" fill="#BBF7D0" opacity="0.09" />
      <g opacity="0.14" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round">
        <circle cx="300" cy="95" r="52" />
        <circle cx="300" cy="95" r="34" />
        <path d="M205 40 v70 M195 40 v28 a10 10 0 0 0 20 0 v-28" />
        <path d="M385 45 c-14 14 -14 40 0 55 v30" />
      </g>
      {leaf(20, 40, -30, 0.9, 0.55)}
      {leaf(60, 130, 20, 0.7, 0.4, '#BBF7D0')}
      {leaf(150, 20, 40, 0.6, 0.35)}
      {leaf(250, 150, -20, 0.8, 0.3, '#BBF7D0')}
      <path
        d={`M0 ${h - 34} C 90 ${h + 6}, 170 ${h - 62}, 260 ${h - 26} S 370 ${h - 40}, 400 ${h - 24} V ${h} H 0 Z`}
        className="fill-[#F6FBF7] dark:fill-[#0F1712]"
      />
      <g transform={`translate(318 ${h - 62}) rotate(-25) scale(0.55)`}>
        <path d="M0 0 C 30 -40 80 -40 110 0 C 80 40 30 40 0 0 Z" fill="#22C55E" />
        <path d="M0 0 L 105 0" stroke="#14532D" strokeWidth="4" opacity="0.5" />
      </g>
    </svg>
  );
};
