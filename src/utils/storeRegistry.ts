import {
  normalizeStoreSlug,
  type DemoRestaurantRecord,
  type PlatformSettings,
  type Product,
  type Shop,
  type SubscriptionStatus,
} from '../types';
import { DEMO_PROJECTS } from '../data/demoProjects';
import { auth } from '../firebase';

export const LS_KEYS = {
  USERS: 'users',
  RESTAURANTS: 'restaurants',
  TOKEN: 'token',
  LAST_STORE: 'lastStore',
  ADMIN_TOKEN: 'adminToken',
  PLATFORM_SETTINGS: 'ghazalo_platform_settings',
  OWNER_TOKENS: 'ghazalo_owner_tokens',
} as const;

export interface DemoUserRecord {
  id: string;
  restaurantName: string;
  email: string;
  phone: string;
  password: string;
  storeSlug: string;
  shopId: string;
  plan?: 'trial' | 'monthly' | 'yearly';
  resetCode?: string;
  resetCodeExpiresAt?: number;
  createdAt: number;
}

export function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeEgyptianPhone(raw: string): string {
  const ascii = (raw || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const digits = ascii.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('20') && digits.length >= 12) return `0${digits.slice(2)}`;
  if (digits.startsWith('1') && digits.length === 10) return `0${digits}`;
  return digits;
}

export function getPlatformSettingsLocal(): PlatformSettings {
  try {
    const parsed = safeJsonParse<PlatformSettings | null>(
      localStorage.getItem(LS_KEYS.PLATFORM_SETTINGS),
      null
    );
    return {
      forceZeroFeesGlobally: Boolean(parsed?.forceZeroFeesGlobally),
      updatedAt: parsed?.updatedAt,
    };
  } catch {
    return { forceZeroFeesGlobally: false };
  }
}

export function savePlatformSettingsLocal(settings: PlatformSettings): void {
  try {
    localStorage.setItem(LS_KEYS.PLATFORM_SETTINGS, JSON.stringify(settings));
  } catch {
    // ignore storage quota
  }
}

export function deriveShopSlug(shop: Partial<Shop>): string {
  if (shop.storeSlug && normalizeStoreSlug(shop.storeSlug)) {
    return normalizeStoreSlug(shop.storeSlug);
  }
  if (shop.nameEn && normalizeStoreSlug(shop.nameEn)) {
    return normalizeStoreSlug(shop.nameEn);
  }
  if (shop.nameAr && normalizeStoreSlug(shop.nameAr)) {
    return normalizeStoreSlug(shop.nameAr);
  }
  if (shop.id && normalizeStoreSlug(shop.id)) {
    return normalizeStoreSlug(shop.id);
  }
  return `store-${Date.now().toString().slice(-6)}`;
}

export function makeUniqueStoreSlug(nameOrSlug: string): string {
  const base = normalizeStoreSlug(nameOrSlug) || `store-${Date.now().toString().slice(-5)}`;
  const restaurants = getLocalRestaurants();
  const users = getLocalUsers();
  const taken = new Set<string>([
    ...restaurants.map((r) => normalizeStoreSlug(r.storeSlug)),
    ...users.map((u) => normalizeStoreSlug(u.storeSlug)),
  ]);
  if (!taken.has(base)) return base;
  let counter = 2;
  while (taken.has(`${base}-${counter}`)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}

export function shopToDemoRecord(
  shop: Shop,
  overrides?: Partial<DemoRestaurantRecord>,
  products?: Product[]
): DemoRestaurantRecord {
  const now = Date.now();
  const storeSlug = deriveShopSlug(shop);
  // Never invent a rolling trial date for a shop that already has a history:
  // an unknown trial end is derived from the shop's own creation time, not from today.
  const createdMs = Number(shop.createdAt || 0);
  const trialEnds =
    shop.trialEndsAt || (createdMs ? createdMs + 48 * 60 * 60 * 1000 : now + 48 * 60 * 60 * 1000);
  const subEnds = shop.subscriptionExpiresAt || trialEnds;
  return {
    id: shop.id,
    shopId: shop.id,
    storeSlug,
    nameAr: shop.nameAr,
    email: overrides?.email || '',
    phone: overrides?.phone || shop.whatsapp || '',
    password: overrides?.password,
    resetCode: overrides?.resetCode,
    resetCodeExpiresAt: overrides?.resetCodeExpiresAt,
    status: (shop.subscriptionStatus || 'trial') as SubscriptionStatus,
    trialEndDate: trialEnds,
    subscriptionEndDate: subEnds,
    deliveryFee: Number(shop.deliveryFee ?? 0),
    freeDelivery: Boolean(shop.freeDelivery),
    freeDeliveryMinOrder: Number(shop.freeDeliveryMinOrder ?? 0),
    deliveryTime: shop.deliveryTime || '30-45 دقيقة',
    enableServiceFee: Boolean(shop.enableServiceFee),
    serviceFeePct: Number(shop.serviceFeePct ?? 0),
    enableVat: Boolean(shop.enableVat),
    vatPct: Number(shop.vatPct ?? 0),
    enablePackagingFee: Boolean(shop.enablePackagingFee),
    packagingFee: Number(shop.packagingFee ?? 0),
    createdAt: createdMs || now,
    shop: {
      ...shop,
      storeSlug,
      deliveryFee: Number(shop.deliveryFee ?? 0),
      freeDelivery: Boolean(shop.freeDelivery),
      freeDeliveryMinOrder: Number(shop.freeDeliveryMinOrder ?? 0),
      deliveryTime: shop.deliveryTime || '30-45 دقيقة',
      enableServiceFee: Boolean(shop.enableServiceFee),
      serviceFeePct: Number(shop.serviceFeePct ?? 0),
      enableVat: Boolean(shop.enableVat),
      vatPct: Number(shop.vatPct ?? 0),
      enablePackagingFee: Boolean(shop.enablePackagingFee),
      packagingFee: Number(shop.packagingFee ?? 0),
    },
    products,
  };
}

function getDefaultDemoSeed(): DemoRestaurantRecord[] {
  const now = Date.now();
  const trialMs = 48 * 60 * 60 * 1000;
  const firstDemo = DEMO_PROJECTS[0];

  const kebdaShop: Shop = {
    ...(firstDemo?.shop || {
      id: 'kebda-masr',
      ownerId: 'demo-owner-kebda',
      nameAr: 'كبدة مصر',
      nameEn: 'Kebda Masr',
      country: 'مصر',
      city: 'القاهرة',
      address: 'وسط البلد - شارع 26 يوليو',
      acceptOrders: true,
      isOpen: true,
      subscriptionStatus: 'trial',
    }),
    id: 'kebda-masr',
    storeSlug: 'kebda-masr',
    nameAr: 'كبدة مصر',
    nameEn: 'Kebda Masr',
    whatsapp: '01015861991',
    subscriptionStatus: 'trial',
    trialEndsAt: now + trialMs,
    deliveryFee: 20,
    freeDelivery: false,
    freeDeliveryMinOrder: 200,
    deliveryTime: '25-40 دقيقة',
    enableServiceFee: false,
    serviceFeePct: 0,
    enableVat: false,
    vatPct: 0,
    enablePackagingFee: false,
    packagingFee: 0,
  };

  const kosharyShop: Shop = {
    ...(firstDemo?.shop || {
      id: 'koshary-corner',
      ownerId: 'demo-owner-1',
      nameAr: 'ركن الكشري',
      nameEn: 'Koshary Corner',
      country: 'مصر',
      city: 'القاهرة',
      address: 'مدينة نصر - شارع عباس العقاد',
      acceptOrders: true,
      isOpen: true,
      subscriptionStatus: 'trial',
    }),
    id: 'koshary-corner',
    storeSlug: 'koshary-corner',
    nameAr: 'ركن الكشري',
    nameEn: 'Koshary Corner',
    whatsapp: '01015861991',
    subscriptionStatus: 'trial',
    trialEndsAt: now + trialMs,
    deliveryFee: 25,
    freeDelivery: false,
    freeDeliveryMinOrder: 250,
    deliveryTime: '30-45 دقيقة',
    enableServiceFee: false,
    serviceFeePct: 0,
    enableVat: false,
    vatPct: 0,
    enablePackagingFee: false,
    packagingFee: 0,
  };

  return [
    shopToDemoRecord(
      kebdaShop,
      {
        email: 'kebda@menu.eg',
        phone: '01015861991',
        password: '123456',
      },
      firstDemo?.products
    ),
    shopToDemoRecord(
      kosharyShop,
      {
        email: 'koshary@menu.eg',
        phone: '01099887766',
        password: '123456',
      },
      firstDemo?.products
    ),
  ];
}

export function getLocalUsers(): DemoUserRecord[] {
  try {
    const raw = localStorage.getItem(LS_KEYS.USERS);
    const list = safeJsonParse<DemoUserRecord[]>(raw, []);
    if (list.length > 0) return list;
    const defaultUsers: DemoUserRecord[] = [
      {
        id: 'user-kebda-masr',
        restaurantName: 'كبدة مصر',
        email: 'kebda@menu.eg',
        phone: '01015861991',
        password: '123456',
        storeSlug: 'kebda-masr',
        shopId: 'kebda-masr',
        plan: 'trial',
        createdAt: Date.now(),
      },
      {
        id: 'user-koshary-corner',
        restaurantName: 'ركن الكشري',
        email: 'koshary@menu.eg',
        phone: '01099887766',
        password: '123456',
        storeSlug: 'koshary-corner',
        shopId: 'koshary-corner',
        plan: 'trial',
        createdAt: Date.now(),
      },
    ];
    localStorage.setItem(LS_KEYS.USERS, JSON.stringify(defaultUsers));
    return defaultUsers;
  } catch {
    return [];
  }
}

export function saveLocalUsers(list: DemoUserRecord[]): void {
  try {
    localStorage.setItem(LS_KEYS.USERS, JSON.stringify(list));
  } catch {
    // ignore storage quota
  }
}

export function upsertLocalUser(user: DemoUserRecord): DemoUserRecord[] {
  const existing = getLocalUsers();
  const idx = existing.findIndex(
    (u) =>
      u.id === user.id ||
      u.storeSlug === user.storeSlug ||
      (user.email && u.email.toLowerCase() === user.email.toLowerCase()) ||
      (user.phone &&
        normalizeEgyptianPhone(u.phone) === normalizeEgyptianPhone(user.phone))
  );
  const next = [...existing];
  if (idx >= 0) {
    next[idx] = { ...next[idx], ...user };
  } else {
    next.unshift(user);
  }
  saveLocalUsers(next);
  return next;
}

export function findLocalUserByEmailOrPhone(identifier: string): DemoUserRecord | null {
  const raw = (identifier || '').trim().toLowerCase();
  if (!raw) return null;
  const phoneNorm = normalizeEgyptianPhone(raw);
  const users = getLocalUsers();
  return (
    users.find((u) => {
      if (u.email && u.email.toLowerCase() === raw) return true;
      if (phoneNorm && u.phone && normalizeEgyptianPhone(u.phone) === phoneNorm) return true;
      if (normalizeStoreSlug(raw) && u.storeSlug === normalizeStoreSlug(raw)) return true;
      return false;
    }) || null
  );
}

export function registerDemoAccount(input: {
  restaurantName: string;
  email: string;
  phone: string;
  password: string;
  plan?: 'trial' | 'monthly' | 'yearly';
}): { ok: boolean; error?: string; user?: DemoUserRecord; record?: DemoRestaurantRecord; token?: string } {
  const cleanName = input.restaurantName.trim();
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanPhone = normalizeEgyptianPhone(input.phone);
  const cleanPass = input.password;

  if (!cleanName) return { ok: false, error: 'يرجى إدخال اسم المطعم.' };
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح.' };
  }
  if (cleanPhone.length < 10) {
    return { ok: false, error: 'يرجى إدخال رقم موبايل مصري صحيح.' };
  }
  if (cleanPass.length < 6) {
    return { ok: false, error: 'كلمة السر يجب أن تكون 6 أحرف أو أرقام على الأقل.' };
  }

  const existingUsers = getLocalUsers();
  if (existingUsers.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return { ok: false, error: 'هذا البريد الإلكتروني مسجل بالفعل، يمكنك تسجيل الدخول مباشرة.' };
  }
  if (existingUsers.some((u) => normalizeEgyptianPhone(u.phone) === cleanPhone)) {
    return { ok: false, error: 'رقم الموبايل مسجل بالفعل، يمكنك تسجيل الدخول مباشرة.' };
  }

  const storeSlug = makeUniqueStoreSlug(cleanName);
  const shopId = storeSlug;
  const now = Date.now();
  const trialMs = 48 * 60 * 60 * 1000;
  const templateProducts = (DEMO_PROJECTS[0]?.products || []).map((p, idx) => ({
    ...p,
    id: `${storeSlug}-p-${idx + 1}`,
    shopId,
    shopOwnerId: `owner-${shopId}`,
  }));

  const newShop: Shop = {
    id: shopId,
    storeSlug,
    ownerId: `owner-${shopId}`,
    nameAr: cleanName,
    nameEn: storeSlug,
    country: 'مصر',
    menuLanguage: 'العربية',
    branchCount: 'فرع واحد',
    city: 'القاهرة',
    address: '',
    workFrom: '10ص',
    workTo: '12ص',
    workDays: ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'],
    themeColor: 'برتقالي',
    themeMode: 'light',
    menuTemplate: 'classic',
    acceptOrders: true,
    paymentMethods: ['نقداً', 'فودافون كاش', 'انستاباي'],
    whatsapp: cleanPhone,
    isOpen: true,
    subscriptionStatus: 'trial',
    trialEndsAt: now + trialMs,
    deliveryFee: 20,
    freeDelivery: false,
    freeDeliveryMinOrder: 0,
    deliveryTime: '30-45 دقيقة',
    enableServiceFee: false,
    serviceFeePct: 0,
    enableVat: false,
    vatPct: 0,
    enablePackagingFee: false,
    packagingFee: 0,
  };

  const userRecord: DemoUserRecord = {
    id: `user-${shopId}-${now}`,
    restaurantName: cleanName,
    email: cleanEmail,
    phone: cleanPhone,
    password: cleanPass,
    storeSlug,
    shopId,
    plan: input.plan || 'trial',
    createdAt: now,
  };

  const restRecord = shopToDemoRecord(
    newShop,
    {
      email: cleanEmail,
      phone: cleanPhone,
      password: cleanPass,
    },
    templateProducts
  );

  upsertLocalUser(userRecord);
  upsertLocalRestaurant(restRecord);

  const token = `ghz-token-${storeSlug}-${now}`;
  setAuthSessionStorage(storeSlug, token);

  return { ok: true, user: userRecord, record: restRecord, token };
}

export function getLocalRestaurants(): DemoRestaurantRecord[] {
  try {
    const raw = localStorage.getItem(LS_KEYS.RESTAURANTS);
    const list = safeJsonParse<DemoRestaurantRecord[]>(raw, []);
    const seed = getDefaultDemoSeed();
    if (list.length > 0) {
      const seedVersionKey = 'ghazalo_seed_clean_v2';
      if (!localStorage.getItem(seedVersionKey)) {
        const cleaned = list.map((r) => ({
          ...r,
          email: (r.email || '').replace(/@ghazalo\.com$/i, '@menu.eg'),
        }));
        const kebdaSeed = seed.find((s) => s.storeSlug === 'kebda-masr');
        const hasKebda = cleaned.some(
          (r) => normalizeStoreSlug(r.storeSlug) === 'kebda-masr' || r.shopId === 'kebda-masr'
        );
        const merged = kebdaSeed && !hasKebda ? [kebdaSeed, ...cleaned] : cleaned;
        localStorage.setItem(seedVersionKey, '1');
        localStorage.setItem(LS_KEYS.RESTAURANTS, JSON.stringify(merged));
        return merged;
      }
      return list;
    }
    localStorage.setItem(LS_KEYS.RESTAURANTS, JSON.stringify(seed));
    localStorage.setItem('ghazalo_seed_clean_v2', '1');
    return seed;
  } catch {
    return getDefaultDemoSeed();
  }
}

export function saveLocalRestaurants(list: DemoRestaurantRecord[]): void {
  try {
    localStorage.setItem(LS_KEYS.RESTAURANTS, JSON.stringify(list));
  } catch {
    // ignore storage restriction
  }
}

export function upsertLocalRestaurant(record: DemoRestaurantRecord): DemoRestaurantRecord[] {
  const existing = getLocalRestaurants();
  const slug = normalizeStoreSlug(record.storeSlug);
  const idx = existing.findIndex(
    (r) =>
      r.shopId === record.shopId ||
      r.id === record.id ||
      (slug && normalizeStoreSlug(r.storeSlug) === slug)
  );
  const next = [...existing];
  if (idx >= 0) {
    next[idx] = {
      ...next[idx],
      ...record,
      password: record.password ?? next[idx].password,
      resetCode: record.resetCode !== undefined ? record.resetCode : next[idx].resetCode,
      resetCodeExpiresAt:
        record.resetCodeExpiresAt !== undefined
          ? record.resetCodeExpiresAt
          : next[idx].resetCodeExpiresAt,
      products: record.products ?? next[idx].products,
    };
  } else {
    next.unshift(record);
  }
  saveLocalRestaurants(next);
  return next;
}

export function findLocalRestaurantBySlugOrShopId(queryVal: string): DemoRestaurantRecord | null {
  const norm = normalizeStoreSlug(queryVal);
  const raw = (queryVal || '').trim().toLowerCase();
  const list = getLocalRestaurants();
  const direct =
    list.find(
      (r) =>
        r.shopId.toLowerCase() === raw ||
        r.id.toLowerCase() === raw ||
        (norm && normalizeStoreSlug(r.storeSlug) === norm)
    ) || null;
  if (direct) return direct;

  try {
    const rawStores = safeJsonParse<Array<Record<string, unknown>>>(
      localStorage.getItem('stores'),
      []
    );
    const storeMatch = rawStores.find((s) => {
      const sSlug = normalizeStoreSlug(String(s.slug || s.storeSlug || ''));
      const sId = String(s.id || s.shopId || '').toLowerCase();
      return (norm && sSlug === norm) || (raw && (sId === raw || sSlug === raw));
    });
    if (storeMatch) {
      const slug =
        normalizeStoreSlug(String(storeMatch.slug || storeMatch.storeSlug || '')) || raw || 'mtgry-algdyd';
      const name = String(storeMatch.name || storeMatch.nameAr || slug);
      const shop: Shop = {
        id: String(storeMatch.id || slug),
        ownerId: String(storeMatch.ownerId || `owner-${slug}`),
        storeSlug: slug,
        nameAr: name,
        nameEn: String(storeMatch.nameEn || name),
        country: String(storeMatch.country || 'مصر'),
        acceptOrders: true,
        isOpen: true,
        subscriptionStatus: 'trial',
        whatsapp: String(storeMatch.whatsapp || storeMatch.phone || ''),
      };
      const prods = Array.isArray(storeMatch.items || storeMatch.products)
        ? ((storeMatch.items || storeMatch.products) as Product[])
        : undefined;
      return shopToDemoRecord(shop, undefined, prods);
    }
  } catch {
    // ignore invalid localStorage 'stores'
  }
  return null;
}

export function findLocalRestaurantByIdentifier(identifier: string): DemoRestaurantRecord | null {
  const raw = (identifier || '').trim().toLowerCase();
  if (!raw) return null;
  const slug = normalizeStoreSlug(raw);
  const phoneNorm = normalizeEgyptianPhone(raw);
  const list = getLocalRestaurants();
  return (
    list.find((r) => {
      if (r.email && r.email.toLowerCase() === raw) return true;
      if (phoneNorm && r.phone && normalizeEgyptianPhone(r.phone) === phoneNorm) return true;
      if (phoneNorm && r.shop?.whatsapp && normalizeEgyptianPhone(r.shop.whatsapp) === phoneNorm)
        return true;
      if (slug && normalizeStoreSlug(r.storeSlug) === slug) return true;
      if (r.nameAr.toLowerCase() === raw) return true;
      return false;
    }) || null
  );
}

const SESSION_COOKIE = 'gz_sess';
const SESSION_IDB = 'gz_session_db';

function writeSessionCookie(slug: string, token: string): void {
  try {
    const val = encodeURIComponent(`${slug}|${token}`);
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${SESSION_COOKIE}=${val}; Max-Age=${400 * 24 * 3600}; Path=/; SameSite=Lax${secure}`;
  } catch {
    // ignore
  }
}

function readSessionCookie(): { token: string; lastStore: string } {
  try {
    const m = document.cookie.split('; ').find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    if (!m) return { token: '', lastStore: '' };
    const [slug, ...rest] = decodeURIComponent(m.slice(SESSION_COOKIE.length + 1)).split('|');
    return { token: rest.join('|'), lastStore: slug || '' };
  } catch {
    return { token: '', lastStore: '' };
  }
}

function clearSessionCookieToken(): void {
  try {
    const { lastStore } = readSessionCookie();
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    // keep only the shop name so the login screen stays pre-filled
    document.cookie = `${SESSION_COOKIE}=${encodeURIComponent(`${lastStore}|`)}; Max-Age=${400 * 24 * 3600}; Path=/; SameSite=Lax${secure}`;
  } catch {
    // ignore
  }
}

function idbOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SESSION_IDB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbWriteSession(slug: string, token: string): void {
  try {
    void idbOpen()
      .then((db) => {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put({ slug, token }, 'session');
      })
      .catch(() => undefined);
  } catch {
    // ignore
  }
}

/** Called once before the app renders: copies a session saved in IndexedDB back into localStorage. */
export async function restoreSessionFromBackups(): Promise<void> {
  try {
    const lsTok = localStorage.getItem(LS_KEYS.TOKEN);
    if (lsTok) {
      // existing logged-in device: back the session up to cookie + IndexedDB too
      if (!readSessionCookie().token) {
        const slug = localStorage.getItem(LS_KEYS.LAST_STORE) || '';
        writeSessionCookie(slug, lsTok);
        idbWriteSession(slug, lsTok);
      }
      return;
    }
    const ck = readSessionCookie();
    if (ck.token) {
      localStorage.setItem(LS_KEYS.TOKEN, ck.token);
      if (ck.lastStore) localStorage.setItem(LS_KEYS.LAST_STORE, ck.lastStore);
      return;
    }
    const db = await idbOpen();
    const rec = await new Promise<{ slug?: string; token?: string } | undefined>((resolve) => {
      const r = db.transaction('kv').objectStore('kv').get('session');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(undefined);
    });
    if (rec?.token) {
      localStorage.setItem(LS_KEYS.TOKEN, rec.token);
      if (rec.slug) localStorage.setItem(LS_KEYS.LAST_STORE, rec.slug);
      writeSessionCookie(rec.slug || '', rec.token);
    }
  } catch {
    // never block the app
  }
}

export function setAuthSessionStorage(storeSlug: string, token: string): void {
  const slug = storeSlug ? normalizeStoreSlug(storeSlug) || storeSlug : '';
  // Never replace a real signed merchant token (needed for the order inbox) of the SAME shop with a placeholder
  // session marker ("fb-..." / "gh-store-...").
  try {
    const cur = localStorage.getItem(LS_KEYS.TOKEN) || '';
    const curStore = localStorage.getItem(LS_KEYS.LAST_STORE) || '';
    if (
      token &&
      token.split('.').length !== 2 &&
      cur.split('.').length === 2 &&
      slug &&
      normalizeStoreSlug(curStore) === slug
    ) {
      token = cur;
    }
  } catch {
    // ignore
  }
  try {
    if (slug) localStorage.setItem(LS_KEYS.LAST_STORE, slug);
    if (token) localStorage.setItem(LS_KEYS.TOKEN, token);
  } catch {
    // ignore storage restriction
  }
  const t = token || readSessionCookie().token;
  if (t) {
    writeSessionCookie(slug || readSessionCookie().lastStore, t);
    idbWriteSession(slug, t);
  }
}

export function clearAuthTokenKeepLastStore(): void {
  try {
    localStorage.removeItem(LS_KEYS.TOKEN);
    localStorage.removeItem('ghazalo_user');
  } catch {
    // ignore storage restriction
  }
  clearSessionCookieToken();
  try {
    void idbOpen()
      .then((db) => {
        db.transaction('kv', 'readwrite').objectStore('kv').delete('session');
      })
      .catch(() => undefined);
  } catch {
    // ignore
  }
}

export function getStoredAuthSession(): { token: string; lastStore: string } {
  let token = '';
  let lastStore = '';
  try {
    token = localStorage.getItem(LS_KEYS.TOKEN) || '';
    lastStore = localStorage.getItem(LS_KEYS.LAST_STORE) || '';
  } catch {
    // storage blocked
  }
  if (!token || !lastStore) {
    const ck = readSessionCookie();
    if (!token && ck.token) {
      token = ck.token;
      try {
        localStorage.setItem(LS_KEYS.TOKEN, token);
      } catch {
        // ignore
      }
    }
    if (!lastStore && ck.lastStore) lastStore = ck.lastStore;
  }
  return { token, lastStore };
}

const PHONE_EMAIL_MAP_KEY = 'ghazalo_phone_email_map';

/** The owner's real credential for the server APIs:
 *  - a signed merchant token (two-part) from a phone / email login, or
 *  - a live Firebase ID token from a Google / email login.
 *  The app also stores session markers ("fb-<uid>", "gh-store-…") in the same slot. Those are
 *  not credentials — sending one always came back 401 — so they are never returned here. */
/** Long-lived per-shop owner tokens minted from a Firebase ID token. They survive the browser
 *  dropping the Firebase session, so inventory/orders never dead-end behind a login prompt. */
function readOwnerTokens(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LS_KEYS.OWNER_TOKENS);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    return map && typeof map === 'object' ? map : {};
  } catch {
    return {};
  }
}

function saveOwnerToken(storeSlug: string, token: string): void {
  if (!token || token.split('.').length !== 2) return;
  const slug = normalizeStoreSlug(storeSlug) || storeSlug;
  if (!slug) return;
  try {
    const map = readOwnerTokens();
    map[slug] = token;
    localStorage.setItem(LS_KEYS.OWNER_TOKENS, JSON.stringify(map));
  } catch {
    // ignore storage restriction
  }
}

/** Shop id baked into a signed merchant token. '' for Firebase ID tokens and anything unreadable. */
function tokenShopId(token: string): string {
  if (!token || token.split('.').length !== 2) return '';
  try {
    const payload = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))) as {
      shopId?: unknown;
    };
    return typeof payload?.shopId === 'string' ? payload.shopId : '';
  } catch {
    return '';
  }
}

function tokenStoreSlug(token: string): string {
  if (!token || token.split('.').length !== 2) return '';
  try {
    const payload = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))) as {
      storeSlug?: unknown;
    };
    return typeof payload?.storeSlug === 'string' ? payload.storeSlug : '';
  } catch {
    return '';
  }
}

/** A token belongs to this shop when either of its two names matches: the registry shopId it was
 *  minted with, or the store slug the dashboard routes by. Password logins and the dashboard name
 *  the same shop differently, and treating that as "no session" is what walled owners out. */
function tokenMatchesShop(token: string, shopId: string): boolean {
  if (!shopId) return true;
  return tokenShopId(token) === shopId || tokenStoreSlug(token) === shopId;
}

/** Durable tokens are filed under the shop id, the only key a shop cannot share with another shop.
 *  Slug keys stay for older sessions, but a slug can name two different shops, so lookups that
 *  know the shop id always go through here first. */
const SHOP_TOKEN_PREFIX = 'shopid:';

function saveShopOwnerToken(shopId: string, token: string): void {
  if (!shopId || !token || token.split('.').length !== 2) return;
  try {
    const map = readOwnerTokens();
    map[SHOP_TOKEN_PREFIX + shopId] = token;
    localStorage.setItem(LS_KEYS.OWNER_TOKENS, JSON.stringify(map));
  } catch {
    // ignore storage restriction
  }
}

/** The durable token that belongs to this exact shop, or '' when we hold none for it. */
export function storedOwnerTokenForShop(shopId: string): string {
  if (!shopId) return '';
  const map = readOwnerTokens();
  const direct = map[SHOP_TOKEN_PREFIX + shopId];
  if (direct && tokenMatchesShop(direct, shopId)) return direct;
  // Older entries are filed by slug; trust one only when its payload names this shop.
  for (const value of Object.values(map)) {
    if (value && tokenMatchesShop(value, shopId)) return value;
  }
  return '';
}

function storedOwnerToken(storeSlug?: string): string {
  const slug = normalizeStoreSlug(storeSlug || '') || storeSlug || '';
  const map = readOwnerTokens();
  const direct = slug ? map[slug] : '';
  if (direct && direct.split('.').length === 2) return direct;
  const vals = Object.values(map).filter((t) => t && t.split('.').length === 2);
  // A single-shop browser can still use its one durable token when the stored slug drifted
  // (Firebase login writes the account slug, the dashboard route may use another).
  if (vals.length === 1) return vals[0];
  return '';
}

/** Trade the signed-in Firebase owner's ID token for a durable merchant token for this shop. */
export async function mintOwnerToken(shopId: string, storeSlug: string): Promise<string> {
  try {
    const user = auth.currentUser;
    if (!user || !shopId) return '';
    const idToken = await user.getIdToken();
    if (!idToken) return '';
    const r = await fetch('/api/store-auth/owner-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId, storeSlug, idToken }),
    });
    const d = (await r.json().catch(() => null)) as
      | { ok?: boolean; token?: string; storeSlug?: string }
      | null;
    if (!d?.ok || !d.token) return '';
    const slug = normalizeStoreSlug(d.storeSlug || storeSlug) || storeSlug || shopId;
    saveOwnerToken(slug, d.token);
    // Also file it under the slug this browser actually routes with, so the durable fallback
    // is found even when the server registry slug differs from the dashboard slug.
    const localSlug = getStoredAuthSession().lastStore;
    if (localSlug && normalizeStoreSlug(localSlug) !== slug) saveOwnerToken(localSlug, d.token);
    saveOwnerToken(shopId, d.token);
    saveShopOwnerToken(shopId, d.token);
    setAuthSessionStorage(slug, d.token);
    return d.token;
  } catch {
    return '';
  }
}

function shopIdFromApiUrl(url: string): string {
  const m = /\/api\/(?:inventory|orders|analytics)\/([^/?#]+)/.exec(url || '');
  return m ? decodeURIComponent(m[1]) : '';
}

/** Drop the durable token for one shop (logout, or after the server revoked it). */
export function forgetOwnerToken(storeSlug: string, shopId = ''): void {
  const slug = normalizeStoreSlug(storeSlug) || storeSlug;
  try {
    const map = readOwnerTokens();
    let changed = false;
    if (slug && map[slug]) {
      delete map[slug];
      changed = true;
    }
    if (shopId && map[SHOP_TOKEN_PREFIX + shopId]) {
      delete map[SHOP_TOKEN_PREFIX + shopId];
      changed = true;
    }
    if (changed) localStorage.setItem(LS_KEYS.OWNER_TOKENS, JSON.stringify(map));
  } catch {
    // ignore storage restriction
  }
}

/** Revoke every durable owner token for this shop server-side (needs a live Firebase owner). */
export async function revokeOwnerTokens(shopId: string, storeSlug: string): Promise<void> {
  try {
    const user = auth.currentUser;
    if (!user || !shopId) return;
    const idToken = await user.getIdToken();
    if (!idToken) return;
    await fetch('/api/store-auth/revoke-owner-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId, idToken }),
    });
    forgetOwnerToken(storeSlug, shopId);
  } catch {
    // never block a logout
  }
}

export async function ownerCredential(forceRefresh = false, expectedShopId = ''): Promise<string> {
  if (expectedShopId) {
    // A token minted for this shop always wins: the session slot may still hold another shop's.
    const shopToken = storedOwnerTokenForShop(expectedShopId);
    if (shopToken) return shopToken;
  }
  const { token, lastStore } = getStoredAuthSession();
  if (token && token.split('.').length === 2) {
    const namesShop = tokenMatchesShop(token, expectedShopId);
    if (!expectedShopId || namesShop || (!tokenShopId(token) && !tokenStoreSlug(token))) return token;
  }
  const durable = storedOwnerToken(lastStore);
  if (durable && tokenMatchesShop(durable, expectedShopId)) {
    return durable;
  }
  try {
    const user = auth.currentUser;
    if (user) {
      const idt = await user.getIdToken(forceRefresh);
      if (idt) return idt;
    }
  } catch {
    // offline, or the session could not be refreshed: no credential this time
  }
  // Last resort: the merchant token this browser already holds, even when its shop names do not
  // literally match the name in the URL. The server knows every name a shop answers to and is the
  // judge; refusing the token here is how a correctly signed-in owner ends up staring at
  // "session ended" while the token in storage was fine all along.
  const sessionToken = token && token.split('.').length === 2 ? token : '';
  if (sessionToken) return sessionToken;
  if (durable && durable.split('.').length === 2) return durable;
  return '';
}

export type OwnerFetchError = 'auth' | 'network' | 'server';

export type OwnerFetchResult = { ok: true; response: Response } | { ok: false; reason: OwnerFetchError };

/** fetch() with the owner credential, one forced token refresh when the server answers 401/403,
 *  and a reason the caller can show the owner when it still fails. */
export async function ownerFetch(url: string, init: RequestInit = {}): Promise<OwnerFetchResult> {
  const shopId = shopIdFromApiUrl(url);
  const tryMint = async (): Promise<string> => {
    if (!shopId) return '';
    const { lastStore } = getStoredAuthSession();
    return await mintOwnerToken(shopId, lastStore || '');
  };
  let cred = await ownerCredential(false, shopId);
  if (!cred) cred = await tryMint();
  if (!cred) return { ok: false, reason: 'auth' };
  const send = (token: string): Promise<Response> =>
    fetch(url, {
      ...init,
      headers: { ...((init.headers as Record<string, string> | undefined) || {}), Authorization: `Bearer ${token}` },
    });
  let r: Response;
  try {
    r = await send(cred);
  } catch {
    return { ok: false, reason: 'network' };
  }
  if (r.status === 401 || r.status === 403) {
    // A cached ID token that expired (or was minted before the session was restored) answers 401.
    const fresh = await ownerCredential(true, shopId);
    if (fresh && fresh !== cred) {
      cred = fresh;
      try {
        r = await send(cred);
      } catch {
        return { ok: false, reason: 'network' };
      }
    }
  }
  if (r.status === 401 || r.status === 403) {
    // Still refused: mint (or re-mint) the durable owner token for this shop and try once more.
    const minted = await tryMint();
    if (minted && minted !== cred) {
      cred = minted;
      try {
        r = await send(cred);
      } catch {
        return { ok: false, reason: 'network' };
      }
    }
  }
  if (!r.ok) return { ok: false, reason: r.status === 401 || r.status === 403 ? 'auth' : 'server' };
  return { ok: true, response: r };
}

export function savePhoneEmailMapping(phone: string, email: string): void {
  const normPhone = normalizeEgyptianPhone(phone);
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!normPhone || !cleanEmail || !cleanEmail.includes('@')) return;
  try {
    const existing = safeJsonParse<Record<string, string>>(
      localStorage.getItem(PHONE_EMAIL_MAP_KEY),
      {}
    );
    existing[normPhone] = cleanEmail;
    localStorage.setItem(PHONE_EMAIL_MAP_KEY, JSON.stringify(existing));
  } catch {
    // ignore storage quota
  }
}

export function lookupEmailByPhone(phone: string): string {
  const normPhone = normalizeEgyptianPhone(phone);
  if (!normPhone) return '';
  try {
    const map = safeJsonParse<Record<string, string>>(
      localStorage.getItem(PHONE_EMAIL_MAP_KEY),
      {}
    );
    if (map[normPhone]) return map[normPhone];
  } catch {
    // ignore
  }
  const userMatch = findLocalUserByEmailOrPhone(normPhone);
  if (userMatch?.email) return userMatch.email;
  const restMatch = findLocalRestaurantByIdentifier(normPhone);
  if (restMatch?.email) return restMatch.email;
  return '';
}


/**
 * Owner check for the menu page. Rejects only what is provably NOT this shop's owner session:
 * a signed token issued for a different shop, or for a non-merchant role (e.g. cashier link).
 * Every other kind of owner session (Firebase "fb-...", local "gh-store-..." tokens, legacy tokens
 * without storeSlug) keeps working through the last-store match.
 */
export function tokenBelongsToShop(token: string, lastStore: string, slugs: string[]): boolean {
  const norm = (x: unknown) => {
    const raw = String(x || '').trim().toLowerCase();
    let dec = raw;
    try { dec = decodeURIComponent(raw); } catch { /* keep raw */ }
    return [raw, dec, normalizeStoreSlug(dec) || ''].filter(Boolean);
  };
  const wanted = slugs.flatMap(norm);
  if (!token || !wanted.length) return false;
  const lastOk = norm(lastStore).some((x) => wanted.includes(x));
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return lastOk; // not a signed server token (fb-, gh-store-, legacy): trust last-store match
    const part = parts[0].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      Array.from(atob(part + '='.repeat((4 - (part.length % 4)) % 4)))
        .map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
        .join('')
    );
    const d = JSON.parse(json) as { role?: string; storeSlug?: string; shopId?: string };
    if (d.role && d.role !== 'merchant') return false;
    const mine = [d.storeSlug, d.shopId].flatMap(norm);
    // A signed token that names this shop is enough by itself; one naming another shop never counts.
    if (!mine.length) return lastOk; // legacy token without a shop: trust last-store match
    return mine.some((m) => wanted.includes(m));
  } catch {
    return lastOk; // undecodable legacy token: trust last-store match
  }
}
