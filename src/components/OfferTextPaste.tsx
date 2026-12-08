import React, { useMemo, useState } from 'react';
import { Wand2, Check } from 'lucide-react';
import type { ExtractedMenuItem } from '../types';

interface Props {
  isEn?: boolean;
  onAdd: (items: ExtractedMenuItem[]) => Promise<void> | void;
}

interface ParsedOffers {
  items: ExtractedMenuItem[];
  skipped: string[];
}

const PRICE_TAIL = /^(?:بـ?\s*)?(\d+(?:\.\d+)?)\s*(?:ج\.?م?\.?|جنيه)?\s*(?:بدل(?:ا|اً)?(?:\s+من)?\s*(\d+(?:\.\d+)?)\s*(?:ج\.?م?\.?|جنيه)?)?$/;
const TRAILING_PRICE = /^(.*?\D)\s+(?:بـ?\s*)?(\d{2,6}(?:\.\d+)?)\s*(?:ج\.?م?\.?|جنيه)?\s*(?:بدل(?:ا|اً)?(?:\s+من)?\s*(\d{2,6}(?:\.\d+)?)\s*(?:ج\.?م?\.?|جنيه)?)?$/;
const BARE_TRAILING = /^(.*?\D)\s+(\d{2,6}(?:\.\d+)?)\s*(?:ج\.?م?\.?|جنيه)?$/;

/** Offers-only paste parser: every line group becomes an offer; price-only lines attach to the offer above. */
export function parseOffersText(text: string): ParsedOffers {
  const items: ExtractedMenuItem[] = [];
  const skipped: string[] = [];
  let cur: ExtractedMenuItem | null = null;
  let order = 0;

  const flush = () => {
    if (cur) items.push(cur);
    cur = null;
  };
  const startOffer = (name: string, price = 0, originalPrice?: number, description = '') => {
    flush();
    cur = {
      name: name.trim(),
      category: 'العروض',
      price,
      ...(originalPrice && originalPrice > price ? { originalPrice } : {}),
      description,
      isOffer: true,
      offerLabel: 'عرض خاص',
      variants: [],
      sortOrder: order++,
    };
  };

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;

    // A pure price line attaches to the offer above ("620" or "620 بدل 750").
    const only = line.match(PRICE_TAIL);
    if (only) {
      const c = cur as ExtractedMenuItem | null;
      if (c && !c.price) {
        c.price = Number(only[1]) || 0;
        if (only[2] && Number(only[2]) > c.price) c.originalPrice = Number(only[2]);
      } else {
        skipped.push(line);
      }
      continue;
    }

    // "اسم العرض بـ 350" or "اسم العرض 350 بدل 420"
    const tp = line.match(TRAILING_PRICE) || line.match(BARE_TRAILING);
    if (tp && tp[1].trim().length >= 2) {
      const price = Number(tp[2]) || 0;
      const orig = tp[3] ? Number(tp[3]) : undefined;
      const namePart = tp[1].trim();
      const colon = namePart.match(/^([^:：]{2,60})[:：]\s*(.+)$/);
      startOffer(
        colon ? colon[1] : namePart,
        price,
        orig && orig > price ? orig : undefined,
        colon ? colon[2] : ''
      );
      continue;
    }

    // "عرض التكا: وصف العرض" or a plain title line.
    const colon = line.match(/^([^:：]{2,60})[:：]\s*(.+)$/);
    if (/^عرض(?=\s|$)/.test(line) || !cur || (cur as ExtractedMenuItem).price > 0) {
      startOffer(colon ? colon[1].trim() : line, 0, undefined, colon ? colon[2].trim() : '');
      continue;
    }

    // Anything else right under an unpriced offer is its description.
    const c = cur as ExtractedMenuItem;
    c.description = c.description ? `${c.description}\n${line}` : line;
  }
  flush();
  return { items, skipped };
}

/** Magic paste box for the offers manager: paste free-text offers, preview, then publish. */
export const OfferTextPaste: React.FC<Props> = ({ isEn, onAdd }) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const parsed = useMemo(() => parseOffersText(text), [text]);
  const t = (ar: string, en: string) => (isEn ? en : ar);

  const submit = async () => {
    if (!parsed.items.length) return;
    setBusy(true);
    try {
      await onAdd(parsed.items);
      setDone(parsed.items.length);
      setText('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-dashed border-[#15803D]/60 bg-white/60 dark:bg-[#0F1712]/60 p-3.5 space-y-2.5">
      <div className="font-extrabold text-sm flex items-center gap-1.5 text-[#14532D] dark:text-[#BBF7D0]">
        <Wand2 className="w-4 h-4 text-[#15803D]" />
        {t('الصندوق السحري للعروض: الصق نص العروض هنا', 'Offers magic box: paste your offers text')}
      </div>
      <textarea
        value={text}
        onChange={(e) => { setText(e.target.value); setDone(null); }}
        rows={5}
        dir="auto"
        placeholder={t(
          'عرض التكا: 2 فرخة تكا + نص كيلو أرز بسمتي\n620 بدل 750\nبوكس العيلة بـ 350\nعرض وجبتين شاورما + مشروب مجاناً',
          'Family box: 2 chicken + rice\n350 instead of 420'
        )}
        className="sf-inp w-full text-xs"
      />
      {parsed.items.length > 0 && (
        <div className="rounded-xl bg-[#F6FBF7] dark:bg-[#173323]/60 border border-[#CFE3D5] dark:border-[#2C3D32] p-2.5 space-y-1 max-h-[300px] overflow-y-auto text-xs font-bold">
          <div className="font-black text-[#15803D] dark:text-[#BBF7D0]">
            {t(`فهمت ${parsed.items.length} عرض`, `${parsed.items.length} offers understood`)}
          </div>
          {parsed.items.map((it, i) => (
            <div key={i} className="rounded-lg bg-white/70 dark:bg-[#0F1712]/60 p-1.5 space-y-0.5">
              <div className="flex justify-between gap-2">
                <span className="truncate font-black">🏷️ {it.name}</span>
                <span className="shrink-0 tabular-nums text-[#15803D] dark:text-[#BBF7D0] font-black">
                  {it.price > 0 ? `${it.price} ج` : ''}
                  {it.originalPrice ? <s className="ms-1 text-[#4B5B52] dark:text-[#A3B5AA] font-bold">{it.originalPrice}</s> : null}
                </span>
              </div>
              {it.description ? (
                <div className="whitespace-pre-line text-[11px] font-medium text-[#4B5B52] dark:text-[#A3B5AA]">{it.description}</div>
              ) : null}
            </div>
          ))}
          {parsed.skipped.length > 0 && (
            <div className="text-[#B45309]">{t('اتخطيت (سطور مش واضحة):', 'Skipped (unclear lines):')} {parsed.skipped.join(' | ')}</div>
          )}
        </div>
      )}
      <div className="flex items-center gap-2">
        <button type="button" disabled={busy || !parsed.items.length} onClick={() => void submit()} className="sf-btn-primary min-h-[38px] px-4 text-xs disabled:opacity-40">
          <Check className="w-3.5 h-3.5" />
          {t('نشر العروض في المنيو', 'Publish offers')}
        </button>
        {done !== null && <span className="text-xs font-extrabold text-[#15803D]">{t(`اتضاف ${done} عرض`, `${done} added`)}</span>}
      </div>
    </div>
  );
};
