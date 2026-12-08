import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { getProductOptions, type ParsedProductOption } from '../utils/productVariants';
import { formatMoney } from '../utils/calculations';
import { toWhatsAppNumber } from '../utils/phone';
import { tx } from '../utils/uiLang';
import { sanitizeExternalUrl } from '../utils/adsTracking';
import type { CartItem, Product, Shop } from '../types';
import { detectShopTypeKey } from '../utils/categoryHeader';

/**
 * "فاخر فاتح" template (cream, gold and deep red, Cairo type), modelled on the Sayed El-Akeel
 * menu site: light/dark buttons in the hero, 2-column item cards with the photo on top,
 * size chips whose price follows the selection, a sticky order bar, a QR code with a
 * download button and a footer with the address.
 * Presentational only: every action is a callback into StorefrontPage, so the cart, checkout,
 * branches, orders and admin keep working exactly as in the other templates.
 */
export interface AkeelMenuProps {
  shop: Shop;
  displayName: string;
  isEn: boolean;
  toggleLang: () => void;
  dark: boolean;
  setDark: (v: boolean) => void;
  categories: string[];
  allKey: string;
  selectedCategory: string;
  setSelectedCategory: (c: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  filteredProducts: Product[];
  cart: Record<string, CartItem>;
  totalItemsCount: number;
  cartSubtotal: number;
  viewOnly: boolean;
  onBack?: () => void;
  backLabel?: string;
  addOptionToCart: (p: Product, opt: ParsedProductOption | null, qty: number) => void;
  incrementCartKey: (key: string) => void;
  decrementCart: (key: string) => void;
  openProductDetail: (p: Product, idx?: number) => void;
  openCart: () => void;
  openSideMenu: () => void;
  menuUrl: string;
  mapsUrl?: string;
  renderBranchBanner: (testId: string) => React.ReactNode;
  multiBranch: boolean;
  /** Visual skin: 'charcoal' gives the dark charcoal variant. Comes from the chosen template. */
  skin?: string;
  /** Header photo for this shop (type-based or owner-picked); empty keeps the built-in one. */
  heroImage?: string;
}

const CSS = `
.ak{--bg:#f6efe2;--bg2:#fffaf0;--card:#fffdf8;--line:#e3d2ad;--gold:#a8791f;--gold2:#d4a94a;--or:#8f1d1d;--cream:#2a1d10;--mut:#7a6648;
 font-family:'Cairo',system-ui,-apple-system,'Segoe UI',Tahoma,sans-serif;background:var(--bg);color:var(--cream);min-height:100vh;padding-bottom:0;line-height:1.5;overflow-x:clip}
.ak[data-theme=dark]{--bg:#0d0d0d;--bg2:#151313;--card:#1a1616;--line:#3a2f26;--gold:#d9ac55;--gold2:#d9ac55;--or:#b3201f;--cream:#f7ecdc;--mut:#b9a58f}
.ak *{box-sizing:border-box}
.ak button,.ak input{font:inherit}
.ak button{cursor:pointer}
.ak-hero{text-align:center;padding:22px 18px 22px;background:radial-gradient(120% 90% at 50% 0%,#fffaf0 0%,#f1e4c6 100%)}
.ak[data-theme=dark] .ak-hero{background:radial-gradient(120% 80% at 50% 0%,#4a1010 0%,#0d0d0d 72%)}
.ak[data-skin=charcoal]{font-family:'Tajawal','Cairo',system-ui,sans-serif}
.ak[data-skin=charcoal][data-theme=dark]{--bg:#121212;--bg2:#171717;--card:#1b1b1b;--line:#2f2a26;--gold:#e5a93c;--gold2:#e5a93c;--or:#e06d2b;--cream:#f6f3ee;--mut:#a9a29a;font-family:'Tajawal','Cairo',system-ui,sans-serif;background:var(--bg);color:var(--cream)}
.ak[data-skin=charcoal][data-theme=dark] .ak-hero{background:radial-gradient(120% 80% at 50% 0%,#2b1a0f 0%,#121212 70%)}
.ak[data-skin=charcoal][data-theme=dark] .ak-chips{background:rgba(18,18,18,.94);border-bottom-color:#2f2a26}
.ak[data-skin=charcoal][data-theme=dark] .ak-chips button{background:#1b1b1b;color:#f6f3ee;border-color:#2f2a26}
.ak[data-skin=charcoal][data-theme=dark] .ak-grid li{background:#1b1b1b;border:1px solid #2f2a26;box-shadow:0 8px 22px #00000066}
.ak[data-skin=charcoal][data-theme=dark] .ak-ph{background:#232323}
.ak[data-skin=charcoal][data-theme=dark] .ak-btn{background:#e06d2b;border-color:#e06d2b;color:#fff}
.ak[data-skin=charcoal][data-theme=dark] .ak-foot{background:#0c0c0c;color:#a9a29a}
.ak[data-skin=charcoal][data-theme=dark] .ak-bar{background:linear-gradient(transparent,#121212 35%)}
.ak[data-skin=charcoal][data-theme=dark] .ak-search input{background:#1b1b1b;color:#f6f3ee;border-color:#2f2a26}
.ak[data-skin=charcoal][data-theme=dark] .ak-logo{border-color:#3a332c;background:#1b1b1b;box-shadow:0 8px 22px #00000080}
.ak[data-skin=charcoal][data-theme=dark] .ak-logo.ph{background:#1b1b1b;color:#e5a93c}
.ak[data-skin=charcoal][data-theme=dark] .ak-step{background:#232323}
.ak[data-skin=charcoal][data-theme=dark] .ak-themes button[aria-pressed=true]{background:#e06d2b;color:#fff;border-color:#e06d2b}
.ak-hero-photo{position:relative;background:#121212}
.ak-hero-photo::after{content:'';position:absolute;inset:0;background:linear-gradient(180deg,rgba(6,5,4,.30) 0%,rgba(8,7,6,.55) 45%,rgba(18,18,18,.94) 80%,#121212 100%);z-index:0;pointer-events:none}
.ak-hero-photo::before{content:'';position:absolute;inset:0;background-image:var(--hero-img);background-size:cover;background-position:center 35%;filter:brightness(1.12) saturate(1.12) contrast(1.03);z-index:0}
.ak-hero-photo>*{position:relative;z-index:1}
.ak[data-theme=light] .ak-hero-photo{background:#f6efe2}
.ak[data-theme=light] .ak-hero-photo::after{background:linear-gradient(180deg,rgba(255,250,240,.62) 0%,rgba(252,246,234,.80) 48%,rgba(246,239,226,.97) 88%,#f6efe2 100%)}
.ak-hero-photo .ak-hl{text-shadow:0 2px 18px rgba(0,0,0,.55)}
.ak[data-theme=light] .ak-hero-photo .ak-hl{text-shadow:0 2px 14px rgba(255,255,255,.7)}
.ak-hero-photo .ak-desc{color:#e8e2d8}
.ak[data-theme=light] .ak-hero-photo .ak-desc{color:#5b4a33}
.ak-hero-photo .ak-addr{color:#cfc7bb}
.ak[data-theme=light] .ak-hero-photo .ak-addr{color:#6b5a42}
.ak-promo{display:inline-flex;align-items:center;gap:6px;margin:10px auto 0;padding:6px 12px;border-radius:999px;background:rgba(224,109,43,.16);color:#e06d2b;font-weight:800;font-size:12px;border:1px solid rgba(224,109,43,.35)}
.ak[data-theme=dark] .ak-promo{color:#f0a061;border-color:rgba(224,109,43,.45)}
.ak-hl{margin:10px 0 0;font-size:30px;line-height:1.25;font-weight:900;color:var(--cream)}
.ak-desc{margin:10px auto 0;color:var(--mut);font-size:14px;line-height:1.75;max-width:34ch}
.ak-stats{display:flex;justify-content:center;gap:10px;margin:16px 12px 0}
.ak-stat{flex:1;max-width:120px;padding:10px 6px;border-radius:14px;border:1px solid var(--line);background:var(--card);text-align:center}
.ak-stat b{display:block;font-size:19px;font-weight:900;color:var(--gold)}
.ak-stat span{display:block;font-size:11px;color:var(--mut);margin-top:2px}
.ak-catcount{font-size:12px;font-weight:800;color:var(--mut);background:var(--bg2);border:1px solid var(--line);border-radius:999px;padding:2px 9px}
.ak-cathead{position:relative}
.ak-cathead .ak-catcount{position:absolute;inset-inline-end:0;top:50%;transform:translateY(-50%)}
body[data-skin=charcoal] .ak-cart,body[data-skin=charcoal] .ak-sheet{background:#121212!important;border-color:#2f2a26!important;color:#f6f3ee!important}
body[data-skin=charcoal] .ak-cart h2,body[data-skin=charcoal] .ak-sheet h2{color:#f6f3ee!important}
body[data-skin=charcoal] .ak-cart [class*="bg-[#"],body[data-skin=charcoal] .ak-sheet [class*="bg-[#"]{background:#1b1b1b!important;border-color:#2f2a26!important;color:#f6f3ee!important}
body[data-skin=charcoal] .ak-cart [class*="text-[#"],body[data-skin=charcoal] .ak-sheet [class*="text-[#"]{color:#c9c2ba!important}
body[data-skin=charcoal] .ak-cart button[class*="bg-[#"],body[data-skin=charcoal] .ak-sheet button[class*="bg-[#"]{background:#2a2320!important;color:#f6f3ee!important;border-color:#3a332c!important}
body[data-skin=charcoal] .ak-cart button[class*="w-full"],body[data-skin=charcoal] .ak-sheet button[class*="w-full"]{background:#e06d2b!important;color:#fff!important;border-color:#e06d2b!important}
body[data-skin=charcoal] .ak-cart input,body[data-skin=charcoal] .ak-sheet input,body[data-skin=charcoal] .ak-cart textarea,body[data-skin=charcoal] .ak-sheet textarea{background:#1b1b1b!important;color:#f6f3ee!important;border-color:#2f2a26!important}


.ak-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px}
.ak-ic{min-height:36px;padding:0 12px;border-radius:999px;border:1px solid var(--gold);background:transparent;color:var(--gold);font-weight:700;font-size:13px}
.ak-themes{display:flex;gap:6px}
.ak-themes button{min-height:36px;padding:0 16px;border-radius:999px;border:1px solid var(--gold);background:transparent;color:var(--gold);font-weight:700}
.ak-themes button[aria-pressed=true]{background:var(--gold);color:#fff}
.ak[data-theme=dark] .ak-themes button[aria-pressed=true]{color:#1a1208}
.ak-logo{width:100px;height:100px;border-radius:14px;border:1px solid var(--gold2);object-fit:cover;box-shadow:0 8px 24px #a8791f40;background:#fff}
.ak-logo.ph{display:inline-flex;align-items:center;justify-content:center;font-size:44px;font-weight:800;color:var(--gold);background:var(--bg2)}
.ak-hero h1{margin:12px 0 0;font-size:32px;font-weight:800;color:var(--cream)}
.ak-tag{margin:2px 0 0;color:var(--gold);font-weight:600}
.ak-addr{margin:6px 12px 0;color:var(--mut);font-size:14px;line-height:1.6}
.ak-acts{display:flex;gap:10px;justify-content:center;margin:16px 0 4px;flex-wrap:wrap}
.ak-btn{display:inline-flex;align-items:center;gap:6px;justify-content:center;min-height:46px;padding:0 20px;border-radius:999px;border:1px solid var(--gold);font-weight:700;text-decoration:none}
.ak-btn.gold{background:linear-gradient(135deg,#d4a94a,#b8872b);color:#2a1606;border-color:#b8872b}
.ak-btn.ghost{background:transparent;color:var(--gold)}
.ak-chips{position:sticky;top:0;z-index:40;display:flex;gap:8px;overflow-x:auto;padding:10px 12px;background:rgba(246,239,226,.94);backdrop-filter:blur(8px);border-bottom:1px solid var(--line);scrollbar-width:none}
.ak[data-theme=dark] .ak-chips{background:rgba(13,13,13,.93)}
.ak-chips::-webkit-scrollbar{display:none}
.ak-chips button{flex:none;min-height:38px;padding:0 15px;border-radius:999px;border:1px solid var(--line);background:#fffaf0;color:var(--cream);font-weight:600}
.ak[data-theme=dark] .ak-chips button{background:var(--bg2)}
.ak-chips button.on{background:var(--gold);color:#fff;border-color:var(--gold)}
.ak-search{max-width:860px;margin:10px auto 0;padding:0 12px}
.ak-search input{width:100%;border:1px solid var(--line);border-radius:12px;padding:11px 12px;font-size:16px;background:#fff;color:#2a1d10}
.ak[data-theme=dark] .ak-search input{background:var(--bg2);color:var(--cream)}
.ak-main{max-width:860px;margin:0 auto;padding:4px 12px}
.ak-bb{max-width:860px;margin:10px auto 0;padding:0 12px}
.ak-cat{padding-top:14px;scroll-margin-top:70px}
.ak-cathead{display:flex;align-items:center;justify-content:center;text-align:center;gap:12px;margin:10px 0 12px}
.ak-cathead h2{margin:0;font-size:24px;color:var(--gold);font-weight:800}
.ak-orn{flex:1;height:1px;background:linear-gradient(90deg,transparent,var(--gold))}
.ak-orn:last-child{background:linear-gradient(270deg,transparent,var(--gold))}
.ak-grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
@media(min-width:700px){.ak-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
.ak-grid li{display:flex;flex-direction:column;gap:4px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:0 0 10px;overflow:hidden;box-shadow:0 6px 18px #a8791f1f}
.ak[data-theme=dark] .ak-grid li{box-shadow:none}
.ak-grid li.on{border-color:var(--gold);box-shadow:0 0 0 1px var(--gold) inset}
.ak-ph{width:100%;aspect-ratio:1/1;object-fit:cover;display:block;background:#f6efe2;border:0;padding:0}
.ak[data-theme=dark] .ak-ph{background:#241c1c}
.ak-ph.ico{display:flex;align-items:center;justify-content:center;font-size:30px;opacity:.55;aspect-ratio:2.4/1;color:var(--gold)}
.ak-nm{font-weight:700;font-size:15px;line-height:1.35;padding:0 12px}
.ak-nt{font-size:11px;color:var(--mut);line-height:1.5;padding:0 12px}
.ak-sz{display:flex;flex-wrap:wrap;gap:4px;padding:6px 10px 0}
.ak-sz button{flex:1;min-width:0;padding:5px 2px;border-radius:999px;border:1px solid var(--line);background:transparent;color:inherit;font-size:12px;font-weight:700}
.ak-sz button.on{background:var(--gold);color:#2a1606;border-color:var(--gold)}
.ak-row{margin-top:auto;padding:8px 12px 0;display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.ak-pr{color:var(--gold);font-weight:800;font-size:16px}
.ak-was{color:var(--mut);text-decoration:line-through;font-size:11px;font-weight:600;margin-inline-start:4px}
.ak-add{min-height:40px;padding:0 16px;border-radius:999px;border:0;background:linear-gradient(135deg,#a42424,#7d1616);color:#fff;font-weight:700}
.ak-add:disabled{opacity:.4}
.ak-step{display:inline-flex;align-items:center;background:#f1e4c6;border-radius:999px;padding:2px}
.ak[data-theme=dark] .ak-step{background:#0d0d0d}
.ak-step button{width:36px;height:36px;border-radius:50%;border:0;background:linear-gradient(135deg,#a42424,#7d1616);color:#fff;font-size:21px;line-height:1}
.ak-step em{min-width:26px;text-align:center;font-style:normal;font-weight:700}
.ak-empty{text-align:center;color:var(--mut);padding:40px 0}
.ak-qr{text-align:center;margin:28px 16px 8px;padding:20px;border:1px solid var(--line);border-radius:16px;background:var(--card);box-shadow:0 6px 18px #a8791f1f}
.ak-qr h2{margin:0 0 12px;font-size:18px;color:var(--gold)}
.ak-qr img{display:block;margin:0 auto;width:200px;height:200px;border-radius:8px;background:#fff;border:1px solid var(--line)}
.ak-qr button{display:block;margin:14px auto 0;padding:12px 22px;border-radius:999px;border:0;background:linear-gradient(135deg,#d4a94a,#b8872b);color:#2a1606;font-weight:700}
.ak-foot{background:#2a1d10;color:#d9c7a3;padding:22px 16px 150px;text-align:center;font-size:14px;margin-top:20px}
.ak[data-theme=dark] .ak-foot{background:#080808;color:var(--mut)}
.ak-foot b{color:#f6e3b4;font-size:16px}
.ak[data-theme=dark] .ak-foot b{color:var(--cream)}
.ak-foot p{margin:6px 0 0}
.ak-foot a{color:inherit}
.ak-social{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:12px}
.ak-social a{display:inline-flex;align-items:center;justify-content:center;min-height:34px;padding:0 14px;border-radius:999px;border:1px solid rgba(212,169,74,.55);font-weight:700;font-size:13px;text-decoration:none}
.ak-bar{position:fixed;inset-inline:0;bottom:0;z-index:30;padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:transparent}
.ak[data-theme=dark] .ak-bar{background:linear-gradient(transparent,#0d0d0d 35%)}
.ak-bar button{width:100%;max-width:560px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;min-height:54px;padding:0 20px;border:0;border-radius:999px;background:linear-gradient(135deg,#a42424,#7d1616);color:#fff;font-weight:700;box-shadow:0 8px 22px #7d161655}
/* ---- charcoal skin structural layer ---- */
.ak[data-skin=charcoal] .ak-pin{position:sticky;top:0;z-index:40;display:flex;align-items:center;gap:8px;padding:8px 12px;background:rgba(18,18,18,.94);backdrop-filter:blur(10px);border-bottom:1px solid #2a2320}
.ak[data-theme=light][data-skin=charcoal] .ak-pin{background:rgba(246,239,226,.95);border-bottom-color:#e2d3ba}
.ak-pin-nm{flex:1;min-width:0;font-weight:800;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#f6f3ee}
.ak[data-theme=light][data-skin=charcoal] .ak-pin-nm{color:#2a1d10}
.ak-pin button{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 13px;border-radius:999px;border:1px solid #3a332c;background:#1b1b1b;color:#f6f3ee;font-weight:800;font-size:13px;white-space:nowrap}
.ak[data-theme=light][data-skin=charcoal] .ak-pin button{background:#fff;color:#3a2a18;border-color:#e2d3ba}
.ak-pin .ak-pin-off{border-color:#e5a93c;color:#e5a93c}
.ak[data-theme=light][data-skin=charcoal] .ak-pin .ak-pin-off{color:#a8791f;border-color:#e5c37a}
.ak-pin .ak-pin-cart{background:#e06d2b;border-color:#e06d2b;color:#fff}
.ak-pin .ak-pin-cart b{font-weight:900}
.ak[data-skin=charcoal] .ak-acts{display:grid;grid-template-columns:1fr 1fr;gap:8px;max-width:430px;margin:16px auto 0}
.ak[data-skin=charcoal] .ak-acts>*{width:100%;margin:0;justify-content:center;text-align:center}
.ak[data-skin=charcoal] .ak-acts>*:nth-child(3){grid-column:1/-1}
.ak[data-skin=charcoal] .ak-chips{top:53px}
.ak[data-skin=charcoal] .ak-search{display:flex;gap:8px;align-items:center}
.ak[data-skin=charcoal] .ak-search input{flex:1;min-width:0;background:#1b1b1b;border-color:#2f2a26;color:#f6f3ee}
.ak[data-theme=light][data-skin=charcoal] .ak-search input{background:#fff;color:#2a1d10;border-color:#e2d3ba}
.ak-sort{min-height:46px;border-radius:12px;border:1px solid #2f2a26;background:#1b1b1b;color:#f6f3ee;font-weight:700;font-size:13px;padding:0 6px}
.ak[data-theme=light][data-skin=charcoal] .ak-sort{background:#fff;color:#2a1d10;border-color:#e2d3ba}
.ak[data-skin=charcoal] .ak-grid li{position:relative;background:#1b1b1b;border-color:#2a2320;border-radius:18px}
.ak[data-theme=light][data-skin=charcoal] .ak-grid li{background:#fff;border-color:#e8dcc6}
.ak-badge{position:absolute;top:8px;inset-inline-start:8px;z-index:2;background:#e06d2b;color:#fff;font-size:11px;font-weight:800;border-radius:999px;padding:3px 9px;letter-spacing:.2px}
.ak[data-skin=charcoal] .ak-pr{color:#e06d2b;font-size:19px;font-weight:900;line-height:1.1}
.ak-prs{display:block;font-size:11px;font-weight:700;color:var(--mut);margin-top:2px;text-transform:none}
body .ak-sheet button.ak-otype.on{background:#e06d2b!important;color:#fff!important;border-color:#b9521b!important;box-shadow:0 4px 14px #e06d2b66!important;font-weight:900!important}
body[data-skin=charcoal] .ak-sheet button.ak-otype.on{background:#e06d2b!important;color:#fff!important;border-color:#b9521b!important;box-shadow:0 4px 14px #e06d2b66!important}
body .ak-sheet button.ak-otype.on svg{color:#fff!important;stroke:#fff!important}
body[data-skin=charcoal] .ak-sheet button.ak-otype:not(.on){background:#2a2320!important;color:#cfc6bb!important;border-color:#3a332c!important}
.ak[data-skin=charcoal] .ak-add{background:#e06d2b;min-width:46px;min-height:38px;padding:0 15px;font-size:16px;font-weight:900}
.ak[data-skin=charcoal] .ak-row .ak-pr{flex:1 1 auto;min-width:0;font-size:17px;line-height:1.15;overflow-wrap:anywhere}
.ak[data-skin=charcoal] .ak-row .ak-add,.ak[data-skin=charcoal] .ak-row .ak-step{flex:0 0 auto;margin-inline-start:auto}
.ak[data-skin=charcoal] .ak-step{background:#241f1b;padding:3px}
.ak[data-theme=light][data-skin=charcoal] .ak-step{background:#f6efe2}
.ak[data-skin=charcoal] .ak-step button{background:#e06d2b;width:32px;height:32px;font-size:19px;font-weight:900}
.ak[data-skin=charcoal] .ak-sz button.on{background:#e06d2b;color:#fff;border-color:#e06d2b}
.ak[data-skin=charcoal]{padding-bottom:0}
.ak[data-skin=charcoal]::after{content:none}
.ak[data-theme=light][data-skin=charcoal]::after{background:linear-gradient(transparent,#f6efe2 22%)}
.ak[data-skin=charcoal] .ak-bar{background:linear-gradient(transparent,#121212 40%)}
.ak[data-theme=light][data-skin=charcoal] .ak-bar{background:linear-gradient(transparent,#f6efe2 40%)}
.ak[data-skin=charcoal] .ak-bar button{background:#e06d2b;box-shadow:0 8px 24px rgba(224,109,43,.38);font-weight:800}
.ak[data-theme=light][data-skin=charcoal] .ak-btn.gold{background:#e06d2b;border-color:#e06d2b;color:#fff}
.ak[data-theme=light][data-skin=charcoal] .ak-btn.ghost{background:#fff;border-color:#e2d3ba;color:#3a2a18}
.ak[data-skin=charcoal] .ak-btn.gold{border-color:#e06d2b}
.ak[data-skin=charcoal] .ak-acts .ak-btn{font-weight:800;min-height:48px}
`;

export const AkeelMenu: React.FC<AkeelMenuProps> = ({
  shop,
  displayName,
  isEn,
  toggleLang,
  dark,
  setDark,
  categories,
  allKey,
  selectedCategory,
  setSelectedCategory,
  searchQuery,
  setSearchQuery,
  filteredProducts,
  cart,
  totalItemsCount,
  cartSubtotal,
  viewOnly,
  onBack,
  backLabel,
  addOptionToCart,
  incrementCartKey,
  decrementCart,
  openProductDetail,
  openCart,
  openSideMenu,
  menuUrl,
  mapsUrl,
  renderBranchBanner,
  multiBranch,
  skin: skinProp,
  heroImage,
}) => {
  const [bad, setBad] = useState<Record<string, boolean>>({});
  const [sel, setSel] = useState<Record<string, number>>({});
  const [qrUrl, setQrUrl] = useState('');
  const [sortMode, setSortMode] = useState<'def' | 'lo' | 'hi'>('def');
  const secRefs = useRef<Record<string, HTMLElement | null>>({});
  const chipsRef = useRef<HTMLElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const canOrder = Boolean(shop.acceptOrders) && !viewOnly;

  useEffect(() => {
    let off = false;
    QRCode.toDataURL(menuUrl, { width: 480, margin: 2, color: { dark: '#2a1d10', light: '#ffffff' } })
      .then((u) => {
        if (!off) setQrUrl(u);
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [menuUrl]);

  const groups = useMemo(() => {
    const map = new Map<string, Product[]>();
    for (const p of filteredProducts) {
      const c = p.category || tx(isEn, 'أصناف متنوعة', 'Other');
      if (!map.has(c)) map.set(c, []);
      map.get(c)!.push(p);
    }
    const out = Array.from(map.entries());
    if (sortMode !== 'def') {
      const priceOf = (p: Product) => {
        const opts = getProductOptions(p);
        const vals = opts.length ? opts.map((o) => Number(o.price) || 0) : [Number(p.price) || 0];
        return Math.min(...vals);
      };
      out.forEach(([, items]) => {
        items.sort((a, b) => (sortMode === 'lo' ? priceOf(a) - priceOf(b) : priceOf(b) - priceOf(a)));
      });
    }
    return out;
  }, [filteredProducts, isEn, sortMode]);

  const scrollToOffers = () => {
    const first = filteredProducts.find((p) => p.isOffer);
    if (!first) return;
    const el = document.querySelector(`[data-pid="${first.id}"]`) as HTMLElement | null;
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const money = (n: number) => formatMoney(n, shop.country, undefined, isEn);
  const phone = (shop.whatsapp || '').trim();
  const waNum = toWhatsAppNumber(phone);
  const tagline = (shop.bio || '').trim();
  // The header photo follows the restaurant type, so the line under the name has to match it
  // (a fish shop must not read "مشاوي على الفحم"). An unknown type gets neutral wording.
  const shopType = detectShopTypeKey(shop, categories);
  const heroCopy = (() => {
    switch (shopType) {
      case 'grills':
        return {
          promo: ['مشاوي على الفحم', 'Grilled on charcoal'],
          head: ['طعم المشوي الأصيل', 'Real charcoal grill'],
          desc: ['مشاوي وكباب وكفتة على الفحم، وأرز وسلطات وعيش بلدي، بتتبعتلك سخنة وجاهزة.', 'Charcoal kebabs, kofta and grilled meats with rice, salads and baladi bread, sent out hot and ready.'],
        };
      case 'fish':
        return {
          promo: ['سمك طازة', 'Fresh fish'],
          head: ['سمك على أصوله', 'Real seafood'],
          desc: ['سمك مشوي ومقلي وجمبري، مع أرز وسلطات وعيش، بيتجهزلك سخن وجاهز.', 'Grilled and fried fish with shrimp, rice, salads and bread, sent out hot and ready.'],
        };
      case 'pizza':
        return {
          promo: ['عجينة طازة', 'Fresh dough'],
          head: ['بيتزا على أصولها', 'Real pizza'],
          desc: ['بيتزا طازة من الفرن، بحشوات وإضافات على مزاجك، بتوصلك سخنة.', 'Pizza fresh from the oven with the toppings you pick, delivered hot.'],
        };
      case 'falafel':
        return {
          promo: ['فلافل طازة', 'Fresh falafel'],
          head: ['طعمية على أصولها', 'Real taameya'],
          desc: ['فلافل وطعمية طازة، وفول وسلطات وعيش بلدي، بتتبعتلك سخنة وجاهزة.', 'Fresh falafel and taameya with fava beans, salads and baladi bread, sent out hot and ready.'],
        };
      case 'koshary':
        return {
          promo: ['كشري مصري', 'Egyptian koshary'],
          head: ['كشري على أصوله', 'Real koshary'],
          desc: ['كشري مصري أصلي، عدس وأرز ومكرونة وصلصة وشطة على مزاجك.', 'Real Egyptian koshary: lentils, rice, pasta, tomato sauce and chili to your taste.'],
        };
      case 'shawarma':
        return {
          promo: ['شاورما طازة', 'Fresh shawarma'],
          head: ['شاورما على أصولها', 'Real shawarma'],
          desc: ['شاورما لحمة وفراخ، عيش طازة وصوصات، بتتلفلك على الطلب.', 'Beef and chicken shawarma, fresh bread and sauces, wrapped to order.'],
        };
      case 'chicken':
        return {
          promo: ['فراخ طازة', 'Fresh chicken'],
          head: ['فراخ على أصولها', 'Real chicken'],
          desc: ['فراخ مشوية ومقرمشة، مع أرز وبطاطس وسلطات، بتوصلك سخنة.', 'Grilled and crispy chicken with rice, fries and salads, delivered hot.'],
        };
      case 'dessert':
        return {
          promo: ['حلويات طازة', 'Fresh sweets'],
          head: ['حلو على أصوله', 'Real desserts'],
          desc: ['حلويات شرقية وغربية طازة، بتتجهزلك على الطلب.', 'Fresh oriental and western desserts, made to order.'],
        };
      case 'cafe':
        return {
          promo: ['قهوة ومشروبات', 'Coffee and drinks'],
          head: ['قهوة على أصولها', 'Real coffee'],
          desc: ['قهوة ومشروبات ساخنة وباردة وعصائر طازة، بتتجهزلك على الطلب.', 'Hot and cold drinks and fresh juices, made to order.'],
        };
      default:
        return {
          promo: ['منيو إلكتروني', 'Digital menu'],
          head: ['أشهى الأطباق عندنا', 'Our best dishes'],
          desc: ['منيو كامل بأسعار واضحة، اطلب على طول من غير عمولة.', 'The full menu with clear prices. Order directly, no commission.'],
        };
    }
  })();
  const shopAddr = [shop.city, shop.address].map((x) => (x || '').trim()).filter(Boolean).join(' · ');
  const branchAddrs: string[] = (((shop as any).branches || []) as any[])
    .map((b) => [b?.name, b?.address].map((x) => String(x || '').trim()).filter(Boolean).join(': '))
    .filter(Boolean);
  const address = shopAddr || branchAddrs.join(' | ');
  const fbUrl = sanitizeExternalUrl(shop.facebookUrl);
  const igUrl = sanitizeExternalUrl(shop.instagramUrl);
  const ttUrl = sanitizeExternalUrl(shop.tiktokUrl);
  const socials: { label: string; url: string }[] = [
    ...(fbUrl ? [{ label: 'Facebook', url: fbUrl }] : []),
    ...(igUrl ? [{ label: 'Instagram', url: igUrl }] : []),
    ...(ttUrl ? [{ label: 'TikTok', url: ttUrl }] : []),
  ];

  // Keep the sticky category bar in view: every jump lands just under it, never above it.
  // Where content must start so it lands under the sticky bar (bar top + bar height + breathing room).
  const stickyOffset = () => {
    const r = chipsRef.current?.getBoundingClientRect();
    if (!r) return 120;
    const barTop = Math.min(r.top, 60);
    return barTop + r.height + 12;
  };
  const scrollToEl = (el: HTMLElement | null) => {
    if (!el) return;
    const y = el.getBoundingClientRect().top + window.scrollY - stickyOffset();
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  };
  const scrollToMenu = () => {
    scrollToEl(chipsRef.current || mainRef.current);
  };
  const goCat = (c: string) => {
    setSelectedCategory(c);
    // Let the filtered list render first, then bring that section's items up under the bar.
    window.setTimeout(() => {
      const target = c === allKey ? mainRef.current : secRefs.current[c] || mainRef.current;
      scrollToEl(target);
    }, 80);
  };

  const renderCard = (p: Product) => {
    const options = getProductOptions(p);
    const idx = Math.min(sel[p.id] ?? 0, Math.max(0, options.length - 1));
    const opt = options.length > 0 ? options[idx] : null;
    const unit = opt ? opt.price : p.price;
    const cartKey = opt ? `${p.id}__${opt.label}` : p.id;
    const qty = cart[cartKey]?.quantity || 0;
    let inCart = 0;
    for (const k of Object.keys(cart)) if (k === p.id || k.startsWith(`${p.id}__`)) inCart += cart[k].quantity;
    const priced = Number(unit) > 0;
    return (
      <li key={p.id} data-pid={p.id} className={inCart > 0 ? 'on' : ''}>
        {p.isOffer ? <span className="ak-badge">{tx(isEn, 'عرض', 'Offer')}</span> : null}
        {p.imageUrl && !bad[p.id] ? (
          <img
            onError={() => setBad((b) => ({ ...b, [p.id]: true }))}
            className="ak-ph"
            src={p.imageUrl}
            alt={p.name}
            loading="lazy"
            onClick={() => openProductDetail(p, idx)}
          />
        ) : (
          <div className="ak-ph ico" aria-hidden="true">
            🍽
          </div>
        )}
        <div className="ak-nm">{p.name}</div>
        {p.description ? <div className="ak-nt">{p.description}</div> : null}
        {options.length > 1 && (
          <div className="ak-sz">
            {options.slice(0, 6).map((o, k) => (
              <button
                key={o.raw}
                type="button"
                className={k === idx ? 'on' : ''}
                onClick={() => setSel((s) => ({ ...s, [p.id]: k }))}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}
        <div className="ak-row">
          <span className="ak-pr">
            {priced ? money(unit) : tx(isEn, 'السعر عند الطلب', 'Price on request')}
            {options.length > 1 && opt ? <span className="ak-prs">{opt.label}</span> : null}
            {p.isOffer && p.originalPrice && p.originalPrice > p.price && options.length <= 1 ? (
              <span className="ak-was">{money(p.originalPrice)}</span>
            ) : null}
          </span>
          {canOrder && priced ? (
            qty > 0 ? (
              <span className="ak-step">
                <button type="button" aria-label={tx(isEn, 'زوّد', 'More')} onClick={() => incrementCartKey(cartKey)}>
                  +
                </button>
                <em>{qty}</em>
                <button type="button" aria-label={tx(isEn, 'قلّل', 'Less')} onClick={() => decrementCart(cartKey)}>
                  −
                </button>
              </span>
            ) : (
              <button type="button" className="ak-add" data-gz-order onClick={() => addOptionToCart(p, opt, 1)}>
                {tx(isEn, 'أضف', 'Add')}
              </button>
            )
          ) : null}
        </div>
      </li>
    );
  };

  const urlSkin = (typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('skin') || '') : '');
  const skin = (skinProp || urlSkin || '').trim();
  const [skinDark, setSkinDark] = useState<boolean | null>(null);
  const effDark = skinDark === null ? (skin ? true : dark) : skinDark;
  const setTheme = (v: boolean) => { setSkinDark(v); setDark(v); };
  const heroPhoto = String(heroImage || '').trim() || 'https://ghazalo.vercel.app/api/media/cbf7641b1d4b45a1c21abac3ceb0e74c41b2b4bb';
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (skin) document.body.dataset.skin = skin;
    else delete document.body.dataset.skin;
    return () => { delete document.body.dataset.skin; };
  }, [skin]);

  const downloadQr = () => {
    if (!qrUrl) return;
    const a = document.createElement('a');
    a.href = qrUrl;
    a.download = `menu-qr-${shop.storeSlug || shop.id}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="ak" data-theme={effDark ? 'dark' : 'light'} data-skin={skin || undefined} data-testid="akeel-menu">
      <style>{CSS}</style>
      {skin ? (
        <div className="ak-pin">
          <span className="ak-pin-nm">{displayName}</span>
          {filteredProducts.some((p) => p.isOffer) ? (
            <button type="button" className="ak-pin-off" onClick={scrollToOffers}>
              {tx(isEn, 'العروض', 'Offers')}
            </button>
          ) : null}
          {canOrder ? (
            <button type="button" className="ak-pin-cart" onClick={openCart}>
              {tx(isEn, 'السلة', 'Cart')} <b>{totalItemsCount}</b>
              {totalItemsCount > 0 ? <span>· {money(cartSubtotal)}</span> : null}
            </button>
          ) : null}
        </div>
      ) : null}
      <header
        className="ak-hero ak-hero-photo"
        style={{ ['--hero-img' as string]: `url(${heroPhoto})` } as React.CSSProperties}
      >
        <div className="ak-top">
          <div className="ak-themes" role="group" aria-label={tx(isEn, 'اللون', 'Theme')}>
            <button type="button" aria-pressed={!effDark} onClick={() => setTheme(false)}>
              {tx(isEn, 'فاتح', 'Light')}
            </button>
            <button type="button" aria-pressed={effDark} onClick={() => setTheme(true)}>
              {tx(isEn, 'داكن', 'Dark')}
            </button>
          </div>
          <div className="ak-themes">
            <button type="button" className="ak-ic" onClick={toggleLang}>
              {isEn ? 'عربي' : 'EN'}
            </button>
            <button type="button" className="ak-ic" onClick={openSideMenu} aria-label={tx(isEn, 'القائمة', 'Menu')}>
              ☰
            </button>
          </div>
        </div>
        {shop.logoUrl ? (
          <img className="ak-logo" src={shop.logoUrl} alt={displayName} />
        ) : (
          <span className="ak-logo ph">{(displayName || '').trim().charAt(0)}</span>
        )}
        <h1>{displayName}</h1>
        {skin ? (
          <>
            <span className="ak-promo">{tx(isEn, heroCopy.promo[0], heroCopy.promo[1])}</span>
            <p className="ak-hl">{tagline || tx(isEn, heroCopy.head[0], heroCopy.head[1])}</p>
            <p className="ak-desc">{tx(isEn, heroCopy.desc[0], heroCopy.desc[1])}</p>
          </>
        ) : null}
        {tagline && !skin ? <p className="ak-tag">{tagline}</p> : null}
        {address ? <p className="ak-addr">{address}</p> : null}
        {skin ? (
          <div className="ak-stats">
            <div className="ak-stat"><b>{groups.reduce((n, [, its]) => n + its.length, 0)}</b><span>{tx(isEn, 'صنف', 'items')}</span></div>
            <div className="ak-stat"><b>{Math.max(categories.length - 1, 0)}</b><span>{tx(isEn, 'قسم', 'sections')}</span></div>
            <div className="ak-stat"><b>EGP</b><span>{tx(isEn, 'أسعار بالجنيه', 'prices in EGP')}</span></div>
          </div>
        ) : null}
        <div className="ak-acts">
          <button type="button" className="ak-btn gold" onClick={scrollToMenu}>
            {tx(isEn, 'اطلب الآن', 'Order now')}
          </button>
          {waNum ? (
            <a className="ak-btn ghost" href={`tel:+${waNum}`}>
              {tx(isEn, 'اتصل', 'Call')} <bdi dir="ltr">{phone}</bdi>
            </a>
          ) : null}
          {canOrder ? (
            <button type="button" className="ak-btn ghost" onClick={openCart}>
              {tx(isEn, 'طلبك', 'Your order')} {totalItemsCount}
            </button>
          ) : null}
        </div>
      </header>

      <nav className="ak-chips" ref={chipsRef} aria-label={tx(isEn, 'الأقسام', 'Categories')}>
        {categories.map((c) => (
          <button key={c} type="button" className={selectedCategory === c ? 'on' : ''} onClick={() => goCat(c)}>
            {c === allKey ? tx(isEn, 'الكل', 'All') : c}
          </button>
        ))}
      </nav>

      <div className="ak-search">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={tx(isEn, 'ابحث عن صنف', 'Search menu items')}
        />
        {skin ? (
          <select
            className="ak-sort"
            value={sortMode}
            aria-label={tx(isEn, 'ترتيب الأصناف', 'Sort items')}
            onChange={(e) => setSortMode(e.target.value as 'def' | 'lo' | 'hi')}
          >
            <option value="def">{tx(isEn, 'الترتيب', 'Sort')}</option>
            <option value="lo">{tx(isEn, 'الأرخص', 'Cheapest')}</option>
            <option value="hi">{tx(isEn, 'الأغلى', 'Priciest')}</option>
          </select>
        ) : null}
      </div>

      {multiBranch ? <div className="ak-bb">{renderBranchBanner('branch-picker-ak')}</div> : null}

      <main className="ak-main" ref={mainRef}>
        {groups.length === 0 ? (
          <p className="ak-empty">
            {tx(isEn, 'لا توجد أصناف في هذه الفئة', 'No items in this category')}
          </p>
        ) : (
          groups.map(([cat, items]) => (
            <section
              key={cat}
              className="ak-cat"
              ref={(el) => {
                secRefs.current[cat] = el;
              }}
            >
              <div className="ak-cathead">
                <span className="ak-orn" />
                <h2>{cat}</h2>
                <span className="ak-orn" />
                {skin ? <span className="ak-catcount">{items.length}</span> : null}
              </div>
              <ul className="ak-grid" data-menu-grid="1">{items.map(renderCard)}</ul>
            </section>
          ))
        )}
      </main>

      <section className="ak-qr">
        <h2>{tx(isEn, 'QR كود المنيو', 'Menu QR code')}</h2>
        {qrUrl ? <img src={qrUrl} alt="QR" /> : null}
        <button type="button" onClick={downloadQr}>
          {tx(isEn, 'حمّل QR المنيو', 'Download menu QR')}
        </button>
      </section>

      <footer className="ak-foot">
        <b>{displayName}</b>
        {address ? <p>{address}</p> : null}
        {mapsUrl ? (
          <p>
            <a href={mapsUrl} target="_blank" rel="noreferrer">
              {tx(isEn, 'الموقع على الخريطة', 'Map')}
            </a>
          </p>
        ) : null}
        {waNum ? (
          <p>
            {tx(isEn, 'للطلب والتوصيل:', 'Orders and delivery:')} <bdi dir="ltr">{phone}</bdi>
          </p>
        ) : null}
        {socials.length ? (
          <div className="ak-social">
            {socials.map((s) => (
              <a key={s.label} href={s.url} target="_blank" rel="noreferrer">
                {s.label}
              </a>
            ))}
          </div>
        ) : null}
      </footer>

      {totalItemsCount > 0 && canOrder ? (
        <div className="ak-bar">
          <button type="button" onClick={openCart}>
            <span>{tx(isEn, `${totalItemsCount} صنف`, `${totalItemsCount} items`)}</span>
            <b>{tx(isEn, 'عرض الطلب', 'View order')}</b>
            <span>{money(cartSubtotal)}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
};

export default AkeelMenu;
