import React, { useEffect, useRef } from 'react';
import { LightScene } from '../components/LightScene';
import { LuxeTicker } from '../components/LuxeTicker';
import { SUBSCRIPTION_PRICING, SUPPORT_CONTACT } from '../types';
import { setStoredUiLang, tx, useUiLang } from '../utils/uiLang';

/** Preview of a luxury black + gold landing page. Lives at /luxe, replaces nothing. */
const CSS = `
.lx{--g1:#f6dd8e;--g2:#d4af37;--g3:#8a6a1c;--ink:#FBF7EF;--tx:#241E15;--mut:#6E6555;--line:rgba(176,138,64,.28);--glass:rgba(255,255,255,.66);
 font-family:'Cairo','Tajawal','Segoe UI',Tahoma,system-ui,sans-serif;background:transparent;color:var(--tx);min-height:100vh;overflow-x:hidden;position:relative}
html:has(.lx){background:#FBF7EF}body:has(.lx){background:transparent!important}
.lx *{box-sizing:border-box}
.lx a{color:inherit;text-decoration:none}
.lx-bg{position:fixed;inset:0;pointer-events:none;z-index:0;overflow:hidden}
.lx-orb{position:absolute;border-radius:50%;filter:blur(70px);opacity:.5;animation:lxDrift 18s ease-in-out infinite}
.lx-orb.a{width:420px;height:420px;background:#f2dda8;top:-120px;inset-inline-end:-80px;opacity:.55}
.lx-orb.b{width:360px;height:360px;background:#e8d3ae;top:45%;inset-inline-start:-120px;opacity:.45;animation-delay:-6s}
.lx-orb.c{width:300px;height:300px;background:#efdcb2;bottom:-100px;inset-inline-end:10%;opacity:.4;animation-delay:-11s}
.lx-grid{position:absolute;inset:0;background-image:linear-gradient(rgba(176,138,64,.10) 1px,transparent 1px),linear-gradient(90deg,rgba(176,138,64,.10) 1px,transparent 1px);background-size:56px 56px;-webkit-mask:radial-gradient(ellipse at 50% 20%,#000,transparent 70%);mask:radial-gradient(ellipse at 50% 20%,#000,transparent 70%)}
.lx>main,.lx>header,.lx>footer{position:relative;z-index:1}
.lx-w{max-width:1120px;margin:0 auto;padding:0 18px}
.lx-nav{position:sticky;top:10px;z-index:30;margin:10px 12px 0}
.lx-nav .lx-w{max-width:1080px;display:flex;align-items:center;justify-content:space-between;gap:10px;background:rgba(255,255,255,.82);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border:1px solid var(--line);border-radius:99px;padding:8px 10px 8px 16px;box-shadow:0 10px 30px rgba(120,90,30,.12)}
.lx-logo{display:flex;align-items:center;gap:9px;font-weight:900;font-size:1.15rem}
.lx-logo i{width:32px;height:32px;border-radius:10px;background:linear-gradient(135deg,var(--g1),var(--g3));display:grid;place-items:center;color:#1a1305;font-style:normal;font-weight:900}
.lx-links{display:none;gap:22px;color:var(--mut);font-size:.9rem;font-weight:600}
.lx-links a:hover{color:var(--g1)}
@media(min-width:820px){.lx-links{display:flex}}
.lx-r{display:flex;align-items:center;gap:8px}
.lx-ic{width:36px;height:36px;border-radius:50%;border:1px solid var(--line);background:var(--glass);color:var(--g3);font-weight:800;font-size:12px;cursor:pointer}
.lx-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:99px;border:0;font-weight:900;font-size:.9rem;padding:10px 20px;background:linear-gradient(135deg,var(--g1),var(--g2) 55%,var(--g3));color:#1a1305;box-shadow:0 8px 28px rgba(212,175,55,.28);cursor:pointer;transition:transform .2s}
.lx-btn:hover{transform:translateY(-2px)}
.lx-btn.big{padding:14px 30px;font-size:1rem}

.lx-btn.ghost{background:var(--glass);color:var(--g3);border:1px solid var(--line);box-shadow:none}
.lx-hero{padding:56px 0 40px}
.lx-hero .lx-w{display:grid;gap:36px;align-items:center}
@media(min-width:900px){.lx-hero .lx-w{grid-template-columns:1.15fr .85fr}}
.lx-badge{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--glass);color:var(--g1);border-radius:99px;padding:6px 14px;font-size:.8rem;font-weight:700;animation:lxUp .8s both;color:var(--g3)}
.lx-badge:before{content:"";width:7px;height:7px;border-radius:50%;background:#c8a24a;box-shadow:0 0 10px rgba(200,162,74,.8)}
.lx h1{font-size:clamp(2.4rem,9.5vw,4.2rem);line-height:1.12;font-weight:900;margin:16px 0 0;animation:lxUp .9s .1s both}
.lx h1 em{font-style:normal;background:linear-gradient(100deg,#8a6a1c,#c8a24a,#a8821f,#c8a24a,#8a6a1c);background-size:250% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:lxShine 5s linear infinite}
.lx-sub{color:var(--mut);font-size:1.05rem;line-height:1.85;max-width:540px;margin:18px 0 26px;animation:lxUp .9s .2s both}
.lx-cta{display:flex;gap:12px;flex-wrap:wrap;animation:lxUp .9s .3s both}
.lx-stats{display:flex;gap:26px;margin-top:30px;flex-wrap:wrap;animation:lxUp .9s .4s both}
.lx-stats b{display:block;font-size:1.5rem;color:var(--g3)}
.lx-stats span{color:var(--mut);font-size:.8rem}
.lx-phonewrap{position:relative;display:grid;place-items:center;animation:lxUp 1s .25s both}
.lx-ring{position:absolute;width:min(380px,92%);aspect-ratio:1;border-radius:50%;background:conic-gradient(from 0deg,transparent,var(--g2),transparent 30%,var(--g1),transparent 65%,var(--g3),transparent);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 1px));mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 1px));animation:lxSpin 16s linear infinite}
.lx-phone{position:relative;width:min(250px,64vw);aspect-ratio:9/18;border-radius:34px;border:1px solid rgba(212,175,55,.45);background:linear-gradient(160deg,#fffdf8,#f3ebdc);box-shadow:0 30px 60px rgba(120,90,30,.18),0 0 50px rgba(212,175,55,.16);padding:14px;animation:lxFloat 7s ease-in-out infinite;overflow:hidden}
.lx-ph-h{height:56px;border-radius:16px;background:linear-gradient(135deg,rgba(246,221,142,.5),rgba(212,175,55,.12));border:1px solid var(--line);display:flex;align-items:center;padding:0 12px;font-weight:800;color:var(--g3);font-size:.9rem}
.lx-ph-t{display:flex;gap:6px;margin:10px 0}
.lx-ph-t span{padding:4px 10px;border-radius:99px;font-size:.6rem;border:1px solid var(--line);color:var(--mut)}
.lx-ph-t span:first-child{background:var(--g2);color:#2A1E05;font-weight:800}
.lx-ph-c{display:flex;gap:9px;align-items:center;padding:8px;border-radius:14px;background:var(--glass);border:1px solid var(--line);margin-bottom:8px}
.lx-ph-c i{width:42px;height:42px;border-radius:12px;background:linear-gradient(135deg,#f0e0b8,#c8a24a);flex:none}
.lx-ph-c b{display:block;font-size:.72rem}
.lx-ph-c small{color:var(--g3);font-size:.7rem;font-weight:800}
.lx-ph-bar{position:absolute;inset:auto 14px 14px 14px;height:40px;border-radius:14px;background:linear-gradient(135deg,var(--g1),var(--g2));color:#1a1305;font-weight:900;font-size:.72rem;display:flex;align-items:center;justify-content:space-between;padding:0 14px}
.lx-sec{padding:56px 0}
.lx-eye{color:var(--g3);font-weight:800;font-size:.8rem;letter-spacing:.12em;text-transform:uppercase}
.lx-sec h2{font-size:clamp(1.7rem,6vw,2.6rem);font-weight:900;margin:8px 0 10px;line-height:1.2}
.lx-sec p.lead{color:var(--mut);max-width:560px;line-height:1.8;margin:0 0 30px}
.lx-cards{display:grid;gap:14px;grid-template-columns:1fr}
@media(min-width:640px){.lx-cards{grid-template-columns:1fr 1fr}}
@media(min-width:960px){.lx-cards{grid-template-columns:repeat(3,1fr)}}
.lx-card{background:var(--glass);border:1px solid var(--line);border-radius:22px;padding:22px;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);transition:transform .25s,border-color .25s}
.lx-card:hover{transform:translateY(-4px);border-color:rgba(212,175,55,.55)}
.lx-card .ico{width:46px;height:46px;border-radius:14px;background:linear-gradient(135deg,rgba(246,221,142,.22),rgba(212,175,55,.06));border:1px solid var(--line);display:grid;place-items:center;font-size:1.3rem;margin-bottom:14px}
.lx-card h3{margin:0 0 6px;font-size:1.08rem;font-weight:800}
.lx-card p{margin:0;color:var(--mut);font-size:.9rem;line-height:1.75}
.lx-steps{display:grid;gap:14px}
@media(min-width:760px){.lx-steps{grid-template-columns:repeat(3,1fr)}}
.lx-step{position:relative;padding:22px;border-radius:22px;border:1px solid var(--line);background:var(--glass)}
.lx-step b{display:block;font-size:2.6rem;font-weight:900;background:linear-gradient(135deg,#d4af37,#8a6a1c);-webkit-background-clip:text;background-clip:text;color:transparent;line-height:1}
.lx-step h3{margin:8px 0 4px;font-size:1.05rem}
.lx-step p{margin:0;color:var(--mut);font-size:.88rem;line-height:1.7}
.lx-price{display:grid;gap:14px}
@media(min-width:760px){.lx-price{grid-template-columns:repeat(3,1fr)}}
.lx-pc{border-radius:24px;border:1px solid var(--line);background:var(--glass);padding:26px;display:flex;flex-direction:column;gap:10px}
.lx-pc.hot{border-color:var(--g2);background:linear-gradient(160deg,rgba(212,175,55,.14),rgba(255,255,255,.03));box-shadow:0 0 50px rgba(212,175,55,.12)}
.lx-pc h3{margin:0;color:var(--g3)}
.lx-pc .pr{font-size:2.2rem;font-weight:900}
.lx-pc .pr small{font-size:.85rem;color:var(--mut);font-weight:600}
.lx-pc ul{list-style:none;padding:0;margin:4px 0 10px;display:grid;gap:7px;color:var(--mut);font-size:.88rem}
.lx-pc li:before{content:"✓";color:var(--g2);margin-inline-end:8px;font-weight:900}
.lx-final{text-align:center;border:1px solid var(--line);border-radius:30px;padding:46px 20px;background:radial-gradient(500px 220px at 50% 0,rgba(212,175,55,.2),transparent 70%),var(--glass)}
.lx-final h2{margin:0 0 10px;font-size:clamp(1.7rem,6vw,2.5rem);font-weight:900}
.lx-final p{color:var(--mut);margin:0 0 22px}
.lx-foot{padding:30px 0 40px;color:var(--mut);font-size:.82rem;text-align:center}
.lx-rv{opacity:0;transform:translateY(22px);transition:opacity .7s,transform .7s}
.lx-rv.in{opacity:1;transform:none}
@keyframes lxUp{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
@keyframes lxShine{to{background-position:-250% 0}}
@keyframes lxSpin{to{transform:rotate(360deg)}}
@keyframes lxFloat{50%{transform:translateY(-10px)}}
@keyframes lxDrift{50%{transform:translate(40px,30px) scale(1.12)}}
@media(prefers-reduced-motion:reduce){.lx *{animation:none!important}.lx-rv{opacity:1;transform:none}}
`;

export const LandingLuxe: React.FC = () => {
  const { isEn } = useUiLang();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const els = Array.from(root.current?.querySelectorAll('.lx-rv') || []);
    if (!('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.12 });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);

  const features = [
    ['📱', tx(isEn, 'منيو بالصور والأسعار', 'Visual menu, clear prices'), tx(isEn, 'الزبون يفتح اللينك أو الـQR ويلاقي كل صنف بصورته وسعره في ثانية.', 'Guests open a link or QR and see every dish with photo and price instantly.')],
    ['💬', tx(isEn, 'طلبات على واتساب', 'Orders on WhatsApp'), tx(isEn, 'الطلب يوصلك جاهز على واتساب، من غير عمولة ولا وسيط.', 'Orders reach you ready on WhatsApp, no commission, no middleman.')],
    ['✨', tx(isEn, 'قراءة المنيو بالذكاء الاصطناعي', 'AI menu reading'), tx(isEn, 'صوّر المنيو الورق وهو يتحول لأصناف جاهزة للتعديل.', 'Snap your paper menu and it turns into editable items.')],
    ['🧾', tx(isEn, 'كاشير ومخزون', 'Cashier & inventory'), tx(isEn, 'كاشير بسيط وفواتير ومخزون ووصفات في نفس المكان.', 'Simple cashier, invoices, stock and recipes in one place.')],
    ['🎨', tx(isEn, 'قوالب فاخرة', 'Premium templates'), tx(isEn, 'اختار الشكل اللي يليق بمطعمك وغيّره في أي وقت.', 'Pick a look that fits your place and switch any time.')],
    ['⚡', tx(isEn, 'سريع على الموبايل', 'Fast on phones'), tx(isEn, 'متصمم للموبايل أولاً، وبيفتح بسرعة حتى على نت ضعيف.', 'Mobile first and quick even on weak data.')],
  ];
  const steps = [
    ['1', tx(isEn, 'سجّل', 'Sign up'), tx(isEn, 'اسم المطعم ورقم واتساب وخلاص، في دقيقة.', 'Restaurant name and WhatsApp number, one minute.')],
    ['2', tx(isEn, 'ضيف المنيو', 'Add the menu'), tx(isEn, 'ارفع صورة المنيو أو اكتب الأصناف.', 'Upload a menu photo or type the items.')],
    ['3', tx(isEn, 'شارك اللينك', 'Share the link'), tx(isEn, 'اللينك والـQR جاهزين تبعتهم لزباينك.', 'Your link and QR are ready to share.')],
  ];

  return (
    <div className="lx" ref={root} dir={isEn ? 'ltr' : 'rtl'}>
      <style>{CSS}</style>
      <LuxeTicker variant="luxe" />
      <LightScene />
      <div className="lx-bg"><div className="lx-grid" /><div className="lx-orb a" /><div className="lx-orb b" /><div className="lx-orb c" /></div>

      <header className="lx-nav">
        <div className="lx-w">
          <a className="lx-logo" href="/luxe"><i>غ</i><span>{tx(isEn, 'غزالو', 'Ghazalo')}</span></a>
          <nav className="lx-links">
            <a href="#features">{tx(isEn, 'المميزات', 'Features')}</a>
            <a href="#how">{tx(isEn, 'إزاي بتشتغل', 'How it works')}</a>
            <a href="#pricing">{tx(isEn, 'الأسعار', 'Pricing')}</a>
            <a href="/explore">{tx(isEn, 'المطاعم', 'Restaurants')}</a>
          </nav>
          <div className="lx-r">
            <button type="button" className="lx-ic" onClick={() => setStoredUiLang(isEn ? 'ar' : 'en')}>{isEn ? 'ع' : 'EN'}</button>
            <a className="lx-btn" href="/signup">{tx(isEn, 'ابدأ مجاناً', 'Start free')}</a>
          </div>
        </div>
      </header>

      <main>
        <section className="lx-hero">
          <div className="lx-w">
            <div>
              <span className="lx-badge">{tx(isEn, '48 ساعة مجاناً بكل المميزات', '48 hours free, every feature')}</span>
              <h1>{tx(isEn, 'منيو مطعمك', 'Your restaurant menu,')}<br /><em>{tx(isEn, 'بشكل يليق بيك', 'made luxurious')}</em></h1>
              <p className="lx-sub">{tx(isEn, 'اعمل منيو إلكتروني فاخر، واستقبل الطلبات على واتساب بدون عمولة. جاهز من الموبايل في دقايق.', 'Build a luxurious digital menu and take WhatsApp orders with zero commission. Ready from your phone in minutes.')}</p>
              <div className="lx-cta">
                <a className="lx-btn big" href="/signup">{tx(isEn, 'اعمل منيو مطعمك', 'Create your menu')}</a>
                <a className="lx-btn big ghost" href="/explore">{tx(isEn, 'شوف مطاعم على غزالو', 'See restaurants')}</a>
              </div>
              <div className="lx-stats">
                <div><b>0%</b><span>{tx(isEn, 'عمولة على الطلبات', 'order commission')}</span></div>
                <div><b>1 {tx(isEn, 'دقيقة', 'min')}</b><span>{tx(isEn, 'للتسجيل', 'to sign up')}</span></div>
                <div><b>QR</b><span>{tx(isEn, 'ولينك جاهزين', 'and link ready')}</span></div>
              </div>
            </div>
            <div className="lx-phonewrap">
              <div className="lx-ring" />
              <div className="lx-phone">
                <div className="lx-ph-h">{tx(isEn, 'مطعمك', 'Your place')}</div>
                <div className="lx-ph-t"><span>{tx(isEn, 'الكل', 'All')}</span><span>{tx(isEn, 'مشويات', 'Grill')}</span><span>{tx(isEn, 'حلويات', 'Sweets')}</span></div>
                <div className="lx-ph-c"><i /><div><b>{tx(isEn, 'مشاوي مشكلة', 'Mixed grill')}</b><small>320 {tx(isEn, 'ج.م', 'EGP')}</small></div></div>
                <div className="lx-ph-c"><i /><div><b>{tx(isEn, 'كنافة بالقشطة', 'Kunafa')}</b><small>95 {tx(isEn, 'ج.م', 'EGP')}</small></div></div>
                <div className="lx-ph-c"><i /><div><b>{tx(isEn, 'سلطة خضراء', 'Green salad')}</b><small>45 {tx(isEn, 'ج.م', 'EGP')}</small></div></div>
                <div className="lx-ph-bar"><span>{tx(isEn, 'السلة · 3', 'Cart · 3')}</span><span>460</span></div>
              </div>
            </div>
          </div>
        </section>

        <section className="lx-sec" id="features">
          <div className="lx-w">
            <div className="lx-rv"><div className="lx-eye">{tx(isEn, 'المميزات', 'Features')}</div>
              <h2>{tx(isEn, 'كل اللي مطعمك محتاجه', 'Everything your restaurant needs')}</h2>
              <p className="lead">{tx(isEn, 'من المنيو للطلب للكاشير، في منصة واحدة.', 'From menu to order to cashier, on one platform.')}</p></div>
            <div className="lx-cards">
              {features.map(([ico, t, d], i) => (
                <div key={i} className="lx-card lx-rv" style={{ transitionDelay: `${(i % 3) * 90}ms` }}>
                  <div className="ico">{ico}</div><h3>{t}</h3><p>{d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lx-sec" id="how">
          <div className="lx-w">
            <div className="lx-rv"><div className="lx-eye">{tx(isEn, 'ببساطة', 'Simple')}</div>
              <h2>{tx(isEn, 'تبدأ في 3 خطوات', 'Start in 3 steps')}</h2></div>
            <div className="lx-steps" style={{ marginTop: 24 }}>
              {steps.map(([n, t, d]) => (
                <div key={n} className="lx-step lx-rv"><b>{n}</b><h3>{t}</h3><p>{d}</p></div>
              ))}
            </div>
          </div>
        </section>

        <section className="lx-sec" id="pricing">
          <div className="lx-w">
            <div className="lx-rv"><div className="lx-eye">{tx(isEn, 'الأسعار', 'Pricing')}</div>
              <h2>{tx(isEn, 'أسعار واضحة', 'Clear pricing')}</h2></div>
            <div className="lx-price" style={{ marginTop: 24 }}>
              <div className="lx-pc lx-rv">
                <h3>{tx(isEn, 'تجربة', 'Trial')}</h3>
                <div className="pr">0 <small>{tx(isEn, 'ج.م · 48 ساعة', 'EGP · 48 hours')}</small></div>
                <ul><li>{tx(isEn, 'كل المميزات', 'All features')}</li><li>{tx(isEn, 'بدون بطاقة', 'No card needed')}</li></ul>
                <a className="lx-btn ghost" href="/signup">{tx(isEn, 'ابدأ مجاناً', 'Start free')}</a>
              </div>
              <div className="lx-pc lx-rv">
                <h3>{tx(isEn, 'شهري', 'Monthly')}</h3>
                <div className="pr">{SUBSCRIPTION_PRICING.MONTHLY_EGP} <small>{tx(isEn, 'ج.م / شهر', 'EGP / month')}</small></div>
                <ul><li>{tx(isEn, 'منيو وطلبات واتساب', 'Menu & WhatsApp orders')}</li><li>{tx(isEn, 'كاشير ومخزون', 'Cashier & stock')}</li></ul>
                <a className="lx-btn ghost" href="/signup">{tx(isEn, 'اشترك', 'Subscribe')}</a>
              </div>
              <div className="lx-pc hot lx-rv">
                <h3>{tx(isEn, 'سنوي · الأوفر', 'Yearly · best value')}</h3>
                <div className="pr">{SUBSCRIPTION_PRICING.YEARLY_EGP} <small>{tx(isEn, 'ج.م / سنة', 'EGP / year')}</small></div>
                <ul><li>{tx(isEn, `وفّر ${SUBSCRIPTION_PRICING.YEARLY_SAVINGS_EGP} ج.م`, `Save ${SUBSCRIPTION_PRICING.YEARLY_SAVINGS_EGP} EGP`)}</li><li>{tx(isEn, 'كل المميزات', 'All features')}</li></ul>
                <a className="lx-btn" href="/signup">{tx(isEn, 'اشترك سنوي', 'Go yearly')}</a>
              </div>
            </div>
          </div>
        </section>

        <section className="lx-sec">
          <div className="lx-w">
            <div className="lx-final lx-rv">
              <h2>{tx(isEn, 'جاهز تفتح منيو مطعمك؟', 'Ready to open your menu?')}</h2>
              <p>{tx(isEn, '48 ساعة مجاناً، وأي سؤال كلمنا على واتساب.', '48 hours free. Questions? Message us on WhatsApp.')}</p>
              <div className="lx-cta" style={{ justifyContent: 'center' }}>
                <a className="lx-btn big" href="/signup">{tx(isEn, 'ابدأ دلوقتي', 'Start now')}</a>
                <a className="lx-btn big ghost" href={`https://wa.me/${SUPPORT_CONTACT.WHATSAPP_NUMBER}`} target="_blank" rel="noreferrer">WhatsApp</a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="lx-foot">© Ghazalo · {tx(isEn, 'معاينة تصميم جديد', 'Design preview')}</footer>
    </div>
  );
};
