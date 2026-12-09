// Per-page title and description for the app's own routes. The server already sends the right meta
// in the HTML for /login and /signup (see buildShellHtml in server.ts); this keeps the head correct
// when the app moves between routes without a full page load. Menu pages are left alone on purpose:
// their title and description come from the server-rendered page for that shop.
export type PageMeta = { title: string; description: string; canonicalPath?: string };

const META: Record<string, PageMeta> = {
  '/': {
    title: 'Ghazalo — منصة المنيو الإلكتروني والكاشير',
    description:
      'منصة Ghazalo المتكاملة للمطاعم والمتاجر لإنشاء منيو إلكتروني وكاشير ونظام طلبات بدون عمولة مع استخراج المنيو بالذكاء الاصطناعي.',
    canonicalPath: '/',
  },
  '/login': {
    title: 'تسجيل الدخول | غزالو — منيو إلكتروني وكاشير',
    description:
      'ادخل على حساب مطعمك في غزالو بالجيميل أو رقم الموبايل، وتابع منيوك وطلباتك والكاشير من أي جهاز.',
    canonicalPath: '/login',
  },
  '/signup': {
    title: 'أنشئ منيو مطعمك مجاناً — تجربة 48 ساعة | غزالو',
    description:
      'سجّل مطعمك على غزالو في دقايق: منيو إلكتروني برابط وQR، طلبات على واتساب، وكاشير — تجربة 48 ساعة بدون بطاقة بنكية.',
    canonicalPath: '/signup',
  },
};

const ORIGIN = 'https://ghazalo.vercel.app';

function setMetaTag(attr: 'name' | 'property', key: string, value: string): void {
  try {
    let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, key);
      document.head.appendChild(el);
    }
    el.setAttribute('content', value);
  } catch {
    // The head is best-effort; never break the app over it.
  }
}

export function applyPageMeta(pathname: string): void {
  const path = (pathname || '/').replace(/\/+$/, '') || '/';
  const meta = META[path];
  if (!meta) return;
  try {
    if (document.title !== meta.title) document.title = meta.title;
    setMetaTag('name', 'description', meta.description);
    setMetaTag('property', 'og:title', meta.title);
    setMetaTag('property', 'og:description', meta.description);
    if (meta.canonicalPath) {
      const canonical = `${ORIGIN}${meta.canonicalPath}`;
      let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'canonical';
        document.head.appendChild(link);
      }
      link.setAttribute('href', canonical);
    }
  } catch {
    // ignore
  }
}
