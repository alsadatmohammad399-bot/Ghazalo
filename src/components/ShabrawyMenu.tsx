import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toWhatsAppNumber } from '../utils/phone';
import { getProductOptions } from '../utils/productVariants';
import { tx } from '../utils/uiLang';
import type { Product, Shop } from '../types';

/**
 * "الشبراوي" template: dark warm black + fire orange, Cairo type, ticker ribbon,
 * numbered offers carousel with diamond price badges, sticky category tabs,
 * big-photo item cards with size chips, and a bottom dock with a raised cart button.
 * Purely presentational: every action is a callback into StorefrontPage, so cart,
 * checkout, product sheet and orders keep working exactly as in the other templates.
 */
export interface ShabrawyMenuProps {
  shop: Shop;
  displayName: string;
  isEn: boolean;
  toggleLang: () => void;
  categories: string[];
  allKey: string;
  selectedCategory: string;
  setSelectedCategory: (c: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  offerProducts: Product[];
  filteredProducts: Product[];
  totalItemsCount: number;
  cartSubtotal: number;
  viewOnly: boolean;
  onBack?: () => void;
  backLabel?: string;
  addToCart: (p: Product) => void;
  openProductDetail: (p: Product, idx?: number) => void;
  getProductCartCount: (id: string) => number;
  openCart: () => void;
  openSideMenu: () => void;
  currency: string;
}

const CSS = `
.shb{--bg:#14110E;--bg2:#1A1612;--surface:#211C17;--surface2:#2B251F;--text:#F6F2EC;--text2:#D4CABD;--muted:#A99F93;--line:rgba(246,242,236,.12);--line2:rgba(246,242,236,.22);--accent:#FA5723;--accent-hi:#FF6A3A;--soft:rgba(250,87,35,.14);
 font-family:'Cairo','Segoe UI',Tahoma,system-ui,sans-serif;background:var(--bg);color:var(--text);min-height:100vh;padding-bottom:96px;overflow-x:hidden}
.shb *{box-sizing:border-box}
.shb button{font-family:inherit;cursor:pointer}
.shb-wrap{max-width:1260px;margin:0 auto;padding:0 clamp(16px,4.2vw,48px)}
.shb-hdr{position:sticky;top:0;z-index:34;height:58px;background:rgba(20,17,14,.88);backdrop-filter:blur(14px);border-bottom:1px solid var(--line)}
.shb-hdr .shb-wrap{height:100%;display:flex;align-items:center;justify-content:space-between;gap:10px}
.shb-brand{display:flex;align-items:center;gap:10px;min-width:0;font-weight:900;font-size:17px;color:var(--text);background:none;border:0;padding:0}
.shb-brand img{width:38px;height:38px;border-radius:50%;object-fit:cover;border:1px solid var(--line2)}
.shb-brand span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46vw}
.shb-acts{display:flex;align-items:center;gap:8px}
.shb-ic{width:38px;height:38px;border-radius:50%;border:1px solid var(--line2);background:transparent;color:var(--text);display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;text-decoration:none}
.shb-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:999px;font-weight:800;font-size:15px;padding:12px 22px;border:1.5px solid transparent;text-decoration:none;transition:transform .2s,background .2s}
.shb-btn:active{transform:scale(.97)}
.shb-btn.pri{background:var(--accent);color:#14110E}
.shb-btn.pri:hover{background:var(--accent-hi)}
.shb-btn.ghost{border-color:var(--line2);color:var(--text);background:transparent}
.shb-btn.sm{padding:8px 16px;font-size:14px}
.shb-hero{position:relative;padding:34px 0 22px;background:radial-gradient(900px 420px at 80% 0,rgba(250,87,35,.16),transparent 60%)}
.shb-hero .shb-wrap{display:grid;gap:26px;grid-template-columns:1fr}
@media(min-width:860px){.shb-hero .shb-wrap{grid-template-columns:1.1fr .9fr;align-items:center}}
.shb-chip{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--line2);border-radius:999px;padding:6px 14px;font-size:13px;font-weight:700;color:var(--text2);background:rgba(246,242,236,.04)}
.shb-dot{width:7px;height:7px;background:var(--accent);transform:rotate(45deg);display:inline-block}
.shb h1{font-weight:900;font-size:clamp(44px,12vw,92px);line-height:1.02;margin:16px 0 10px;letter-spacing:-.5px}
.shb h1 em{font-style:normal;color:var(--accent)}
.shb-lead{color:var(--text2);font-size:17px;max-width:520px;line-height:1.7;margin:0 0 20px}
.shb-cta{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:18px}
.shb-vis{position:relative;aspect-ratio:4/4.4;border-radius:200px 200px 28px 28px;overflow:hidden;border:1px solid var(--line2);background:var(--surface);max-height:520px}
.shb-vis img{width:100%;height:100%;object-fit:cover}
.shb-vis.ph{display:flex;align-items:center;justify-content:center;font-weight:900;font-size:90px;color:var(--accent)}
.shb-float{position:absolute;bottom:16px;inset-inline-start:14px;background:rgba(20,17,14,.9);border:1px solid var(--line2);border-radius:16px;padding:8px 14px;font-weight:800;font-size:14px;display:flex;gap:10px;align-items:baseline;backdrop-filter:blur(8px)}
.shb-float b{color:var(--accent);font-size:20px}
.shb-cats{display:flex;gap:10px;overflow-x:auto;padding:4px 0 6px;scrollbar-width:none}
.shb-cats::-webkit-scrollbar{display:none}
.shb-cat{flex:none;border:1px solid var(--line2);background:var(--surface);color:var(--text);border-radius:999px;padding:9px 18px;font-weight:800;font-size:14px;white-space:nowrap}
.shb-cat.hot{background:var(--accent);color:#14110E;border-color:var(--accent)}
.shb-rib{border-block:1px solid var(--line);background:var(--bg2);overflow:hidden;white-space:nowrap;padding:11px 0}
.shb-rib-in{display:inline-flex;gap:26px;animation:shbmq 38s linear infinite;font-weight:700;font-size:14px;color:var(--text2)}
.shb-rib-in span{display:inline-flex;align-items:center;gap:26px}
@keyframes shbmq{from{transform:translateX(0)}to{transform:translateX(50%)}}
[dir=ltr] .shb-rib-in{animation-name:shbmq2}
@keyframes shbmq2{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.shb-sec{padding:46px 0 10px}
.shb-eyebrow{color:var(--accent);font-weight:800;font-size:14px;display:flex;align-items:center;gap:8px}
.shb-sh{display:flex;align-items:flex-end;justify-content:space-between;gap:14px;margin-bottom:22px;border-bottom:1px solid var(--line);padding-bottom:18px}
.shb-sh h2{font-size:clamp(34px,8vw,60px);font-weight:900;margin:4px 0 0;line-height:1.05}
.shb-sub{color:var(--muted);font-size:14px;margin-top:6px}
.shb-nav{display:flex;align-items:center;gap:10px;color:var(--text2);font-weight:800;font-size:14px}
.shb-nav button{width:40px;height:40px;border-radius:50%;border:1px solid var(--line2);background:transparent;color:var(--text);font-size:18px}
.shb-row{display:flex;gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;padding:6px 2px 18px;scrollbar-width:none}
.shb-row::-webkit-scrollbar{display:none}
.shb-offer{flex:none;width:min(78vw,300px);scroll-snap-align:start;background:var(--surface);border:1px solid var(--line);border-radius:22px;overflow:hidden;display:flex;flex-direction:column}
.shb-oimg{position:relative;aspect-ratio:4/3;background:var(--surface2)}
.shb-oimg img{width:100%;height:100%;object-fit:cover}
.shb-num{position:absolute;top:10px;inset-inline-start:14px;font-weight:900;font-size:26px;color:#fff;text-shadow:0 2px 8px rgba(0,0,0,.6)}
.shb-dia{position:absolute;top:-4px;inset-inline-end:14px;width:68px;height:68px;background:var(--accent);transform:rotate(45deg) translate(0,-6px);border-radius:8px;display:flex;align-items:center;justify-content:center}
.shb-dia>div{transform:rotate(-45deg);text-align:center;color:#14110E;font-weight:900;line-height:1}
.shb-dia b{display:block;font-size:20px}.shb-dia small{font-size:10px;font-weight:800}
.shb-obody{padding:14px 16px 16px;display:flex;flex-direction:column;gap:8px;flex:1}
.shb-obody h3{margin:0;font-size:19px;font-weight:900}
.shb-obody p{margin:0;color:var(--muted);font-size:13.5px;line-height:1.6;flex:1}
.shb-was{color:var(--muted);text-decoration:line-through;font-size:13px;font-weight:700}
.shb-obtn{width:100%;border-radius:999px;border:1.5px solid var(--accent);background:var(--soft);color:var(--accent-hi);font-weight:800;font-size:14.5px;padding:10px;display:flex;align-items:center;justify-content:center;gap:8px}
.shb-search{position:relative;margin:4px 0 14px}
.shb-search input{width:100%;background:var(--surface);border:1px solid var(--line2);color:var(--text);border-radius:16px;padding:14px 16px;font-family:inherit;font-size:15px;outline:none}
.shb-search input:focus{border-color:var(--accent)}
.shb-tabs{position:sticky;top:58px;z-index:33;background:rgba(20,17,14,.94);backdrop-filter:blur(12px);border-bottom:1px solid var(--line);padding:10px 0}
.shb-tab{flex:none;position:relative;border:1px solid var(--line2);background:transparent;color:var(--text);border-radius:999px;padding:9px 18px;font-weight:800;font-size:14px;white-space:nowrap}
.shb-tab.on{border-color:var(--accent);background:var(--soft);color:var(--accent-hi)}
.shb-cathead{display:flex;align-items:baseline;justify-content:space-between;border-bottom:2px solid var(--accent);padding-bottom:10px;margin:34px 0 18px}
.shb-cathead h3{margin:0;font-size:26px;font-weight:900}
.shb-cathead span{color:var(--muted);font-size:13px;font-weight:700}
.shb-grid{display:grid;gap:16px;grid-template-columns:1fr}
@media(min-width:700px){.shb-grid{grid-template-columns:1fr 1fr}}
@media(min-width:1050px){.shb-grid{grid-template-columns:1fr 1fr 1fr}}
.shb-card{background:var(--surface);border:1px solid var(--line);border-radius:22px;overflow:hidden;display:flex;flex-direction:column}
.shb-cimg{position:relative;aspect-ratio:4/3;background:var(--surface2)}
.shb-cimg img{width:100%;height:100%;object-fit:cover;display:block}
.shb-tag{position:absolute;top:10px;inset-inline-start:10px;background:var(--accent);color:#14110E;border-radius:999px;font-size:12px;font-weight:900;padding:4px 10px}
.shb-cb{padding:16px;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-direction:row-reverse}
.shb-cb>div{flex:1;min-width:0;text-align:start}
[dir=rtl] .shb-cb{flex-direction:row}
.shb-cb h4{margin:0;font-size:18px;font-weight:900}
.shb-cb p{margin:4px 0 0;color:var(--muted);font-size:13px;line-height:1.55}
.shb-opts{display:flex;gap:14px;flex-wrap:wrap;padding:0 16px 16px;color:var(--text2);font-size:14px;font-weight:700}
.shb-opts b{color:var(--text);margin-inline-start:6px}
.shb-add{flex:none;display:inline-flex;align-items:center;gap:8px;border-radius:999px;border:1.5px solid var(--accent);background:transparent;color:var(--text);font-weight:900;font-size:17px;padding:8px 16px;position:relative}
.shb-add i{font-style:normal;color:var(--accent);font-size:22px;line-height:1}
.shb-add small{font-size:11px;color:var(--text2);font-weight:700}
.shb-add em{font-style:normal;color:var(--accent-hi)}
.shb-add .cnt{position:absolute;top:-8px;inset-inline-end:-6px;background:var(--accent);color:#14110E;border-radius:999px;font-size:12px;min-width:20px;height:20px;display:flex;align-items:center;justify-content:center;font-weight:900}
.shb-empty{color:var(--muted);text-align:center;padding:40px 0}
.shb-foot{margin-top:56px;border-top:1px solid var(--line);background:var(--bg2);padding:34px 0 20px}
.shb-foot h5{font-size:24px;font-weight:900;margin:0 0 10px}
.shb-foot p{color:var(--text2);margin:6px 0;font-size:14.5px}
.shb-foot a{color:var(--accent-hi);font-weight:800;text-decoration:none}
.shb-links{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}
.shb-cred{color:var(--muted);font-size:12px;text-align:center;margin-top:24px}
.shb-dock{position:fixed;bottom:0;inset-inline:0;z-index:35;height:64px;background:rgba(20,17,14,.96);backdrop-filter:blur(16px);border-top:1px solid var(--line);display:grid;grid-template-columns:repeat(4,1fr);align-items:center;padding-bottom:env(safe-area-inset-bottom,0)}
@media(min-width:900px){.shb-dock{inset-inline:auto;left:50%;transform:translateX(-50%);width:520px;border-radius:22px 22px 0 0;border:1px solid var(--line)}}
.shb-di{background:none;border:0;color:var(--muted);display:flex;flex-direction:column;align-items:center;gap:3px;font-size:12px;font-weight:800;position:relative;height:100%;justify-content:center;text-decoration:none}
.shb-di.on{color:var(--text)}
.shb-di svg{width:22px;height:22px}
.shb-cart{width:54px;height:54px;border-radius:50%;background:var(--accent);color:#14110E;display:flex;align-items:center;justify-content:center;margin-top:-26px;border:4px solid var(--bg);position:relative}
.shb-cart .cnt{position:absolute;top:-4px;inset-inline-end:-4px;background:#fff;color:#14110E;border-radius:999px;font-size:12px;min-width:20px;height:20px;display:flex;align-items:center;justify-content:center;font-weight:900}
.shb-cart-w{display:flex;flex-direction:column;align-items:center;gap:2px;height:100%;justify-content:center;font-size:12px;font-weight:800;color:var(--text);background:none;border:0}
`;

const Icon = {
  menu: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></svg>,
  tag: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 12l-8 8-9-9V3h8z" /><circle cx="7.5" cy="7.5" r="1.3" /></svg>,
  wa: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21l1.6-4.8A8.5 8.5 0 1 1 8 19.6z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2z" /></svg>,
  bag: <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8h14l-1 12H6z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>,
  phone: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></svg>,
};

export const ShabrawyMenu: React.FC<ShabrawyMenuProps> = (p) => {
  const { shop, isEn, displayName, currency } = p;
  const rowRef = useRef<HTMLDivElement>(null);
  const [offerIdx, setOfferIdx] = useState(0);

  useEffect(() => {
    const id = 'shb-fonts';
    if (document.getElementById(id)) return;
    const l = document.createElement('link');
    l.id = id;
    l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap';
    document.head.appendChild(l);
  }, []);

  const waNum = toWhatsAppNumber(shop.whatsapp || '');
  const showOrder = !p.viewOnly;

  const sections = useMemo(() => {
    const map = new Map<string, Product[]>();
    p.filteredProducts.forEach((x) => {
      const k = x.category || '—';
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(x);
    });
    const order = p.categories.filter((c) => c !== p.allKey);
    const out: [string, Product[]][] = [];
    order.forEach((c) => map.has(c) && out.push([c, map.get(c)!]));
    map.forEach((v, k) => { if (!order.includes(k)) out.push([k, v]); });
    return out;
  }, [p.filteredProducts, p.categories, p.allKey]);

  const totalItems = p.filteredProducts.length;
  const catCount = p.categories.filter((c) => c !== p.allKey).length;

  const words = displayName.trim().split(/\s+/);
  const lastWord = words.length > 1 ? words[words.length - 1] : '';
  const firstWords = words.length > 1 ? words.slice(0, -1).join(' ') : displayName;

  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const slideOffers = (dir: number) => {
    const el = rowRef.current;
    if (!el) return;
    const step = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 280;
    const sign = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    el.scrollBy({ left: dir * sign * (step + 16), behavior: 'smooth' });
  };
  const onRowScroll = () => {
    const el = rowRef.current;
    if (!el || !el.firstElementChild) return;
    const w = (el.firstElementChild as HTMLElement).offsetWidth + 16;
    setOfferIdx(Math.min(p.offerProducts.length - 1, Math.max(0, Math.round(Math.abs(el.scrollLeft) / w))));
  };
  const pad = (n: number) => String(n).padStart(2, '0');
  const money = (n: number) => `${n}`;

  const heroImg = shop.coverImage || p.offerProducts.find((o) => o.imageUrl)?.imageUrl || p.filteredProducts.find((o) => o.imageUrl)?.imageUrl;
  const floats = p.offerProducts.slice(0, 2);

  const ribbonItems = [
    displayName,
    shop.address || shop.city || '',
    tx(isEn, 'دليفري واستلام من الفرع', 'Delivery & pickup'),
    waNum ? tx(isEn, 'ابعت طلبك على واتساب', 'Order on WhatsApp') : '',
    tx(isEn, `${catCount} قسم و${p.filteredProducts.length} صنف`, `${catCount} sections, ${p.filteredProducts.length} items`),
  ].filter(Boolean);

  const renderAdd = (x: Product) => {
    if (!showOrder) return null;
    const opts = getProductOptions(x);
    const n = p.getProductCartCount(x.id);
    const min = opts.length ? Math.min(...opts.map((o) => o.price)) : x.price;
    return (
      <button type="button" className="shb-add" onClick={() => p.addToCart(x)} aria-label={tx(isEn, 'أضف', 'Add')}>
        <i>+</i>
        {opts.length > 0 && <small>{tx(isEn, 'من', 'from')}</small>}
        <em style={{ color: 'inherit', fontStyle: 'normal' }}>{money(min)}</em>
        {n > 0 && <span className="cnt">{n}</span>}
      </button>
    );
  };

  return (
    <div className="shb">
      <style>{CSS}</style>

      <header className="shb-hdr">
        <div className="shb-wrap">
          <button type="button" className="shb-brand" onClick={p.onBack || (() => window.scrollTo({ top: 0, behavior: 'smooth' }))}>
            {shop.logoUrl ? <img src={shop.logoUrl} alt="" /> : null}
            <span>{displayName}</span>
          </button>
          <div className="shb-acts">
            {waNum && <a className="shb-ic" href={`tel:+${waNum}`} aria-label="call">{Icon.phone}</a>}
            <button type="button" className="shb-ic" onClick={p.toggleLang}>{isEn ? 'ع' : 'EN'}</button>
            {showOrder && (
              <button type="button" className="shb-btn pri sm" onClick={() => (p.totalItemsCount > 0 ? p.openCart() : scrollTo('menu-section'))}>
                {Icon.bag}
                {tx(isEn, 'اطلب', 'Order')}
                {p.totalItemsCount > 0 ? ` · ${p.totalItemsCount}` : ''}
              </button>
            )}
          </div>
        </div>
      </header>

      <section className="shb-hero" id="home-section">
        <div className="shb-wrap">
          <div>
            {(shop.city || shop.address) && (
              <span className="shb-chip"><i className="shb-dot" />{shop.city || shop.address}</span>
            )}
            <h1>{firstWords}{lastWord ? <> <em>{lastWord}</em></> : null}</h1>
            {shop.bio && <p className="shb-lead">{shop.bio}</p>}
            <div className="shb-cta">
              {showOrder && <button type="button" className="shb-btn pri" onClick={() => scrollTo(p.offerProducts.length ? 'offers-section' : 'menu-section')}>{Icon.bag}{tx(isEn, 'اطلب دلوقتي', 'Order now')}</button>}
              <button type="button" className="shb-btn ghost" onClick={() => scrollTo('menu-section')}>{Icon.menu}{tx(isEn, 'شوف المنيو', 'See the menu')}</button>
            </div>
            <div className="shb-cats">
              {p.offerProducts.length > 0 && (
                <button type="button" className="shb-cat hot" onClick={() => scrollTo('offers-section')}>{tx(isEn, 'العروض', 'Offers')}</button>
              )}
              {p.categories.filter((c) => c !== p.allKey && !(p.offerProducts.length > 0 && c.trim() === 'العروض')).map((c) => (
                <button key={c} type="button" className="shb-cat" onClick={() => { p.setSelectedCategory(c); setTimeout(() => scrollTo('menu-section'), 60); }}>{c}</button>
              ))}
            </div>
          </div>
          <div className={`shb-vis${heroImg ? '' : ' ph'}`}>
            {heroImg ? <img src={heroImg} alt="" /> : <span>{displayName.slice(0, 1)}</span>}
            {floats.map((f, i) => (
              <div key={f.id} className="shb-float" style={i === 1 ? { bottom: 70, insetInlineStart: 'auto', insetInlineEnd: 14 } : undefined}>
                <span>{f.name}</span><b>{money(f.price)}</b><small>{currency}</small>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="shb-rib" aria-hidden="true">
        <div className="shb-rib-in">
          {[0, 1, 2, 3].map((k) => (
            <span key={k}>{ribbonItems.map((t, i) => (<React.Fragment key={i}>{t}<i className="shb-dot" /></React.Fragment>))}</span>
          ))}
        </div>
      </div>

      {p.offerProducts.length > 0 && !p.searchQuery.trim() && (
        <section className="shb-sec" id="offers-section">
          <div className="shb-wrap">
            <div className="shb-sh">
              <div>
                <div className="shb-eyebrow"><i className="shb-dot" />{tx(isEn, 'وفّر', 'Save')}</div>
                <h2>{tx(isEn, 'العروض', 'Offers')}</h2>
              </div>
              <div className="shb-nav">
                <button type="button" onClick={() => slideOffers(-1)} aria-label="prev">{isEn ? '←' : '→'}</button>
                <span dir="ltr">{pad(offerIdx + 1)} / {pad(p.offerProducts.length)}</span>
                <button type="button" onClick={() => slideOffers(1)} aria-label="next">{isEn ? '→' : '←'}</button>
              </div>
            </div>
            <div className="shb-row" ref={rowRef} onScroll={onRowScroll}>
              {p.offerProducts.map((o, i) => (
                <article key={o.id} className="shb-offer">
                  <div className="shb-oimg">
                    {o.imageUrl && <img src={o.imageUrl} alt={o.name} loading="lazy" />}
                    <span className="shb-num">{pad(i + 1)}</span>
                    <div className="shb-dia"><div><b>{money(o.price)}</b><small>{currency}</small></div></div>
                  </div>
                  <div className="shb-obody">
                    <h3>{o.name}</h3>
                    {o.originalPrice && o.originalPrice > o.price ? <span className="shb-was">{money(o.originalPrice)} {currency}</span> : null}
                    {o.description && <p>{o.description}</p>}
                    {showOrder && (
                      <button type="button" className="shb-obtn" onClick={() => p.addToCart(o)}>
                        {tx(isEn, 'اطلب العرض', 'Order this deal')} <b>+</b>
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="shb-sec" id="menu-section">
        <div className="shb-wrap">
          <div className="shb-sh">
            <div>
              <div className="shb-eyebrow"><i className="shb-dot" />{tx(isEn, 'المنيو', 'Menu')}</div>
              <h2>{tx(isEn, 'المنيو', 'The menu')}</h2>
              <div className="shb-sub">{tx(isEn, `${catCount} قسم و${totalItems} صنف`, `${catCount} sections, ${totalItems} items`)}</div>
            </div>
          </div>
          <div className="shb-search">
            <input value={p.searchQuery} onChange={(e) => p.setSearchQuery(e.target.value)} placeholder={tx(isEn, 'ابحث في المنيو', 'Search the menu')} />
          </div>
        </div>
        <div className="shb-tabs">
          <div className="shb-wrap">
            <div className="shb-cats">
              {p.categories.map((c) => (
                <button key={c} type="button" className={`shb-tab${p.selectedCategory === c ? ' on' : ''}`} onClick={() => p.setSelectedCategory(c)}>
                  {c === p.allKey ? tx(isEn, 'الكل', 'All') : c}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="shb-wrap">
          {sections.length === 0 && <div className="shb-empty">{tx(isEn, 'مفيش نتائج', 'No results')}</div>}
          {sections.map(([cat, items]) => (
            <div key={cat}>
              <div className="shb-cathead">
                <h3>{cat}</h3>
                <span>{tx(isEn, `${items.length} صنف`, `${items.length} items`)}</span>
              </div>
              <div className="shb-grid" data-menu-grid="1">
                {items.map((x) => {
                  const opts = getProductOptions(x);
                  return (
                    <article key={x.id} className="shb-card">
                      {x.imageUrl && (
                        <div className="shb-cimg" onClick={() => p.openProductDetail(x)} style={{ cursor: 'pointer' }}>
                          <img src={x.imageUrl} alt={x.name} loading="lazy" />
                          {x.isOffer && <span className="shb-tag">{x.offerLabel || tx(isEn, 'عرض', 'Deal')}</span>}
                        </div>
                      )}
                      <div className="shb-cb">
                        {renderAdd(x)}
                        <div>
                          <h4>{x.name}</h4>
                          {x.description && <p>{x.description}</p>}
                        </div>
                      </div>
                      {opts.length > 0 && (
                        <div className="shb-opts">
                          {opts.map((o) => (<span key={o.label}>{o.label}<b>{money(o.price)}</b></span>))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      <footer className="shb-foot">
        <div className="shb-wrap">
          <h5>{displayName}</h5>
          {shop.address && <p>{shop.address}</p>}
          {shop.city && !shop.address && <p>{shop.city}</p>}
          <div className="shb-links">
            {shop.googleMapsUrl && <a className="shb-btn ghost sm" href={shop.googleMapsUrl} target="_blank" rel="noreferrer">{tx(isEn, 'الموقع على الخريطة', 'Map')}</a>}
            {waNum && showOrder && <a className="shb-btn ghost sm" href={`https://wa.me/${waNum}`} target="_blank" rel="noreferrer">{tx(isEn, 'واتساب', 'WhatsApp')}</a>}
            {shop.facebookUrl && <a className="shb-btn ghost sm" href={shop.facebookUrl} target="_blank" rel="noreferrer">Facebook</a>}
            {shop.instagramUrl && <a className="shb-btn ghost sm" href={shop.instagramUrl} target="_blank" rel="noreferrer">Instagram</a>}
            {shop.tiktokUrl && <a className="shb-btn ghost sm" href={shop.tiktokUrl} target="_blank" rel="noreferrer">TikTok</a>}
            <button type="button" className="shb-btn ghost sm" onClick={p.openSideMenu}>{tx(isEn, 'المزيد', 'More')}</button>
          </div>
          <div className="shb-cred">Powered by Ghazalo</div>
        </div>
      </footer>

      <nav className="shb-dock">
        <button type="button" className="shb-di on" onClick={() => scrollTo('menu-section')}>{Icon.menu}{tx(isEn, 'المنيو', 'Menu')}</button>
        <button type="button" className="shb-di" onClick={() => scrollTo(p.offerProducts.length ? 'offers-section' : 'menu-section')}>{Icon.tag}{tx(isEn, 'العروض', 'Offers')}</button>
        {showOrder ? (
          <button type="button" className="shb-cart-w" onClick={() => (p.totalItemsCount > 0 ? p.openCart() : scrollTo('menu-section'))}>
            <span className="shb-cart">{Icon.bag}{p.totalItemsCount > 0 && <span className="cnt">{p.totalItemsCount}</span>}</span>
            <span style={{ marginTop: -2 }}>{tx(isEn, 'السلة', 'Cart')}</span>
          </button>
        ) : <span />}
        {waNum && showOrder ? (
          <a className="shb-di" href={`https://wa.me/${waNum}`} target="_blank" rel="noreferrer">{Icon.wa}{tx(isEn, 'واتساب', 'WhatsApp')}</a>
        ) : <span />}
      </nav>
    </div>
  );
};
