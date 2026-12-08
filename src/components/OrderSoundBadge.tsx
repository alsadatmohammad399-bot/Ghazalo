import React, { useEffect, useState } from 'react';
import { Bell, Volume2 } from 'lucide-react';
import { isSoundReady, playOrderBeep, subscribeSoundState, unlockOrderSound } from '../utils/orderInbox';
import { tx, useUiLang } from '../utils/uiLang';

/** Visible sound state for the restaurant side. Tapping it unlocks audio and plays a test chime. */
export const OrderSoundBadge: React.FC = () => {
  const { isEn } = useUiLang();
  const [ready, setReady] = useState(isSoundReady());
  useEffect(() => subscribeSoundState(() => setReady(isSoundReady())), []);
  // Keep the last buttons of the page scrollable above the fixed badge (phones).
  useEffect(() => {
    const prev = document.body.style.paddingBottom;
    document.body.style.paddingBottom = ready ? '56px' : '124px';
    return () => {
      document.body.style.paddingBottom = prev;
    };
  }, [ready]);

  return (
    <button
      type="button"
      data-gz-sound={ready ? 'on' : 'off'}
      onClick={() => {
        unlockOrderSound();
        setTimeout(playOrderBeep, 60);
      }}
      className={`no-print fixed z-40 ${ready ? 'bottom-3' : 'bottom-[4.5rem]'} ${
        ready ? (isEn ? 'left-3' : 'right-3') : 'left-3 right-3 justify-center'
      } flex items-center gap-1.5 rounded-full px-3.5 ${ready ? 'py-2 text-xs' : 'py-2.5 text-xs'} font-extrabold shadow-lg border ${
        ready
          ? 'bg-[#DCFCE7] text-[#14532D] border-[#86EFAC]'
          : 'bg-[#FEF3C7] text-[#92400E] border-[#FCD34D] animate-pulse'
      }`}
    >
      {ready ? <Volume2 className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
      {ready
        ? tx(isEn, 'صوت الطلبات شغال (اضغط للتجربة)', 'Order sound on (tap to test)')
        : tx(isEn, '🔔 اضغط أي مكان مرة لتفعيل صوت الطلبات', 'Tap once to enable order sound')}
    </button>
  );
};
