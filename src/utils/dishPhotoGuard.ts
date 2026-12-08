import { resolveDishPhotoClient } from './dishPhotoResolver';

// Strict photo check for auto-picked (Wikimedia Commons) dish photos. Owner uploads and AI images
// are never touched. A Commons photo is only shown when its file name proves it is the same dish;
// otherwise the menu shows the clean icon card instead of a wrong photo.

// Arabic dish keyword -> English words that must appear in the Commons file name.
const DISH_KEYS: Array<[RegExp, RegExp]> = [
  [/حواوشي|حواوشى/, /hawawshi|hawawshy|hawawsh|hawawchi/],
  [/كبدة|كبده/, /liver/],
  [/سجق|سوجق|سجك/, /sausage|sujuk|sucuk|soujouk|sojuk/],
  [/كفتة|كفته/, /kofta|kofte|kefta|kafta|kufta/],
  [/طعمية|طعميه|فلافل/, /falafel|taameya|ta'amiya|tamiya/],
  [/كشري|كشرى/, /koshari|kushari|koshary|kosheri/],
  [/ممبار/, /mombar|mumbar/],
  [/ملوخية|ملوخيه/, /molokhia|mulukhiyah|molokhiya|jute/],
  [/شاورما|شورما/, /shawarma|shawerma/],
  [/فول/, /\bful\b|foul|fava|medames/],
  [/فتة|فته/, /fatta|fatteh/],
  [/محشي|محشى/, /mahshi|stuffed/],
  [/طحينة|طحينه/, /tahini|tahina|tahine/],
  [/برجر|برغر/, /burger/],
  [/بيتزا/, /pizza/],
  [/بطاطس|فرايز/, /fries|potato|chips/],
  [/مكرونة|مكرونه|باستا/, /pasta|macaroni|spaghetti/],
  [/سلطة|سلطه/, /salad/],
  [/فراخ|دجاج|فرخة|بروست/, /chicken/],
  [/عصير/, /juice/],
];

// Titles that mean the picture is of something around the food, not the dish.
const BAD_TITLE = /market|people|crowd|restaurant|container|shop|street|store|stall|vendor|child|woman|\bman\b|men\b|women|building|interior|exterior|menu|\bsign\b|logo|\bmap\b|\braw\b|butcher|carcass|\bpate\b|p%c3%a2t|pâté|paté|recipe|cookbook|house|garden|event|festival|fair\b|hamburger/i;

export function commonsFileName(url: string): string {
  try {
    const u = new URL(url);
    if (!/(^|\.)(upload|thumb)\.wikimedia\.org$/.test(u.hostname)) return '';
    const parts = u.pathname.split('/').filter(Boolean);
    const ti = parts.indexOf('thumb');
    const file = ti >= 0 ? parts[ti + 3] : parts[parts.length - 1];
    return file ? decodeURIComponent(file).toLowerCase().replace(/[_]+/g, ' ') : '';
  } catch {
    return '';
  }
}

export function isTrustedDishPhoto(name: string, category: string, url: string): boolean {
  if (!url) return false;
  if (/themealdb\.com/i.test(url)) return false; // cannot be verified against the dish
  const file = commonsFileName(url);
  if (!file) return true; // owner upload, AI image, studio asset: not judged here
  if (BAD_TITLE.test(file) || /family|secretary|museo|museum|advert|clay|baked|pigs/i.test(file)) return false;
  const txt = `${name || ''} ${category || ''}`;
  const keyed = DISH_KEYS.filter(([ar]) => ar.test(name || ''));
  if (keyed.length) {
    if (!keyed.every(([, en]) => en.test(file))) return false;
    const isSandwich = /سندوتش|ساندوتش|ساندويتش|سندويتش|sandwich/i.test(txt);
    if (isSandwich && !/sandwich|wrap|\broll\b|baguette/.test(file)) return false;
    return true;
  }
  return false; // a third-party photo with no dish keyword to prove it matches: show the icon card
}

// Exact-dish AI photos (served and cached by our own /api/ai-photo, one shared image per dish type).
const AI_SUBJECTS: Array<[RegExp, string, string]> = [
  [/حواوشي|حواوشى/, 'hawawshi', 'Egyptian hawawshi: crispy golden baked baladi flatbread stuffed with spiced minced beef, onions and peppers, cut diagonally into pieces, on a metal tray with pickles'],
  [/كبدة|كبده/, 'liver', 'Egyptian Alexandrian liver sandwich: oval bread stuffed with sauteed beef liver strips in spicy red chili garlic sauce with green peppers'],
  [/سجق|سوجق|سجك/, 'sausage', 'Egyptian sausage sandwich: bread stuffed with fried sliced spicy beef sausage (sujuk), green peppers and tomatoes, with pickles'],
  [/كفتة|كفته/, 'kofta', 'Egyptian kofta sandwich: grilled kofta fingers inside bread with tahini, tomato, onions and parsley'],
  [/طعمية|طعميه|فلافل/, 'taameya', 'Egyptian taameya (green fava bean falafel) sandwich in baladi bread with tahini and salad'],
  [/كشري|كشرى/, 'koshari', 'Egyptian koshari: rice, macaroni, lentils, chickpeas, tomato sauce, crispy fried onions'],
  [/ملوخية|ملوخيه/, 'molokhia', 'Egyptian molokhia soup in a bowl with rice and roast chicken'],
  [/شاورما|شورما/, 'shawarma', 'Egyptian shawarma sandwich in a rolled thin bread with garlic sauce and pickles'],
];

export function exactDishAiPhoto(name: string, category = ''): string {
  const hit = AI_SUBJECTS.find(([ar]) => ar.test(name || ''));
  if (!hit) return '';
  const isSandwich = /سندوتش|ساندوتش|ساندويتش|سندويتش|sandwich/i.test(`${name} ${category}`);
  const fino = /فينو/.test(`${name} ${category}`);
  let subject = hit[2];
  if (isSandwich && fino) subject = subject.replace(/inside bread|in bread|bread stuffed|oval bread|baladi bread/, 'a soft white fino bread roll');
  if (!isSandwich && ['liver', 'sausage', 'kofta'].includes(hit[1])) subject = subject.replace(/Egyptian [a-z ]*sandwich:/i, 'Egyptian dish:');
  const key = `${hit[1]}|${isSandwich ? 's' : 'p'}|${fino ? 'f' : 'b'}`;
  let seed = 11;
  for (let i = 0; i < key.length; i++) seed = (seed * 31 + key.charCodeAt(i)) % 100000;
  const prompt = `professional food photography of ${subject}, fully cooked, appetizing, egyptian restaurant menu photo, realistic, well lit, centered dish`;
  const pol = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=768&height=768&nologo=true&seed=${seed}&model=flux`;
  return `/api/ai-photo?u=${encodeURIComponent(pol)}`;
}

// Checked library: images generated once, looked at by a person, and stored on our own site
// (public/dish-library). Only used when the shop has no photo or its auto photo was rejected.
// Checked REAL photographs whose license needs NO attribution at all (CC0, public domain,
// or the Pexels license): safe to show on menus with no credit line, ever. Every URL was
// looked at by a person and confirmed to be a real photo of that dish.
const LIB_COMMONS = {
  mahshi: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d9/Kousa_Mahshi.jpg/500px-Kousa_Mahshi.jpg', // public domain
  koshari: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c8/Koshari.jpg/500px-Koshari.jpg', // CC0
  molokhia: 'https://images.pexels.com/photos/17696680/pexels-photo-17696680/free-photo-of-soup-in-bowl.jpeg?auto=compress&cs=tinysrgb&w=800', // Pexels license
  ful: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b7/Ful_Medames.JPG/500px-Ful_Medames.JPG', // CC0
  shawarma: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5d/Handmade_Chicken_Shawarma_Wrap_-_Lavash.jpg/500px-Handmade_Chicken_Shawarma_Wrap_-_Lavash.jpg', // CC0
  liver: 'https://images.pexels.com/photos/5191833/pexels-photo-5191833.jpeg?auto=compress&cs=tinysrgb&w=800', // Pexels license
  sausage: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b4/Sausage_bap_-_Cadence_Clubhouse,_Newhaven_Fort_2025-05-06.jpg/500px-Sausage_bap_-_Cadence_Clubhouse,_Newhaven_Fort_2025-05-06.jpg', // CC0
  kofta: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2f/Kafta_shish_kebab_and_grilled_vegetables_on_salad_-_Cambridge%2C_MA.jpg/500px-Kafta_shish_kebab_and_grilled_vegetables_on_salad_-_Cambridge%2C_MA.jpg', // CC0
} as const;

const normAr = (x: string) => (x || '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[\u064B-\u0652\u0640]/g, '');

export function checkedLibraryPhoto(name: string, category = ''): string {
  const n = normAr(name);
  if (/كشري/.test(n)) return LIB_COMMONS.koshari;
  if (/ملوخيه/.test(n)) return LIB_COMMONS.molokhia;
  if (/شاورما|شورما/.test(n)) return LIB_COMMONS.shawarma;
  if (/(^|\s)فول(\s|$)/.test(n) && !/سوداني/.test(n)) return LIB_COMMONS.ful;
  if (/كوسه/.test(n) || (/محشي/.test(n) && !/ورق|عنب|كرنب|فلفل|باذنجان|بطاطس|طماطم/.test(n))) return LIB_COMMONS.mahshi;
  if (/كبده|كبدة/.test(n)) return /سندوتش|ساندوتش|ساندويتش|سندويتش/.test(`${n} ${normAr(category)}`) ? '' : LIB_COMMONS.liver;
  // the CC0 "sausage bap" photo looks like a half-eaten burger in a hand: not a confident sausage-sandwich match
  if (/سجق|سوجق|سجك/.test(n)) return '';
  if (/كفته/.test(n)) return /سندوتش|ساندوتش|ساندويتش|سندويتش/.test(`${normAr(name)} ${normAr(category)}`) ? '' : LIB_COMMONS.kofta; // a plated kebab is not a kofta sandwich
  // حواوشي، ممبار، أرز، مشاوي: no license-clean real photo exists — no auto photo
  // (never a fake or a wrong one). The owner's own upload always wins.
  return '';
}

// Studio fallback only when a specific rule matched; the generic "kebab" default is not a real match.
export function strictStudioPhoto(name: string, category: string): string {
  { const lib = checkedLibraryPhoto(name, category); if (lib) return lib; }
  // Named Egyptian dishes: no photo is better than a wrong one (AI/stock guesses were not accurate).
  if (DISH_KEYS.some(([ar]) => ar.test(name || ''))) return checkedLibraryPhoto(name, category);
  // The keyword stock/AI guess (a salad for a soup, coffee for tea, a mojito for water) is never shown:
  // only a checked library photo or the owner's own photo counts as a match, otherwise the icon card.
  return '';
}

export function guardedDishPhoto(name: string, category: string, url: string | undefined): string {
  let u = url || '';
  // Real photos we host ourselves under /dish-photos (licence-free, each one looked at by a person): always shown.
  if (u.indexOf('/dish-photos/') === 0) return u;
  // Never let a visitor load pollinations directly (its free-limit placeholder): go through our cached proxy.
  if (u.startsWith('https://image.pollinations.ai/prompt/') && u.length < 1900) u = `/api/ai-photo?u=${encodeURIComponent(u)}`;
  // Auto-generated AI photos (made by the server, never checked) lose to a checked library photo.
  const autoAi = u.startsWith('/api/ai-photo') || u.includes('image.pollinations.ai') || Boolean(commonsFileName(u));
  if (autoAi) { const lib = checkedLibraryPhoto(name, category); if (lib) return lib; }
  if (autoAi && /طعمي|طعمية|فلافل/.test(normAr(name).replace(/ه/g,'ة')+name)) return strictStudioPhoto(name, category); // AI taameya was wrong (fava beans + buns)
  if (u && isTrustedDishPhoto(name, category, u)) return u;
  return strictStudioPhoto(name, category);
}
