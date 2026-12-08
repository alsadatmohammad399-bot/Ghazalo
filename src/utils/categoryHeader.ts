import type { Shop } from '../types';

/**
 * Header photo per restaurant type.
 *
 * Every photo under /headers is real photography (Wikimedia Commons, free licence), looked at
 * one by one before shipping: a wrong or ugly photo is worse than the plain header, so a type
 * with no good photo is simply left out of TYPES and falls back.
 */

type TypeRule = {
  key: string;
  /** Words in the shop name / bio: a name match is strong evidence. */
  strong: RegExp;
  /** Category names on the menu: weak evidence, needs two of them on its own. */
  weak: RegExp;
};

const norm = (s: string) => String(s || '').replace(/[\u064B-\u065F\u0670]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();

const TYPES: TypeRule[] = [
  { key: 'koshary', strong: /كشري|koshary|koshari/i, weak: /كشري|koshary|koshari/i },
  { key: 'pizza', strong: /بيتزا|بيزا|pizza|pizzeria/i, weak: /بيتزا|بيزا|pizza/i },
  { key: 'fish', strong: /سمك|اسماك|بحري|سيفود|fish|seafood/i, weak: /سمك|اسماك|بحري|fish|seafood/i },
  { key: 'falafel', strong: /فلافل|طعميه|طعمية|فول|سوداني|falafel|taameya/i, weak: /فلافل|طعميه|طعمية|فول|سوداني|falafel/i },
  { key: 'grills', strong: /مشوي|مشويات|كباب|كفته|فحم|grill|bbq|kebab|charcoal/i, weak: /مشويات|مشوي|كباب|كفته|grill|bbq|kebab/i },
  { key: 'shawarma', strong: /شاورما|شاورمه|shawarma|doner/i, weak: /شاورما|شاورمه|shawarma/i },
  { key: 'chicken', strong: /فراخ|فرخه|دجاج|broasted|chicken/i, weak: /فراخ|دجاج|chicken/i },
  { key: 'dessert', strong: /حلويات|حلواني|كنافه|بسبوسه|بسكوت|ايس كريم|dessert|sweets|bakery/i, weak: /حلويات|كنافه|بسبوسه|dessert|sweets/i },
  { key: 'cafe', strong: /كافيه|كافي|قهوه|كوفي|عصائر|مشروبات|cafe|coffee|juice/i, weak: /قهوه|مشروبات ساخنه|coffee/i },
];

/**
 * Which type this shop is, or '' when the menu does not say clearly enough.
 * Name and bio count as strong evidence; the menu's own category names need two hits,
 * because almost every restaurant sells drinks and sandwiches.
 */
export function detectShopTypeKey(shop: Pick<Shop, 'nameAr' | 'nameEn' | 'bio'>, categories: string[] = []): string {
  const strongText = norm(`${shop.nameAr || ''} ${shop.nameEn || ''} ${shop.bio || ''}`);
  const weakText = categories.map((c) => norm(c)).join(' | ');
  let best = '';
  let bestScore = 0;
  for (const rule of TYPES) {
    let score = 0;
    if (rule.strong.test(strongText)) score += 4;
    if (rule.weak.test(weakText)) {
      const hits = categories.filter((c) => rule.weak.test(norm(c))).length;
      if (hits >= 2) score += 3;
      else if (hits === 1) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = rule.key;
    }
  }
  return bestScore >= 3 ? best : '';
}

/**
 * The header photo for a shop, in order:
 * 1. a header the owner picked by hand (shop.headerImage),
 * 2. the photo for the shop's type,
 * 3. whatever the menu showed before this existed (the owner's cover photo),
 * 4. '' — the template's own plain header.
 */
export function resolveShopHeaderImage(shop: Pick<Shop, 'nameAr' | 'nameEn' | 'bio' | 'coverImage'> & { headerImage?: string }, categories: string[] = []): string {
  const picked = String(shop.headerImage || '').trim();
  if (picked) return picked;
  const key = detectShopTypeKey(shop, categories);
  if (key) return `/headers/${key}.jpg`;
  return String(shop.coverImage || '').trim();
}
