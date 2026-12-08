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
export interface SarayaMenuProps {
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
.sry{--yellow:#ffb800;--orange:#ff8a00;--red:#c8102e;--line:#f0e6d6;--muted:#8a7a65;
 font-family:'Cairo','Tajawal','Segoe UI',Tahoma,system-ui,sans-serif;background:#fff;color:#111;min-height:100vh;padding-bottom:90px;overflow-x:hidden}
.sry *{box-sizing:border-box}
.sry button{font-family:inherit;cursor:pointer}
.sry-wrap{max-width:1200px;margin:0 auto;padding:0 20px}
.sry-top{background:#fff;border-bottom:1px solid var(--line);padding:6px 0;font-size:.78rem;color:var(--muted)}
.sry-top .sry-wrap{display:flex;justify-content:space-between;gap:10px}
.sry-hdr{position:sticky;top:0;z-index:30;background:#fff;box-shadow:0 2px 12px #0001;padding:10px 0}
.sry-hdr .sry-wrap{display:flex;align-items:center;gap:14px;justify-content:space-between}
.sry-brand{display:flex;align-items:center;gap:10px;min-width:0;background:none;border:0;padding:0;color:var(--red);font-weight:900;font-size:1.3rem;line-height:1.1;text-align:start}
.sry-brand img,.sry-brand i{width:46px;height:46px;border-radius:50%;flex:none;object-fit:cover}
.sry-brand i{background:linear-gradient(135deg,var(--yellow),var(--orange));display:grid;place-items:center;color:#fff;font-style:normal;font-size:1.4rem}
.sry-brand span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:48vw}
.sry-acts{display:flex;align-items:center;gap:8px}
.sry-ic{width:38px;height:38px;border-radius:50%;border:1px solid var(--line);background:#fff;color:#111;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;text-decoration:none}
.sry-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:99px;border:0;font-weight:900;font-size:.9rem;padding:9px 18px;text-decoration:none;background:var(--yellow);color:#111}
.sry-btn.ghost{background:#fff3cd}
.sry-btn.white{background:#fff;color:#111;padding:11px 24px}
.sry-hero{background:radial-gradient(1200px 600px at 70% 20%,#2a2a2a,#0e0e0e);color:#fff;overflow:hidden;padding:40px 0;min-height:480px;display:flex;align-items:center}
.sry-hero .sry-wrap{width:100%;display:grid;grid-template-columns:1fr;gap:20px;align-items:center}
@media(min-width:860px){.sry-hero .sry-wrap{grid-template-columns:1.1fr .9fr}}
.sry-badge{background:#ffffff18;border:1px solid #ffffff30;border-radius:99px;padding:4px 12px;font-size:.75rem;display:inline-block;margin-bottom:12px}
.sry h1{font-weight:900;font-size:clamp(2.2rem,8vw,3.2rem);margin:0;line-height:1.1}
.sry h1 em{font-style:normal;color:var(--yellow)}
.sry-lead{color:#bbb;font-size:.95rem;margin:12px 0 18px;max-width:520px;line-height:1.7}
.sry-dishwrap{position:relative;aspect-ratio:1;display:grid;place-items:center;max-width:460px;width:100%;margin:0 auto}
.sry-blob{position:absolute;width:86%;height:86%;background:linear-gradient(135deg,#ffb84d,#ff8a00);border-radius:38% 62% 60% 40%/40% 40% 60% 60%;transform:rotate(-8deg)}
.sry-dish{position:relative;width:88%;aspect-ratio:1;border-radius:50%;overflow:hidden;box-shadow:0 20px 60px #0008;border:8px solid #ffffff22;background:#1b1b1b;display:grid;place-items:center;font-weight:900;font-size:80px;color:var(--yellow)}
.sry-dish img{width:100%;height:100%;object-fit:cover;display:block}
.sry-offers{background:var(--yellow);padding:46px 0 38px}
.sry-offers .sry-wrap{display:grid;grid-template-columns:1fr;gap:20px;align-items:center}
@media(min-width:860px){.sry-offers .sry-wrap{grid-template-columns:1fr 2fr}}
.sry-offers h2{font-weight:900;font-size:2rem;margin:0}
.sry-offers p{font-size:.85rem;color:#5a4100;margin:6px 0 0}
.sry-oc-row{display:flex;gap:12px;overflow-x:auto;padding-bottom:6px;scrollbar-width:none}
.sry-oc-row::-webkit-scrollbar{display:none}
.sry-oc{flex:none;width:200px;height:150px;border-radius:16px;overflow:hidden;position:relative;background:#111;color:#fff;display:grid;place-items:center;font-weight:900;font-size:1.25rem;text-align:center;border:0;padding:8px}
.sry-oc img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.45}
.sry-oc b{position:relative}
.sry-oc small{position:absolute;inset:auto 10px 10px 10px;font-size:.7rem;background:#0008;border-radius:8px;padding:4px;text-align:center;font-weight:700}
.sry-menu{padding:30px 0 20px}
.sry-mh{text-align:center}
.sry-mh h2{font-weight:900;font-size:2.2rem;margin:0;color:var(--red)}
.sry-line{width:120px;height:8px;background:linear-gradient(90deg,var(--yellow),var(--orange));border-radius:99px;margin:8px auto 16px}
.sry-search{max-width:520px;margin:0 auto 6px}
.sry-search input{width:100%;border:1px solid var(--line);border-radius:99px;padding:11px 18px;font-family:inherit;font-size:.9rem;outline:none;background:#fff}
.sry-search input:focus{border-color:var(--orange)}
.sry-tabs{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin:14px 0 22px}
.sry-tab{background:transparent;border:0;border-bottom:2px solid transparent;font-weight:800;font-size:.85rem;color:var(--muted);padding:6px 12px;border-radius:99px}
.sry-tab.on{color:#111;background:#fff3cd;border-bottom-color:var(--red)}
.sry-cathead{display:flex;align-items:baseline;justify-content:space-between;margin:26px 0 14px}
.sry-cathead h3{margin:0;font-size:1.4rem;font-weight:900;color:var(--red)}
.sry-cathead span{color:var(--muted);font-size:.8rem;font-weight:700}
.sry-grid{display:grid;grid-template-columns:1fr;gap:18px}
@media(min-width:600px){.sry-grid{grid-template-columns:1fr 1fr}}
@media(min-width:900px){.sry-grid{grid-template-columns:repeat(3,1fr)}}
.sry-card{border-radius:18px;overflow:hidden;background:#fff;border:1px solid var(--line);box-shadow:0 6px 18px #00000008;transition:.2s;display:flex;flex-direction:column}
.sry-card:hover{transform:translateY(-2px);box-shadow:0 12px 30px #0001}
.sry-cimg{height:200px;background:#f7f3ee;position:relative;cursor:pointer}
.sry-cimg img{width:100%;height:100%;object-fit:cover;display:block}
.sry-tag{position:absolute;top:10px;inset-inline-start:10px;background:var(--red);color:#fff;border-radius:99px;font-size:.72rem;font-weight:900;padding:3px 10px}
.sry-body{padding:10px 12px 12px;background:#fff;border-radius:14px;margin:0 10px 10px;box-shadow:0 8px 20px #0001;position:relative}
.sry-card.hasimg .sry-body{margin-top:-28px}
.sry-card:not(.hasimg) .sry-body{margin-top:10px;box-shadow:none;border:1px solid var(--line)}
.sry-name{font-weight:900;font-size:.95rem;display:flex;justify-content:space-between;gap:6px}
.sry-price{color:var(--red);font-weight:900;white-space:nowrap}
.sry-desc{color:#9a8572;font-size:.72rem;margin:4px 0;min-height:30px;line-height:1.5}
.sry-opts{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}
.sry-opts span{background:#f7f3ee;border:1px solid #eee;border-radius:99px;padding:3px 9px;font-size:.72rem;font-weight:700}
.sry-opts b{margin-inline-start:5px;color:var(--red)}
.sry-add{margin-top:8px;width:100%;background:#111;color:#fff;border:0;border-radius:99px;padding:8px 14px;font-weight:900;font-size:.85rem;position:relative}
.sry-add .cnt{position:absolute;top:-8px;inset-inline-end:8px;background:var(--yellow);color:#111;border-radius:99px;font-size:.72rem;min-width:20px;height:20px;display:flex;align-items:center;justify-content:center;font-weight:900}
.sry-empty{color:var(--muted);text-align:center;padding:40px 0}
.sry-foot{background:#111;color:#ddd;padding:30px 0 20px;margin-top:30px}
.sry-foot h5{color:var(--yellow);font-size:1.3rem;font-weight:900;margin:0 0 8px}
.sry-foot p{margin:4px 0;font-size:.85rem}
.sry-links{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}
.sry-cred{color:#888;font-size:.72rem;text-align:center;margin-top:20px}
.sry-cartbar{position:fixed;bottom:12px;left:12px;right:12px;z-index:40;background:#111;color:#fff;border:0;border-radius:16px;padding:12px 18px;display:flex;justify-content:space-between;align-items:center;font-weight:900;font-size:.95rem;max-width:720px;margin:0 auto}
.sry-cartbar b{color:var(--yellow)}
`;

const Icon = {
  menu: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></svg>,
  tag: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 12l-8 8-9-9V3h8z" /><circle cx="7.5" cy="7.5" r="1.3" /></svg>,
  wa: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21l1.6-4.8A8.5 8.5 0 1 1 8 19.6z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2z" /></svg>,
  bag: <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8h14l-1 12H6z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>,
  phone: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></svg>,
};

export const SarayaMenu: React.FC<SarayaMenuProps> = (p) => {
  const { shop, isEn, displayName, currency } = p;

  useEffect(() => {
    const id = 'sry-fonts';
    if (document.getElementById(id)) return;
    const l = document.createElement('link');
    l.id = id;
    l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&family=Tajawal:wght@700;900&display=swap';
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

  const catCount = p.categories.filter((c) => c !== p.allKey).length;
  const words = displayName.trim().split(/\s+/);
  const lastWord = words.length > 1 ? words[words.length - 1] : '';
  const firstWords = words.length > 1 ? words.slice(0, -1).join(' ') : displayName;
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const money = (n: number) => `${n}`;
  const heroImg = shop.coverImage || p.offerProducts.find((o) => o.imageUrl)?.imageUrl || p.filteredProducts.find((o) => o.imageUrl)?.imageUrl;

  const renderAdd = (x: Product) => {
    if (!showOrder) return null;
    const n = p.getProductCartCount(x.id);
    return (
      <button type="button" className="sry-add" onClick={() => p.addToCart(x)}>
        {tx(isEn, 'أضف للسلة', 'Add to cart')}
        {n > 0 && <span className="cnt">{n}</span>}
      </button>
    );
  };

  return (
    <div className="sry">
      <style>{CSS}</style>

      <div className="sry-top">
        <div className="sry-wrap">
          <span>{shop.city || shop.address || ''}</span>
          {waNum && <span dir="ltr">{waNum.startsWith('20') ? `0${waNum.slice(2)}` : `+${waNum}`}</span>}
        </div>
      </div>

      <header className="sry-hdr">
        <div className="sry-wrap">
          <button type="button" className="sry-brand" onClick={p.onBack || (() => window.scrollTo({ top: 0, behavior: 'smooth' }))}>
            {shop.logoUrl ? <img src={shop.logoUrl} alt="" /> : <i>{displayName.slice(0, 1)}</i>}
            <span>{displayName}</span>
          </button>
          <div className="sry-acts">
            <button type="button" className="sry-ic" onClick={p.toggleLang}>{isEn ? 'ع' : 'EN'}</button>
            {showOrder && (
              <button type="button" className="sry-btn" onClick={() => (p.totalItemsCount > 0 ? p.openCart() : scrollTo('menu-section'))}>
                {tx(isEn, 'احجز طلبك', 'Order')}
              </button>
            )}
          </div>
        </div>
      </header>

      <section className="sry-hero" id="home-section">
        <div className="sry-wrap">
          <div>
            <span className="sry-badge">{tx(isEn, `أهلا بيك في ${displayName}`, `Welcome to ${displayName}`)}</span>
            <h1>{firstWords}{lastWord ? <> <em>{lastWord}</em></> : null}</h1>
            {shop.bio && <p className="sry-lead">{shop.bio}</p>}
            <button type="button" className="sry-btn white" onClick={() => scrollTo('menu-section')}>{tx(isEn, 'شوف المنيو', 'See the menu')}</button>
          </div>
          <div className="sry-dishwrap">
            <div className="sry-blob" />
            <div className="sry-dish">
              {heroImg ? <img src={heroImg} alt="" /> : <span>{displayName.slice(0, 1)}</span>}
            </div>
          </div>
        </div>
      </section>

      {p.offerProducts.length > 0 && !p.searchQuery.trim() && (
        <section className="sry-offers" id="offers-section">
          <div className="sry-wrap">
            <div>
              <h2>{tx(isEn, 'عروضنا', 'Our offers')}</h2>
              <p>{tx(isEn, 'أحسن العروض والأسعار ليك ولعيلتك', 'Our best deals for you and your family')}</p>
            </div>
            <div className="sry-oc-row">
              {p.offerProducts.map((o) => (
                <button key={o.id} type="button" className="sry-oc" onClick={() => p.openProductDetail(o)}>
                  {o.imageUrl && <img src={o.imageUrl} alt="" loading="lazy" />}
                  <b>{o.name}</b>
                  <small>{money(o.price)} {currency}</small>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="sry-menu" id="menu-section">
        <div className="sry-wrap">
          <div className="sry-mh">
            <h2>{tx(isEn, 'قائمة الطعام', 'The menu')}</h2>
            <div className="sry-line" />
          </div>
          <div className="sry-search">
            <input value={p.searchQuery} onChange={(e) => p.setSearchQuery(e.target.value)} placeholder={tx(isEn, 'ابحث في المنيو', 'Search the menu')} />
          </div>
          <div className="sry-tabs">
            {p.categories.map((c) => (
              <button key={c} type="button" className={`sry-tab${p.selectedCategory === c ? ' on' : ''}`} onClick={() => p.setSelectedCategory(c)}>
                {c === p.allKey ? tx(isEn, 'الكل', 'All') : c}
              </button>
            ))}
          </div>
          {sections.length === 0 && <div className="sry-empty">{tx(isEn, 'مفيش نتائج', 'No results')}</div>}
          {sections.map(([cat, items]) => (
            <div key={cat}>
              <div className="sry-cathead">
                <h3>{cat}</h3>
                <span>{tx(isEn, `${items.length} صنف`, `${items.length} items`)}</span>
              </div>
              <div className="sry-grid" data-menu-grid="1">
                {items.map((x) => {
                  const opts = getProductOptions(x);
                  return (
                    <article key={x.id} className={`sry-card${x.imageUrl ? ' hasimg' : ''}`}>
                      {x.imageUrl && (
                        <div className="sry-cimg" onClick={() => p.openProductDetail(x)}>
                          <img src={x.imageUrl} alt={x.name} loading="lazy" />
                          {x.isOffer && <span className="sry-tag">{x.offerLabel || tx(isEn, 'عرض', 'Deal')}</span>}
                        </div>
                      )}
                      <div className="sry-body">
                        <div className="sry-name"><span>{x.name}</span>{opts.length === 0 && <span className="sry-price">{money(x.price)} {currency}</span>}</div>
                        {x.description && <div className="sry-desc">{x.description}</div>}
                        {opts.length > 0 && (
                          <div className="sry-opts">
                            {opts.map((o) => (<span key={o.label}>{o.label}<b>{money(o.price)}</b></span>))}
                          </div>
                        )}
                        {renderAdd(x)}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      <footer className="sry-foot">
        <div className="sry-wrap">
          <h5>{displayName}</h5>
          {shop.address && <p>{shop.address}</p>}
          {shop.city && !shop.address && <p>{shop.city}</p>}
          <p>{tx(isEn, `${catCount} قسم و${p.filteredProducts.length} صنف`, `${catCount} sections, ${p.filteredProducts.length} items`)}</p>
          <div className="sry-links">
            {shop.googleMapsUrl && <a className="sry-btn" href={shop.googleMapsUrl} target="_blank" rel="noreferrer">{tx(isEn, 'الموقع على الخريطة', 'Map')}</a>}
            {waNum && showOrder && <a className="sry-btn" href={`https://wa.me/${waNum}`} target="_blank" rel="noreferrer">{tx(isEn, 'واتساب', 'WhatsApp')}</a>}
            {shop.facebookUrl && <a className="sry-btn" href={shop.facebookUrl} target="_blank" rel="noreferrer">Facebook</a>}
            {shop.instagramUrl && <a className="sry-btn" href={shop.instagramUrl} target="_blank" rel="noreferrer">Instagram</a>}
            {shop.tiktokUrl && <a className="sry-btn" href={shop.tiktokUrl} target="_blank" rel="noreferrer">TikTok</a>}
            <button type="button" className="sry-btn ghost" onClick={p.openSideMenu}>{tx(isEn, 'المزيد', 'More')}</button>
          </div>
          <div className="sry-cred">Powered by Ghazalo</div>
        </div>
      </footer>

      {showOrder && p.totalItemsCount > 0 && (
        <button type="button" className="sry-cartbar" onClick={p.openCart}>
          <span>{tx(isEn, 'السلة', 'Cart')} · {p.totalItemsCount}</span>
          <b>{money(p.cartSubtotal)} {currency}</b>
        </button>
      )}
    </div>
  );
};
