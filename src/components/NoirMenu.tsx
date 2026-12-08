import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toWhatsAppNumber } from '../utils/phone';
import { getProductOptions } from '../utils/productVariants';
import { tx } from '../utils/uiLang';
import type { Product, Shop } from '../types';

/**
 * "Noir Gold" template: near-black glass + gold, Cairo type, ticker ribbon,
 * numbered offers carousel with diamond price badges, sticky category tabs,
 * big-photo item cards with size chips, and a bottom dock with a raised cart button.
 * Purely presentational: every action is a callback into StorefrontPage, so cart,
 * checkout, product sheet and orders keep working exactly as in the other templates.
 */
export interface NoirMenuProps {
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
.nr{--g1:#f6dd8e;--g2:#d4af37;--g3:#9a7420;--ink:#0a0a0d;--tx:#f5efe0;--mut:#a99f88;--line:rgba(212,175,55,.2);--glass:rgba(255,255,255,.045);
 font-family:'Cairo','Tajawal','Segoe UI',Tahoma,system-ui,sans-serif;background:var(--ink);color:var(--tx);min-height:100vh;padding-bottom:96px;overflow-x:hidden;position:relative}
.nr:before{content:"";position:fixed;inset:0;background:radial-gradient(700px 420px at 85% -5%,rgba(212,175,55,.16),transparent 70%),radial-gradient(600px 400px at -10% 40%,rgba(120,70,200,.10),transparent 70%);pointer-events:none;z-index:0}
.nr>*{position:relative;z-index:1}
.nr *{box-sizing:border-box}
.nr button{font-family:inherit;cursor:pointer}
.nr-wrap{max-width:1200px;margin:0 auto;padding:0 18px}
.nr-top{display:none}
.nr-hdr{position:sticky;top:10px;z-index:30;margin:10px 12px 0}
.nr-hdr .nr-wrap{display:flex;align-items:center;gap:12px;justify-content:space-between;background:rgba(18,18,22,.62);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border:1px solid var(--line);border-radius:99px;padding:8px 10px 8px 14px;max-width:1100px;box-shadow:0 10px 40px rgba(0,0,0,.45)}
.nr-brand{display:flex;align-items:center;gap:10px;min-width:0;background:none;border:0;padding:0;color:var(--tx);font-weight:800;font-size:1.05rem;text-align:start}
.nr-brand img,.nr-brand i{width:38px;height:38px;border-radius:50%;flex:none;object-fit:cover;border:1px solid var(--g2)}
.nr-brand i{background:linear-gradient(135deg,var(--g1),var(--g3));display:grid;place-items:center;color:#1a1305;font-style:normal;font-weight:900}
.nr-brand span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:44vw}
.nr-acts{display:flex;align-items:center;gap:8px}
.nr-ic{width:36px;height:36px;border-radius:50%;border:1px solid var(--line);background:var(--glass);color:var(--g1);display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:12px}
.nr-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:99px;border:0;font-weight:900;font-size:.88rem;padding:9px 18px;text-decoration:none;background:linear-gradient(135deg,var(--g1),var(--g2) 55%,var(--g3));color:#1a1305;box-shadow:0 6px 22px rgba(212,175,55,.28)}
.nr-btn.ghost{background:var(--glass);color:var(--g1);border:1px solid var(--line);box-shadow:none}
.nr-btn.white{padding:12px 26px;font-size:.95rem}
.nr-hero{padding:46px 0 34px;min-height:540px;display:flex;align-items:center;overflow:hidden}
.nr-hero .nr-wrap{width:100%;display:grid;grid-template-columns:1fr;gap:26px;align-items:center}
@media(min-width:860px){.nr-hero .nr-wrap{grid-template-columns:1.1fr .9fr}}
.nr-badge{background:var(--glass);border:1px solid var(--line);color:var(--g1);border-radius:99px;padding:5px 14px;font-size:.76rem;display:inline-flex;align-items:center;gap:8px;margin-bottom:14px;animation:nrUp .8s both}
.nr-badge:before{content:"";width:7px;height:7px;border-radius:50%;background:var(--g2);box-shadow:0 0 10px var(--g2)}
.nr h1{font-weight:900;font-size:clamp(2.3rem,9vw,3.6rem);margin:0;line-height:1.12;animation:nrUp .9s .1s both}
.nr h1 em{font-style:normal;background:linear-gradient(100deg,var(--g3),var(--g1),var(--g2),var(--g1),var(--g3));background-size:250% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:nrShine 5s linear infinite}
.nr-lead{color:var(--mut);font-size:.98rem;margin:14px 0 22px;max-width:520px;line-height:1.8;animation:nrUp .9s .2s both}
.nr-cta{animation:nrUp .9s .3s both}
.nr-dishwrap{position:relative;aspect-ratio:1;display:grid;place-items:center;max-width:440px;width:100%;margin:0 auto;animation:nrUp 1s .2s both}
.nr-blob{position:absolute;inset:2%;border-radius:50%;background:conic-gradient(from 0deg,transparent,var(--g2),transparent 30%,var(--g1),transparent 65%,var(--g3),transparent);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 3px),#000 calc(100% - 2px));mask:radial-gradient(farthest-side,transparent calc(100% - 3px),#000 calc(100% - 2px));animation:nrSpin 14s linear infinite}
.nr-dishwrap:before{content:"";position:absolute;inset:10%;border-radius:50%;background:radial-gradient(circle,rgba(212,175,55,.35),transparent 68%);filter:blur(30px);animation:nrPulse 5s ease-in-out infinite}
.nr-dish{position:relative;width:82%;aspect-ratio:1;border-radius:50%;overflow:hidden;box-shadow:0 30px 70px rgba(0,0,0,.7),0 0 0 1px var(--line);border:6px solid rgba(255,255,255,.06);background:#15151a;display:grid;place-items:center;font-weight:900;font-size:80px;color:var(--g2);animation:nrFloat 7s ease-in-out infinite}
.nr-dish img{width:100%;height:100%;object-fit:cover;display:block}
.nr-offers{padding:34px 0 26px}
.nr-offers .nr-wrap{display:grid;grid-template-columns:1fr;gap:16px;align-items:center}
@media(min-width:860px){.nr-offers .nr-wrap{grid-template-columns:1fr 2fr}}
.nr-offers h2{font-weight:900;font-size:1.9rem;margin:0;color:var(--g1)}
.nr-offers p{font-size:.85rem;color:var(--mut);margin:6px 0 0}
.nr-oc-row{display:flex;gap:12px;overflow-x:auto;padding-bottom:6px;scrollbar-width:none}
.nr-oc-row::-webkit-scrollbar{display:none}
.nr-oc{flex:none;width:200px;height:140px;border-radius:18px;overflow:hidden;position:relative;background:#15151a;color:#fff;display:grid;place-items:center;font-weight:800;font-size:1.1rem;text-align:center;border:1px solid var(--line);padding:8px}
.nr-oc img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.5}
.nr-oc b{position:relative;text-shadow:0 2px 10px #000}
.nr-oc small{position:absolute;inset:auto 10px 10px 10px;font-size:.72rem;background:rgba(0,0,0,.6);border:1px solid var(--line);border-radius:99px;padding:3px;text-align:center;font-weight:800;color:var(--g1)}
.nr-menu{padding:26px 0 20px}
.nr-mh{text-align:center}
.nr-mh h2{font-weight:900;font-size:2rem;margin:0;color:var(--tx)}
.nr-line{width:90px;height:3px;background:linear-gradient(90deg,transparent,var(--g2),transparent);border-radius:99px;margin:10px auto 16px}
.nr-search{max-width:520px;margin:0 auto 6px}
.nr-search input{width:100%;border:1px solid var(--line);border-radius:99px;padding:12px 18px;font-family:inherit;font-size:.9rem;outline:none;background:var(--glass);color:var(--tx)}
.nr-search input::placeholder{color:var(--mut)}
.nr-search input:focus{border-color:var(--g2)}
.nr-tabs{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;margin:14px 0 22px;padding:2px 2px 6px}
.nr-tabs::-webkit-scrollbar{display:none}
@media(min-width:700px){.nr-tabs{justify-content:center;flex-wrap:wrap;overflow:visible}}
.nr-tab{flex:none;background:var(--glass);border:1px solid var(--line);font-weight:700;font-size:.84rem;color:var(--mut);padding:7px 16px;border-radius:99px}
.nr-tab.on{color:#1a1305;background:linear-gradient(135deg,var(--g1),var(--g2));border-color:transparent;font-weight:900}
.nr-cathead{display:flex;align-items:baseline;justify-content:space-between;margin:28px 0 14px}
.nr-cathead h3{margin:0;font-size:1.4rem;font-weight:900;color:var(--g1)}
.nr-cathead span{color:var(--mut);font-size:.8rem;font-weight:700}
.nr-grid{display:grid;grid-template-columns:1fr;gap:16px}
@media(min-width:600px){.nr-grid{grid-template-columns:1fr 1fr}}
@media(min-width:900px){.nr-grid{grid-template-columns:repeat(3,1fr)}}
.nr-card{border-radius:22px;overflow:hidden;background:var(--glass);border:1px solid var(--line);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);transition:transform .25s,border-color .25s,box-shadow .25s;display:flex;flex-direction:column;animation:nrUp .7s both}
.nr-card:hover{transform:translateY(-3px);border-color:rgba(212,175,55,.5);box-shadow:0 18px 40px rgba(0,0,0,.5),0 0 30px rgba(212,175,55,.08)}
.nr-cimg{height:190px;background:#15151a;position:relative;cursor:pointer;overflow:hidden}
.nr-cimg:after{content:"";position:absolute;inset:auto 0 0 0;height:50%;background:linear-gradient(transparent,rgba(10,10,13,.85))}
.nr-cimg img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .5s}
.nr-card:hover .nr-cimg img{transform:scale(1.05)}
.nr-tag{position:absolute;z-index:2;top:10px;inset-inline-start:10px;background:linear-gradient(135deg,var(--g1),var(--g2));color:#1a1305;border-radius:99px;font-size:.72rem;font-weight:900;padding:3px 11px}
.nr-body{padding:12px 14px 14px}
.nr-name{font-weight:800;font-size:1rem;display:flex;justify-content:space-between;gap:8px}
.nr-price{color:var(--g1);font-weight:900;white-space:nowrap}
.nr-desc{color:var(--mut);font-size:.76rem;margin:5px 0;min-height:30px;line-height:1.6}
.nr-opts{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}
.nr-opts span{background:rgba(255,255,255,.05);border:1px solid var(--line);border-radius:99px;padding:3px 10px;font-size:.72rem;font-weight:700}
.nr-opts b{margin-inline-start:6px;color:var(--g1)}
.nr-add{margin-top:8px;width:100%;background:transparent;color:var(--g1);border:1px solid var(--g2);border-radius:99px;padding:9px 14px;font-weight:900;font-size:.86rem;position:relative;transition:.2s}
.nr-add:hover,.nr-add:active{background:linear-gradient(135deg,var(--g1),var(--g2));color:#1a1305}
.nr-add .cnt{position:absolute;top:-8px;inset-inline-end:10px;background:linear-gradient(135deg,var(--g1),var(--g2));color:#1a1305;border-radius:99px;font-size:.72rem;min-width:20px;height:20px;display:flex;align-items:center;justify-content:center;font-weight:900}
.nr-empty{color:var(--mut);text-align:center;padding:40px 0}
.nr-foot{border-top:1px solid var(--line);color:var(--mut);padding:30px 0 20px;margin-top:30px}
.nr-foot h5{color:var(--g1);font-size:1.3rem;font-weight:900;margin:0 0 8px}
.nr-foot p{margin:4px 0;font-size:.85rem}
.nr-links{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}
.nr-cred{color:#6f6757;font-size:.72rem;text-align:center;margin-top:20px}
.nr-cartbar{position:fixed;bottom:12px;left:12px;right:12px;z-index:40;background:linear-gradient(135deg,var(--g1),var(--g2) 60%,var(--g3));color:#1a1305;border:0;border-radius:18px;padding:13px 20px;display:flex;justify-content:space-between;align-items:center;font-weight:900;font-size:.98rem;max-width:720px;margin:0 auto;box-shadow:0 12px 40px rgba(212,175,55,.35)}
@keyframes nrUp{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
@keyframes nrShine{to{background-position:-250% 0}}
@keyframes nrSpin{to{transform:rotate(360deg)}}
@keyframes nrPulse{50%{opacity:.55;transform:scale(1.08)}}
@keyframes nrFloat{50%{transform:translateY(-10px)}}
@media(prefers-reduced-motion:reduce){.nr *{animation:none!important}}
`;

const Icon = {
  menu: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></svg>,
  tag: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 12l-8 8-9-9V3h8z" /><circle cx="7.5" cy="7.5" r="1.3" /></svg>,
  wa: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21l1.6-4.8A8.5 8.5 0 1 1 8 19.6z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2z" /></svg>,
  bag: <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8h14l-1 12H6z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>,
  phone: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></svg>,
};

export const NoirMenu: React.FC<NoirMenuProps> = (p) => {
  const { shop, isEn, displayName, currency } = p;

  useEffect(() => {
    const id = 'nr-fonts';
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
      <button type="button" className="nr-add" onClick={() => p.addToCart(x)}>
        {tx(isEn, 'أضف للسلة', 'Add to cart')}
        {n > 0 && <span className="cnt">{n}</span>}
      </button>
    );
  };

  return (
    <div className="nr">
      <style>{CSS}</style>

      <div className="nr-top">
        <div className="nr-wrap">
          <span>{shop.city || shop.address || ''}</span>
          {waNum && <span dir="ltr">{waNum.startsWith('20') ? `0${waNum.slice(2)}` : `+${waNum}`}</span>}
        </div>
      </div>

      <header className="nr-hdr">
        <div className="nr-wrap">
          <button type="button" className="nr-brand" onClick={p.onBack || (() => window.scrollTo({ top: 0, behavior: 'smooth' }))}>
            {shop.logoUrl ? <img src={shop.logoUrl} alt="" /> : <i>{displayName.slice(0, 1)}</i>}
            <span>{displayName}</span>
          </button>
          <div className="nr-acts">
            <button type="button" className="nr-ic" onClick={p.toggleLang}>{isEn ? 'ع' : 'EN'}</button>
            {showOrder && (
              <button type="button" className="nr-btn" onClick={() => (p.totalItemsCount > 0 ? p.openCart() : scrollTo('menu-section'))}>
                {tx(isEn, 'احجز طلبك', 'Order')}
              </button>
            )}
          </div>
        </div>
      </header>

      <section className="nr-hero" id="home-section">
        <div className="nr-wrap">
          <div>
            <span className="nr-badge">{tx(isEn, `أهلا بيك في ${displayName}`, `Welcome to ${displayName}`)}</span>
            <h1>{firstWords}{lastWord ? <> <em>{lastWord}</em></> : null}</h1>
            {shop.bio && <p className="nr-lead">{shop.bio}</p>}
            <button type="button" className="nr-btn white" onClick={() => scrollTo('menu-section')}>{tx(isEn, 'شوف المنيو', 'See the menu')}</button>
          </div>
          <div className="nr-dishwrap">
            <div className="nr-blob" />
            <div className="nr-dish">
              {heroImg ? <img src={heroImg} alt="" /> : <span>{displayName.slice(0, 1)}</span>}
            </div>
          </div>
        </div>
      </section>

      {p.offerProducts.length > 0 && !p.searchQuery.trim() && (
        <section className="nr-offers" id="offers-section">
          <div className="nr-wrap">
            <div>
              <h2>{tx(isEn, 'عروضنا', 'Our offers')}</h2>
              <p>{tx(isEn, 'أحسن العروض والأسعار ليك ولعيلتك', 'Our best deals for you and your family')}</p>
            </div>
            <div className="nr-oc-row">
              {p.offerProducts.map((o) => (
                <button key={o.id} type="button" className="nr-oc" onClick={() => p.openProductDetail(o)}>
                  {o.imageUrl && <img src={o.imageUrl} alt="" loading="lazy" />}
                  <b>{o.name}</b>
                  <small>{money(o.price)} {currency}</small>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="nr-menu" id="menu-section">
        <div className="nr-wrap">
          <div className="nr-mh">
            <h2>{tx(isEn, 'قائمة الطعام', 'The menu')}</h2>
            <div className="nr-line" />
          </div>
          <div className="nr-search">
            <input value={p.searchQuery} onChange={(e) => p.setSearchQuery(e.target.value)} placeholder={tx(isEn, 'ابحث في المنيو', 'Search the menu')} />
          </div>
          <div className="nr-tabs">
            {p.categories.map((c) => (
              <button key={c} type="button" className={`nr-tab${p.selectedCategory === c ? ' on' : ''}`} onClick={() => p.setSelectedCategory(c)}>
                {c === p.allKey ? tx(isEn, 'الكل', 'All') : c}
              </button>
            ))}
          </div>
          {sections.length === 0 && <div className="nr-empty">{tx(isEn, 'مفيش نتائج', 'No results')}</div>}
          {sections.map(([cat, items]) => (
            <div key={cat}>
              <div className="nr-cathead">
                <h3>{cat}</h3>
                <span>{tx(isEn, `${items.length} صنف`, `${items.length} items`)}</span>
              </div>
              <div className="nr-grid" data-menu-grid="1">
                {items.map((x) => {
                  const opts = getProductOptions(x);
                  return (
                    <article key={x.id} className={`nr-card${x.imageUrl ? ' hasimg' : ''}`}>
                      {x.imageUrl && (
                        <div className="nr-cimg" onClick={() => p.openProductDetail(x)}>
                          <img src={x.imageUrl} alt={x.name} loading="lazy" />
                          {x.isOffer && <span className="nr-tag">{x.offerLabel || tx(isEn, 'عرض', 'Deal')}</span>}
                        </div>
                      )}
                      <div className="nr-body">
                        <div className="nr-name"><span>{x.name}</span>{opts.length === 0 && <span className="nr-price">{money(x.price)} {currency}</span>}</div>
                        {x.description && <div className="nr-desc">{x.description}</div>}
                        {opts.length > 0 && (
                          <div className="nr-opts">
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

      <footer className="nr-foot">
        <div className="nr-wrap">
          <h5>{displayName}</h5>
          {shop.address && <p>{shop.address}</p>}
          {shop.city && !shop.address && <p>{shop.city}</p>}
          <p>{tx(isEn, `${catCount} قسم و${p.filteredProducts.length} صنف`, `${catCount} sections, ${p.filteredProducts.length} items`)}</p>
          <div className="nr-links">
            {shop.googleMapsUrl && <a className="nr-btn" href={shop.googleMapsUrl} target="_blank" rel="noreferrer">{tx(isEn, 'الموقع على الخريطة', 'Map')}</a>}
            {waNum && showOrder && <a className="nr-btn" href={`https://wa.me/${waNum}`} target="_blank" rel="noreferrer">{tx(isEn, 'واتساب', 'WhatsApp')}</a>}
            {shop.facebookUrl && <a className="nr-btn" href={shop.facebookUrl} target="_blank" rel="noreferrer">Facebook</a>}
            {shop.instagramUrl && <a className="nr-btn" href={shop.instagramUrl} target="_blank" rel="noreferrer">Instagram</a>}
            {shop.tiktokUrl && <a className="nr-btn" href={shop.tiktokUrl} target="_blank" rel="noreferrer">TikTok</a>}
            <button type="button" className="nr-btn ghost" onClick={p.openSideMenu}>{tx(isEn, 'المزيد', 'More')}</button>
          </div>
          <div className="nr-cred">Powered by Ghazalo</div>
        </div>
      </footer>

      {showOrder && p.totalItemsCount > 0 && (
        <button type="button" className="nr-cartbar" onClick={p.openCart}>
          <span>{tx(isEn, 'السلة', 'Cart')} · {p.totalItemsCount}</span>
          <b>{money(p.cartSubtotal)} {currency}</b>
        </button>
      )}
    </div>
  );
};
