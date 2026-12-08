import React, { useEffect, useState } from 'react';
import { BUILD_STAMP } from '../buildInfo';

interface PlatformLoaderProps {
  subtitle?: string;
}

/**
 * A person must never be left staring at an endless loading bar.
 * The automatic recovery in bootRecovery.ts reloads once after 20s; if that did not
 * fix it, this screen offers a manual retry instead of spinning forever.
 */
async function forceRetry(): Promise<void> {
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

export function PlatformLoader({
  subtitle = 'جاري تحميل المنصة...',
}: PlatformLoaderProps) {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setStuck(true), 22000);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div
      dir="rtl"
      data-gz-boot-loader="1"
      className="min-h-screen w-full flex flex-col items-center justify-center bg-[#F6FBF7] dark:bg-[#0F1712] px-6 py-10 relative overflow-hidden"
    >
      {/* Subtle ambient green glow behind the Ghazalo logo card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#15803D]/15 dark:bg-[#15803D]/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-[#DCFCE7] dark:bg-[#173323]/50 blur-3xl"
      />

      <div className="relative z-10 w-full max-w-sm flex flex-col items-center gap-7">
        {/* User's Official Ghazalo Gazelle Logo Frame */}
        <div className="w-full rounded-3xl bg-[#f5f6f6] border border-[#CFE3D5] dark:border-[#2C3D32] shadow-[0_22px_60px_rgba(21,128,61,0.16)] dark:shadow-[0_22px_60px_rgba(0,0,0,0.45)] p-5 sm:p-7 flex items-center justify-center animate-ghazalo-float">
          <img
            src="/assets/aistudio/IMG-20261120-WA6738_8ef9b827.jpg"
            alt="غزالو - Ghazalo منصة منيو مطاعم إلكترونية"
            referrerPolicy="no-referrer"
            className="w-full max-w-[290px] h-auto object-contain select-none rounded-xl"
          />
        </div>

        {/* Green Loading Progress Bar & Arabic Status */}
        <div className="w-full max-w-[230px] flex flex-col items-center gap-3">
          <div className="w-full h-2 rounded-full bg-[#DCFCE7] dark:bg-[#173323] overflow-hidden">
            <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-[#15803D] via-emerald-500 to-emerald-400 animate-ghazalo-bar" />
          </div>
          <p className="text-sm font-bold text-[#14532D] dark:text-[#BBF7D0] tracking-wide">
            {subtitle}
          </p>
          {stuck && (
            <div className="w-full flex flex-col items-center gap-3 pt-1">
              <p className="text-xs font-bold text-[#166534] dark:text-[#86EFAC] text-center leading-relaxed">
                التحميل بياخد وقت أطول من المعتاد. اضغط الزر لجرب تاني من غير الكاش.
              </p>
              <button
                type="button"
                onClick={() => void forceRetry()}
                className="w-full rounded-xl bg-[#15803D] text-white text-sm font-extrabold py-3 px-4 shadow-[0_10px_24px_rgba(21,128,61,0.25)] active:scale-[0.99]"
              >
                إعادة المحاولة
              </button>
              <a
                href="/"
                className="text-[11px] font-bold text-[#15803D] dark:text-[#86EFAC] underline"
              >
                أو افتح الصفحة الرئيسية
              </a>
              <span className="text-[10px] font-mono text-[#4B5563] dark:text-[#9CA3AF]">
                {BUILD_STAMP}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
