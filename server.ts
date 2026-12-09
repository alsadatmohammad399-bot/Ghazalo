import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { registerWhatsAppBot } from './whatsappBot.ts';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
// No default PIN: ADMIN_PIN must be set in the environment (Vercel > Settings > Environment Variables).
const DEFAULT_ADMIN_PIN = process.env.ADMIN_PIN || '';
// Stable secret so login tokens survive restarts and work across serverless instances.
if (process.env.VERCEL && !process.env.SESSION_SECRET) {
  console.error('SESSION_SECRET is not set. Tokens will not survive restarts.');
}
// Without SESSION_SECRET a random secret per serverless instance made admin/merchant logins bounce
// back to the login screen (another instance could not verify the token). Derive a stable one from
// other server-only secrets instead. Setting SESSION_SECRET explicitly is still the best option.
const DERIVED_SECRET_SOURCE = [process.env.ADMIN_PIN, process.env.GEMINI_API_KEY]
  .filter(Boolean)
  .join('|');
const HAS_STABLE_SECRET = Boolean(process.env.SESSION_SECRET || DERIVED_SECRET_SOURCE);
let TOKEN_SIGNING_SECRET =
  process.env.SESSION_SECRET ||
  (DERIVED_SECRET_SOURCE
    ? crypto.createHash('sha256').update(`ghazalo-session:${DERIVED_SECRET_SOURCE}`).digest('hex')
    : crypto.randomBytes(32).toString('hex'));

// Simple in-memory limiter for admin PIN attempts (per IP, 5 tries / 15 minutes).
const pinAttempts = new Map<string, { count: number; resetAt: number }>();
function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  const first = Array.isArray(fwd) ? fwd[0] : String(fwd || '').split(',')[0];
  return String(first || req.ip || 'unknown').trim() || 'unknown';
}
function pinRateLimited(ip: string): boolean {
  const now = Date.now();
  const rec = pinAttempts.get(ip);
  if (!rec || now > rec.resetAt) {
    pinAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return false;
  }
  rec.count += 1;
  return rec.count > 5;
}
function safeEqualString(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const STORE_REGISTRY_PATH = '/tmp/ghazalo_store_registry.json';

interface ServerStoreCredential {
  shopId: string;
  storeSlug: string;
  nameAr: string;
  email: string;
  phone: string;
  passwordSalt: string;
  passwordHash: string;
  resetCode?: string;
  resetCodeExpiresAt?: number;
  createdAt?: number;
  updatedAt: number;
  /** Bumped whenever the owner credential must stop working (password reset, revoke, delete). */
  ownerTokenVersion?: number;
  /** Wall clock (ms) of the last event that must kill older owner tokens (password change, owner
   *  change, revoke). Tokens minted before it are refused; tokens minted after it are accepted even
   *  when the version counter disagrees, because a warm instance can hold an older copy of the
   *  registry and would otherwise reject a token that was just minted from the same source. */
  ownerTokenNotBefore?: number;
  /** Firebase account email allowed to act as this shop's owner when the shop has no Firestore
   *  shop document (platform-created registry shops). Set through /api/store-auth/attach-owner. */
  ownerEmail?: string;
  lastNotify?: { at: number; result: string };
}

interface PublicMenuSnapshot {
  shopId: string;
  storeSlug: string;
  shop: Record<string, unknown>;
  products: Record<string, unknown>[];
  createdAt?: number;
  updatedAt: number;
}

interface ServerRegistryState {
  adminPin?: string;
  adminPinSalt?: string;
  adminPinHash?: string;
  forceZeroFeesGlobally: boolean;
  stores: Record<string, ServerStoreCredential>;
  publicMenus: Record<string, PublicMenuSnapshot>;
  cashierLinks?: Record<string, { key: string; createdAt: number }>;
}

// Optional durable storage (Upstash Redis via Vercel Marketplace, or Vercel KV). Without it the
// registry only lives in /tmp, which Vercel wipes on cold starts.
const REDIS_URL = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').replace(/\/+$/, '');
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
const REMOTE_STORE = Boolean(REDIS_URL && REDIS_TOKEN);
const REGISTRY_KEY = 'ghazalo:registry:v1';
const SECRET_KEY = 'ghazalo:session-secret:v1';

async function redisCmd(args: string[]): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(REDIS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: ctrl.signal,
    });
    const j = (await r.json()) as { result?: unknown; error?: string };
    if (!r.ok || j.error) throw new Error(j.error || `redis ${r.status}`);
    return j.result;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeRegistry(parsed: Partial<ServerRegistryState>): ServerRegistryState {
  return {
    adminPin: parsed.adminPin,
    adminPinSalt: parsed.adminPinSalt,
    adminPinHash: parsed.adminPinHash,
    forceZeroFeesGlobally: Boolean(parsed.forceZeroFeesGlobally),
    stores: parsed.stores || {},
    publicMenus: parsed.publicMenus || {},
    cashierLinks: parsed.cashierLinks || {},
  };
}

function loadRegistryState(): ServerRegistryState {
  try {
    if (fs.existsSync(STORE_REGISTRY_PATH)) {
      const raw = fs.readFileSync(STORE_REGISTRY_PATH, 'utf8');
      return normalizeRegistry(JSON.parse(raw) as Partial<ServerRegistryState>);
    }
  } catch {
    // ignore read error on cold start
  }
  return { forceZeroFeesGlobally: false, stores: {}, publicMenus: {} };
}

let pendingWrites: Promise<void> = Promise.resolve();
// Keys removed on purpose (delete-shop) must not be resurrected by the merge-on-write above.
const deletedRegistryKeys = new Set<string>();
const touchedRegistryKeys = new Set<string>();

// New-shop email alert to the platform owner (Resend). Best effort: never blocks or fails a signup.
function escHtml(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}
async function notifyNewShopByEmail(info: { nameAr: string; slug: string; phone: string; email: string; city: string }): Promise<string> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return 'no-resend-key';
  const to = process.env.NOTIFY_EMAIL || 'alsadatmohammad399@gmail.com';
  // dateStyle cannot be combined with hour/minute/hour12 (Intl throws
  // "Invalid option : option", which used to kill every notify email).
  const when = new Date().toLocaleString('ar-EG', {
    timeZone: 'Africa/Cairo',
    dateStyle: 'full',
    timeStyle: 'short',
  });
  const rows: [string, string][] = [
    ['اسم المطعم', info.nameAr],
    ['رقم الهاتف / واتساب', info.phone || 'غير مسجل'],
    ['البريد', info.email || 'غير مسجل'],
    ['المدينة', info.city || 'غير مسجلة'],
    ['وقت التسجيل (القاهرة)', when],
    ['رابط المنيو', `https://ghazalo.vercel.app/menu/${info.slug}`],
  ];
  const html = `<div dir="rtl" style="font-family:Arial,sans-serif;max-width:520px;margin:auto;border:1px solid #cfe3d5;border-radius:16px;overflow:hidden"><div style="background:#15803D;color:#fff;padding:16px 20px;font-size:18px;font-weight:bold">مطعم جديد سجل في غزالو 🎉</div><table style="width:100%;border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="padding:10px 20px;color:#4B5B52;border-bottom:1px solid #eef5f0;width:42%">${escHtml(k)}</td><td style="padding:10px 20px;font-weight:bold;border-bottom:1px solid #eef5f0">${escHtml(v)}</td></tr>`)
    .join('')}</table></div>`;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'Ghazalo <onboarding@resend.dev>',
        to: [to],
        subject: `مطعم جديد: ${info.nameAr}`,
        html,
      }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    console.log(`[notify] resend status=${r.status} slug=${info.slug}`);
    return `http-${r.status}`;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[notify] resend failed slug=${info.slug}:`, msg);
    return `error:${msg.slice(0, 80)}`;
  }
}

// Branded welcome email to the NEW SHOP OWNER at signup (Resend, free sender).
// Best effort and time-bounded: never blocks or fails a registration.
async function sendOwnerWelcomeEmail(info: { nameAr: string; slug: string; email: string }): Promise<string> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return 'no-resend-key';
  const cleanEmail = String(info.email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return 'no-email';
  const name = String(info.nameAr || info.slug).slice(0, 120);
  const menuUrl = `https://ghazalo.vercel.app/menu/${info.slug}`;
  const dashUrl = `https://ghazalo.vercel.app/dashboard/${info.slug}`;
  const html = `<div dir="rtl" style="font-family:Arial,sans-serif;max-width:520px;margin:auto;border:1px solid #cfe3d5;border-radius:16px;overflow:hidden"><div style="background:#15803D;color:#fff;padding:18px 20px"><div style="font-size:20px;font-weight:bold">غزالو Ghazalo</div><div style="font-size:13px;opacity:.9;margin-top:2px">منصة المنيو الإلكتروني والكاشير</div></div><div style="padding:20px"><div style="font-size:17px;font-weight:bold;margin-bottom:10px">أهلاً بيك يا ${escHtml(name)} 🎉</div><div style="font-size:14px;color:#14201A;line-height:1.9">حسابك اتعمل بنجاح. خطوة واحدة باقية: افتح الجيميل بتاعك ودوس على لينك التأكيد اللي بعته Firebase عشان تفعّل الدخول، وبعدها ارفع صورة المنيو وهو هيترفع لوحده بالذكاء الاصطناعي.</div><div style="margin:16px 0"><a href="${dashUrl}" style="display:block;background:#15803D;color:#fff;text-align:center;text-decoration:none;padding:12px;border-radius:12px;font-weight:bold;margin-bottom:8px">لوحة التحكم بتاعتك</a><a href="${menuUrl}" style="display:block;background:#F6FBF7;color:#15803D;text-align:center;text-decoration:none;padding:12px;border-radius:12px;font-weight:bold;border:1px solid #cfe3d5">لينك المنيو بتاعك</a></div><div style="font-size:12px;color:#4B5B52;line-height:1.8">التجربة 48 ساعة مجانية بكل المزايا، بدون بطاقة بنكية. لو محتاج مساعدة كلمنا واتساب: <a href="https://wa.me/201092907531" style="color:#15803D;font-weight:bold">01092907531</a></div></div></div>`;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'غزالو Ghazalo <onboarding@resend.dev>',
        to: [cleanEmail],
        subject: `أهلاً بيك في غزالو يا ${name} 🎉`,
        html,
      }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    console.log(`[welcome] resend status=${r.status} slug=${info.slug}`);
    return `http-${r.status}`;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[welcome] resend failed slug=${info.slug}:`, msg);
    return `error:${msg.slice(0, 80)}`;
  }
}

function persistRegistryState(state: ServerRegistryState): void {
  try {
    fs.writeFileSync(STORE_REGISTRY_PATH, JSON.stringify(state), 'utf8');
  } catch {
    // non-blocking in read-only runtimes
  }
  if (REMOTE_STORE) {
    const snapshot = JSON.stringify(state);
    pendingWrites = pendingWrites
      .then(async () => {
        // Merge-on-write: this instance's copy can be stale (other instances write the same document).
        // Re-read the latest, keep any shop/menu this copy doesn't know about (unless it was deleted on purpose),
        // and for a shop both know, keep the newer one. Never let a stale write drop or revert a shop.
        let out = snapshot;
        try {
          const rawRemote = (await redisCmd(['GET', REGISTRY_KEY])) as string | null;
          if (rawRemote) {
            const remote = JSON.parse(rawRemote) as Record<string, unknown>;
            const local = JSON.parse(snapshot) as Record<string, unknown>;
            const ts = (v: unknown): number => {
              const o = (v || {}) as Record<string, unknown>;
              return Number(o.updatedAt || o.createdAt || 0) || 0;
            };
            for (const bucket of ['stores', 'publicMenus', 'cashierLinks']) {
              const r = (remote[bucket] || {}) as Record<string, unknown>;
              const l = (local[bucket] || {}) as Record<string, unknown>;
              for (const k of Object.keys(r)) {
                if (deletedRegistryKeys.has(k)) continue;
                if (!(k in l)) l[k] = r[k];
                else if (ts(r[k]) > ts(l[k]) && !touchedRegistryKeys.has(`${bucket}:${k}`)) l[k] = r[k];
              }
              local[bucket] = l;
            }
            // Durable tombstones: a deleted shop stays deleted even if a stale instance still holds it.
            try {
              const tomb = (await redisCmd(['ZRANGE', 'ghazalo:tomb:v1', '0', '-1', 'WITHSCORES'])) as string[] | null;
              if (Array.isArray(tomb)) {
                for (let i = 0; i + 1 < tomb.length; i += 2) {
                  const key = String(tomb[i]);
                  const at = Number(tomb[i + 1]) || 0;
                  for (const bucket of ['stores', 'publicMenus', 'cashierLinks']) {
                    const l = local[bucket] as Record<string, unknown>;
                    const o = (l[key] || null) as Record<string, unknown> | null;
                    if (o && (Number(o.createdAt || o.updatedAt || 0) || 0) < at) delete l[key];
                  }
                }
              }
            } catch {
              // tombstones unavailable: plain merge
            }
            out = JSON.stringify(local);
            try {
              serverRegistry = normalizeRegistry(JSON.parse(out) as Partial<ServerRegistryState>);
            } catch {
              // keep in-memory copy
            }
          }
        } catch {
          // fall back to a plain write
        }
        await redisCmd(['SET', REGISTRY_KEY, out]);
      })
      .catch((err) => {
        console.error('Registry save to remote store failed:', err instanceof Error ? err.message : err);
      });
  }
}

let lastRemoteLoad = 0;
let secretReady = false;
// Tokens are signed with TOKEN_SIGNING_SECRET. On Vercel without SESSION_SECRET that used to be a
// random value per instance until the shared one was fetched, so a token minted by one instance was
// refused by the next ("السيرفر رفض جلسة المتجر"). Load the shared secret before signing or checking.
async function ensureSigningSecret(): Promise<void> {
  if (HAS_STABLE_SECRET || !REMOTE_STORE) {
    secretReady = true;
    return;
  }
  if (secretReady) return;
  try {
    let secret = (await redisCmd(['GET', SECRET_KEY])) as string | null;
    if (!secret) {
      await redisCmd(['SET', SECRET_KEY, crypto.randomBytes(32).toString('hex'), 'NX']);
      secret = (await redisCmd(['GET', SECRET_KEY])) as string | null;
    }
    if (secret) TOKEN_SIGNING_SECRET = secret;
    secretReady = true;
  } catch {
    // keep the in-memory secret; a later request will try again
  }
}

async function refreshRegistryFromRemote(): Promise<void> {
  if (!REMOTE_STORE) return;
  try {
    await ensureSigningSecret();
    if (Date.now() - lastRemoteLoad < 1500) return;
    await pendingWrites;
    const raw = (await redisCmd(['GET', REGISTRY_KEY])) as string | null;
    lastRemoteLoad = Date.now();
    if (raw) {
      serverRegistry = normalizeRegistry(JSON.parse(raw) as Partial<ServerRegistryState>);
    }
  } catch (err) {
    console.error('Registry load from remote store failed:', err instanceof Error ? err.message : err);
  }
}

// Small audit log (last 500 events) and pre-delete backups, both in Redis. No passwords or tokens are ever logged.
async function auditLog(event: string, req: Request | null, detail: Record<string, unknown> = {}): Promise<void> {
  try {
    const entry = JSON.stringify({ t: Date.now(), event, ip: req ? getClientIp(req) : '', ...detail });
    if (REMOTE_STORE) {
      await redisCmd(['LPUSH', 'ghazalo:audit:v1', entry]);
      await redisCmd(['LTRIM', 'ghazalo:audit:v1', '0', '499']);
    } else {
      console.log('[audit]', entry);
    }
  } catch {
    // never block a request because of logging
  }
}
async function backupBeforeDelete(slug: string, payload: unknown): Promise<void> {
  try {
    if (!REMOTE_STORE) return;
    await redisCmd(['SET', `ghazalo:backup:${Date.now()}:${slug}`, JSON.stringify(payload), 'EX', String(30 * 24 * 3600)]);
  } catch {
    // best effort
  }
}

// Rate limit shared across instances when the remote store exists, per-instance otherwise.
const localHits = new Map<string, { count: number; resetAt: number }>();
async function overLimit(name: string, ip: string, max: number, windowSec: number): Promise<boolean> {
  const key = `rl:${name}:${ip}`;
  if (REMOTE_STORE) {
    try {
      const n = Number(await redisCmd(['INCR', key]));
      // Always refresh the TTL: if the original EXPIRE was lost (invocation killed
      // between the two calls), the counter would otherwise stick forever and
      // permanently throttle the feature (this is how new-shop emails stopped).
      await redisCmd(['EXPIRE', key, String(windowSec)]);
      return n > max;
    } catch {
      // fall through to local counter
    }
  }
  const now = Date.now();
  const rec = localHits.get(key);
  if (!rec || now > rec.resetAt) {
    localHits.set(key, { count: 1, resetAt: now + windowSec * 1000 });
    return false;
  }
  rec.count += 1;
  return rec.count > max;
}

let serverRegistry: ServerRegistryState = loadRegistryState();

function hashPasswordScrypt(password: string, salt?: string): { salt: string; hash: string } {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return { salt: usedSalt, hash: derived };
}

function verifyPasswordScrypt(password: string, salt: string, hash: string): boolean {
  if (!salt || !hash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(hash, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

function signToken(payload: Record<string, unknown>, ttlMs = 7 * 24 * 60 * 60 * 1000): string {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + ttlMs }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SIGNING_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySignedToken(token: string): Record<string, unknown> | null {
  try {
    const parts = (token || '').split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expected = crypto
      .createHmac('sha256', TOKEN_SIGNING_SECRET)
      .update(body)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    if (typeof decoded.exp === 'number' && Date.now() > decoded.exp) return null;
    return decoded;
  } catch {
    return null;
  }
}

function requireAdminAuth(req: Request, res: Response): boolean {
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const payload = verifySignedToken(bearer);
  if (!payload || payload.role !== 'admin') {
    res.status(401).json({ ok: false, error: 'صلاحية الإدارة مطلوبة.' });
    return false;
  }
  return true;
}

function adminFromReq(req: Request): boolean {
  const h = String(req.headers.authorization || '');
  const t = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  const p = verifySignedToken(t);
  if (p && p.role === 'admin') return true;
  const p2 = verifySignedToken(String(req.headers['x-admin-token'] || '').trim());
  return Boolean(p2 && p2.role === 'admin');
}

function normalizeSlugServer(raw: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/^\/?menu\//i, '')
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface ExtractMenuFileInput {
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
  textContent?: string;
}

interface ExtractMenuRequestBody {
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
  textContent?: string;
  files?: ExtractMenuFileInput[];
  businessName?: string;
  language?: string;
  withPhotos?: boolean;
}

const CATEGORY_RANK_RULES: Array<{ rank: number; keywords: string[] }> = [
  {
    rank: 5,
    keywords: [
      'عروض', 'عرض', 'عروض اليوم', 'عروض خاصة', 'عروض التوفير', 'باقات', 'باقة',
      'بوكسات', 'بوكس', 'توفير', 'خصومات', 'offers', 'offer', 'deals', 'bundles', 'combo',
    ],
  },
  {
    rank: 10,
    keywords: [
      'مشويات', 'مشاوي', 'المشويات', 'كباب', 'كفتة', 'كفته', 'ريش', 'طرب',
      'نيفا', 'شيش', 'تكا', 'فحم', 'جريل', 'ستيك', 'استيك', 'جزارة', 'لحوم طازجة',
      'لحم بلدي', 'كندوز', 'بتلو', 'ضاني', 'مفروم', 'بوفتيك', 'انتركوت', 'فلتو', 'عرق',
      'grill', 'bbq', 'kebab', 'steak', 'butcher', 'fresh meat',
    ],
  },
  {
    rank: 20,
    keywords: [
      'أطباق رئيسية', 'اطباق رئيسية', 'رئيسية', 'رئيسي', 'وجبات', 'ولائم', 'فتة', 'فته',
      'موزة', 'لحوم', 'لحم', 'لحمة', 'فراخ', 'فرخة', 'فرخه', 'دجاج', 'دواجن', 'طيور',
      'بط', 'حمام', 'كوارع', 'ممبار', 'كبدة', 'سجق',
      'مأكولات بحرية', 'بحرية', 'أسماك', 'اسماك', 'سمك', 'جمبري', 'main', 'platter', 'chicken', 'poultry', 'meat', 'seafood', 'fish',
    ],
  },
  {
    rank: 30,
    keywords: [
      'طواجن', 'طاجن', 'محاشي', 'محشي', 'أرز', 'ارز', 'رز', 'مكرونة', 'مكرونه',
      'باستا', 'كشري', 'برام', 'فرن', 'casserole', 'tagine', 'pasta', 'rice',
    ],
  },
  {
    rank: 40,
    keywords: [
      'بيتزا', 'فطائر', 'فطير', 'كريب', 'برجر', 'شاورما', 'ساندوتش', 'ساندويتش',
      'سندوتش', 'حواوشي', 'رول', 'توست', 'فطار', 'إفطار', 'افطار', 'pizza', 'burger', 'sandwich', 'crepe', 'shawarma', 'breakfast',
    ],
  },
  {
    rank: 50,
    keywords: [
      'شوربة', 'شوربه', 'حساء', 'سلطة', 'سلطات', 'مقبلات', 'مزة', 'مزه', 'فواتح',
      'طحينة', 'طحينه', 'بابا غنوج', 'حمص', 'متبل', 'سمبوسك', 'كبيبة', 'كبيبه',
      'ورق عنب', 'soup', 'salad', 'appetizer', 'starter', 'mezze',
    ],
  },
  {
    rank: 60,
    keywords: [
      'إضافات', 'اضافات', 'جانبية', 'اطباق جانبية', 'أطباق جانبية', 'بطاطس', 'فرايز',
      'خبز', 'عيش', 'صوص', 'صوصات', 'مخلل', 'extras', 'sides', 'side dish', 'fries', 'sauce', 'bread',
    ],
  },
  {
    rank: 70,
    keywords: [
      'حلويات', 'حلو', 'تحلية', 'كنافة', 'كنافه', 'بسبوسة', 'بسبوسه', 'أم علي', 'ام علي',
      'رز بلبن', 'تورتة', 'كيك', 'آيس كريم', 'ايس كريم', 'وافل', 'بان كيك', 'dessert', 'sweet', 'cake', 'pastry', 'ice cream',
    ],
  },
  {
    rank: 80,
    keywords: [
      'مشروبات ساخنة', 'ساخنة', 'عصائر', 'عصير', 'قهوة', 'قهوه', 'شاي', 'نسكافيه',
      'كابتشينو', 'لاتيه', 'اسبريسو', 'سحلب', 'سموزي', 'ميلك شيك', 'كوكتيل', 'موهيتو',
      'فرابتشينو', 'coffee', 'hot drink', 'tea', 'juice', 'smoothie', 'shake',
    ],
  },
  {
    rank: 90,
    keywords: [
      'مياه', 'مايه', 'ميه', 'ماء', 'مشروبات غازية', 'غازية', 'غازيه', 'ساقع',
      'مشروبات باردة', 'مشروبات بارده', 'مشروبات', 'كولا', 'بيبسي', 'سفن', 'ميرندا',
      'كانز', 'صودا', 'ريد بول', 'فيروز', 'water', 'mineral water', 'soft drink', 'soda', 'cold drink', 'beverage',
    ],
  },
];

function getCategoryCulinaryRank(category: string): number {
  const norm = (category || '').trim().toLowerCase();
  if (!norm) return 55;
  for (const rule of CATEGORY_RANK_RULES) {
    if (rule.keywords.some((kw) => norm.includes(kw))) {
      return rule.rank;
    }
  }
  return 55;
}

type DishFamily =
  | 'grill'
  | 'kofta'
  | 'chicken'
  | 'fish'
  | 'tagine'
  | 'rice'
  | 'pasta'
  | 'pizza'
  | 'burger'
  | 'shawarma'
  | 'crepe'
  | 'soup'
  | 'salad'
  | 'tahini'
  | 'fries'
  | 'dessert'
  | 'coffee'
  | 'tea'
  | 'juice'
  | 'soda'
  | 'water';

const VERIFIED_DISH_FALLBACKS: Record<DishFamily, string> = {
  grill: '/src/assets/images/dish_lamb_chops_1795092514353.jpg',
  kofta: '/src/assets/images/dish_kebab_kofta_1795092513923.jpg',
  chicken: '/src/assets/images/dish_roasted_chicken_1795092513804.jpg',
  fish: '/src/assets/images/dish_roasted_chicken_1795092513804.jpg',
  tagine: '/src/assets/images/dish_okra_molokhia_1795092514978.jpg',
  rice: '/src/assets/images/dish_vine_leaves_1795092514241.jpg',
  pasta: '/src/assets/images/dish_bechamel_pasta_1795092515180.jpg',
  pizza: '/src/assets/images/dish_cheese_burger_1795092514624.jpg',
  burger: '/src/assets/images/dish_cheese_burger_1795092514624.jpg',
  shawarma: '/src/assets/images/dish_liver_sausage_1795092514076.jpg',
  crepe: '/src/assets/images/dish_croissant_cake_1795092514036.jpg',
  soup: '/src/assets/images/dish_okra_molokhia_1795092514978.jpg',
  salad: '/src/assets/images/dish_caesar_salad_1795092514020.jpg',
  tahini: '/src/assets/images/dish_caesar_salad_1795092514020.jpg',
  fries: '/src/assets/images/dish_cheese_burger_1795092514624.jpg',
  dessert: '/src/assets/images/dish_croissant_cake_1795092514036.jpg',
  coffee: '/src/assets/images/dish_turkish_coffee_1795092513637.jpg',
  tea: '/src/assets/images/dish_turkish_coffee_1795092513637.jpg',
  juice: '/src/assets/images/dish_iced_latte_1795092514007.jpg',
  soda: '/src/assets/images/dish_mint_mojito_1795092514106.jpg',
  water: '/src/assets/images/dish_mint_mojito_1795092514106.jpg',
};

// Platters / trays / combo meals: no single-dish library photo is ever right for these.
// They only get a real photo when the match is genuinely a platter, otherwise no photo at
// all - the owner uploads theirs (prefer no photo over a wrong one).
const PLATTER_ITEM_RE = /صينية|صواني|بوكس|كومبو|باقة|وجبة مشتركة|تشكيلة|مشكل|platter|combo|box meal|family meal/i;
const PLATTER_QUERY_RE = /tray|platter|mixed|combo|assorted|skewers|grill/i;
function isPlatterItem(name: string, category: string, photoQuery?: string): boolean {
  return PLATTER_ITEM_RE.test(`${name || ''} ${category || ''} ${photoQuery || ''}`);
}

function inferDishFamily(name: string, category: string, photoQuery?: string): DishFamily {
  const txt = `${name} ${category} ${photoQuery || ''}`.toLowerCase();
  if (/مياه|مايه|ميه|ماء|water|mineral/.test(txt)) return 'water';
  if (/بيبسي|كولا|سفن|ميرندا|كانز|ساقع|غازية|غازيه|صودا|فيروز|pepsi|cola|soda|sprite|fanta/.test(txt)) return 'soda';
  if (/قهوة|قهوه|اسبريسو|لاتيه|كابتشينو|نسكافيه|موكا|coffee|espresso|latte|cappuccino/.test(txt)) return 'coffee';
  if (/شاي|ينسون|نعناع|كركديه|حلبة|tea|mint/.test(txt)) return 'tea';
  if (/عصير|مانجو|فراولة|برتقال|ليمون|جوافة|رمان|كوكتيل|سموزي|شيك|juice|smoothie|shake|mango|orange/.test(txt)) return 'juice';
  if (/كنافة|كنافه|بسبوسة|بسبوسه|أم علي|ام علي|حلو|حلويات|كيك|تورتة|وافل|آيس|dessert|cake|kunafa|sweet/.test(txt)) return 'dessert';
  if (/بطاطس|فرايز|شيبسي|fries|potato/.test(txt)) return 'fries';
  if (/طحينة|طحينه|بابا غنوج|حمص|متبل|صوص|تومية|ثومية|tahini|hummus|dip|sauce/.test(txt)) return 'tahini';
  if (/سلطة|سلطه|خضار|تبولة|فتوش|salad/.test(txt)) return 'salad';
  if (/شوربة|شوربه|لسان عصفور|عدس|حساء|soup/.test(txt)) return 'soup';
  if (/كريب|بان كيك|وافل مالح|crepe/.test(txt)) return 'crepe';
  if (/شاورما|فاهيتا|تورتيلا|ساندوتش|حواوشي|shawarma|sandwich|wrap/.test(txt)) return 'shawarma';
  if (/برجر|تشيز برجر|burger/.test(txt)) return 'burger';
  if (/بيتزا|فطير|فطيرة|مناقيش|pizza/.test(txt)) return 'pizza';
  if (/مكرونة|مكرونه|باستا|بشاميل|اسباجتي|لازانيا|pasta|spaghetti|macaroni/.test(txt)) return 'pasta';
  if (/رز|أرز|ارز|كبسة|مندي|برياني|محشي|كشري|(?:^|\s)فت[ةه](?:\s|$)|rice|mandi|biryani|fattah/.test(txt)) return 'rice';
  if (/طاجن|طواجن|برام|بامية|ملوخية|مسقعة|tagine|casserole/.test(txt)) return 'tagine';
  if (/سمك|جمبري|سبيط|كاليماري|سي فود|فيليه|بلطي|بوري|fish|shrimp|seafood/.test(txt)) return 'fish';
  if (/فراخ|فرخة|فرخه|دواجن|طيور|دجاج|شيش|بانيه|بروست|مسحب|حمام|بط|chicken|duck|pigeon|wings|poultry/.test(txt)) return 'chicken';
  if (/كفتة|كفته|طرب|برجر لحم|kofta/.test(txt)) return 'kofta';
  return 'grill';
}

// Free AI food photos (pollinations.ai - no API key, generates on first request,
// then CDN-cached). Built per dish from the English photo description Gemini
// extracts, with an English family phrase as fallback. A stable seed keeps the
// same dish looking the same across shops.
const FAMILY_EN_PROMPT: Record<string, string> = {
  chicken: 'grilled chicken plate',
  grill: 'mixed grill skewers',
  kofta: 'grilled kofta',
  fish: 'fried fish plate',
  salad: 'fresh salad bowl',
  tahini: 'tahini sauce bowl',
  soup: 'soup bowl',
  rice: 'oriental rice platter',
  tagine: 'egyptian casserole tagine',
  pasta: 'pasta plate',
  pizza: 'pizza',
  burger: 'burger',
  shawarma: 'shawarma sandwich',
  crepe: 'crepe',
  fries: 'french fries',
  dessert: 'oriental dessert plate',
  juice: 'fresh juice glass',
  tea: 'tea glass',
  coffee: 'turkish coffee cup',
  soda: 'cold soft drink glass',
  water: 'mineral water bottle',
};

// Authentic Egyptian dishes: Arabic keyword -> precise English photo subject. Checked first so
// the AI never falls back to a generic burger/sandwich look for Egyptian street food.
const EGYPTIAN_DISH_PROMPTS: Array<[RegExp, string]> = [
  [/حواوشي|حواوشي/, 'Egyptian hawawshi: crispy golden baked baladi flatbread stuffed with spiced minced beef, onions and peppers, cut diagonally into pieces, on a metal tray with pickles'],
  [/كبدة|كبده/, 'Egyptian Alexandrian liver sandwich: oval baladi bread stuffed with sauteed beef liver strips in spicy red chili garlic sauce with green peppers'],
  [/سجق|سوجق|سجك/, 'Egyptian baladi sausage sandwich: small oval baladi bread stuffed with fried sliced spicy beef sausage (sujuk), green peppers and tomatoes, with pickles'],
  [/كفتة|كفته/, 'Egyptian kofta sandwich: grilled kofta fingers inside oval baladi bread with tahini, tomato, onions and parsley'],
  [/فول/, 'Egyptian ful medames in a bowl with olive oil, cumin, lemon, tomato and baladi bread'],
  [/طعمية|فلافل/, 'Egyptian taameya (green fava bean falafel) sandwich in baladi bread with tahini and salad'],
  [/كشري|كشرى/, 'Egyptian koshari: rice, macaroni, lentils, chickpeas, tomato sauce, crispy fried onions'],
  [/محشي|محشى/, 'Egyptian mahshi: stuffed zucchini, peppers and vine leaves in tomato sauce, home style'],
  [/ممبار/, 'Egyptian mombar sausage: fried rice-stuffed sausage pieces on a plate'],
  [/فتة|فته/, 'Egyptian fatta: rice and crispy bread with garlic tomato sauce and tender beef chunks'],
  [/ملوخية|ملوخيه/, 'Egyptian molokhia soup in a bowl with rice and roast chicken'],
  [/شاورما|شورما/, 'Egyptian shawarma sandwich in a rolled thin bread with garlic sauce and pickles'],
  [/بطاطس|بطاطا/, 'crispy golden french fries in a paper cone'],
];

function buildAiFoodPhotoUrl(photoQuery: string, name: string, category: string): string {
  // Platters get no AI image: a made-up tray photo reads as fake, and no photo beats a wrong one.
  // Owner policy: real photos only. No AI-generated food images, for any item.
  if (Date.now() > 0) return '';
  const latin = (photoQuery || '')
    .replace(/[^a-zA-Z\s-]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 80);
  const family = inferDishFamily(name, category, photoQuery);
  const isMeat = family === 'grill' || family === 'kofta' || family === 'chicken' || family === 'fish';
  const egyptian = EGYPTIAN_DISH_PROMPTS.find(([re]) => re.test(`${name || ''} ${category || ''}`));
  const subject = egyptian ? egyptian[1] : latin.split(' ').length >= 2 ? latin : FAMILY_EN_PROMPT[family] || 'restaurant dish';
  const cleanSubject = isMeat ? subject.replace(/\braw\b|\buncooked\b/gi, '').replace(/\s+/g, ' ').trim() : subject;
  const cookedNote = isMeat ? ', fully cooked, grilled, served on a plate' : '';
  const prompt = `professional food photography of ${cleanSubject}${cookedNote}, appetizing, egyptian restaurant menu photo, realistic, well lit, centered dish`;
  let seed = 7;
  const seedSrc = `${subject}|${name}`;
  for (let i = 0; i < seedSrc.length; i++) seed = (seed * 31 + seedSrc.charCodeAt(i)) % 100000;
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=768&height=768&nologo=true&seed=${seed}&model=flux`;
}

// ---- Offer hero photos: a realistic food shot built from the offer's own contents.
// The flyer is only the reading source; the card shows real food (10 kofta + 10 sausage
// becomes a platter of sandwiches). Prompts forbid text/logos, and /api/ai-photo already
// crops the pollinations watermark before caching.
const OFFER_NO_TEXT = ', no text, no words, no letters, no signage, no watermark, no logo';
const OFFER_QTY_WORDS: Record<string, string> = {
  '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight',
  '9': 'nine', '10': 'ten', '11': 'eleven', '12': 'twelve', '15': 'fifteen', '20': 'twenty',
};
const offerArDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const OFFER_KILO_RE = /^(كيلو|كيلوجرام|كيلوغرام|كجم|كغ|جرام|جم|ك)$/;

// English photo subject for one offer fragment, or null when nothing food-like is recognized.
const offerFragmentSubject = (fragment: string): string | null => {
  const egyptian = EGYPTIAN_DISH_PROMPTS.find(([re]) => re.test(fragment));
  if (egyptian) return egyptian[1];
  if (/مشروب|مشروبات|حاجة ساقعة|حاجه ساقعه|ساقع|بارد/.test(fragment)) return 'cold soft drink cans';
  const family = inferDishFamily(fragment, '', '');
  if (family !== 'grill') return FAMILY_EN_PROMPT[family] || null;
  // 'grill' is inferDishFamily's default: only trust it on a real grill keyword.
  if (/مشاوي|مشوي|جريل|كباب|ريش|طرش|طرب|لحم|ستيك|grill|kebab|bbq|steak|meat/.test(fragment)) return FAMILY_EN_PROMPT.grill;
  return null;
};

function buildOfferPhotoUrl(name: string, description: string, category: string): string {
  const norm = offerArDigits(String(description || ''));
  const fragments = norm
    .split(/\s*(?:\+|،|,|؛|;|\n|\s+و\s+)\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  const subjects: string[] = [];
  for (const frag of fragments) {
    if (subjects.length >= 3) break;
    const m = frag.match(/^(\d{1,3})\s+(.*)$/);
    const qty = m ? m[1] : '';
    let rest = (m ? m[2] : frag).trim();
    const firstWord = rest.split(/\s+/)[0] || '';
    const kilo = OFFER_KILO_RE.test(firstWord) || /^(نص|نصف)$/.test(firstWord);
    if (OFFER_KILO_RE.test(firstWord)) rest = rest.split(/\s+/).slice(1).join(' ').trim();
    const subject = offerFragmentSubject(rest) || offerFragmentSubject(frag);
    if (!subject || subjects.some((s) => s.includes(subject))) continue;
    if (kilo) subjects.push(`a generous serving of ${subject}`);
    else if (qty && Number(qty) > 1) subjects.push(`${OFFER_QTY_WORDS[qty] || qty} ${subject}`);
    else subjects.push(subject);
  }
  let prompt: string;
  if (subjects.length > 1) {
    prompt = `professional food photography of a large generous restaurant platter with ${subjects.join(' and ')}, abundant appetizing serving, egyptian restaurant menu photo, realistic, well lit, high detail${OFFER_NO_TEXT}`;
  } else if (subjects.length === 1) {
    prompt = `professional food photography of ${subjects[0]}, appetizing, egyptian restaurant menu photo, realistic, well lit, high detail${OFFER_NO_TEXT}`;
  } else {
    // Nothing parsed from the description: fall back to the offer name like dish photos do.
    const egyptian = EGYPTIAN_DISH_PROMPTS.find(([re]) => re.test(`${name || ''} ${category || ''}`));
    const subject = egyptian ? egyptian[1] : FAMILY_EN_PROMPT[inferDishFamily(name, category, '')] || 'restaurant dish';
    prompt = `professional food photography of ${subject}, appetizing, egyptian restaurant menu photo, realistic, well lit, centered dish${OFFER_NO_TEXT}`;
  }
  let seed = 13;
  const seedSrc = `${subjects.join('|')}|${name}`;
  for (let i = 0; i < seedSrc.length; i++) seed = (seed * 31 + seedSrc.charCodeAt(i)) % 100000;
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=768&height=768&nologo=true&seed=${seed}&model=flux`;
}

const commonsPhotoCache = new Map<string, string[]>();

async function searchCommonsImages(queryTerm: string, rejectRaw = false): Promise<string[]> {
  const baseKey = queryTerm.trim().toLowerCase();
  if (!baseKey) return [];
  const key = rejectRaw ? `${baseKey}|ck` : baseKey;
  const cached = commonsPhotoCache.get(key);
  if (cached) return cached;
  const url =
    'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6' +
    `&gsrsearch=${encodeURIComponent(key + ' food')}&gsrlimit=8&prop=imageinfo&iiprop=url%7Cmime%7Cextmetadata&iiurlwidth=768&format=json`;
  const data = (await fetchJsonWithTimeout(url, 3000)) as {
    query?: {
      pages?: Record<
        string,
        {
          title?: string;
          imageinfo?: Array<{
            thumburl?: string;
            url?: string;
            mime?: string;
            extmetadata?: { LicenseShortName?: { value?: string } };
          }>;
        }
      >;
    };
  } | null;
  const pages = data?.query?.pages || {};
  // Only attribution-free licenses: menus show no credit text anywhere, so a dynamically
  // picked photo must need none either. CC0 and public domain only — never CC-BY.
  const okLicense = (lic: string): boolean => {
    const l = lic.toLowerCase();
    if (!l) return false;
    if (l.includes('noncommercial') || l.includes('non-commercial') || l.includes(' nc') || l.includes('-nc')) return false;
    if (l.includes('noderivs') || l.includes('no-derivatives') || l.includes('-nd')) return false;
    return l.includes('cc0') || l.includes('public domain');
  };
  const stop = new Set(['food', 'dish', 'plate', 'with', 'and', 'the', 'of', 'a', 'in']);
  const allTokens = key.split(/[^a-z]+/).filter((w) => w.length >= 3 && !stop.has(w));
  // The dish noun(s) lead the query; requiring one of them in the file title
  // keeps Commons from returning unrelated photos (people, places, other dishes).
  const queryTokens = allTokens.length >= 2 ? allTokens.slice(0, 2) : allTokens;
  const urls = Object.values(pages)
    .map((p) => {
      const ii = p?.imageinfo?.[0];
      if (!ii || !/image\/(jpeg|png)/i.test(String(ii.mime || ''))) return '';
      if (!okLicense(String(ii.extmetadata?.LicenseShortName?.value || ''))) return '';
      // Relevance guard: the file title must share a real query token,
      // otherwise Commons can return people/places instead of the dish.
      const title = String(p?.title || '').toLowerCase();
      if (queryTokens.length > 0 && !queryTokens.every((t) => title.includes(t))) return '';
      if (/market|people|crowd|restaurant|container|shop|street|stall|vendor|child|woman|building|interior|exterior|menu|sign|logo|\bmap\b|butcher|carcass|\bpate\b|recipe|cookbook/.test(title)) return '';
      // Meat dishes must look cooked: reject raw-meat/butcher photography.
      if (rejectRaw && /\braw\b|uncooked|butcher|\bcuts?\b|\bcarcass\b|marbl|\bminced\b/.test(title)) return '';
      return String(ii.thumburl || ii.url || '');
    })
    .filter((u) => u.startsWith('https://') && u.length <= 490);
  commonsPhotoCache.set(key, urls);
  return urls;
}

const mealPhotoCache = new Map<string, string[]>();
const drinkPhotoCache = new Map<string, string[]>();

async function fetchJsonWithTimeout(url: string, timeoutMs = 2500): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'GhazaloMenuApp/1.0 (https://ghazalo.app; support@ghazalo.app)' },
    });
    if (!res.ok) return null;
    const text = await res.text();
    return JSON.parse(text);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchMealDbImages(queryTerm: string): Promise<string[]> {
  const key = queryTerm.trim().toLowerCase();
  if (!key) return [];
  const cached = mealPhotoCache.get(key);
  if (cached) return cached;
  const data = (await fetchJsonWithTimeout(
    `https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(key)}`
  )) as { meals?: Array<{ strMealThumb?: string }> } | null;
  const urls = (data?.meals || [])
    .map((m) => m.strMealThumb || '')
    .filter((u) => u.startsWith('https://') && u.length <= 490);
  mealPhotoCache.set(key, urls);
  return urls;
}

async function searchCocktailDbImages(queryTerm: string): Promise<string[]> {
  const key = queryTerm.trim().toLowerCase();
  if (!key) return [];
  const cached = drinkPhotoCache.get(key);
  if (cached) return cached;
  const data = (await fetchJsonWithTimeout(
    `https://www.thecocktaildb.com/api/json/v1/1/search.php?s=${encodeURIComponent(key)}`
  )) as { drinks?: Array<{ strDrinkThumb?: string }> } | null;
  const urls = (data?.drinks || [])
    .map((d) => d.strDrinkThumb || '')
    .filter((u) => u.startsWith('https://') && u.length <= 490);
  drinkPhotoCache.set(key, urls);
  return urls;
}

async function resolveDishPhotoUrl(
  photoQuery: string,
  name: string,
  category: string,
  itemIndex: number
): Promise<string> {
  if (isPlatterItem(name, category, photoQuery)) return '';
  const family = inferDishFamily(name, category, photoQuery);
  const tokens = (photoQuery || '')
    .replace(/[^a-zA-Z\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  const isDrinkFamily = family === 'coffee' || family === 'tea' || family === 'juice';
  if (family === 'water' || family === 'soda') {
    return VERIFIED_DISH_FALLBACKS[family];
  }
  try {
    if (isDrinkFamily) {
      for (const candidate of [photoQuery, tokens[0], family]) {
        if (!candidate) continue;
        const urls = await searchCocktailDbImages(candidate);
        if (urls.length > 0) {
          return urls[itemIndex % urls.length];
        }
      }
    } else {
      for (const candidate of [photoQuery, tokens[0], family === 'grill' ? 'kebab' : family]) {
        if (!candidate) continue;
        const urls = await searchMealDbImages(candidate);
        if (urls.length > 0) {
          return urls[itemIndex % urls.length];
        }
      }
    }
  } catch {
    // Fallback cleanly below
  }
  return VERIFIED_DISH_FALLBACKS[family] || VERIFIED_DISH_FALLBACKS.grill;
}

// Resolve the best free photo for one dish within a time budget:
// 1) Wikimedia Commons (real photos, free hotlinking), 2) TheMealDB /
// TheCocktailDB, 3) free AI generation (pollinations URL, renders on view).

// An auto-picked photo (Wikimedia Commons, TheMealDB, AI) is kept only when its source proves it is the
// same dish: the Commons file name must contain the dish's own keyword and must not look like people,
// places or objects. Anything else is dropped so the menu shows the icon card instead of a wrong photo.
const STRICT_DISH_KEYS: Array<[RegExp, RegExp]> = [
  [/حواوشي|حواوشى/, /hawawshi|hawawshy|hawawsh|hawawchi/],
  [/كبدة|كبده/, /liver/],
  [/سجق|سوجق|سجك/, /sausage|sujuk|sucuk|soujouk|sojuk/],
  [/كفتة|كفته/, /kofta|kofte|kefta|kafta|kufta/],
  [/طعمية|طعميه|فلافل/, /falafel|taameya|tamiya/],
  [/كشري|كشرى/, /koshari|kushari|koshary|kosheri/],
  [/ممبار/, /mombar|mumbar/],
  [/ملوخية|ملوخيه/, /molokhia|mulukhiyah|molokhiya/],
  [/شاورما|شورما/, /shawarma|shawerma/],
  [/فول/, /\bful\b|foul|fava|medames/],
  [/محشي|محشى/, /mahshi|stuffed/],
  [/برجر|برغر/, /burger/],
  [/بيتزا/, /pizza/],
  [/بطاطس|فرايز/, /fries|potato/],
  [/مكرونة|مكرونه|باستا/, /pasta|macaroni|spaghetti/],
  [/سلطة|سلطه/, /salad/],
  [/عصير/, /juice/],
];
const STRICT_BAD_TITLE = /market|people|crowd|restaurant|container|shop|street|store|stall|vendor|child|woman|\bman\b|men\b|women|family|secretary|president|building|interior|exterior|menu|\bsign\b|logo|\bmap\b|advert|museum|museo|clay|baked|house|garden|event|festival|fair\b|hamburger|pigs/i;
function strictAutoPhoto(name: string, category: string, url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/media/')) return url;
  let file = '';
  try {
    const u = new URL(url);
    if (/(^|\.)(upload|thumb)\.wikimedia\.org$/.test(u.hostname)) {
      const parts = u.pathname.split('/').filter(Boolean);
      const ti = parts.indexOf('thumb');
      file = (ti >= 0 ? parts[ti + 3] : parts[parts.length - 1]) || '';
      file = decodeURIComponent(file).toLowerCase().replace(/_+/g, ' ');
    } else {
      return ''; // MealDB / AI / other hosts cannot be verified against the dish
    }
  } catch {
    return '';
  }
  if (!file || STRICT_BAD_TITLE.test(file)) return '';
  const keyed = STRICT_DISH_KEYS.filter(([ar]) => ar.test(name || ''));
  if (keyed.length === 0 || !keyed.every(([, en]) => en.test(file))) return '';
  if (/سندوتش|ساندوتش|ساندويتش|سندويتش/.test(`${name} ${category}`) && !/sandwich|wrap|\broll\b|baguette|bap/.test(file)) return '';
  return url;
}

async function resolveItemPhotoUrl(
  photoQuery: string,
  name: string,
  category: string,
  itemIndex: number,
  deadlineMs: number
): Promise<string> {
  const family = inferDishFamily(name, category, photoQuery);
  const latin = (photoQuery || '')
    .replace(/[^a-zA-Z\s-]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  const words = latin.split(' ').filter(Boolean);
  const candidates: string[] = [];
  if (words.length >= 2) candidates.push(words.slice(0, 6).join(' '));
  if (words.length >= 2) candidates.push(words.slice(0, 2).join(' '));
  candidates.push(FAMILY_EN_PROMPT[family] || 'restaurant dish');
  const isDrink = family === 'coffee' || family === 'tea' || family === 'juice';
  const isMeat = family === 'grill' || family === 'kofta' || family === 'chicken' || family === 'fish';
  // Meat dishes must show COOKED food: bias queries toward grilled/cooked and
  // reject raw-butcher titles; an AI image beats a raw-meat Commons photo.
  const cookedRe = /\b(grilled|cooked|roasted|fried|bbq|barbecue|baked|smoked)\b/i;
  const commonsCandidates = isMeat
    ? candidates
        .map((c) => c.replace(/\braw\b|\buncooked\b/gi, '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .map((c) => (cookedRe.test(c) ? c : `grilled ${c}`))
    : candidates;

  // Platters: only a genuinely platter-like real photo (Commons, platter-word query);
  // never MealDB single dishes, studio fallbacks, or AI images. No match = no photo.
  if (isPlatterItem(name, category, photoQuery)) {
    for (const cand of commonsCandidates.filter((c) => PLATTER_QUERY_RE.test(c))) {
      if (Date.now() > deadlineMs) break;
      try {
        const urls = await searchCommonsImages(cand, true);
        if (urls.length > 0) return urls[itemIndex % urls.length];
      } catch {
        // try next candidate
      }
    }
    return '';
  }
  // Authentic Egyptian dishes have no reliable stock photo: go straight to the exact-dish AI image.
  if (EGYPTIAN_DISH_PROMPTS.some(([re]) => re.test(`${name || ''} ${category || ''}`))) {
    return buildAiFoodPhotoUrl(photoQuery, name, category);
  }
  for (const cand of commonsCandidates) {
    if (Date.now() > deadlineMs) break;
    try {
      const urls = await searchCommonsImages(cand, isMeat);
      if (urls.length > 0) return urls[itemIndex % urls.length];
    } catch {
      // try next candidate
    }
  }
  for (const cand of candidates.slice(0, 2)) {
    if (Date.now() > deadlineMs) break;
    try {
      const urls = isDrink ? await searchCocktailDbImages(cand) : await searchMealDbImages(cand);
      if (urls.length > 0) return urls[itemIndex % urls.length];
    } catch {
      // try next candidate
    }
  }
  return buildAiFoodPhotoUrl(photoQuery, name, category);
}

import INDEX_HTML from './api/indexHtml.js';
const app = express();

async function startServer() {
  app.use(express.json({ limit: '25mb', verify: (req, _res, buf) => { (req as any).rawBody = buf; } }));
  registerWhatsAppBot(app, adminFromReq);
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  app.use((_req: Request, res: Response, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Load shared state first and hold each response until pending saves are done (serverless can freeze after reply).
  app.use('/api', async (req: Request, res: Response, next) => {
    // Order inbox polling must stay cheap: it reads only its own small keys, not the whole registry.
    const isOrderPoll =
      req.method === 'GET' &&
      (req.path.startsWith('/orders/') ||
        req.path === '/photo-credits' ||
        req.path === '/ai-photo' ||
        req.path.startsWith('/media/'));
    if (!isOrderPoll) await refreshRegistryFromRemote();
    const origJson = res.json.bind(res);
    res.json = ((body?: unknown) => {
      pendingWrites.then(() => origJson(body));
      return res;
    }) as typeof res.json;

    const limits: Array<[string, string, number, number]> = [
      ['/ai/extract-menu', 'extract', 40, 3600],
      ['/ai/menu-chat', 'chat', 40, 600],
      ['/store-auth/login', 'login', 15, 900],
      ['/admin/verify-pin', 'adminpin', 10, 900],
      ['/admin/claim-pin', 'adminclaim', 5, 3600],
      ['/admin/update-pin', 'adminupd', 10, 900],
      ['/store-auth/register', 'register', 6, 3600],
      ['/store-auth/forgot-request', 'forgot', 6, 3600],
      ['/store-auth/reset-password', 'reset', 10, 900],
    ];
    const hit = req.method === 'POST' ? limits.find(([p]) => req.path === p) : undefined;
    if (hit && (await overLimit(hit[1], getClientIp(req), hit[2], hit[3]))) {
      res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول لاحقاً.' });
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.json({
      ok: true,
      service: 'ghazalo-api',
      // Unique per deployment. Phones compare it with the id they recorded at boot to notice
      // that a newer build is live and reload themselves off a stale cached bundle.
      build: process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || '',
    });
  });

  app.get('/api/platform-config', (_req: Request, res: Response) => {
    res.json({ forceZeroFeesGlobally: Boolean(serverRegistry.forceZeroFeesGlobally) });
  });

  function isAdminPinConfigured(): boolean {
    return Boolean(
      (serverRegistry.adminPinHash && serverRegistry.adminPinSalt) ||
        serverRegistry.adminPin ||
        DEFAULT_ADMIN_PIN
    );
  }

  function verifyAdminPinMatch(submitted: string): boolean {
    if (!submitted) return false;
    if (serverRegistry.adminPinHash && serverRegistry.adminPinSalt) {
      return verifyPasswordScrypt(submitted, serverRegistry.adminPinSalt, serverRegistry.adminPinHash);
    }
    if (serverRegistry.adminPin) {
      return safeEqualString(submitted, serverRegistry.adminPin);
    }
    if (DEFAULT_ADMIN_PIN) {
      return safeEqualString(submitted, DEFAULT_ADMIN_PIN);
    }
    return false;
  }

  app.get('/api/admin/pin-status', (_req: Request, res: Response) => {
    res.json({ ok: true, configured: isAdminPinConfigured() });
  });

  app.post('/api/admin/claim-pin', (req: Request, res: Response) => {
    if (pinRateLimited(getClientIp(req))) {
      res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول بعد 15 دقيقة.' });
      return;
    }
    if (isAdminPinConfigured()) {
      res.status(403).json({ ok: false, error: 'تم تعيين الرقم السري للإدارة مسبقاً.' });
      return;
    }
    const body = req.body as { pin?: string };
    const clean = String(body.pin || '').trim().slice(0, 32);
    if (clean.length < 4) {
      res.status(400).json({ ok: false, error: 'الرقم السري يجب ألا يقل عن 4 أحرف.' });
      return;
    }
    const { salt, hash } = hashPasswordScrypt(clean);
    serverRegistry.adminPin = undefined;
    serverRegistry.adminPinSalt = salt;
    serverRegistry.adminPinHash = hash;
    persistRegistryState(serverRegistry);
    const adminToken = signToken({ role: 'admin' }, 24 * 60 * 60 * 1000);
    res.json({ ok: true, adminToken });
  });

  app.post('/api/admin/verify-pin', (req: Request, res: Response) => {
    const body = req.body as { pin?: string };
    const submitted = String(body.pin || '').trim();
    if (pinRateLimited(getClientIp(req))) {
      res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول بعد 15 دقيقة.' });
      return;
    }
    if (!isAdminPinConfigured() || !submitted || !verifyAdminPinMatch(submitted)) {
      void auditLog('admin_pin_failed', req);
      res.status(401).json({ ok: false, error: 'الرقم السري غير صحيح.' });
      return;
    }
    void auditLog('admin_login', req);
    const adminToken = signToken({ role: 'admin' }, 24 * 60 * 60 * 1000);
    res.json({ ok: true, adminToken });
  });

  app.post('/api/admin/update-pin', (req: Request, res: Response) => {
    if (!requireAdminAuth(req, res)) return;
    const body = req.body as { newPin?: string };
    const clean = String(body.newPin || '').trim().slice(0, 32);
    if (clean.length < 4) {
      res.status(400).json({ ok: false, error: 'الرقم السري يجب ألا يقل عن 4 أحرف.' });
      return;
    }
    const { salt, hash } = hashPasswordScrypt(clean);
    serverRegistry.adminPin = undefined;
    serverRegistry.adminPinSalt = salt;
    serverRegistry.adminPinHash = hash;
    persistRegistryState(serverRegistry);
    res.json({ ok: true });
  });

  app.post('/api/admin/global-settings', (req: Request, res: Response) => {
    if (!requireAdminAuth(req, res)) return;
    const body = req.body as { forceZeroFeesGlobally?: boolean };
    serverRegistry.forceZeroFeesGlobally = Boolean(body.forceZeroFeesGlobally);
    persistRegistryState(serverRegistry);
    res.json({ ok: true, forceZeroFeesGlobally: serverRegistry.forceZeroFeesGlobally });
  });

  app.get('/api/admin/store-codes', (req: Request, res: Response) => {
    if (!requireAdminAuth(req, res)) return;
    const items = Object.values(serverRegistry.stores).map((s) => ({
      shopId: s.shopId,
      storeSlug: s.storeSlug,
      nameAr: s.nameAr,
      email: s.email,
      phone: s.phone,
      hasPassword: Boolean(s.passwordHash),
      resetCode: s.resetCode && (!s.resetCodeExpiresAt || Date.now() < s.resetCodeExpiresAt) ? s.resetCode : undefined,
      resetCodeExpiresAt: s.resetCodeExpiresAt,
      createdAt: s.createdAt || s.updatedAt,
      updatedAt: s.updatedAt,
    }));
    res.json({ ok: true, stores: items });
  });

  app.get('/api/admin/stores', (req: Request, res: Response) => {
    if (!requireAdminAuth(req, res)) return;
    const merged = new Map<string, Record<string, unknown>>();
    const credsBySlug = serverRegistry.stores || {};
    const menusBySlug = serverRegistry.publicMenus || {};

    for (const cred of Object.values(credsBySlug)) {
      const key = cred.storeSlug || cred.shopId;
      const snap = menusBySlug[key] || Object.values(menusBySlug).find((m) => m.shopId === cred.shopId);
      const shopObj = snap?.shop && typeof snap.shop === 'object' ? snap.shop : {};
      merged.set(key, {
        shopId: cred.shopId,
        storeSlug: cred.storeSlug,
        nameAr: String(shopObj.nameAr || cred.nameAr || cred.storeSlug),
        email: cred.email || '',
        phone: String(shopObj.whatsapp || cred.phone || ''),
        resetCode:
          cred.resetCode && (!cred.resetCodeExpiresAt || Date.now() < cred.resetCodeExpiresAt)
            ? cred.resetCode
            : undefined,
        resetCodeExpiresAt: cred.resetCodeExpiresAt,
        lastNotify: cred.lastNotify,
        createdAt: Number(cred.createdAt || snap?.createdAt || shopObj.createdAt || cred.updatedAt || Date.now()),
        updatedAt: Number(snap?.updatedAt || cred.updatedAt || Date.now()),
        shop: {
          ...shopObj,
          id: cred.shopId,
          storeSlug: cred.storeSlug,
          nameAr: String(shopObj.nameAr || cred.nameAr || cred.storeSlug),
          whatsapp: String(shopObj.whatsapp || cred.phone || ''),
          country: String(shopObj.country || 'مصر'),
          subscriptionStatus: String(shopObj.subscriptionStatus || 'trial'),
        },
        productsCount: Array.isArray(snap?.products) ? snap.products.length : 0,
      });
    }

    for (const snap of Object.values(menusBySlug)) {
      const key = snap.storeSlug || snap.shopId;
      if (merged.has(key)) continue;
      const shopObj = snap.shop && typeof snap.shop === 'object' ? snap.shop : {};
      const byShopId = Array.from(merged.values()).find((item) => item.shopId === snap.shopId);
      if (byShopId) continue;
      merged.set(key, {
        shopId: snap.shopId,
        storeSlug: snap.storeSlug,
        nameAr: String(shopObj.nameAr || snap.storeSlug),
        email: '',
        phone: String(shopObj.whatsapp || ''),
        createdAt: Number(snap.createdAt || shopObj.createdAt || snap.updatedAt || Date.now()),
        updatedAt: Number(snap.updatedAt || Date.now()),
        shop: {
          ...shopObj,
          id: snap.shopId,
          storeSlug: snap.storeSlug,
          country: String(shopObj.country || 'مصر'),
          subscriptionStatus: String(shopObj.subscriptionStatus || 'trial'),
        },
        productsCount: Array.isArray(snap.products) ? snap.products.length : 0,
      });
    }

    const stores = Array.from(merged.values()).sort(
      (a, b) => Number(b.createdAt || b.updatedAt || 0) - Number(a.createdAt || a.updatedAt || 0)
    );
    res.json({ ok: true, stores });
  });

  app.post('/api/admin/update-store', (req: Request, res: Response) => {
    if (!requireAdminAuth(req, res)) return;
    const body = req.body as {
      shopId?: string;
      storeSlug?: string;
      updates?: Record<string, unknown>;
    };
    const slug = normalizeSlugServer(body.storeSlug || body.shopId || '');
    const shopId = String(body.shopId || slug || '').trim();
    if (!slug && !shopId) {
      res.status(400).json({ ok: false, error: 'معرف المتجر مطلوب.' });
      return;
    }
    const updates = body.updates && typeof body.updates === 'object' ? body.updates : {};
    const menus = serverRegistry.publicMenus || {};
    const existingSnap =
      menus[slug] ||
      Object.values(menus).find((m) => m.shopId === shopId || m.storeSlug === slug);
    const cred =
      serverRegistry.stores[slug] ||
      Object.values(serverRegistry.stores).find((s) => s.shopId === shopId || s.storeSlug === slug);

    const targetSlug = existingSnap?.storeSlug || cred?.storeSlug || slug || shopId;
    const targetShopId = existingSnap?.shopId || cred?.shopId || shopId || targetSlug;
    const prevShop = existingSnap?.shop || {
      id: targetShopId,
      storeSlug: targetSlug,
      nameAr: cred?.nameAr || targetSlug,
      country: 'مصر',
      acceptOrders: true,
      isOpen: true,
      subscriptionStatus: 'trial',
    };
    const nextShop = {
      ...prevShop,
      ...updates,
      id: targetShopId,
      storeSlug: targetSlug,
      updatedAt: Date.now(),
    };
    serverRegistry.publicMenus = {
      ...menus,
      [targetSlug]: {
        shopId: targetShopId,
        storeSlug: targetSlug,
        shop: nextShop,
        products: existingSnap?.products || [],
        createdAt: existingSnap?.createdAt || cred?.createdAt || Date.now(),
        updatedAt: Date.now(),
      },
    };
    if (cred) {
      cred.updatedAt = Date.now();
      if (typeof updates.whatsapp === 'string') cred.phone = updates.whatsapp.slice(0, 40);
      if (typeof updates.nameAr === 'string') cred.nameAr = updates.nameAr.slice(0, 120);
      serverRegistry.stores[cred.storeSlug] = cred;
    }
    persistRegistryState(serverRegistry);
    res.json({ ok: true, shop: nextShop });
  });

  app.post('/api/admin/generate-code', (req: Request, res: Response) => {
    if (!requireAdminAuth(req, res)) return;
    const body = req.body as {
      shopId?: string;
      storeSlug?: string;
      nameAr?: string;
      email?: string;
      phone?: string;
    };
    const slug = normalizeSlugServer(body.storeSlug || body.shopId || '');
    const key = slug || String(body.shopId || '').trim();
    if (!key) {
      res.status(400).json({ ok: false, error: 'معرف المتجر مطلوب.' });
      return;
    }
    const existing = serverRegistry.stores[key];
    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = Date.now() + 30 * 60 * 1000;
    serverRegistry.stores[key] = {
      shopId: body.shopId || existing?.shopId || key,
      storeSlug: slug || existing?.storeSlug || key,
      nameAr: String(body.nameAr || existing?.nameAr || key).slice(0, 120),
      email: String(body.email || existing?.email || '').slice(0, 200),
      phone: String(body.phone || existing?.phone || '').slice(0, 40),
      passwordSalt: existing?.passwordSalt || '',
      passwordHash: existing?.passwordHash || '',
      resetCode: code,
      resetCodeExpiresAt: expiresAt,
      updatedAt: Date.now(),
    };
    persistRegistryState(serverRegistry);
    res.json({ ok: true, code, expiresAt });
  });

  app.post('/api/admin/store-password', (req: Request, res: Response) => {
    if (!requireAdminAuth(req, res)) return;
    const body = req.body as {
      shopId?: string;
      storeSlug?: string;
      nameAr?: string;
      email?: string;
      phone?: string;
      newPassword?: string;
    };
    const slug = normalizeSlugServer(body.storeSlug || body.shopId || '');
    const key = slug || String(body.shopId || '').trim();
    const cleanPass = String(body.newPassword || '').trim();
    if (!key || cleanPass.length < 4) {
      res.status(400).json({ ok: false, error: 'كلمة السر الجديدة يجب أن تكون 4 أحرف على الأقل.' });
      return;
    }
    // Keep whatever the record already carried (owner email, token version, created date). Replacing
    // the object used to drop them, which silently un-revoked old tokens and broke the owner link.
    const existing =
      serverRegistry.stores[key] ||
      ownerRecordFor(serverRegistry, key) ||
      ownerRecordFor(serverRegistry, String(body.shopId || '').trim()) ||
      undefined;
    const { salt, hash } = hashPasswordScrypt(cleanPass);
    const changedAt = Date.now();
    serverRegistry.stores[key] = {
      ...(existing || ({} as ServerStoreCredential)),
      shopId: body.shopId || existing?.shopId || key,
      storeSlug: slug || existing?.storeSlug || key,
      nameAr: String(body.nameAr || existing?.nameAr || key).slice(0, 120),
      email: String(body.email || existing?.email || '').slice(0, 200),
      phone: String(body.phone || existing?.phone || '').slice(0, 40),
      passwordSalt: salt,
      passwordHash: hash,
      resetCode: undefined,
      resetCodeExpiresAt: undefined,
      createdAt: existing?.createdAt || changedAt,
      ownerTokenVersion: Number(existing?.ownerTokenVersion || 0) + 1,
      ownerTokenNotBefore: changedAt,
      updatedAt: changedAt,
    };
    persistRegistryState(serverRegistry);
    res.json({ ok: true });
  });

  app.post('/api/store-auth/register', async (req: Request, res: Response) => {
    await ensureSigningSecret();
    const body = req.body as {
      shopId?: string;
      storeSlug?: string;
      nameAr?: string;
      email?: string;
      phone?: string;
      password?: string;
    };
    const slug = normalizeSlugServer(body.storeSlug || body.shopId || body.nameAr || '');
    const pass = String(body.password || '');
    if (!slug) {
      res.status(400).json({ ok: false, error: 'يرجى إدخال عنوان المتجر.' });
      return;
    }
    if (serverRegistry.stores[slug]) {
      res.status(409).json({ ok: false, error: 'اسم المتجر مستخدم بالفعل. اختر اسماً آخر أو تواصل مع الدعم.' });
      return;
    }
    const hasNewPass = pass.trim().length >= 4;
    const { salt, hash } = hasNewPass
      ? hashPasswordScrypt(pass)
      : { salt: '', hash: '' };
    const now = Date.now();
    const cred: ServerStoreCredential = {
      shopId: body.shopId || slug,
      storeSlug: slug,
      nameAr: String(body.nameAr || slug).slice(0, 120),
      email: String(body.email || '').slice(0, 200),
      phone: String(body.phone || '').slice(0, 40),
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: now,
      updatedAt: now,
    };
    serverRegistry.stores[slug] = cred;
    persistRegistryState(serverRegistry);
    const token = signToken(
      { role: 'merchant', storeSlug: slug, shopId: cred.shopId, tv: 0, iat: Date.now() },
      365 * 24 * 60 * 60 * 1000
    );
    // Branded welcome email to the new owner. Must finish before the response:
    // the serverless runtime freezes post-response work. Hard-bounded at 6s.
    try {
      const welcomeResult = await Promise.race([
        sendOwnerWelcomeEmail({ nameAr: cred.nameAr, slug, email: cred.email }),
        new Promise<string>((r) => setTimeout(() => r('race-timeout'), 6000)),
      ]);
      console.log(`[welcome] result=${welcomeResult} slug=${slug}`);
    } catch {
      // never fail a signup over a welcome email
    }
    res.json({ ok: true, token, storeSlug: slug, shopId: cred.shopId });
  });

  app.post('/api/store-auth/login', async (req: Request, res: Response) => {
    await ensureSigningSecret();
    const body = req.body as { storeSlug?: string; identifier?: string; password?: string };
    const rawId = String(body.identifier || body.storeSlug || '').trim().toLowerCase();
    const slug = normalizeSlugServer(rawId);
    const digits = rawId.replace(/[^0-9]/g, '');
    const normDigits =
      digits.startsWith('20') && digits.length >= 12
        ? `0${digits.slice(2)}`
        : digits.startsWith('1') && digits.length === 10
          ? `0${digits}`
          : digits;
    const pass = String(body.password || '');
    // Per-account brute-force guard, shared across instances (in addition to the per-IP limit).
    if (rawId && (await overLimit('loginacct', rawId.slice(0, 80), 12, 900))) {
      res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول لاحقاً.' });
      return;
    }
    // Match against a freshly read registry: a warm instance can hold a copy from before the last
    // password change, and matching its stale copy is how a correct password ends up refused.
    const reg = await registrySnapshot();
    const match = Object.values(reg.stores || {}).find((s) => {
      if (slug && s.storeSlug === slug) return true;
      if (rawId && s.shopId.toLowerCase() === rawId) return true;
      if (rawId && s.email && s.email.toLowerCase() === rawId) return true;
      if (normDigits && s.phone) {
        const sDigits = s.phone.replace(/[^0-9]/g, '');
        const sNorm =
          sDigits.startsWith('20') && sDigits.length >= 12
            ? `0${sDigits.slice(2)}`
            : sDigits.startsWith('1') && sDigits.length === 10
              ? `0${sDigits}`
              : sDigits;
        if (sNorm === normDigits) return true;
      }
      return false;
    });
    if (!match || !verifyPasswordScrypt(pass, match.passwordSalt, match.passwordHash)) {
      res.status(401).json({ ok: false, error: 'بيانات الدخول أو كلمة السر غير صحيحة.' });
      return;
    }
    // Stamp the shop's current owner-token version on the token. Without it every password
    // login carried tv 0 and was rejected by ownerTokenStillValid as soon as the shop's version
    // moved (a password reset or an owner change), which left the inventory and order inbox
    // returning 401 for a correctly signed-in owner.
    const token = signToken(
      {
        role: 'merchant',
        storeSlug: match.storeSlug,
        shopId: match.shopId,
        tv: Number(match.ownerTokenVersion || 0),
        iat: Date.now(),
      },
      365 * 24 * 60 * 60 * 1000
    );
    res.json({
      ok: true,
      token,
      storeSlug: match.storeSlug,
      shopId: match.shopId,
      nameAr: match.nameAr,
      email: match.email,
      phone: match.phone,
    });
  });

  // Phone-number login fallback: returns the account email only for an exact phone match.
  app.post('/api/store-auth/resolve-phone', async (req: Request, res: Response) => {
    const norm = (value: string) => {
      const d = String(value || '').replace(/[^0-9]/g, '');
      if (d.startsWith('20') && d.length >= 12) return `0${d.slice(2)}`;
      if (d.startsWith('1') && d.length === 10) return `0${d}`;
      return d;
    };
    const wanted = norm(String((req.body as { phone?: string })?.phone || ''));
    if (!wanted || wanted.length < 10) {
      res.status(400).json({ ok: false });
      return;
    }
    if (await overLimit('phonelookup', getClientIp(req), 20, 900)) {
      res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول لاحقاً.' });
      return;
    }
    const creds = Object.values(serverRegistry.stores);
    let cred = creds.find((s) => s.phone && norm(String(s.phone)) === wanted);
    if (!cred) {
      const menus = serverRegistry.publicMenus || {};
      const snap = Object.values(menus).find((m) => {
        const wa = (m.shop as Record<string, unknown> | undefined)?.whatsapp;
        return typeof wa === 'string' && norm(wa) === wanted;
      });
      if (snap) cred = serverRegistry.stores[snap.storeSlug] || serverRegistry.stores[snap.shopId];
    }
    const email = String(cred?.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      res.status(404).json({ ok: false });
      return;
    }
    res.json({ ok: true, email });
  });

  app.post('/api/store-auth/forgot-request', (req: Request, res: Response) => {
    const body = req.body as { identifier?: string };
    const q = String(body.identifier || '').trim().toLowerCase();
    if (!q) {
      res.status(400).json({ ok: false, error: 'أدخل اسم المتجر أو رقم الموبايل أو الإيميل.' });
      return;
    }
    const slug = normalizeSlugServer(q);
    const digits = q.replace(/[^0-9]/g, '');
    const match = Object.values(serverRegistry.stores).find(
      (s) =>
        (slug && s.storeSlug === slug) ||
        s.nameAr.toLowerCase() === q ||
        (s.email && s.email.toLowerCase() === q) ||
        (digits && s.phone && s.phone.replace(/[^0-9]/g, '') === digits)
    );
    res.json({
      ok: true,
      found: Boolean(match),
      storeSlug: match?.storeSlug,
    });
  });

  app.post('/api/store-auth/reset-password', (req: Request, res: Response) => {
    const body = req.body as { identifier?: string; code?: string; newPassword?: string };
    const q = String(body.identifier || '').trim().toLowerCase();
    const code = String(body.code || '').trim();
    const newPassword = String(body.newPassword || '').trim();
    if (!q || code.length !== 6 || newPassword.length < 4) {
      res.status(400).json({ ok: false, error: 'تأكد من إدخال كود الاستعادة المكون من 6 أرقام وكلمة السر الجديدة.' });
      return;
    }
    const slug = normalizeSlugServer(q);
    const digits = q.replace(/[^0-9]/g, '');
    const match = Object.values(serverRegistry.stores).find(
      (s) =>
        (slug && s.storeSlug === slug) ||
        s.nameAr.toLowerCase() === q ||
        (s.email && s.email.toLowerCase() === q) ||
        (digits && s.phone && s.phone.replace(/[^0-9]/g, '') === digits)
    );
    if (!match || !match.resetCode || match.resetCode !== code) {
      res.status(400).json({ ok: false, error: 'كود الاستعادة غير صحيح أو لم يتم إنشاؤه من الإدارة بعد.' });
      return;
    }
    if (match.resetCodeExpiresAt && Date.now() > match.resetCodeExpiresAt) {
      res.status(400).json({ ok: false, error: 'انتهت صلاحية كود الاستعادة، اطلب كوداً جديداً من الإدارة.' });
      return;
    }
    const { salt, hash } = hashPasswordScrypt(newPassword);
    match.passwordSalt = salt;
    match.passwordHash = hash;
    // A password reset is an account-recovery event: every durable owner token stops working.
    match.ownerTokenVersion = Number(match.ownerTokenVersion || 0) + 1;
    match.ownerTokenNotBefore = Date.now();
    match.resetCode = undefined;
    match.resetCodeExpiresAt = undefined;
    match.updatedAt = Date.now();
    serverRegistry.stores[match.storeSlug] = match;
    persistRegistryState(serverRegistry);
    res.json({ ok: true, storeSlug: match.storeSlug });
  });


  // ---- Order inbox (orders placed from a shared menu link reach the restaurant within seconds) ----
  const memOrders = new Map<string, { list: Record<string, unknown>[]; seq: number; status: Record<string, string> }>();
  // When a shop's data was last zeroed by its owner; a device still holding its own copy of the
  // orders drops the ones older than this.
  const memReset = new Map<string, number>();
  const ORDER_STATUSES = ['awaiting_payment', 'awaiting_whatsapp', 'new', 'preparing', 'ready', 'held', 'completed', 'cancelled'];
  const okShopId = (v: unknown) => typeof v === 'string' && /^[a-zA-Z0-9_\-]{1,128}$/.test(v);
  const cap = (v: unknown, n: number) => String(v ?? '').slice(0, n);
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
  // Optional structured cart lines on orders (productId/name/qty) used for stock deduction.
  const capItems = (v: unknown): Array<{ productId: string; name: string; qty: number }> =>
    (Array.isArray(v) ? v : [])
      .slice(0, 50)
      .map((x) => {
        const it = (x || {}) as Record<string, unknown>;
        return {
          productId: cap(it.productId, 64),
          name: cap(it.name, 160),
          qty: Math.max(0, Math.min(999, Number(it.qty) || 0)),
        };
      })
      .filter((it) => (it.name || it.productId) && it.qty > 0);

  async function merchantShopId(req: Request): Promise<string | null> {
    await ensureSigningSecret();
    const h = String(req.headers.authorization || '');
    const t = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
    const p = verifySignedToken(t);
    if (!p || p.role !== 'merchant' || typeof p.shopId !== 'string') return null;
    if (!(await ownerTokenStillValid(p, p.shopId))) return null;
    return p.shopId;
  }


  // ---- One-tap cashier link (per shop, unguessable key, revocable) ----
  const FB_API_KEY = process.env.FIREBASE_API_KEY || 'AIzaSyCZu5sYtNJRQZ4u9o5ypTnx8ZwyzRTGBBQ';

  // Verify a Firebase ID token (Authorization: Bearer) via Identity Toolkit.
  // Lets a Firebase-signed-in shop owner sync their public menu snapshot even
  // though they hold no merchant JWT. Cached briefly per token.
  type FbIdentity = { uid: string; email: string; verified: boolean };
  const fbIdCache = new Map<string, { id: FbIdentity; exp: number }>();
  async function firebaseIdentityFromReq(req: Request): Promise<FbIdentity | null> {
    const h = String(req.headers.authorization || '');
    const t = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
    if (!t || t.length < 200) return null;
    const cached = fbIdCache.get(t);
    if (cached && cached.exp > Date.now()) return cached.id;
    try {
      const r = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FB_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: t }),
        }
      );
      const d = (await r.json()) as {
        users?: { localId?: string; email?: string; emailVerified?: boolean }[];
      };
      const u = d?.users?.[0];
      if (!u?.localId) return null;
      const id: FbIdentity = {
        uid: String(u.localId),
        email: String(u.email || '').toLowerCase(),
        verified: u.emailVerified === true,
      };
      if (fbIdCache.size > 500) fbIdCache.clear();
      fbIdCache.set(t, { id, exp: Date.now() + 10 * 60 * 1000 });
      return id;
    } catch {
      return null;
    }
  }
  const FB_PROJECT = process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0665982165';
  const FB_DB = process.env.FIREBASE_DB_ID || 'ai-studio-a9d04045-f6df-43b1-a264-dfa9d7ec4f20';
  const keyHash = (k: string) => crypto.createHash('sha256').update(k).digest('hex').slice(0, 16);
  const sameStr = (a: string, b: string) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };
  function cashierKeyOk(shopId: string, key: string): boolean {
    const link = (serverRegistry.cashierLinks || {})[shopId];
    return Boolean(link && key && sameStr(link.key, key));
  }
  async function firebaseUidForToken(idToken: string): Promise<string> {
    try {
      const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FB_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const j = (await r.json()) as { users?: { localId?: string }[] };
      return String(j.users?.[0]?.localId || '');
    } catch {
      return '';
    }
  }
  /** Every name a shop answers to: the one the caller used, its slug, the registry shopId, and the
   *  shopId inside its public snapshot. The dashboard routes by slug while credentials carry the
   *  shopId, and Firestore documents are keyed by the doc id, so an ownership check that only tried
   *  the name it was handed refused the real owner ("السيرفر رفض جلسة المتجر"). */
  function shopNameCandidates(name: string): string[] {
    const raw = String(name || '').trim();
    if (!raw) return [];
    const normRaw = normalizeSlugServer(raw);
    const out = new Set<string>([raw, normRaw]);
    const same = (x: string) => {
      const v = String(x || '').trim();
      if (!v) return false;
      return v === raw || v.toLowerCase() === raw.toLowerCase() || normalizeSlugServer(v) === normRaw;
    };
    for (const rec of Object.values(serverRegistry.stores || {})) {
      if (!rec) continue;
      if (same(rec.shopId) || same(rec.storeSlug)) {
        if (rec.shopId) out.add(String(rec.shopId));
        if (rec.storeSlug) out.add(String(rec.storeSlug));
      }
    }
    for (const [slug, snap] of Object.entries(serverRegistry.publicMenus || {})) {
      const sid = String((snap as { shopId?: string } | undefined)?.shopId || '');
      if (same(slug) || same(sid)) {
        out.add(slug);
        if (sid) out.add(sid);
      }
    }
    return Array.from(out).filter(Boolean);
  }

  async function firebaseOwnerOk(shopId: string, idToken: string): Promise<boolean> {
    try {
      const r1 = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FB_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const j1 = (await r1.json()) as { users?: { localId?: string; email?: string; emailVerified?: boolean }[] };
      const fbUser = j1.users?.[0];
      const uid = fbUser?.localId;
      if (!uid) return false;
      // Platform-created shops have no Firestore shop document, so the Firestore ownerId check can
      // never pass for them. When the registry names the owner's account email, a verified sign-in
      // with exactly that account is the owner.
      const fbEmail = String(fbUser?.email || '').trim().toLowerCase();
      const names = shopNameCandidates(shopId);
      if (fbEmail && fbUser?.emailVerified !== false) {
        for (const rec of Object.values(serverRegistry.stores || {})) {
          if (!rec) continue;
          if (!names.some((n) => rec.shopId === n || rec.storeSlug === n)) continue;
          // The signup email a platform-created shop was registered with counts as its owner too:
          // a shop created through the Google signup path records that Gmail as its email and has no
          // Firestore document, so checking only the separately-attached ownerEmail refused its own
          // owner on every panel.
          const allowed = String(`${rec.ownerEmail || ''},${rec.email || ''}`)
            .toLowerCase()
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean);
          if (allowed.includes(fbEmail)) return true;
        }
      }
      for (const docId of names) {
        const r2 = await fetch(
          `https://firestore.googleapis.com/v1/projects/${FB_PROJECT}/databases/${FB_DB}/documents/shops/${encodeURIComponent(docId)}`
        );
        const j2 = (await r2.json()) as { fields?: { ownerId?: { stringValue?: string } } };
        if (j2.fields?.ownerId?.stringValue === uid) return true;
      }
      return false;
    } catch {
      return false;
    }
  }
  // --- Owner-token hardening -------------------------------------------------
  // Tokens minted through /api/store-auth/owner-token carry the Firebase owner uid and a version.
  // They are only honored while that uid is still the shop's owner in Firestore (cached briefly)
  // and the registry version still matches, so ownership transfer, removal or a revoke kills them
  // without a session table. Password-login merchant tokens (no `via`) are unchanged.
  const shopOwnerUidCache = new Map<string, { uid: string; exp: number }>();
  async function currentShopOwnerUid(shopId: string): Promise<string | null> {
    const hit = shopOwnerUidCache.get(shopId);
    if (hit && hit.exp > Date.now()) return hit.uid;
    try {
      // Any of the shop's names may be the Firestore document id.
      let uid = '';
      for (const docId of shopNameCandidates(shopId)) {
        const r = await fetch(
          `https://firestore.googleapis.com/v1/projects/${FB_PROJECT}/databases/${FB_DB}/documents/shops/${encodeURIComponent(docId)}`
        );
        const j = (await r.json()) as { fields?: { ownerId?: { stringValue?: string } } };
        uid = String(j?.fields?.ownerId?.stringValue || '');
        if (uid) break;
      }
      shopOwnerUidCache.set(shopId, { uid, exp: Date.now() + 60_000 });
      if (shopOwnerUidCache.size > 500) shopOwnerUidCache.clear();
      return uid;
    } catch {
      return hit ? hit.uid : null;
    }
  }
  // ---- Fresh registry reads -------------------------------------------------------------
  // serverRegistry is loaded once per instance and kept for its lifetime, so a shop record written
  // by another instance (password change, owner change, revoke) is invisible here. Auth decisions
  // therefore read the shared copy, cached for a couple of seconds so polling stays cheap.
  let registrySnapAt = 0;
  let registrySnap: ServerRegistryState | null = null;
  async function registrySnapshot(): Promise<ServerRegistryState> {
    if (!REMOTE_STORE) return serverRegistry;
    if (registrySnap && Date.now() - registrySnapAt < 3000) return registrySnap;
    try {
      const raw = (await redisCmd(['GET', REGISTRY_KEY])) as string | null;
      if (raw && typeof raw === 'string') {
        registrySnap = normalizeRegistry(JSON.parse(raw) as Partial<ServerRegistryState>);
        registrySnapAt = Date.now();
        return registrySnap;
      }
    } catch {
      // fall through to the local copy
    }
    return registrySnap || serverRegistry;
  }

  /** The record that owns a shop, however the caller names it. Same order the login route uses, so
   *  a token is always checked against the record it was minted from. */
  function ownerRecordFor(state: ServerRegistryState, name: string): ServerStoreCredential | null {
    const want = String(name || '').trim();
    if (!want) return null;
    const stores = Object.values(state.stores || {}).filter(Boolean) as ServerStoreCredential[];
    return (
      stores.find((x) => x.storeSlug === want) ||
      stores.find((x) => x.shopId === want) ||
      null
    );
  }

  function ownerTokenVersionFor(shopId: string): number {
    // The requested id may be the registry shopId or the store slug (the dashboard and the
    // public snapshot both use either one), so match both before falling back to 0.
    const stores = Object.values(serverRegistry.stores || {}).filter(Boolean);
    const rec =
      stores.find((x) => x && x.shopId === shopId) ||
      stores.find((x) => x && x.storeSlug === shopId);
    return Number(rec?.ownerTokenVersion || 0);
  }
  async function ownerTokenStillValid(
    payload: Record<string, unknown>,
    shopId: string
  ): Promise<boolean> {
    // Revocation rule: an owner token dies when the credential changed after it was minted. The
    // mint time is the authority when the record carries one, because a version counter can be
    // stale on a warm instance, or reset when the record is rewritten, and then a token minted by
    // a fresh login is refused forever. Records without the stamp keep the old counter check.
    const state = await registrySnapshot();
    const rec = ownerRecordFor(state, String(payload.storeSlug || shopId)) || ownerRecordFor(state, shopId);
    const notBefore = Number(rec?.ownerTokenNotBefore || 0);
    if (notBefore > 0) {
      const mintedAt = Number(payload.iat || 0);
      if (!(mintedAt >= notBefore)) return false;
    } else if (Number(payload.tv || 0) !== Number(rec?.ownerTokenVersion || 0)) {
      return false;
    }
    if (payload.via !== 'owner') return true;
    const uid = typeof payload.uid === 'string' ? payload.uid : '';
    if (!uid) return false;
    // Registry-managed shops have no Firestore shop document to compare against; the registry's
    // named owner email is the source of truth there, so the Firestore uid check is skipped.
    const regRec = Object.values(serverRegistry.stores || {}).find((x) => x && x.shopId === shopId);
    if (regRec && (String(regRec.ownerEmail || '').trim() || String(regRec.email || '').trim())) return true;
    const owner = await currentShopOwnerUid(shopId);
    if (owner === null) return true; // Firestore unreachable: signature + version still hold
    return owner === uid;
  }

  // Shop id allowed to read/update the order inbox: the owner (merchant token) or a valid cashier-link session.
  async function inboxShopId(req: Request): Promise<string | null> {
    await ensureSigningSecret();
    const h = String(req.headers.authorization || '');
    const t = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
    const p = verifySignedToken(t);
    if (!p || typeof p.shopId !== 'string') return null;
    if (p.role === 'merchant') {
      return (await ownerTokenStillValid(p, p.shopId)) ? p.shopId : null;
    }
    if (p.role === 'cashier') {
      const link = (serverRegistry.cashierLinks || {})[p.shopId];
      return link && p.cn === keyHash(link.key) ? p.shopId : null;
    }
    return null;
  }

  /** The shop a request's credential names, plus the slug and owner uid the token itself carries.
   *  Empty strings when the credential is not a valid merchant / cashier token. */
  async function sessionShopInfo(
    req: Request
  ): Promise<{ shopId: string; storeSlug: string; uid: string }> {
    const shopId = await inboxShopId(req);
    if (!shopId) return { shopId: '', storeSlug: '', uid: '' };
    const h = String(req.headers.authorization || '');
    const p = verifySignedToken(h.startsWith('Bearer ') ? h.slice(7).trim() : '') || {};
    return {
      shopId,
      storeSlug: typeof p.storeSlug === 'string' ? p.storeSlug : '',
      uid: typeof p.uid === 'string' ? p.uid : '',
    };
  }

  /** The shop record behind any of a shop's names: registry shopId, store slug, or public menu slug. */
  function shopRecordByName(name: string): { shopId: string; storeSlug: string } | null {
    const want = String(name || '').trim().toLowerCase();
    if (!want) return null;
    for (const rec of Object.values(serverRegistry.stores || {})) {
      if (!rec) continue;
      const id = String(rec.shopId || '').toLowerCase();
      const slug = String(rec.storeSlug || '').toLowerCase();
      if (id === want || slug === want) {
        return { shopId: String(rec.shopId || ''), storeSlug: String(rec.storeSlug || '') };
      }
    }
    for (const [slug, snap] of Object.entries(serverRegistry.publicMenus || {})) {
      const shop = ((snap || {}) as { shop?: Record<string, unknown> }).shop || {};
      const id = String(shop.id || '');
      const storeSlug = String(shop.storeSlug || slug || '');
      if (id.toLowerCase() === want || storeSlug.toLowerCase() === want) {
        return { shopId: id, storeSlug };
      }
    }
    return null;
  }

  /** The canonical shop id behind whichever of a shop's names a request used, so counters and
   *  orders always land on one record however the caller names the shop. */
  function canonicalShopKey(name: string): string {
    const rec = shopRecordByName(name);
    return rec && rec.shopId ? rec.shopId : String(name || '');
  }

  const shopExistsCache = new Map<string, { ok: boolean; exp: number }>();
  /** Is there a Firestore shop document for this id? Cached: menu beacons must stay cheap. */
  async function firestoreShopExists(shopId: string): Promise<boolean> {
    const key = String(shopId || '').toLowerCase();
    if (!key) return false;
    const hit = shopExistsCache.get(key);
    if (hit && hit.exp > Date.now()) return hit.ok;
    let ok = false;
    try {
      const r = await fetch(
        `https://firestore.googleapis.com/v1/projects/${FB_PROJECT}/databases/${FB_DB}/documents/shops/${encodeURIComponent(shopId)}`
      );
      const j = (await r.json()) as { fields?: unknown };
      ok = Boolean(j && j.fields);
    } catch {
      ok = false;
    }
    shopExistsCache.set(key, { ok, exp: Date.now() + 10 * 60_000 });
    if (shopExistsCache.size > 500) shopExistsCache.clear();
    return ok;
  }

  // Inbox access: merchant token / cashier-link token, or a Firebase ID token of the shop's real owner (Google logins).
  // One shop answers to several names (registry id, store slug, public menu slug, Firestore doc id) and the
  // dashboard may call with any of them, so every name that provably belongs to the shop the credential names
  // is accepted. Names that do not belong to that shop are not, so this widens names, never access.
  async function inboxAccessOk(req: Request, shopId: string): Promise<boolean> {
    const session = await sessionShopInfo(req);
    if (session.shopId) {
      const want = String(shopId || '').trim().toLowerCase();
      if (session.shopId.toLowerCase() === want) return true;
      // The credential carries the slug it was minted for, so the caller may name the shop that way.
      if (session.storeSlug && session.storeSlug.toLowerCase() === want) return true;
      const rec = shopRecordByName(shopId);
      if (rec) {
        if (rec.shopId && rec.shopId === session.shopId) return true;
        if (
          rec.storeSlug &&
          session.storeSlug &&
          rec.storeSlug.toLowerCase() === session.storeSlug.toLowerCase()
        ) {
          return true;
        }
      }
      // Same owner under another of the shop's names (a Firestore document id the dashboard routes by).
      if (session.uid) {
        const owner = await currentShopOwnerUid(shopId);
        if (owner && owner === session.uid) return true;
      }
    }
    const h = String(req.headers.authorization || '');
    const t = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
    if (t.length > 200 && t.split('.').length === 3) {
      return await firebaseOwnerOk(shopId, t);
    }
    return false;
  }

  // Durable owner credential: a Firebase-signed-in shop owner trades a fresh ID token for a
  // long-lived merchant token. Inventory and the order inbox keep working after the browser drops
  // the Firebase session (Android Chrome, tab closed, storage evicted) instead of dead-ending.
  app.post('/api/store-auth/owner-token', async (req: Request, res: Response) => {
    await ensureSigningSecret();
    const b = (req.body || {}) as { shopId?: string; storeSlug?: string; idToken?: string };
    const shopId = String(b.shopId || '');
    const idToken = String(b.idToken || '');
    if (!okShopId(shopId) || idToken.length < 100) {
      res.status(400).json({ ok: false, error: 'bad request' });
      return;
    }
    if (await overLimit('ownertoken', getClientIp(req), 40, 600)) {
      res.status(429).json({ ok: false, error: 'too many' });
      return;
    }
    if (!(await firebaseOwnerOk(shopId, idToken))) {
      res.status(401).json({ ok: false, error: 'هذا الحساب مش صاحب المتجر.' });
      return;
    }
    const ownerUid = await firebaseUidForToken(idToken);
    if (!ownerUid) {
      res.status(401).json({ ok: false, error: 'هذا الحساب مش صاحب المتجر.' });
      return;
    }
    const rec =
      Object.values(serverRegistry.stores || {}).find((s) => s && s.shopId === shopId) ||
      Object.values(serverRegistry.stores || {}).find((s) => s && s.storeSlug === shopId);
    const storeSlug =
      (rec && rec.storeSlug) || normalizeSlugServer(String(b.storeSlug || '')) || shopId;
    const token = signToken(
      {
        role: 'merchant',
        shopId,
        storeSlug,
        via: 'owner',
        uid: ownerUid,
        tv: Number(rec?.ownerTokenVersion || 0),
        iat: Date.now(),
      },
      30 * 24 * 60 * 60 * 1000
    );
    res.json({ ok: true, token, shopId, storeSlug, expiresInDays: 30 });
  });

  // Link a Firebase account email to a platform-created shop so that account acts as its owner.
  // Needed for registry shops (no Firestore shop document): a Google-signed-in owner then mints an
  // owner token silently instead of hitting a permanent 401 on inventory and the order inbox.
  // Allowed only for the shop's own merchant credential or the admin token.
  app.post('/api/store-auth/attach-owner', async (req: Request, res: Response) => {
    const b = (req.body || {}) as { shopId?: string; storeSlug?: string; email?: string };
    const key = normalizeSlugServer(String(b.storeSlug || b.shopId || '')) || String(b.shopId || '').trim();
    const emails = Array.from(
      new Set(
        String(b.email || '')
          .toLowerCase()
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)
      )
    );
    if (!key || emails.length === 0 || !emails.every((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) {
      res.status(400).json({ ok: false, error: 'bad request' });
      return;
    }
    const email = emails.join(',');
    const reqMerchant = await merchantShopId(req);
    if (!adminFromReq(req) && reqMerchant !== key && reqMerchant !== String(b.shopId || '').trim()) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
    const rec = serverRegistry.stores[key] || serverRegistry.stores[String(b.shopId || '').trim()];
    if (!rec) {
      res.status(404).json({ ok: false, error: 'shop not found' });
      return;
    }
    const changed = String(rec.ownerEmail || '') !== email;
    rec.ownerEmail = email;
    // A different owner means every owner token minted for the old one stops working.
    if (changed) {
      rec.ownerTokenVersion = Number(rec.ownerTokenVersion || 0) + 1;
      rec.ownerTokenNotBefore = Date.now();
    }
    rec.updatedAt = Date.now();
    persistRegistryState(serverRegistry);
    void auditLog('attach_owner', req);
    res.json({ ok: true, storeSlug: rec.storeSlug, ownerEmail: email });
  });

  // Kill every durable owner token for a shop. Called on logout, and available for a lost device.
  app.post('/api/store-auth/revoke-owner-token', async (req: Request, res: Response) => {
    const b = (req.body || {}) as { shopId?: string; idToken?: string };
    const shopId = String(b.shopId || '');
    const idToken = String(b.idToken || '');
    if (!okShopId(shopId)) {
      res.status(400).json({ ok: false, error: 'bad request' });
      return;
    }
    if (await overLimit('revokeowner', getClientIp(req), 40, 600)) {
      res.status(429).json({ ok: false, error: 'too many' });
      return;
    }
    const uid = idToken.length > 100 ? await firebaseUidForToken(idToken) : '';
    const owner = uid ? await currentShopOwnerUid(shopId) : null;
    if (!uid || !owner || owner !== uid) {
      res.status(401).json({ ok: false, error: 'هذا الحساب مش صاحب المتجر.' });
      return;
    }
    const rec = Object.values(serverRegistry.stores || {}).find((x) => x && x.shopId === shopId);
    if (rec) {
      rec.ownerTokenVersion = Number(rec.ownerTokenVersion || 0) + 1;
      rec.ownerTokenNotBefore = Date.now();
      rec.updatedAt = Date.now();
      serverRegistry.stores[rec.storeSlug] = rec;
      persistRegistryState(serverRegistry);
    }
    res.json({ ok: true, shopId, version: Number(rec?.ownerTokenVersion || 0) });
  });

  app.post('/api/cashier-link', async (req: Request, res: Response) => {
    const b = (req.body || {}) as { shopId?: string; action?: string; idToken?: string };
    const shopId = String(b.shopId || '');
    if (!okShopId(shopId)) {
      res.status(400).json({ ok: false, error: 'bad shop' });
      return;
    }
    if (await overLimit('cashierlink', getClientIp(req), 40, 600)) {
      res.status(429).json({ ok: false, error: 'too many' });
      return;
    }
    const owner =
      adminFromReq(req) ||
      (await merchantShopId(req)) === shopId ||
      (typeof b.idToken === 'string' && b.idToken.length > 20 && (await firebaseOwnerOk(shopId, b.idToken)));
    if (!owner) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
    const links = { ...(serverRegistry.cashierLinks || {}) };
    if (b.action === 'generate') {
      links[shopId] = { key: crypto.randomBytes(32).toString('base64url'), createdAt: Date.now() };
    } else if (b.action === 'revoke') {
      delete links[shopId];
    }
    if (b.action === 'generate' || b.action === 'revoke') {
      serverRegistry.cashierLinks = links;
      persistRegistryState(serverRegistry);
    }
    const cur = links[shopId];
    res.json({ ok: true, active: Boolean(cur), key: cur?.key, createdAt: cur?.createdAt });
  });

  app.post('/api/cashier-link/exchange', async (req: Request, res: Response) => {
    const b = (req.body || {}) as { shopId?: string; key?: string };
    const shopId = String(b.shopId || '');
    if (await overLimit('cashierx', getClientIp(req), 60, 600)) {
      res.status(429).json({ ok: false, error: 'too many' });
      return;
    }
    if (!okShopId(shopId) || !cashierKeyOk(shopId, String(b.key || ''))) {
      res.status(401).json({ ok: false, error: 'invalid' });
      return;
    }
    const link = (serverRegistry.cashierLinks || {})[shopId];
    const token = signToken({ role: 'cashier', shopId, cn: keyHash(link.key) }, 30 * 24 * 60 * 60 * 1000);
    res.json({ ok: true, token });
  });

  app.get('/api/cashier-manifest/:shopId/:key', (req: Request, res: Response) => {
    const { shopId, key } = req.params as { shopId: string; key: string };
    if (!okShopId(shopId) || !cashierKeyOk(shopId, key)) {
      res.status(404).end();
      return;
    }
    const start = `/c/${shopId}/${key}`;
    res.setHeader('Content-Type', 'application/manifest+json');
    res.setHeader('Cache-Control', 'no-store');
    res.send(
      JSON.stringify({
        name: 'كاشير غزالو',
        short_name: 'الكاشير',
        start_url: start,
        scope: start,
        id: start,
        display: 'standalone',
        orientation: 'any',
        background_color: '#ffffff',
        theme_color: '#15803D',
        lang: 'ar',
        dir: 'rtl',
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      })
    );
  });

  app.post('/api/orders/:shopId/pos', async (req: Request, res: Response) => {
    const shopId = String(req.params.shopId || '');
    if (!okShopId(shopId) || !(await inboxAccessOk(req, shopId))) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
    const b = (req.body || {}) as Record<string, unknown>;
    const order = {
      id: okShopId(b.id) ? String(b.id) : `pos-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      orderNumber: cap(b.orderNumber, 20) || `GH-${Math.floor(1000 + Math.random() * 9000)}`,
      shopId,
      shopOwnerId: cap(b.shopOwnerId, 128),
      source: 'cashier',
      orderType: ['delivery', 'pickup', 'table'].includes(String(b.orderType)) ? b.orderType : 'pickup',
      status: ['new', 'held', 'completed'].includes(String(b.status)) ? b.status : 'completed',
      paymentMethod: cap(b.paymentMethod, 40),
      customerName: cap(b.customerName, 120) || 'عميل',
      customerPhone: cap(b.customerPhone, 40),
      address: cap(b.address, 400),
      floor: cap(b.floor, 30),
      apartment: cap(b.apartment, 30),
      tableLabel: cap(b.tableLabel, 60),
      notes: cap(b.notes, 600),
      itemsCount: Math.max(1, Math.min(500, Math.round(num(b.itemsCount)) || 1)),
      itemSummary: (Array.isArray(b.itemSummary) ? b.itemSummary : []).slice(0, 50).map((x) => cap(x, 200)),
      items: capItems(b.items),
      subtotal: num(b.subtotal),
      discount: num(b.discount),
      deliveryFee: num(b.deliveryFee),
      packagingFee: num(b.packagingFee),
      serviceFee: num(b.serviceFee),
      vat: num(b.vat),
      roundingDiff: Number(b.roundingDiff) || 0,
      total: num(b.total),
      paidAmount: num(b.paidAmount || b.total),
      createdAt: Date.now(),
    };
    try {
      if (REMOTE_STORE) {
        await redisCmd(['LPUSH', `ghazalo:orders:${shopId}`, JSON.stringify(order)]);
        await redisCmd(['LTRIM', `ghazalo:orders:${shopId}`, '0', '499']);
        await redisCmd(['INCR', `ghazalo:ordseq:${shopId}`]);
      } else {
        const m = memOrders.get(shopId) || { list: [], seq: 0, status: {} };
        m.list = [order, ...m.list].slice(0, 500);
        m.seq += 1;
        memOrders.set(shopId, m);
      }
      if (order.status === 'completed' || order.status === 'new') {
        await deductStockForOrder(shopId, order);
      }
      res.json({ ok: true, order });
    } catch {
      res.status(503).json({ ok: false, error: 'storage unavailable' });
    }
  });

  async function ordersRead(shopId: string): Promise<{ orders: Record<string, unknown>[]; seq: number }> {
    if (REMOTE_STORE) {
      const [seq, raw, st, pay] = (await Promise.all([
        redisCmd(['GET', `ghazalo:ordseq:${shopId}`]),
        redisCmd(['LRANGE', `ghazalo:orders:${shopId}`, '0', '299']),
        redisCmd(['HGETALL', `ghazalo:ordstatus:${shopId}`]),
        redisCmd(['HGETALL', `ghazalo:ordpay:${shopId}`]),
      ])) as [string | null, string[] | null, string[] | null, string[] | null];
      const payInfo: Record<string, { ref?: string; proof?: string }> = {};
      for (let i = 0; pay && i + 1 < pay.length; i += 2) {
        try { payInfo[pay[i]] = JSON.parse(pay[i + 1]); } catch { /* skip */ }
      }
      const status: Record<string, string> = {};
      for (let i = 0; st && i + 1 < st.length; i += 2) status[st[i]] = st[i + 1];
      const orders = (raw || [])
        .map((r) => {
          try {
            return JSON.parse(r) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .filter((o): o is Record<string, unknown> => Boolean(o))
        .map((o) => (status[String(o.id)] ? { ...o, status: status[String(o.id)] } : o))
        .map((o) => {
          const pi = payInfo[String(o.id)];
          return pi ? { ...o, paymentRef: pi.ref || '', paymentProofUrl: pi.proof || '' } : o;
        });
      return { orders, seq: Number(seq || 0) };
    }
    const m = memOrders.get(shopId);
    return {
      orders: (m?.list || []).map((o) => (m?.status[String(o.id)] ? { ...o, status: m.status[String(o.id)] } : o)),
      seq: m?.seq || 0,
    };
  }

  app.post('/api/orders/:shopId', async (req: Request, res: Response) => {
    const shopId = String(req.params.shopId || '');
    if (!okShopId(shopId)) {
      res.status(400).json({ ok: false, error: 'bad shop' });
      return;
    }
    if (await overLimit('order', getClientIp(req), 30, 600)) {
      res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول لاحقاً.' });
      return;
    }
    const known =
      Object.values(serverRegistry.publicMenus || {}).some((m) => m.shopId === shopId) ||
      Object.values(serverRegistry.stores || {}).some((s) => s.shopId === shopId);
    if (!known) {
      res.status(404).json({ ok: false, error: 'shop not found' });
      return;
    }
    const b = (req.body || {}) as Record<string, unknown>;
    const id = okShopId(b.id) ? String(b.id) : `ord-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const order = {
      id,
      orderNumber: cap(b.orderNumber, 20) || `GH-${Math.floor(1000 + Math.random() * 9000)}`,
      shopId,
      shopOwnerId: cap(b.shopOwnerId, 128),
      source: 'menu',
      orderType: ['delivery', 'pickup', 'table'].includes(String(b.orderType)) ? b.orderType : 'delivery',
      // Vodafone Cash orders are always held until the restaurant sees the money (the client cannot override this).
      status: /فودافون|vodafone/i.test(String(b.paymentMethod || ''))
        ? 'awaiting_payment'
        : String(b.status) === 'awaiting_whatsapp'
          ? 'awaiting_whatsapp'
          : 'new',
      deliveryArea: cap(b.deliveryArea, 80),
      paymentMethod: cap(b.paymentMethod, 40),
      customerName: cap(b.customerName, 120) || 'عميل',
      customerPhone: cap(b.customerPhone, 40),
      address: cap(b.address, 400),
      floor: cap(b.floor, 30),
      apartment: cap(b.apartment, 30),
      tableLabel: cap(b.tableLabel, 60),
      notes: cap(b.notes, 600),
      itemsCount: Math.max(1, Math.min(500, Math.round(num(b.itemsCount)) || 1)),
      itemSummary: (Array.isArray(b.itemSummary) ? b.itemSummary : []).slice(0, 50).map((x) => cap(x, 200)),
      items: capItems(b.items),
      subtotal: num(b.subtotal),
      discount: num(b.discount),
      deliveryFee: num(b.deliveryFee),
      packagingFee: num(b.packagingFee),
      serviceFee: num(b.serviceFee),
      vat: num(b.vat),
      roundingDiff: Number(b.roundingDiff) || 0,
      total: num(b.total),
      paidAmount: num(b.paidAmount || b.total),
      createdAt: Date.now(),
    };
    if (REMOTE_STORE) {
      try {
        await redisCmd(['LPUSH', `ghazalo:orders:${shopId}`, JSON.stringify(order)]);
        await redisCmd(['LTRIM', `ghazalo:orders:${shopId}`, '0', '499']);
        await redisCmd(['INCR', `ghazalo:ordseq:${shopId}`]);
      } catch {
        res.status(503).json({ ok: false, error: 'storage unavailable' });
        return;
      }
    } else {
      const m = memOrders.get(shopId) || { list: [], seq: 0, status: {} };
      m.list = [order, ...m.list].slice(0, 500);
      m.seq += 1;
      memOrders.set(shopId, m);
    }
    if (order.status === 'new') {
      await deductStockForOrder(shopId, order);
    }
    res.json({ ok: true, order });
  });

  // Owner-triggered zero: clears this shop's order inbox and its menu analytics counters so the shop
  // can start from scratch. The menu, products, inventory and credentials are untouched. The reset
  // time is kept so a device that still holds its own copy of the orders drops the older ones.
  app.post('/api/orders/:shopId/reset', async (req: Request, res: Response) => {
    const shopId = String(req.params.shopId || '');
    if (!okShopId(shopId) || !(await inboxAccessOk(req, shopId))) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
    const session = await sessionShopInfo(req);
    const keys = Array.from(
      new Set([shopId, session.shopId || '', canonicalShopKey(shopId)].filter(Boolean))
    );
    const at = Date.now();
    try {
      for (const key of keys) {
        if (REMOTE_STORE) {
          await redisCmd(['DEL', `ghazalo:orders:${key}`]);
          await redisCmd(['DEL', `ghazalo:ordseq:${key}`]);
          await redisCmd(['DEL', `ghazalo:ordstatus:${key}`]);
          await redisCmd(['DEL', `ghazalo:ordpay:${key}`]);
          await redisCmd(['DEL', analyticsKey(key)]);
          await redisCmd(['SET', `ghazalo:ordreset:${key}`, String(at)]);
        }
        memOrders.delete(key);
        memAnalytics.delete(key);
        memReset.set(key, at);
      }
      void auditLog('orders-reset', req, { shopId, keys });
      res.json({ ok: true, resetAt: at, cleared: keys });
    } catch {
      res.status(503).json({ ok: false, error: 'storage unavailable' });
    }
  });

  app.get('/api/orders/:shopId', async (req: Request, res: Response) => {
    const shopId = String(req.params.shopId || '');
    if (!okShopId(shopId) || !(await inboxAccessOk(req, shopId))) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
    try {
      if (req.query.seqOnly === '1') {
        const seq = REMOTE_STORE
          ? Number((await redisCmd(['GET', `ghazalo:ordseq:${shopId}`])) || 0)
          : memOrders.get(shopId)?.seq || 0;
        res.json({ ok: true, seq });
        return;
      }
      const r = await ordersRead(shopId);
      const session = await sessionShopInfo(req);
      const resetKey = session.shopId || canonicalShopKey(shopId);
      const resetAt = REMOTE_STORE
        ? Number((await redisCmd(['GET', `ghazalo:ordreset:${resetKey}`])) || 0)
        : memReset.get(resetKey) || 0;
      res.json({ ok: true, ...r, resetAt });
    } catch {
      res.status(503).json({ ok: false, error: 'storage unavailable' });
    }
  });

  app.post('/api/orders/:shopId/:orderId/status', async (req: Request, res: Response) => {
    const { shopId, orderId } = req.params as { shopId: string; orderId: string };
    if (!okShopId(shopId) || !okShopId(orderId) || !(await inboxAccessOk(req, shopId))) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
    const status = String((req.body || {}).status || '');
    if (!ORDER_STATUSES.includes(status)) {
      res.status(400).json({ ok: false, error: 'bad status' });
      return;
    }
    try {
      if (REMOTE_STORE) {
        await redisCmd(['HSET', `ghazalo:ordstatus:${shopId}`, orderId, status]);
      } else {
        const m = memOrders.get(shopId) || { list: [], seq: 0, status: {} };
        m.status[orderId] = status;
        memOrders.set(shopId, m);
      }
      if (status === 'new' || status === 'completed') {
        try {
          const r = await ordersRead(shopId);
          const ord = r.orders.find((o) => String(o.id) === orderId);
          if (ord) await deductStockForOrder(shopId, ord);
        } catch {
          // best effort: stock deduction never blocks order flow
        }
      }
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false, error: 'storage unavailable' });
    }
  });

  // Customer side: attach Vodafone Cash payment proof (transfer reference and/or a screenshot)
  // to an order that is waiting for payment. It never confirms the order; only the restaurant does.
  app.post('/api/orders/:shopId/:orderId/payment-proof', async (req: Request, res: Response) => {
    const { shopId, orderId } = req.params as { shopId: string; orderId: string };
    if (!okShopId(shopId) || !okShopId(orderId) || !REMOTE_STORE) {
      res.status(400).json({ ok: false, error: 'bad id' });
      return;
    }
    if (await overLimit('payproof', getClientIp(req), 20, 600)) {
      res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول لاحقاً.' });
      return;
    }
    try {
      const r = await ordersRead(shopId);
      const ord = r.orders.find((o) => String(o.id) === orderId);
      if (!ord || String(ord.status) !== 'awaiting_payment') {
        res.status(404).json({ ok: false, error: 'order not awaiting payment' });
        return;
      }
      const body = (req.body || {}) as { ref?: string; contentType?: string; data?: string };
      const ref = cap(body.ref, 80);
      let proof = '';
      const b64 = String(body.data || '');
      if (b64) {
        if (b64.length > 6_000_000) {
          res.status(400).json({ ok: false, error: 'image too large' });
          return;
        }
        const sharp = (await import('sharp')).default;
        const out = await sharp(Buffer.from(b64, 'base64'))
          .rotate()
          .resize({ width: 1100, height: 1600, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 78 })
          .toBuffer();
        const id = crypto.createHash('sha1').update(out).digest('hex');
        await redisCmd(['SET', `ghazalo:media:v1:${id}`, `image/jpeg|${out.toString('base64')}`]);
        proof = `/api/media/${id}`;
      }
      if (!ref && !proof) {
        res.status(400).json({ ok: false, error: 'nothing to save' });
        return;
      }
      const prevRaw = (await redisCmd(['HGET', `ghazalo:ordpay:${shopId}`, orderId])) as string | null;
      let prev: { ref?: string; proof?: string } = {};
      try { prev = prevRaw ? JSON.parse(prevRaw) : {}; } catch { prev = {}; }
      await redisCmd(['HSET', `ghazalo:ordpay:${shopId}`, orderId, JSON.stringify({ ref: ref || prev.ref || '', proof: proof || prev.proof || '' })]);
      await redisCmd(['INCR', `ghazalo:ordseq:${shopId}`]);
      res.json({ ok: true, proof });
    } catch {
      res.status(503).json({ ok: false, error: 'storage unavailable' });
    }
  });

  // Customer side: the customer tapped the WhatsApp "send" button for their own order.
  // This only moves an order from 'awaiting_whatsapp' to 'new'. It cannot prove the message
  // was actually sent inside WhatsApp, so the restaurant can also confirm manually.
  app.post('/api/orders/:shopId/:orderId/wa-sent', async (req: Request, res: Response) => {
    const { shopId, orderId } = req.params as { shopId: string; orderId: string };
    if (!okShopId(shopId) || !okShopId(orderId)) {
      res.status(400).json({ ok: false, error: 'bad id' });
      return;
    }
    if (await overLimit('wasent', getClientIp(req), 60, 600)) {
      res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول لاحقاً.' });
      return;
    }
    try {
      const r = await ordersRead(shopId);
      const ord = r.orders.find((o) => String(o.id) === orderId);
      if (!ord) {
        res.status(404).json({ ok: false, error: 'order not found' });
        return;
      }
      if (String(ord.status) !== 'awaiting_whatsapp') {
        res.json({ ok: true, status: String(ord.status), changed: false });
        return;
      }
      if (REMOTE_STORE) {
        await redisCmd(['HSET', `ghazalo:ordstatus:${shopId}`, orderId, 'new']);
        await redisCmd(['INCR', `ghazalo:ordseq:${shopId}`]);
      } else {
        const m = memOrders.get(shopId) || { list: [], seq: 0, status: {} };
        m.status[orderId] = 'new';
        m.seq += 1;
        memOrders.set(shopId, m);
      }
      await deductStockForOrder(shopId, ord);
      res.json({ ok: true, status: 'new', changed: true });
    } catch {
      res.status(503).json({ ok: false, error: 'storage unavailable' });
    }
  });

  // ===== Menu analytics: how many people opened the menu and how many ordered =====
  // Opens and order-form taps come from the customer's browser, once per tab session, so a reload
  // or a pull-to-refresh does not inflate them. Orders are counted from the real order records,
  // so the two numbers on the dashboard always agree with the Orders screen. Days are Cairo days.
  const CAIRO_DAY_FMT = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const cairoDay = (ts: number): string => CAIRO_DAY_FMT.format(new Date(ts));
  const analyticsKey = (shopId: string) => `ghazalo:an:v1:${shopId}`;
  const memAnalytics = new Map<string, Record<string, number>>();

  async function analyticsBump(shopId: string, kind: 'view' | 'intent'): Promise<void> {
    const field = `${kind === 'view' ? 'v' : 'i'}:${cairoDay(Date.now())}`;
    if (REMOTE_STORE) {
      await redisCmd(['HINCRBY', analyticsKey(shopId), field, '1']);
      await redisCmd(['EXPIRE', analyticsKey(shopId), String(400 * 24 * 3600)]);
      return;
    }
    const cur = memAnalytics.get(shopId) || {};
    cur[field] = (cur[field] || 0) + 1;
    memAnalytics.set(shopId, cur);
  }

  async function analyticsRead(shopId: string): Promise<Record<string, number>> {
    if (!REMOTE_STORE) return memAnalytics.get(shopId) || {};
    const raw = (await redisCmd(['HGETALL', analyticsKey(shopId)])) as string[] | null;
    const out: Record<string, number> = {};
    for (let i = 0; raw && i + 1 < raw.length; i += 2) out[raw[i]] = Number(raw[i + 1]) || 0;
    return out;
  }

  // Customer side beacon. Best effort: it never blocks the menu and refuses a shop that does not exist.
  app.post('/api/analytics/:shopId/event', async (req: Request, res: Response) => {
    const shopId = String(req.params.shopId || '');
    const kind = String(((req.body || {}) as Record<string, unknown>).kind || '');
    if (!okShopId(shopId) || (kind !== 'view' && kind !== 'intent')) {
      res.status(400).json({ ok: false });
      return;
    }
    if (await overLimit('anevent', getClientIp(req), 400, 600)) {
      res.status(429).json({ ok: false });
      return;
    }
    // Shops created through Firebase keep their data in Firestore; their id still identifies a real
    // shop even when this instance has no registry snapshot for it yet.
    const known =
      Boolean(shopRecordByName(shopId)) ||
      /^shop-\d{10,}-[a-z0-9]{4,}$/.test(shopId) ||
      (await firestoreShopExists(shopId));
    if (!known) {
      res.status(404).json({ ok: false });
      return;
    }
    try {
      await analyticsBump(canonicalShopKey(shopId), kind === 'view' ? 'view' : 'intent');
    } catch {
      // Analytics must never break a menu open.
    }
    res.json({ ok: true });
  });

  // Owner side: 30 Cairo days of opens / order-form taps / orders, plus the day counting started.
  app.get('/api/analytics/:shopId', async (req: Request, res: Response) => {
    const shopId = String(req.params.shopId || '');
    if (!okShopId(shopId) || !(await inboxAccessOk(req, shopId))) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
    // Read the counters and orders under the shop's canonical id, whichever name the caller used.
    const session = await sessionShopInfo(req);
    const storeKey = session.shopId || canonicalShopKey(shopId);
    let counters: Record<string, number> = {};
    try {
      counters = await analyticsRead(storeKey);
    } catch {
      counters = {};
    }
    let orderRows: Record<string, unknown>[] = [];
    try {
      orderRows = (await ordersRead(storeKey)).orders;
    } catch {
      orderRows = [];
    }
    const now = Date.now();
    const days: Array<{ d: string; views: number; intents: number; orders: number }> = [];
    for (let i = 29; i >= 0; i -= 1) {
      const d = cairoDay(now - i * 86400000);
      days.push({ d, views: counters[`v:${d}`] || 0, intents: counters[`i:${d}`] || 0, orders: 0 });
    }
    const byDay = new Map(days.map((row) => [row.d, row]));
    for (const o of orderRows) {
      // In-store cashier sales are not menu orders.
      if (String(o.source || '') === 'cashier') continue;
      const ts = Number(o.createdAt) || 0;
      if (!ts) continue;
      const row = byDay.get(cairoDay(ts));
      if (row) row.orders += 1;
    }
    const period = (n: number) => {
      const slice = days.slice(Math.max(0, days.length - n));
      return {
        views: slice.reduce((sum, row) => sum + row.views, 0),
        intents: slice.reduce((sum, row) => sum + row.intents, 0),
        orders: slice.reduce((sum, row) => sum + row.orders, 0),
      };
    };
    let viewsSince = '';
    for (const [k, v] of Object.entries(counters)) {
      if (!k.startsWith('v:') || !v) continue;
      const d = k.slice(2);
      if (!viewsSince || d < viewsSince) viewsSince = d;
    }
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.json({
      ok: true,
      today: days[days.length - 1].d,
      days,
      sums: { today: period(1), d7: period(7), d30: period(30) },
      viewsSince,
    });
  });

  // ===== Inventory & recipes (Phase 1 of restaurant management). Additive: separate =====
  // ===== Redis keys per shop, same owner auth as the order inbox, never blocks orders. =====
  interface InvItem {
    id: string;
    name: string;
    unit: string;
    qty: number;
    unitCost: number;
    lowAt: number;
    updatedAt: number;
  }
  interface InvRecipeLine { itemId: string; qty: number; unit: string }
  interface InvRecipe { productName: string; lines: InvRecipeLine[] }
  interface InvLogLine { itemId: string; name: string; delta: number; qtyAfter: number; short?: boolean }
  interface InvLogEntry { at: number; kind: string; orderId?: string; orderNumber?: string; lines: InvLogLine[] }
  interface InvSupplier { id: string; name: string; phone: string; notes: string }
  interface InvPurchaseLine { itemId: string; name: string; qty: number; unit: string; unitCost: number; total: number }
  interface InvPurchase { id: string; at: number; supplierId: string; supplierName: string; lines: InvPurchaseLine[]; total: number; notes: string }
  interface InvEmployee { id: string; name: string; role: string; phone: string; salary: number; shift: string }
  interface InvAttendance { id: string; employeeId: string; day: string; present: boolean }
  interface InvDoc { items: InvItem[]; recipes: Record<string, InvRecipe>; log: InvLogEntry[]; suppliers: InvSupplier[]; purchases: InvPurchase[]; employees: InvEmployee[]; attendance: InvAttendance[]; updatedAt: number }

  const memInv = new Map<string, InvDoc>();
  const memInvDed = new Map<string, Set<string>>();
  const invKey = (shopId: string) => `ghazalo:inv:${shopId}`;
  const invDedKey = (shopId: string) => `ghazalo:invded:${shopId}`;
  const emptyInvDoc = (): InvDoc => ({ items: [], recipes: {}, log: [], suppliers: [], purchases: [], employees: [], attendance: [], updatedAt: 0 });

  async function invLoad(shopId: string): Promise<InvDoc> {
    if (REMOTE_STORE) {
      const raw = (await redisCmd(['GET', invKey(shopId)])) as string | null;
      if (!raw) return emptyInvDoc();
      try {
        const p = JSON.parse(raw) as Partial<InvDoc>;
        return {
          items: Array.isArray(p.items) ? p.items : [],
          recipes: p.recipes && typeof p.recipes === 'object' ? (p.recipes as Record<string, InvRecipe>) : {},
          log: Array.isArray(p.log) ? p.log : [],
          suppliers: Array.isArray(p.suppliers) ? p.suppliers : [],
          purchases: Array.isArray(p.purchases) ? p.purchases : [],
          employees: Array.isArray(p.employees) ? p.employees : [],
          attendance: Array.isArray(p.attendance) ? p.attendance : [],
          updatedAt: Number(p.updatedAt) || 0,
        };
      } catch {
        return emptyInvDoc();
      }
    }
    return memInv.get(shopId) || emptyInvDoc();
  }

  async function invSave(shopId: string, doc: InvDoc): Promise<void> {
    doc.updatedAt = Date.now();
    if (REMOTE_STORE) {
      await redisCmd(['SET', invKey(shopId), JSON.stringify(doc)]);
      return;
    }
    memInv.set(shopId, doc);
  }

  // Unit conversion: weight (كجم/جرام), volume (لتر/مل), otherwise identical unit strings only.
  const INV_UNIT_TABLE: Record<string, { fam: 'w' | 'v'; factor: number }> = {
    'كجم': { fam: 'w', factor: 1000 }, 'كيلو': { fam: 'w', factor: 1000 }, kg: { fam: 'w', factor: 1000 },
    'جرام': { fam: 'w', factor: 1 }, 'جم': { fam: 'w', factor: 1 }, g: { fam: 'w', factor: 1 },
    'لتر': { fam: 'v', factor: 1000 }, l: { fam: 'v', factor: 1000 },
    'مل': { fam: 'v', factor: 1 }, 'مللي': { fam: 'v', factor: 1 }, ml: { fam: 'v', factor: 1 },
  };
  function invConvertQty(qty: number, from: string, to: string): number | null {
    const f = String(from || '').trim();
    const t = String(to || '').trim();
    if (!f || !t) return null;
    if (f === t) return qty;
    const F = INV_UNIT_TABLE[f] || INV_UNIT_TABLE[f.toLowerCase()];
    const T = INV_UNIT_TABLE[t] || INV_UNIT_TABLE[t.toLowerCase()];
    if (F && T && F.fam === T.fam) return (qty * F.factor) / T.factor;
    return null;
  }

  function normInvName(s: unknown): string {
    return String(s || '')
      .replace(/[\u064B-\u0652\u0670]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  type OrderLike = { id?: unknown; orderNumber?: unknown; items?: unknown; itemSummary?: unknown };

  function extractOrderLines(order: OrderLike): Array<{ productId: string; name: string; qty: number }> {
    const out: Array<{ productId: string; name: string; qty: number }> = [];
    if (Array.isArray(order.items)) {
      for (const x of order.items as Array<Record<string, unknown>>) {
        const qty = Math.max(0, Number(x?.qty) || 0);
        const name = cap(x?.name, 160).trim();
        const productId = cap(x?.productId, 64).trim();
        if (qty > 0 && (name || productId)) out.push({ productId, name, qty });
      }
      if (out.length) return out;
    }
    // Fallback for orders without structured lines: "name (note) × qty (lineTotal)".
    const summary = Array.isArray(order.itemSummary) ? (order.itemSummary as string[]) : [];
    for (const raw of summary) {
      const m = /^(.*?)\s*×\s*([\d.,]+)\s*\([\d.,]+\)\s*$/.exec(String(raw || '').trim());
      if (!m) continue;
      const name = m[1].replace(/\s*\([^()]*\)\s*$/, '').trim();
      const qty = Math.max(0, Number(String(m[2]).replace(',', '.')) || 0);
      if (name && qty > 0) out.push({ productId: '', name, qty });
    }
    return out;
  }

  async function invMarkDeducted(shopId: string, orderId: string): Promise<boolean> {
    if (!orderId) return false;
    if (REMOTE_STORE) {
      const r = await redisCmd(['HSETNX', invDedKey(shopId), orderId, String(Date.now())]);
      return Number(r) === 1;
    }
    const s = memInvDed.get(shopId) || new Set<string>();
    if (s.has(orderId)) return false;
    s.add(orderId);
    memInvDed.set(shopId, s);
    return true;
  }

  /** Deduct recipe ingredients for a confirmed order. Idempotent per order id; never throws. */
  async function deductStockForOrder(shopId: string, order: OrderLike): Promise<void> {
    try {
      const doc = await invLoad(shopId);
      const recipeIds = Object.keys(doc.recipes || {});
      if (!recipeIds.length) return;
      const orderId = cap(order.id, 128);
      if (!(await invMarkDeducted(shopId, orderId))) return;
      const lines = extractOrderLines(order);
      if (!lines.length) return;
      const byNormName = new Map<string, string>();
      for (const pid of recipeIds) byNormName.set(normInvName(doc.recipes[pid].productName), pid);
      const logLines: InvLogLine[] = [];
      let changed = false;
      for (const ol of lines) {
        const pid = ol.productId && doc.recipes[ol.productId] ? ol.productId : byNormName.get(normInvName(ol.name));
        if (!pid) continue;
        for (const rl of doc.recipes[pid].lines) {
          const item = doc.items.find((it) => it.id === rl.itemId);
          if (!item) continue;
          const need = invConvertQty(ol.qty * rl.qty, rl.unit, item.unit);
          if (need === null || need <= 0) continue;
          const before = item.qty;
          item.qty = Math.max(0, Math.round((item.qty - need) * 1000) / 1000);
          item.updatedAt = Date.now();
          changed = true;
          logLines.push({ itemId: item.id, name: item.name, delta: -need, qtyAfter: item.qty, short: before < need || undefined });
        }
      }
      if (changed) {
        doc.log.unshift({ at: Date.now(), kind: 'order', orderId, orderNumber: cap(order.orderNumber, 20), lines: logLines });
        doc.log = doc.log.slice(0, 100);
        await invSave(shopId, doc);
      }
    } catch (err) {
      console.error(`[inventory] deduction failed for ${shopId}:`, err instanceof Error ? err.message : err);
    }
  }

  app.get('/api/inventory/:shopId', async (req: Request, res: Response) => {
    const shopId = String(req.params.shopId || '');
    if (!okShopId(shopId) || !(await inboxAccessOk(req, shopId))) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
    try {
      const doc = await invLoad(shopId);
      res.json({ ok: true, ...doc });
    } catch {
      res.status(503).json({ ok: false, error: 'storage unavailable' });
    }
  });

  app.put('/api/inventory/:shopId', async (req: Request, res: Response) => {
    const shopId = String(req.params.shopId || '');
    if (!okShopId(shopId) || !(await inboxAccessOk(req, shopId))) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
    const b = (req.body || {}) as { items?: unknown; recipes?: unknown; suppliers?: unknown; employees?: unknown; attendance?: unknown };
    try {
      const doc = await invLoad(shopId);
      const prevQty = new Map<string, { qty: number; name: string; unit: string }>();
      for (const it of doc.items) prevQty.set(it.id, { qty: it.qty, name: it.name, unit: it.unit });
      const items: InvItem[] = (Array.isArray(b.items) ? b.items : [])
        .slice(0, 300)
        .map((x) => {
          const it = (x || {}) as Record<string, unknown>;
          return {
            id: okShopId(it.id) ? String(it.id) : `inv-${crypto.randomBytes(6).toString('hex')}`,
            name: cap(it.name, 80).trim(),
            unit: cap(it.unit, 20).trim() || 'قطعة',
            qty: Math.min(1e6, num(it.qty)),
            unitCost: Math.min(1e6, num(it.unitCost)),
            lowAt: Math.min(1e6, num(it.lowAt)),
            updatedAt: Number(it.updatedAt) || Date.now(),
          };
        })
        .filter((it) => it.name);
      const itemIds = new Set(items.map((it) => it.id));
      const recipes: Record<string, InvRecipe> = {};
      const src = (b.recipes && typeof b.recipes === 'object' ? b.recipes : {}) as Record<string, unknown>;
      for (const pid of Object.keys(src).slice(0, 300)) {
        if (!okShopId(pid)) continue;
        const r = (src[pid] || {}) as Record<string, unknown>;
        const lines: InvRecipeLine[] = (Array.isArray(r.lines) ? r.lines : [])
          .slice(0, 30)
          .map((x) => {
            const l = (x || {}) as Record<string, unknown>;
            return { itemId: cap(l.itemId, 64), qty: Math.min(1e5, num(l.qty)), unit: cap(l.unit, 20).trim() || 'قطعة' };
          })
          .filter((l) => l.itemId && l.qty > 0 && itemIds.has(l.itemId));
        if (lines.length) recipes[pid] = { productName: cap(r.productName, 120).trim(), lines };
      }
      const suppliers: InvSupplier[] = (Array.isArray(b.suppliers) ? b.suppliers : doc.suppliers)
        .slice(0, 100)
        .map((x) => {
          const s = (x || {}) as Record<string, unknown>;
          return {
            id: okShopId(s.id) ? String(s.id) : `sup-${crypto.randomBytes(6).toString('hex')}`,
            name: cap(s.name, 80).trim(),
            phone: cap(s.phone, 40).trim(),
            notes: cap(s.notes, 200).trim(),
          };
        })
        .filter((s) => s.name);
      // Manual stock edits: diff quantities the client sent against what we hold and log the change.
      // A purchase or order deduction lands through its own path with its own log entry, so any qty
      // change that shows up only in this whole-doc save is a manual edit.
      const manualLines: InvLogLine[] = [];
      for (const it of items) {
        const prev = prevQty.get(it.id);
        const before = prev ? prev.qty : 0;
        if (Math.abs(it.qty - before) < 1e-9) continue;
        manualLines.push({ itemId: it.id, name: it.name, delta: Math.round((it.qty - before) * 1000) / 1000, qtyAfter: it.qty });
      }
      if (manualLines.length) {
        doc.log.unshift({ at: Date.now(), kind: 'manual', lines: manualLines });
        doc.log = doc.log.slice(0, 100);
      }
      const employees: InvEmployee[] = (Array.isArray(b.employees) ? b.employees : doc.employees)
        .slice(0, 100)
        .map((x) => {
          const e = (x || {}) as Record<string, unknown>;
          return {
            id: okShopId(e.id) ? String(e.id) : `emp-${crypto.randomBytes(6).toString('hex')}`,
            name: cap(e.name, 80).trim(),
            role: cap(e.role, 60).trim(),
            phone: cap(e.phone, 40).trim(),
            salary: Math.min(1e6, num(e.salary)),
            shift: cap(e.shift, 60).trim(),
          };
        })
        .filter((e) => e.name);
      const empIds = new Set(employees.map((e) => e.id));
      const attendance: InvAttendance[] = (Array.isArray(b.attendance) ? b.attendance : doc.attendance)
        .slice(0, 3000)
        .map((x) => {
          const a = (x || {}) as Record<string, unknown>;
          return {
            id: okShopId(a.id) ? String(a.id) : `att-${crypto.randomBytes(6).toString('hex')}`,
            employeeId: cap(a.employeeId, 64),
            day: /^\d{4}-\d{2}-\d{2}$/.test(String(a.day || '')) ? String(a.day) : '',
            present: Boolean(a.present),
          };
        })
        .filter((a) => a.day && empIds.has(a.employeeId));
      doc.items = items;
      doc.recipes = recipes;
      doc.suppliers = suppliers;
      doc.employees = employees;
      doc.attendance = attendance;
      await invSave(shopId, doc);
      res.json({ ok: true, updatedAt: doc.updatedAt });
    } catch {
      res.status(503).json({ ok: false, error: 'storage unavailable' });
    }
  });

  // Record a purchase from a supplier: adds stock (with unit conversion), updates the item's
  // unit cost as a weighted average, and keeps a purchase record for spend tracking.
  // Idempotent per client-supplied purchase id.
  app.post('/api/inventory/:shopId/purchase', async (req: Request, res: Response) => {
    const shopId = String(req.params.shopId || '');
    if (!okShopId(shopId) || !(await inboxAccessOk(req, shopId))) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
    const b = (req.body || {}) as Record<string, unknown>;
    try {
      const doc = await invLoad(shopId);
      const pid = okShopId(b.id) ? String(b.id) : `pur-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
      const existing = doc.purchases.find((p) => p.id === pid);
      if (existing) {
        res.json({ ok: true, purchase: existing, duplicate: true });
        return;
      }
      const supplierName = cap(b.supplierName, 80).trim();
      const supplierId = cap(b.supplierId, 64).trim();
      const lines: InvPurchaseLine[] = [];
      const logLines: InvLogLine[] = [];
      let total = 0;
      for (const x of (Array.isArray(b.lines) ? b.lines : []).slice(0, 50)) {
        const l = (x || {}) as Record<string, unknown>;
        const item = doc.items.find((it) => it.id === String(l.itemId || ''));
        if (!item) continue;
        const qty = Math.min(1e6, num(l.qty));
        if (qty <= 0) continue;
        const unit = cap(l.unit, 20).trim() || item.unit;
        const addQty = invConvertQty(qty, unit, item.unit);
        if (addQty === null || addQty <= 0) continue;
        const unitCost = Math.min(1e6, num(l.unitCost));
        // unitCost is the price per purchase unit; convert to price per stock unit.
        const oneInStock = invConvertQty(1, unit, item.unit);
        const stockUnitCost = oneInStock && oneInStock > 0 ? unitCost / oneInStock : 0;
        const oldQty = item.qty;
        item.qty = Math.round((item.qty + addQty) * 1000) / 1000;
        if (stockUnitCost > 0) {
          const base = oldQty > 0 ? oldQty * item.unitCost : 0;
          item.unitCost = Math.round(((base + addQty * stockUnitCost) / (oldQty + addQty)) * 100) / 100;
        }
        item.updatedAt = Date.now();
        const lineTotal = Math.round(qty * unitCost * 100) / 100;
        total += lineTotal;
        lines.push({ itemId: item.id, name: item.name, qty, unit, unitCost, total: lineTotal });
        logLines.push({ itemId: item.id, name: item.name, delta: addQty, qtyAfter: item.qty });
      }
      if (!lines.length) {
        res.status(400).json({ ok: false, error: 'no valid lines' });
        return;
      }
      const purchase: InvPurchase = {
        id: pid,
        at: Date.now(),
        supplierId,
        supplierName,
        lines,
        total: Math.round(total * 100) / 100,
        notes: cap(b.notes, 200).trim(),
      };
      doc.purchases.unshift(purchase);
      doc.purchases = doc.purchases.slice(0, 200);
      doc.log.unshift({ at: purchase.at, kind: 'purchase', lines: logLines });
      doc.log = doc.log.slice(0, 100);
      await invSave(shopId, doc);
      res.json({ ok: true, purchase });
    } catch {
      res.status(503).json({ ok: false, error: 'storage unavailable' });
    }
  });

  // Explore: public, privacy-stripped list of restaurants that have at least one product.
  // A restaurant owner (or the admin) can permanently delete a server-registry shop and its orders.
  app.post('/api/store-auth/delete-shop', async (req: Request, res: Response) => {
    const slug = String((req.body as { storeSlug?: string })?.storeSlug || '');
    const reqShop = await merchantShopId(req);
    const reqRec = reqShop
      ? Object.values(serverRegistry.stores || {}).find((x) => x && (x.shopId === reqShop || x.storeSlug === reqShop))
      : undefined;
    // The credential may carry the registry shopId while the caller names the shop by slug.
    const sameShop = !!reqShop && (reqShop === slug || (!!reqRec && reqRec.storeSlug === slug));
    if (!okShopId(slug) || !(sameShop || adminFromReq(req))) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
    const stores = { ...serverRegistry.stores };
    const menus = { ...(serverRegistry.publicMenus || {}) };
    // Order inboxes are keyed by the internal shop id, which differs from the slug.
    const shopId = String(stores[slug]?.shopId || menus[slug]?.shopId || '');
    await backupBeforeDelete(slug, { stores: stores[slug] ? { [slug]: stores[slug] } : {}, menus: menus[slug] ? { [slug]: menus[slug] } : {} });
    void auditLog('shop_deleted', req, { slug, by: adminFromReq(req) ? 'admin' : 'owner' });
    delete stores[slug];
    delete menus[slug];
    deletedRegistryKeys.add(slug);
    if (REMOTE_STORE) { try { await redisCmd(['ZADD', 'ghazalo:tomb:v1', String(Date.now()), slug]); } catch { /* best effort */ } }
    // Also drop any entry that points at the same shop by slug or id under a different key.
    const matchIds = new Set([slug, shopId].filter(Boolean));
    for (const k of Object.keys(stores)) {
      const c = stores[k];
      if (c && (matchIds.has(String(c.storeSlug || '')) || matchIds.has(String(c.shopId || '')))) { delete stores[k]; deletedRegistryKeys.add(k); if (REMOTE_STORE) { try { await redisCmd(['ZADD', 'ghazalo:tomb:v1', String(Date.now()), k]); } catch { /* best effort */ } } }
    }
    for (const k of Object.keys(menus)) {
      const m = menus[k];
      if (m && (matchIds.has(String(m.storeSlug || '')) || matchIds.has(String(m.shopId || '')))) { delete menus[k]; deletedRegistryKeys.add(k); if (REMOTE_STORE) { try { await redisCmd(['ZADD', 'ghazalo:tomb:v1', String(Date.now()), k]); } catch { /* best effort */ } } }
    }
    serverRegistry.stores = stores;
    serverRegistry.publicMenus = menus;
    persistRegistryState(serverRegistry);
    // Wait for the registry write to reach Redis before answering, or a serverless freeze can lose the delete.
    await pendingWrites;
    try {
      memOrders.delete(slug);
      memInv.delete(slug);
      memInvDed.delete(slug);
      if (shopId) memOrders.delete(shopId);
      if (shopId) { memInv.delete(shopId); memInvDed.delete(shopId); }
      if (REMOTE_STORE) {
        const keys = [slug, shopId].filter(Boolean).flatMap((k) => [
          `ghazalo:orders:${k}`,
          `ghazalo:ordseq:${k}`,
          `ghazalo:ordstatus:${k}`,
          `ghazalo:inv:${k}`,
          `ghazalo:invded:${k}`,
        ]);
        await redisCmd(['DEL', ...keys]);
      }
    } catch {
      // ignore
    }
    res.json({ ok: true });
  });

  app.get('/api/explore', (_req: Request, res: Response) => {
    const list = Object.values(serverRegistry.publicMenus || {})
      .filter((m) => Array.isArray(m.products) && m.products.length > 0)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 200)
      .map((m) => {
        const sh = m.shop as Record<string, unknown>;
        const photos = m.products
          .map((p) => String((p as Record<string, unknown>).imageUrl || (p as Record<string, unknown>).image || ''))
          .filter((u) => u && u.length < 2000 && !u.startsWith('data:'))
          .slice(0, 3)
          .map((u) => proxyAiPhotoUrl(u));
        return {
          storeSlug: m.storeSlug,
          nameAr: String(sh.nameAr || '').slice(0, 120),
          nameEn: String(sh.nameEn || '').slice(0, 120),
          logoUrl: typeof sh.logoUrl === 'string' && sh.logoUrl.length < 2000 && !sh.logoUrl.startsWith('data:') ? sh.logoUrl : '',
          coverImage: typeof sh.coverImage === 'string' && sh.coverImage.length < 2000 && !sh.coverImage.startsWith('data:') ? sh.coverImage : '',
          menuTemplate: String(sh.menuTemplate || 'classic'),
          themeColor: String(sh.themeColor || ''),
          productCount: m.products.length,
          photos,
        };
      });
    res.json({ ok: true, restaurants: list });
  });

  // ---- Photo credits: resolve Wikimedia Commons attribution for auto-picked menu photos.
  // Menu photos picked from Commons can be CC BY / CC BY-SA, which require credit. Products only
  // store the image URL (old and new picks alike), so attribution is resolved on demand from the
  // Commons file name embedded in the upload.wikimedia.org URL.
  const photoCreditsCache = new Map<string, { credit: Record<string, string>; exp: number }>();

  const commonsFileNameFromUrl = (raw: string): string => {
    try {
      const u = new URL(raw);
      if (!/(^|\.)(upload|thumb)\.wikimedia\.org$/.test(u.hostname)) return '';
      const parts = u.pathname.split('/').filter(Boolean);
      // /wikipedia/commons/thumb/<h>/<hh>/<file>/<width>-<file> or /wikipedia/commons/<h>/<hh>/<file>
      const ti = parts.indexOf('thumb');
      const file = ti >= 0 ? parts[ti + 3] : parts[parts.length - 1];
      return file ? decodeURIComponent(file) : '';
    } catch {
      return '';
    }
  };

  // ---- AI food photo proxy: pollinations rate-limits anonymous generation per viewer IP
  // (1 image / 45s) and, to browsers, answers the limit with a "free limit reached"
  // placeholder JPEG (HTTP 402 with an image body, which <img> happily renders). To keep
  // that placeholder off every menu, visitors never load pollinations directly: products
  // keep the pollinations URL in storage, and public menu responses rewrite it to this
  // endpoint, which generates the image ONCE from the server, caches the bytes in Redis,
  // and serves them forever after. The placeholder is detected (non-200 status on a plain
  // fetch, plus a hash check of the known placeholder bytes) and is never cached or served;
  // on failure the endpoint returns 503 so the frontend shows its clean fallback instead.
  const AI_PHOTO_PLACEHOLDER_SHA256 = new Set([
    '5b0c323c4889eeb9809c928cba3606c897a36fb3a17b0dc6caf225913b72a82d',
  ]);
  const aiPhotoInflight = new Map<string, Promise<{ ct: string; buf: Buffer } | null>>();

  const proxyAiPhotoUrl = (raw: string): string => {
    if (!raw || raw.length >= 1900 || raw.startsWith('data:') || raw.startsWith('/api/ai-photo')) return raw;
    try {
      const u = new URL(raw);
      if (u.hostname === 'image.pollinations.ai' && u.pathname.startsWith('/prompt/')) {
        return `/api/ai-photo?u=${encodeURIComponent(raw)}`;
      }
    } catch {
      // keep original
    }
    return raw;
  };

  const proxyProductsAiPhotos = (products: unknown): unknown => {
    if (!Array.isArray(products)) return products;
    return products.map((p) => {
      const rec = p as Record<string, unknown>;
      if (typeof rec.imageUrl === 'string' && rec.imageUrl.includes('pollinations.ai/prompt/')) {
        return { ...rec, imageUrl: proxyAiPhotoUrl(rec.imageUrl) };
      }
      return p;
    });
  };

  const fetchAiPhotoOnce = async (u: string): Promise<{ ct: string; buf: Buffer } | null> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 40000);
    try {
      // Plain fetch (Accept: */*): pollinations answers the free-limit case with a JSON
      // 402 instead of the placeholder JPEG, which makes the failure trivially detectable.
      const r = await fetch(u, { signal: ctrl.signal, headers: { Accept: '*/*' } });
      const ct = String(r.headers.get('content-type') || '').split(';')[0].trim();
      if (!r.ok || !ct.startsWith('image/')) return null;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 3000) return null;
      const sha = crypto.createHash('sha256').update(buf).digest('hex');
      if (AI_PHOTO_PLACEHOLDER_SHA256.has(sha)) return null;
      return { ct, buf };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  // Pollinations stamps a small "pollinations.ai" logo in the bottom-right corner of free
  // images. Crop a square from the top-left (drops the bottom and right 7%) and scale back
  // up, so the logo never appears on a menu. Falls back to the original bytes on any error.
  const stripAiWatermark = async (buf: Buffer): Promise<{ ct: string; buf: Buffer }> => {
    try {
      const sharp = (await import('sharp')).default;
      const meta = await sharp(buf).metadata();
      const w = meta.width || 0;
      const h = meta.height || 0;
      if (!w || !h) return { ct: 'image/jpeg', buf };
      const side = Math.floor(Math.min(w, h) * 0.93);
      const out = await sharp(buf)
        .extract({ left: 0, top: 0, width: side, height: side })
        .resize(Math.min(w, h), Math.min(w, h))
        .jpeg({ quality: 88 })
        .toBuffer();
      return { ct: 'image/jpeg', buf: out };
    } catch {
      return { ct: 'image/jpeg', buf };
    }
  };

  // Dashboard "fill dish photos": returns a proxied (cached, watermark-free) AI photo URL for each dish name.
  app.post('/api/dish-photo-urls', async (req: Request, res: Response) => {
    if (await overLimit('dishphotos', getClientIp(req), 60, 600)) {
      res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول لاحقاً.' });
      return;
    }
    const items = Array.isArray((req.body || {}).items) ? ((req.body as { items: unknown[] }).items as Array<Record<string, unknown>>) : [];
    const urls = items.slice(0, 80).map((it) => {
      const raw = buildAiFoodPhotoUrl('', cap(it?.name, 120), cap(it?.category, 80));
      return raw ? `/api/ai-photo?u=${encodeURIComponent(raw)}` : '';
    });
    res.json({ ok: true, urls });
  });

  // Offer cards: REAL photographs matched to each offer's contents — no AI images.
  // Attribution-free licenses ONLY (CC0, public domain, Pexels license): nothing needs a
  // credit line, so menus show no credit text anywhere. Every URL was looked at by a person
  // and confirmed to be a real photo of that dish. A dish with no license-clean real photo
  // gets no auto photo at all rather than a fake or a wrong one.
  // The owner's own uploaded photo is set later and always wins.
  const OFFER_COMMONS = {
    mahshi: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d9/Kousa_Mahshi.jpg/500px-Kousa_Mahshi.jpg', // public domain
    koshari: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c8/Koshari.jpg/500px-Koshari.jpg', // CC0
    molokhia: 'https://images.pexels.com/photos/17696680/pexels-photo-17696680/free-photo-of-soup-in-bowl.jpeg?auto=compress&cs=tinysrgb&w=800', // Pexels license
    ful: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b7/Ful_Medames.JPG/500px-Ful_Medames.JPG', // CC0
    shawarma: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5d/Handmade_Chicken_Shawarma_Wrap_-_Lavash.jpg/500px-Handmade_Chicken_Shawarma_Wrap_-_Lavash.jpg', // CC0
    kofta: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2f/Kafta_shish_kebab_and_grilled_vegetables_on_salad_-_Cambridge%2C_MA.jpg/500px-Kafta_shish_kebab_and_grilled_vegetables_on_salad_-_Cambridge%2C_MA.jpg', // CC0
    liver: 'https://images.pexels.com/photos/5191833/pexels-photo-5191833.jpeg?auto=compress&cs=tinysrgb&w=800', // Pexels license
    sausage: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b4/Sausage_bap_-_Cadence_Clubhouse,_Newhaven_Fort_2025-05-06.jpg/500px-Sausage_bap_-_Cadence_Clubhouse,_Newhaven_Fort_2025-05-06.jpg', // CC0
  } as const;
  const offerNormAr = (x: string) => (x || '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[\u064B-\u0652\u0640]/g, '');
  const offerRealPhotoFor = (fragment: string): string => {
    const n = offerNormAr(fragment);
    if (!n.trim()) return '';
    if (/كشري/.test(n)) return OFFER_COMMONS.koshari;
    if (/ملوخيه/.test(n)) return OFFER_COMMONS.molokhia;
    if (/شاورما|شورما/.test(n)) return OFFER_COMMONS.shawarma;
    if (/(^|\s)فول(\s|$)/.test(n) && !/سوداني/.test(n)) return OFFER_COMMONS.ful;
    if (/كوسه/.test(n) || (/محشي/.test(n) && !/ورق|عنب|كرنب|فلفل|باذنجان|بطاطس|طماطم/.test(n))) return OFFER_COMMONS.mahshi;
    if (/كبده|كبدة/.test(n)) return OFFER_COMMONS.liver;
    if (/سجق|سوجق|سجك/.test(n)) return OFFER_COMMONS.sausage;
    if (/كفته/.test(n)) return OFFER_COMMONS.kofta;
    // حواوشي، ممبار، أرز، مشاوي: no license-clean real photo — no auto photo (never a fake one).
    return '';
  };
  const offerRealPhoto = (name: string, description: string): string => {
    const norm = offerArDigits(String(description || ''));
    const fragments = norm
      .split(/\s*(?:\+|،|,|؛|;|\n|\s+و\s+)\s*/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    for (const frag of fragments) {
      const hit = offerRealPhotoFor(frag);
      if (hit) return hit;
    }
    return offerRealPhotoFor(String(description || '')) || offerRealPhotoFor(String(name || ''));
  };
  app.post('/api/offer-photo-urls', async (req: Request, res: Response) => {
    if (await overLimit('offerphotos', getClientIp(req), 60, 600)) {
      res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول لاحقاً.' });
      return;
    }
    const items = Array.isArray((req.body || {}).items) ? ((req.body as { items: unknown[] }).items as Array<Record<string, unknown>>) : [];
    const urls = items.slice(0, 20).map((it) => offerRealPhoto(cap(it?.name, 120), cap(it?.description, 300)));
    res.json({ ok: true, urls });
  });

  // Owner uploads real food photos; each one is stored on our side and matched to the right menu item
  // with a vision model. The owner can fix any wrong match by hand in the dashboard.
  // Owner uploads a single real dish photo for one menu item. Stored in the permanent media
  // store at high quality (was: a ~360px/36KB data URL in Firestore, which looked blurry).
  // Rate-limited; returns the /api/media/<id> URL to save on the product.
  app.post('/api/dish-photo', async (req: Request, res: Response) => {
    try {
      if (!REMOTE_STORE) { res.status(503).json({ ok: false, error: 'storage unavailable' }); return; }
      if (await overLimit('dish-photo', getClientIp(req), 200, 3600)) {
        res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول بعد شوية.' });
        return;
      }
      const body = (req.body || {}) as { data?: string };
      const b64 = String(body.data || '');
      if (!b64 || b64.length > 8_000_000) { res.status(400).json({ ok: false, error: 'bad image' }); return; }
      const sharp = (await import('sharp')).default;
      const out = await sharp(Buffer.from(b64, 'base64'))
        .rotate()
        .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 88, mozjpeg: true })
        .toBuffer();
      const id = crypto.createHash('sha1').update(out).digest('hex');
      await redisCmd(['SET', `ghazalo:media:v1:${id}`, `image/jpeg|${out.toString('base64')}`]);
      res.json({ ok: true, url: `/api/media/${id}`, bytes: out.length });
    } catch (e) {
      res.status(500).json({ ok: false, error: String(e) });
    }
  });

  app.post('/api/match-dish-photos', async (req: Request, res: Response) => {
    try {
      if (!REMOTE_STORE) { res.status(503).json({ ok: false, error: 'storage unavailable' }); return; }
      if (await overLimit('match-photos', getClientIp(req), 400, 3600)) {
        res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول بعد شوية.' });
        return;
      }
      const body = (req.body || {}) as {
        images?: Array<{ key?: string; data?: string }>;
        items?: Array<{ id?: string; name?: string; category?: string }>;
      };
      const images = Array.isArray(body.images) ? body.images.slice(0, 4) : [];
      const items = (Array.isArray(body.items) ? body.items : [])
        .slice(0, 200)
        .map((it) => ({ id: String(it.id || '').slice(0, 80), name: String(it.name || '').slice(0, 80), category: String(it.category || '').slice(0, 60) }))
        .filter((it) => it.id && it.name);
      if (!images.length || !items.length) { res.status(400).json({ ok: false, error: 'missing images or items' }); return; }
      const sharp = (await import('sharp')).default;
      const list = items.map((it, i) => `${i}: ${it.name}${it.category ? ` (${it.category})` : ''}`).join('\n');
      const results = await Promise.all(
        images.map(async (im) => {
          const key = String(im.key || '').slice(0, 80);
          const b64 = String(im.data || '');
          if (!b64 || b64.length > 3_000_000) return { key, ok: false, error: 'bad image' };
          try {
            const out = await sharp(Buffer.from(b64, 'base64'))
              .rotate()
              .resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true })
              .jpeg({ quality: 85, mozjpeg: true })
              .toBuffer();
            const id = crypto.createHash('sha1').update(out).digest('hex');
            const b64out = out.toString('base64');
            await redisCmd(['SET', `ghazalo:media:v1:${id}`, `image/jpeg|${b64out}`]);
            const url = `/api/media/${id}`;
            let index = -1;
            let confidence = 0;
            let label = '';
            try {
              const prompt =
                'You match a photo of a dish to a restaurant menu. Menu items (index: name):\n' + list +
                '\n\nLook at the photo. Reply with JSON only: {"label":"what dish is in the photo, in Arabic","index":<index of the best matching menu item or -1 if none fits>,"confidence":<0 to 1>}. ' +
                'Match by the actual food shown (for example koshary, grilled meat, pizza, fatta, salad). If the photo is not food or no item fits, use -1.';
              const models = ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];
              let text = '';
              for (const m of models) {
                try {
                  const r = await Promise.race([
                    ai.models.generateContent({
                      model: m,
                      contents: { parts: [{ text: prompt }, { inlineData: { mimeType: 'image/jpeg', data: b64out } }] },
                      config: { temperature: 0, maxOutputTokens: 300, responseMimeType: 'application/json' },
                    }),
                    new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 15000)),
                  ]);
                  text = String((r as { text?: string }).text || '');
                  if (text) break;
                } catch { /* try next model */ }
              }
              const j = JSON.parse(text.replace(/^```json|```$/g, '').trim()) as { index?: number; confidence?: number; label?: string };
              if (Number.isInteger(j.index) && (j.index as number) >= 0 && (j.index as number) < items.length) index = j.index as number;
              confidence = Math.max(0, Math.min(1, Number(j.confidence) || 0));
              label = String(j.label || '').slice(0, 80);
            } catch { /* leave unmatched, owner picks by hand */ }
            return { key, ok: true, url, itemId: index >= 0 ? items[index].id : null, confidence, label };
          } catch {
            return { key, ok: false, error: 'processing failed' };
          }
        })
      );
      res.json({ ok: true, results });
    } catch {
      res.status(500).json({ ok: false, error: 'failed' });
    }
  });

  app.get('/api/ai-photo', async (req: Request, res: Response) => {
    const raw = String(req.query.u || '');
    let allowed = false;
    try {
      const u = new URL(raw);
      allowed =
        u.protocol === 'https:' &&
        u.hostname === 'image.pollinations.ai' &&
        u.pathname.startsWith('/prompt/') &&
        raw.length < 1900;
    } catch {
      allowed = false;
    }
    if (!allowed) {
      res.status(400).json({ ok: false });
      return;
    }
    if (await overLimit('aiphoto', getClientIp(req), 60, 60)) {
      res.status(429).json({ ok: false });
      return;
    }
    const rawHash = crypto.createHash('sha256').update(raw).digest('hex');
    const key = `ghazalo:aiphoto:v2:${rawHash}`;
    const oldKey = `ghazalo:aiphoto:v1:${rawHash}`;
    try {
      const hit = REMOTE_STORE ? await redisCmd(['GET', key]) : null;
      if (typeof hit === 'string' && hit.length > 100) {
        const sep = hit.indexOf('|');
        res.setHeader('Content-Type', hit.slice(0, sep));
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.send(Buffer.from(hit.slice(sep + 1), 'base64'));
        return;
      }
    } catch {
      // cache read failure: fall through to generation
    }
    // Older cached copy (still has the logo): clean it once and store it under the new key.
    try {
      const old = REMOTE_STORE ? await redisCmd(['GET', oldKey]) : null;
      if (typeof old === 'string' && old.length > 100) {
        const sep = old.indexOf('|');
        const cleaned = await stripAiWatermark(Buffer.from(old.slice(sep + 1), 'base64'));
        try {
          const val = `${cleaned.ct}|${cleaned.buf.toString('base64')}`;
          if (val.length < 900000) await redisCmd(['SET', key, val, 'EX', '15552000']);
        } catch {
          // ignore cache write failure
        }
        res.setHeader('Content-Type', cleaned.ct);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.send(cleaned.buf);
        return;
      }
    } catch {
      // fall through to generation
    }
    let job = aiPhotoInflight.get(raw);
    if (!job) {
      job = fetchAiPhotoOnce(raw).then(async (g) => (g ? await stripAiWatermark(g.buf) : null));
      aiPhotoInflight.set(raw, job);
      void job.finally(() => aiPhotoInflight.delete(raw));
    }
    const got = await job;
    if (!got) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(503).json({ ok: false, error: 'generation_unavailable' });
      return;
    }
    if (REMOTE_STORE) {
      try {
        const val = `${got.ct}|${got.buf.toString('base64')}`;
        if (val.length < 900000) await redisCmd(['SET', key, val, 'EX', '15552000']); // 180 days
      } catch {
        // cache write failure: still serve the fresh bytes
      }
    }
    res.setHeader('Content-Type', got.ct);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(got.buf);
  });

  // ---- Permanent media store: admin uploads image bytes once, the platform serves them
  // forever from Redis. Used for real restaurant photos (e.g. from a restaurant's own
  // social page) so menus never depend on expiring CDN URLs.
  const MEDIA_ID = /^[a-f0-9]{40}$/;

  app.get('/api/media/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    if (!MEDIA_ID.test(id) || !REMOTE_STORE) {
      res.status(404).json({ ok: false });
      return;
    }
    try {
      const hit = await redisCmd(['GET', `ghazalo:media:v1:${id}`]);
      if (typeof hit !== 'string' || hit.length < 100) {
        res.status(404).json({ ok: false });
        return;
      }
      const sep = hit.indexOf('|');
      res.setHeader('Content-Type', hit.slice(0, sep));
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(Buffer.from(hit.slice(sep + 1), 'base64'));
    } catch {
      res.status(500).json({ ok: false });
    }
  });

  app.post('/api/media', async (req: Request, res: Response) => {
    if (!adminFromReq(req)) {
      res.status(403).json({ ok: false, error: 'admin only' });
      return;
    }
    const body = req.body as { contentType?: string; data?: string };
    const ct = String(body?.contentType || '').split(';')[0].trim().toLowerCase();
    const b64 = String(body?.data || '');
    if (!/^image\/(jpeg|png|webp)$/.test(ct) || !b64 || b64.length > 3_500_000) {
      res.status(400).json({ ok: false, error: 'expected base64 image/jpeg|png|webp under ~2.5MB' });
      return;
    }
    const buf = Buffer.from(b64, 'base64');
    if (buf.length < 1000 || buf.length > 2_500_000) {
      res.status(400).json({ ok: false, error: 'bad image size' });
      return;
    }
    const id = crypto.createHash('sha1').update(buf).digest('hex');
    try {
      if (REMOTE_STORE) await redisCmd(['SET', `ghazalo:media:v1:${id}`, `${ct}|${b64}`]);
      res.json({ ok: true, id, url: `/api/media/${id}`, bytes: buf.length });
    } catch (e) {
      res.status(500).json({ ok: false, error: String(e) });
    }
  });

  app.get('/api/photo-credits', async (req: Request, res: Response) => {
    const urls = String(req.query.urls || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.startsWith('https://'))
      .slice(0, 60);
    const out: Record<string, Record<string, string>> = {};
    const toFetch: Array<[string, string]> = [];
    for (const u of urls) {
      const fn = commonsFileNameFromUrl(u);
      if (!fn) continue;
      const cached = photoCreditsCache.get(fn);
      if (cached && cached.exp > Date.now()) out[u] = cached.credit;
      else toFetch.push([u, fn]);
    }
    const stripHtml = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < toFetch.length; i += 20) {
      const chunk = toFetch.slice(i, i + 20);
      const titles = chunk.map(([, fn]) => `File:${fn}`).join('|');
      const api =
        'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=extmetadata&titles=' +
        encodeURIComponent(titles);
      const data = (await fetchJsonWithTimeout(api, 4000)) as {
        query?: { pages?: Record<string, { title?: string; imageinfo?: Array<{ extmetadata?: Record<string, { value?: string }> }> }> };
      } | null;
      const byTitle = new Map<string, { imageinfo?: Array<{ extmetadata?: Record<string, { value?: string }> }> }>();
      for (const p of Object.values(data?.query?.pages || {})) {
        if (p?.title) byTitle.set(String(p.title), p);
      }
      for (const [u, fn] of chunk) {
        // Commons normalizes titles (underscores to spaces), so try both forms.
        const page = byTitle.get(`File:${fn}`) || byTitle.get(`File:${fn.replace(/_/g, ' ')}`);
        const em = page?.imageinfo?.[0]?.extmetadata || {};
        const credit: Record<string, string> = {
          title: fn.replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ').slice(0, 120),
          artist: stripHtml(String(em?.Artist?.value || '')).slice(0, 120),
          license: String(em?.LicenseShortName?.value || '').slice(0, 60),
          source: 'Wikimedia Commons',
          page: `https://commons.wikimedia.org/wiki/${encodeURIComponent(`File:${fn}`)}`,
        };
        if (!credit.artist && !credit.license) continue;
        photoCreditsCache.set(fn, { credit, exp: Date.now() + 7 * 24 * 3600 * 1000 });
        out[u] = credit;
      }
    }
    res.json({ ok: true, credits: out });
  });


  // ---------- SEO: per-shop server-rendered menu pages, shop index, sitemap ----------
  const escHtml = (v: unknown) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const SEO_ORIGIN = 'https://ghazalo.vercel.app';

  type ShopSeo = {
    slug: string;
    name: string;
    area: string;
    address: string;
    phone: string;
    image: string;
    canonical: string;
    mapUrl: string;
    social: string[];
    categories: string[];
    available: Array<Record<string, unknown>>;
  };

  const seoImageUrl = (v: unknown): string => {
    const u = String(v || '').trim();
    if (!u) return '';
    if (u.startsWith('data:')) return '';
    if (u.startsWith('/')) return `${SEO_ORIGIN}${u}`;
    return u.startsWith('http') ? u : '';
  };

  const seoPhone = (v: unknown): string => {
    const digits = String(v || '').replace(/[^0-9]/g, '');
    if (!digits) return '';
    if (digits.startsWith('00')) return `+${digits.slice(2)}`;
    if (digits.startsWith('0') && digits.length === 11) return `+20${digits.slice(1)}`;
    if (digits.startsWith('20')) return `+${digits}`;
    return digits.length > 10 ? `+${digits}` : digits;
  };

  // Everything the shop page needs for its title, description and structured data.
  const shopSeo = (slug: string, snap: PublicMenuSnapshot): ShopSeo => {
    const shop = (snap.shop || {}) as Record<string, unknown>;
    const branches = (Array.isArray(shop.branches) ? shop.branches : []).filter(
      (b) => b && typeof b === 'object'
    ) as Array<Record<string, unknown>>;
    const main = branches[0] || {};
    const name = String(shop.nameAr || shop.nameEn || slug).trim() || slug;
    const area = String(shop.city || main.city || '').trim();
    const address = String(shop.address || main.address || '').trim();
    const phone = seoPhone(shop.whatsapp || main.phone || shop.phone || '');
    const products = (Array.isArray(snap.products) ? snap.products : []).filter(
      (p) => p && typeof p === 'object'
    ) as Array<Record<string, unknown>>;
    const available = products.filter((p) => p.available !== false && String(p.name || '').trim());
    const categories: string[] = [];
    for (const p of available) {
      const c = String(p.category || '').trim();
      if (c && !categories.includes(c)) categories.push(c);
    }
    const imgCandidates = [
      seoImageUrl(shop.coverImage),
      seoImageUrl(shop.logoUrl),
      ...available.map((p) => seoImageUrl(p.imageUrl)),
    ].filter(Boolean);
    const social = [
      String(shop.facebookUrl || '').trim(),
      String(shop.instagramUrl || '').trim(),
      String(shop.tiktokUrl || '').trim(),
    ].filter((u) => u.startsWith('http'));
    return {
      slug,
      name,
      area,
      address,
      phone,
      image: imgCandidates[0] || `${SEO_ORIGIN}/pwa-512x512.png`,
      canonical: `${SEO_ORIGIN}/menu/${encodeURIComponent(slug)}`,
      mapUrl: String(shop.googleMapsUrl || '').trim(),
      social,
      categories,
      available,
    };
  };

  // Mirrors TRIAL_END_OVERRIDES in src/utils/calculations.ts: a shop-level trial end that wins over
  // the snapshot's own date. Keep the two lists in step.
  const SEO_TRIAL_END_OVERRIDES: Record<string, number> = {
    // Empty on purpose, same as TRIAL_END_OVERRIDES in the app. The old دلع كرشك entry pinned the
    // trial to 2026-12-07 while the shop's own record runs to 2026-12-13, which kept a live menu out
    // of the sitemap and the shop index. An override may only extend a trial, never shorten it.
  };

  // A shop belongs in search results (and in the sitemap and the index) only while a visitor
  // actually gets a menu: it has items, it is not suspended, and its trial or paid period has not
  // run out. Mirrors the app's own gate in src/utils/calculations.ts.
  const shopSeoLive = (snap: PublicMenuSnapshot | undefined): boolean => {
    if (!snap) return false;
    const shop = (snap.shop || {}) as Record<string, unknown>;
    const slug = String(snap.storeSlug || '').trim().toLowerCase();
    const status = String(shop.subscriptionStatus || '').toLowerCase();
    if (status === 'suspended' || status === 'expired' || status === 'blocked' || status === 'cancelled') return false;
    const products = (Array.isArray(snap.products) ? snap.products : []).filter(
      (p) => p && typeof p === 'object'
    ) as Array<Record<string, unknown>>;
    if (!products.some((p) => p.available !== false && String(p.name || '').trim())) return false;
    const paid = status === 'active' || status === 'monthly' || status === 'yearly';
    if (paid) {
      if (shop.approvedByAdmin === false) return false;
      const paidEnd = Number(shop.subscriptionExpiresAt) || 0;
      return !paidEnd || paidEnd > Date.now();
    }
    const trialEnd = Math.max(SEO_TRIAL_END_OVERRIDES[slug] || 0, Number(shop.trialEndsAt) || 0);
    if (trialEnd && Date.now() >= trialEnd) return false;
    return true;
  };

  // Slugs that are not real restaurants and must never be advertised to search engines.
  const NON_LISTED_SLUGS = new Set(['demo']);
  const seoLiveSlugs = (): string[] => {
    const menus = serverRegistry.publicMenus || {};
    return Object.keys(menus)
      .filter((slug) => shopSeoLive(menus[slug]) && !NON_LISTED_SLUGS.has(slug))
      .sort();
  };

  // IndexNow is the open protocol Bing, Yandex, Seznam and Naver use to hear about a new or changed
  // URL within minutes instead of waiting for their next crawl. The key file at public/<key>.txt
  // proves we own the host. Google does not take part in IndexNow, and its old sitemap ping
  // endpoint was retired, so nothing here reaches Google.
  const INDEXNOW_KEY = '8f4c2d1e7b6a49f0a3c5e9d2b7f14a68';
  const pingIndexNow = async (urls: string[]): Promise<void> => {
    const list = urls.filter((u) => u.startsWith(SEO_ORIGIN)).slice(0, 100);
    if (!list.length) return;
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 4000);
      await fetch('https://api.indexnow.org/indexnow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          host: 'ghazalo.vercel.app',
          key: INDEXNOW_KEY,
          keyLocation: `${SEO_ORIGIN}/${INDEXNOW_KEY}.txt`,
          urlList: list,
        }),
        signal: ctl.signal,
      });
      clearTimeout(timer);
    } catch {
      // Best effort only: the sitemap stays the source of truth.
    }
  };

  const buildShopMenuHtml = (slug: string, snap: PublicMenuSnapshot): string => {
    const seo = shopSeo(slug, snap);
    const shop = (snap.shop || {}) as Record<string, unknown>;
    const place = seo.area ? ` في ${seo.area}` : '';
    const itemNames = seo.available.slice(0, 4).map((p) => String(p.name || '').trim()).filter(Boolean);
    const title = `${seo.name}${place} | منيو أونلاين - Ghazalo`;
    const desc =
      `منيو ${seo.name}${place}${seo.address ? ` - ${seo.address}` : ''}: شوف الأصناف والأسعار واطلب أونلاين أو واتساب.` +
      (itemNames.length ? ` من الأصناف: ${itemNames.join('، ')}.` : '');
    const country = String(shop.country || 'EG').trim();
    const countryCode = /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : 'EG';
    const lat = Number(shop.latitude);
    const lng = Number(shop.longitude);
    const hasGeo = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
    const addressLd =
      seo.address || seo.area
        ? {
            '@type': 'PostalAddress',
            ...(seo.address ? { streetAddress: seo.address } : {}),
            ...(seo.area ? { addressLocality: seo.area } : {}),
            addressCountry: countryCode,
          }
        : undefined;
    const imageLd = [seo.image, ...seo.available.map((p) => seoImageUrl(p.imageUrl))]
      .filter(Boolean)
      .slice(0, 6);
    const jsonLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Restaurant',
      '@id': `${seo.canonical}#restaurant`,
      name: seo.name,
      url: seo.canonical,
      image: imageLd.length ? imageLd : [seo.image],
      ...(seo.phone ? { telephone: seo.phone } : {}),
      ...(addressLd ? { address: addressLd } : {}),
      ...(hasGeo ? { geo: { '@type': 'GeoCoordinates', latitude: lat, longitude: lng } } : {}),
      ...(seo.area ? { areaServed: seo.area } : {}),
      ...(seo.mapUrl.startsWith('http') ? { hasMap: seo.mapUrl } : {}),
      ...(seo.social.length ? { sameAs: seo.social } : {}),
      priceRange: 'EGP',
      acceptsReservations: false,
      hasMenu: {
        '@type': 'Menu',
        url: seo.canonical,
        hasMenuSection: seo.categories.slice(0, 20).map((c) => ({
          '@type': 'MenuSection',
          name: c,
          hasMenuItem: seo.available
            .filter((p) => String(p.category || '').trim() === c)
            .slice(0, 40)
            .map((p) => ({
              '@type': 'MenuItem',
              name: String(p.name || ''),
              ...(p.description ? { description: String(p.description).slice(0, 200) } : {}),
              offers: { '@type': 'Offer', price: String(Number(p.price) || 0), priceCurrency: 'EGP' },
            })),
        })),
      },
    };
    const others = seoLiveSlugs()
      .filter((s) => s !== slug)
      .slice(0, 8)
      .map((s) => {
        const other = serverRegistry.publicMenus?.[s];
        const otherName = other ? String((other.shop as Record<string, unknown>)?.nameAr || s) : s;
        return `<a href="/menu/${encodeURIComponent(s)}">${escHtml(otherName)}</a>`;
      })
      .join(' · ');
    let html = INDEX_HTML;
    html = html.replace(/<title>[^<]*<\/title>/, `<title>${escHtml(title)}</title>`);
    html = html.replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${escHtml(desc)}" />`);
    html = html.replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${escHtml(title)}" />`);
    html = html.replace(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${escHtml(desc)}" />`);
    html = html.replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${seo.canonical}" />`);
    html = html.replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${escHtml(seo.image)}" />`);
    html = html.replace(/<meta property="og:type" content="[^"]*" \/>/, '<meta property="og:type" content="restaurant" />');
    // One canonical only: the shell's own home canonical must be replaced, not kept next to ours.
    html = html.replace(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${seo.canonical}" />`);
    const inject =
      `<meta name="twitter:title" content="${escHtml(title)}" />\n` +
      `<meta name="twitter:description" content="${escHtml(desc)}" />\n` +
      `<meta name="twitter:image" content="${escHtml(seo.image)}" />\n` +
      `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>\n</head>`;
    html = html.replace('</head>', inject);
    // A crawlable footer link back to the shop index, so no shop page is a dead end.
    const nav =
      `<noscript><div dir="rtl" style="font-family:Cairo,Arial,sans-serif;padding:16px;text-align:center;color:#4B5B52">` +
      `<a href="/restaurants" style="color:#15803D;font-weight:700">كل المطاعم على غزالو</a>` +
      (others ? `<div style="margin-top:8px;font-size:13px">${others}</div>` : '') +
      `</div></noscript>\n</body>`;
    html = html.replace('</body>', nav);
    return html;
  };

  const buildShopIndexHtml = (): string => {
    const menus = serverRegistry.publicMenus || {};
    const slugs = seoLiveSlugs();
    const rows = slugs.map((slug) => {
      const snap = menus[slug] as PublicMenuSnapshot;
      const seo = shopSeo(slug, snap);
      return { seo, count: seo.available.length };
    });
    const total = rows.reduce((n, r) => n + r.count, 0);
    const shopWord = rows.length === 1 ? 'مطعم واحد' : rows.length === 2 ? 'مطعمين' : `${rows.length} مطاعم`;
    const title = `دليل مطاعم غزالو — منيو إلكتروني لـ${shopWord}`;
    const desc = `دليل المطاعم المسجلة على غزالو: ${shopWord} و${total} صنف بأسعار محدثة. اختار المطعم وشوف المنيو واطلب أونلاين أو على واتساب.`;
    const canonical = `${SEO_ORIGIN}/restaurants`;
    const cards = rows
      .map((r) => {
        const place = r.seo.area ? `<span class="area">${escHtml(r.seo.area)}</span>` : '';
        const addr = r.seo.address ? `<p class="addr">${escHtml(r.seo.address)}</p>` : '';
        return (
          `<a class="card" href="/menu/${encodeURIComponent(r.seo.slug)}">` +
          `<strong>${escHtml(r.seo.name)}</strong>${place}` +
          addr +
          `<span class="count">${r.count} صنف على المنيو</span>` +
          `<span class="go">شوف المنيو ←</span>` +
          `</a>`
        );
      })
      .join('\n');
    const itemList = {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'مطاعم غزالو',
      numberOfItems: rows.length,
      itemListElement: rows.map((r, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: r.seo.name,
        url: r.seo.canonical,
      })),
    };
    const crumbs = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'غزالو', item: `${SEO_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'المطاعم', item: canonical },
      ],
    };
    return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escHtml(title)}</title>
<meta name="description" content="${escHtml(desc)}" />
<meta name="robots" content="index, follow" />
<link rel="canonical" href="${canonical}" />
<meta property="og:type" content="website" />
<meta property="og:title" content="${escHtml(title)}" />
<meta property="og:description" content="${escHtml(desc)}" />
<meta property="og:url" content="${canonical}" />
<meta property="og:image" content="${SEO_ORIGIN}/pwa-512x512.png" />
<link rel="icon" type="image/png" sizes="192x192" href="/pwa-192x192.png" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet" />
<script type="application/ld+json">${JSON.stringify(itemList)}</script>
<script type="application/ld+json">${JSON.stringify(crumbs)}</script>
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#F6FBF7;color:#14201A;font-family:Cairo,Arial,sans-serif}
  header{background:#15803D;color:#fff;padding:28px 18px 22px;text-align:center}
  header h1{margin:0 0 6px;font-size:22px;line-height:1.5}
  header p{margin:0;font-size:14px;opacity:.92;line-height:1.7}
  main{max-width:820px;margin:0 auto;padding:18px 14px 40px}
  .grid{display:grid;gap:12px;grid-template-columns:1fr}
  @media(min-width:640px){.grid{grid-template-columns:1fr 1fr}}
  .card{display:block;background:#fff;border:1px solid #DCEBE1;border-radius:16px;padding:14px 16px;text-decoration:none;color:inherit;box-shadow:0 1px 2px rgba(20,32,26,.05)}
  .card strong{display:block;font-size:17px;color:#14201A;margin-bottom:4px}
  .card .area{display:inline-block;font-size:12px;color:#15803D;background:#DCFCE7;border-radius:999px;padding:2px 10px;margin-bottom:6px}
  .card .addr{margin:0 0 8px;font-size:12.5px;color:#4B5B52;line-height:1.6}
  .card .count{display:block;font-size:12.5px;color:#6B7C72;margin-bottom:8px}
  .card .go{font-size:13px;font-weight:700;color:#15803D}
  footer{text-align:center;font-size:12.5px;color:#4B5B52;padding:10px 16px 30px}
  footer a{color:#15803D;font-weight:700;text-decoration:none}
  .empty{background:#fff;border:1px dashed #CFE3D5;border-radius:16px;padding:24px;text-align:center;color:#4B5B52}
</style>
</head>
<body>
<header>
  <h1>مطاعم غزالو</h1>
  <p>${shopWord} بمنيو إلكتروني محدث و${total} صنف بأسعاره. اختار المطعم واطلب أونلاين أو على واتساب.</p>
</header>
<main>
  ${rows.length ? `<div class="grid">${cards}</div>` : '<div class="empty">لسه مفيش مطاعم منشورة على غزالو.</div>'}
</main>
<footer>
  <a href="/">غزالو — منيو إلكتروني وكاشير للمطاعم</a>
</footer>
</body>
</html>`;
  };

  const buildShopNotFoundHtml = (): string =>
    INDEX_HTML.replace(/<title>[^<]*<\/title>/, '<title>المنيو غير موجود - Ghazalo</title>')
      .replace(/<meta name="description" content="[^"]*" \/>/, '<meta name="description" content="الصفحة اللي بتدور عليها مش موجودة على غزالو." />')
      .replace(/<meta name="robots" content="index, follow" \/>/, '<meta name="robots" content="noindex, follow" />')
      .replace(/<link rel="canonical" href="[^"]*" \/>/, '');

  // /menu, /restaurants and /sitemap.xml bypass the /api middleware, so a cold instance served an
  // empty registry. Load it first.
  app.use(['/menu', '/restaurants', '/sitemap.xml'], async (_req: Request, _res: Response, next) => {
    await refreshRegistryFromRemote();
    next();
  });

  // Per-shop menu page with crawler-ready meta. Humans get the same SPA shell.
  app.get('/menu/:slug', (req: Request, res: Response) => {
    const slug = normalizeSlugServer(String(req.params.slug || ''));
    const snap = slug ? serverRegistry.publicMenus?.[slug] : undefined;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (!snap) {
      res.status(404).send(buildShopNotFoundHtml());
      return;
    }
    res.send(buildShopMenuHtml(slug, snap));
  });

  // Public index of every live shop: plain server-rendered HTML so crawlers (and people with JS
  // off) see real links to each menu instead of an app shell.
  app.get('/restaurants', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
    res.send(buildShopIndexHtml());
  });

  // Login and signup are the same app shell, but each URL gets its own title and description in the
  // HTML itself, so Google does not see the landing page's meta on every route.
  type ShellMeta = { title: string; desc: string; robots: string; canonical?: string };
  const buildShellHtml = (m: ShellMeta): string => {
    let html = INDEX_HTML;
    html = html.replace(/<title>[^<]*<\/title>/, `<title>${escHtml(m.title)}</title>`);
    html = html.replace(
      /<meta name="description" content="[^"]*" \/>/,
      `<meta name="description" content="${escHtml(m.desc)}" />`
    );
    html = html.replace(
      /<meta property="og:title" content="[^"]*" \/>/,
      `<meta property="og:title" content="${escHtml(m.title)}" />`
    );
    html = html.replace(
      /<meta property="og:description" content="[^"]*" \/>/,
      `<meta property="og:description" content="${escHtml(m.desc)}" />`
    );
    html = html.replace(
      /<meta name="robots" content="[^"]*" \/>/,
      `<meta name="robots" content="${m.robots}" />`
    );
    if (m.canonical) {
      html = html.replace(
        /<meta property="og:url" content="[^"]*" \/>/,
        `<meta property="og:url" content="${m.canonical}" />`
      );
      html = html.replace(
        /<link rel="canonical" href="[^"]*" \/>/,
        `<link rel="canonical" href="${m.canonical}" />`
      );
    }
    return html;
  };

  const SHELL_PAGES: Record<string, ShellMeta> = {
    '/login': {
      title: 'تسجيل الدخول | غزالو — منيو إلكتروني وكاشير',
      desc: 'ادخل على حساب مطعمك في غزالو بالجيميل أو رقم الموبايل، وتابع منيوك وطلباتك والكاشير من أي جهاز.',
      robots: 'index, follow',
      canonical: `${SEO_ORIGIN}/login`,
    },
    '/signup': {
      title: 'أنشئ منيو مطعمك مجاناً — تجربة 48 ساعة | غزالو',
      desc: 'سجّل مطعمك على غزالو في دقايق: منيو إلكتروني برابط وQR، طلبات على واتساب، وكاشير — تجربة 48 ساعة بدون بطاقة بنكية.',
      robots: 'index, follow',
      canonical: `${SEO_ORIGIN}/signup`,
    },
  };

  for (const [shellPath, shellMeta] of Object.entries(SHELL_PAGES)) {
    app.get([shellPath, `${shellPath}/`], (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
      res.send(buildShellHtml(shellMeta));
    });
  }

  app.get('/sitemap.xml', (_req: Request, res: Response) => {
    const base = SEO_ORIGIN;
    const urls: Array<{ loc: string; lastmod?: number; priority?: string }> = [
      { loc: `${base}/`, priority: '1.0' },
      { loc: `${base}/restaurants`, priority: '0.9' },
      { loc: `${base}/signup`, priority: '0.8' },
      { loc: `${base}/login`, priority: '0.5' },
    ];
    const menus = serverRegistry.publicMenus || {};
    for (const slug of seoLiveSlugs()) {
      urls.push({ loc: `${base}/menu/${encodeURIComponent(slug)}`, lastmod: menus[slug]?.updatedAt, priority: '0.8' });
    }
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      urls
        .map(
          (u) =>
            '  <url><loc>' + escHtml(u.loc) + '</loc>' +
            (u.lastmod ? `<lastmod>${new Date(u.lastmod).toISOString().slice(0, 10)}</lastmod>` : '') +
            '<changefreq>daily</changefreq>' +
            (u.priority ? `<priority>${u.priority}</priority>` : '') +
            '</url>'
        )
        .join('\n') +
      '\n</urlset>\n';
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=120');
    res.send(xml);
  });

  // Shops owned by the signed-in Firebase account that live only in the server store
  // (created through the local fallback when Firestore refused the write). Lets a returning
  // owner land on their dashboard instead of the signup wizard.
  app.get('/api/my-shops', async (req: Request, res: Response) => {
    const fb = await firebaseIdentityFromReq(req);
    if (!fb) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
    const menus = serverRegistry.publicMenus || {};
    const out: Array<{ shop: unknown; products: unknown[]; updatedAt: number }> = [];
    for (const [slug, snap] of Object.entries(menus)) {
      const owner = String((snap?.shop as Record<string, unknown>)?.ownerId || '');
      const cred = serverRegistry.stores[slug];
      const credEmail = String(cred?.email || '').toLowerCase();
      if (
        owner === fb.uid ||
        (fb.verified && fb.email && credEmail && credEmail === fb.email)
      ) {
        out.push({ shop: snap.shop, products: Array.isArray(snap.products) ? snap.products : [], updatedAt: snap.updatedAt || 0 });
      }
    }
    out.sort((a, b) => b.updatedAt - a.updatedAt);
    res.json({ ok: true, shops: out.slice(0, 10) });
  });

  app.get('/api/public-stores/:slug', async (req: Request, res: Response) => {
    const rawSlug = decodeURIComponent(String(req.params.slug || '')).trim().toLowerCase();
    const norm = normalizeSlugServer(rawSlug);
    const menus = serverRegistry.publicMenus || {};
    const direct =
      (norm && menus[norm]) ||
      menus[rawSlug] ||
      Object.values(menus).find(
        (m) =>
          (norm && m.storeSlug.toLowerCase() === norm) ||
          m.storeSlug.toLowerCase() === rawSlug ||
          m.shopId.toLowerCase() === rawSlug
      );
    if (direct) {
      res.json({
        ok: true,
        found: true,
        shop: direct.shop,
        products: proxyProductsAiPhotos(direct.products),
        updatedAt: direct.updatedAt,
      });
      return;
    }
    const cred = Object.values(serverRegistry.stores || {}).find(
      (s) =>
        (norm && s.storeSlug.toLowerCase() === norm) ||
        s.storeSlug.toLowerCase() === rawSlug ||
        s.shopId.toLowerCase() === rawSlug
    );
    if (cred) {
      res.json({
        ok: true,
        found: true,
        shop: {
          id: cred.shopId,
          ownerId: `owner-${cred.storeSlug}`,
          storeSlug: cred.storeSlug,
          nameAr: cred.nameAr,
          nameEn: cred.storeSlug,
          country: 'مصر',
          acceptOrders: true,
          isOpen: true,
          subscriptionStatus: 'trial',
          whatsapp: cred.phone || '',
        },
        products: [],
      });
      return;
    }
    // A permanently deleted restaurant: tell the menu page so it stops serving cached or Firestore copies.
    let deleted = deletedRegistryKeys.has(rawSlug) || (norm ? deletedRegistryKeys.has(norm) : false);
    if (!deleted && REMOTE_STORE) {
      try {
        for (const k of [rawSlug, norm].filter(Boolean)) {
          const sc = await redisCmd(['ZSCORE', 'ghazalo:tomb:v1', k]);
          if (sc !== null && sc !== undefined) { deleted = true; break; }
        }
      } catch { /* best effort */ }
    }
    res.json({ ok: true, found: false, ...(deleted ? { deleted: true } : {}) });
  });

  app.post('/api/public-stores', async (req: Request, res: Response) => {
    const body = req.body as {
      shop?: Record<string, unknown>;
      products?: Record<string, unknown>[];
    };
    const shopObj = body?.shop;
    if (!shopObj || typeof shopObj !== 'object') {
      res.status(400).json({ ok: false, error: 'Missing shop payload' });
      return;
    }
    const rawSlug = String(shopObj.storeSlug || shopObj.nameEn || shopObj.nameAr || shopObj.id || '');
    const storeSlug = normalizeSlugServer(rawSlug) || String(shopObj.id || '').trim().toLowerCase();
    const shopId = String(shopObj.id || storeSlug).trim();
    if (!storeSlug || !shopId) {
      res.status(400).json({ ok: false, error: 'Missing storeSlug' });
      return;
    }
    if (await overLimit('pubstore', getClientIp(req), 60, 600)) {
      res.status(429).json({ ok: false, error: 'محاولات كثيرة. حاول لاحقاً.' });
      return;
    }
    if (JSON.stringify(shopObj).length > 600_000) {
      res.status(413).json({ ok: false, error: 'payload too large' });
      return;
    }
    const menus = serverRegistry.publicMenus || {};
    const existing = menus[storeSlug];
    // Registry (server-account) shops: only the owner (merchant token) or admin may write.
    // Other shops: an existing snapshot can only be updated by the same shop id.
    const isAdminReq = adminFromReq(req);
    const reqMerchantShop = await merchantShopId(req);
    if (serverRegistry.stores[storeSlug] && !isAdminReq && reqMerchantShop !== storeSlug && reqMerchantShop !== shopId) {
      // No merchant JWT - accept the Firebase-signed-in owner instead:
      // verified account email matching the registry record, or the uid that
      // owns the existing snapshot.
      const fb = await firebaseIdentityFromReq(req);
      const regEmail = String(serverRegistry.stores[storeSlug]?.email || '').toLowerCase();
      const fbOk =
        !!fb &&
        ((fb.verified && !!regEmail && fb.email === regEmail) ||
          (!!existing && String((existing.shop as Record<string, unknown>)?.ownerId || '') === fb.uid));
      if (!fbOk) {
        res.status(401).json({ ok: false, error: 'unauthorized' });
        return;
      }
    }
    if (existing && !serverRegistry.stores[storeSlug] && existing.shopId !== shopId) {
      res.status(409).json({ ok: false, error: 'slug taken' });
      return;
    }
    const incomingProducts = Array.isArray(body.products) ? body.products.slice(0, 400) : existing?.products || [];
    // Every menu item should be able to show a realistic image of exactly that dish.
    // Items with no photo at all get a dish-matched AI photo URL here (same logic the
    // menu extractor uses); the bytes are generated once and cached below, and the
    // public read path serves them through /api/ai-photo so visitors never hit the
    // pollinations free-limit placeholder.
    for (const p of incomingProducts) {
      if (!p || typeof p !== 'object') continue;
      const img = String((p as Record<string, unknown>).imageUrl || '').trim();
      if (!img) {
        const rec = p as Record<string, unknown>;
        rec.imageUrl = buildAiFoodPhotoUrl(String(rec.photoQuery || ''), String(rec.name || ''), String(rec.category || ''));
      }
    }
    // Menu order the owner set from the source menu (menuOrderMode 'source') is the id order of the
    // extracted PDF, so sort by product id here: any later sync built from Firestore then keeps it.
    const sourceOrder = String(
      (shopObj as Record<string, unknown>).menuOrderMode ??
        ((existing?.shop as Record<string, unknown>)?.menuOrderMode ?? '')
    ) === 'source';
    if (sourceOrder) {
      const idNum = (p: Record<string, unknown>) => parseInt(String(p?.id || '').replace(/[^0-9]/g, ''), 10) || 0;
      incomingProducts.sort((a, b) => idNum(a as Record<string, unknown>) - idNum(b as Record<string, unknown>));
      // The menu renders by sortOrder, so renumber it to the sorted position; otherwise a save
      // built from Firestore (which carries old sortOrder values) would shuffle the display order.
      for (let i = 0; i < incomingProducts.length; i += 1) {
        (incomingProducts[i] as Record<string, unknown>).sortOrder = i;
      }
    }
    const now = Date.now();
    // Owner settings that Firestore-owned shops can't store (their rules reject unknown fields) only
    // live in this snapshot. A later sync built from the Firestore record omits them, so keep the
    // saved values whenever the incoming shop doesn't carry them. An explicit value (even []) wins.
    const keptSettings: Record<string, unknown> = {};
    if (existing?.shop) {
      const prev = existing.shop as Record<string, unknown>;
      for (const k of ['deliveryAreas', 'deliveryGovernorate', 'vodafoneCashNumber', 'requireWhatsappConfirm', 'waConfirmOptOut', 'menuOrderMode', 'deliveryByArea']) {
        if ((shopObj[k] === undefined || shopObj[k] === null) && prev[k] !== undefined && prev[k] !== null) keptSettings[k] = prev[k];
      }
      // Only restore when the incoming shop doesn't carry the field at all. An explicit empty string means the owner cleared it.
      const prevWa = String(prev.whatsapp ?? '').trim();
      if ((shopObj.whatsapp === undefined || shopObj.whatsapp === null) && prevWa) keptSettings.whatsapp = prevWa;
    }
    const snapshot: PublicMenuSnapshot = {
      shopId,
      storeSlug,
      shop: {
        ...shopObj,
        ...keptSettings,
        id: shopId,
        storeSlug,
      },
      products: incomingProducts,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    serverRegistry.publicMenus = {
      ...menus,
      [storeSlug]: snapshot,
    };
    if (serverRegistry.stores[storeSlug] && typeof shopObj.nameAr === 'string' && shopObj.nameAr.trim()) {
      serverRegistry.stores[storeSlug] = {
        ...serverRegistry.stores[storeSlug],
        nameAr: shopObj.nameAr.trim().slice(0, 120),
        updatedAt: now,
      };
    }
    persistRegistryState(serverRegistry);
    // A menu just went live or changed: tell the IndexNow engines straight away. Google has no ping
    // endpoint any more and learns about the page from the sitemap and the shop index on its next
    // crawl. Fire and forget, so a search-engine hiccup can never delay or break a merchant's save.
    void pingIndexNow([
      `${SEO_ORIGIN}/menu/${encodeURIComponent(storeSlug)}`,
      `${SEO_ORIGIN}/sitemap.xml`,
      `${SEO_ORIGIN}/restaurants`,
    ]);
    // Warm the AI photo cache for this menu's pollinations images: each self-call lands
    // on a (usually different) serverless instance with its own egress IP, so generations
    // run in parallel despite pollinations' per-IP free limit. Bounded hard so the save
    // always responds in time; anything left uncached is generated on first view by
    // /api/ai-photo, and the storefront falls back to its clean icon card on a 503.
    try {
      const toWarm = Array.from(
        new Set(
          incomingProducts
            .map((p) => String((p as Record<string, unknown>).imageUrl || ''))
            .filter((u) => u.includes('image.pollinations.ai/prompt/'))
        )
      );
      if (toWarm.length > 0 && REMOTE_STORE) {
        const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
        const proto = String(req.headers['x-forwarded-proto'] || 'https');
        if (host) {
          const base = `${proto}://${host}`;
          const deadline = Date.now() + 34000;
          let pending = toWarm;
          while (pending.length > 0 && Date.now() < deadline) {
            const batch = pending.slice(0, 12);
            const results = await Promise.allSettled(
              batch.map((u) =>
                fetch(`${base}/api/ai-photo?u=${encodeURIComponent(u)}`, {
                  signal: AbortSignal.timeout(20000),
                }).then((r) => r.ok)
              )
            );
            const doneSet = new Set(batch.filter((_, i) => results[i].status === 'fulfilled' && results[i].value));
            pending = pending.filter((u) => !doneSet.has(u));
            if (pending.length > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 2500));
          }
        }
      }
    } catch {
      // best effort: warming failures never affect the save
    }
    let notifyResult: string | undefined;
    if (!existing) {
      // New-shop notify email. Bounded hard so a slow Resend/Redis call can never
      // time out the menu upload: the email fetch self-aborts at 5s and this race
      // caps the whole block. It must finish BEFORE the response, because the
      // serverless runtime freezes post-response work.
      try {
        let result: string;
        if (await overLimit('regmail-v2', 'all', 30, 3600)) {
          result = 'rate-limited';
          console.log(`[notify] skipped by rate limit slug=${storeSlug}`);
        } else {
          const cred = serverRegistry.stores[storeSlug];
          result = await Promise.race([
            notifyNewShopByEmail({
              nameAr: String(shopObj.nameAr || cred?.nameAr || storeSlug).slice(0, 120),
              slug: storeSlug,
              phone: String(shopObj.whatsapp || shopObj.whatsappPhone || cred?.phone || '').slice(0, 40),
              email: String(cred?.email || '').slice(0, 200),
              city: String(shopObj.city || '').slice(0, 80),
            }),
            new Promise<string>((r) => setTimeout(() => r('race-timeout'), 6000)),
          ]);
        }
        notifyResult = result;
        if (serverRegistry.stores[storeSlug]) {
          serverRegistry.stores[storeSlug] = {
            ...serverRegistry.stores[storeSlug],
            lastNotify: { at: Date.now(), result },
          };
          persistRegistryState(serverRegistry);
        }
      } catch (e) {
        notifyResult = `threw:${e instanceof Error ? e.message.slice(0, 60) : String(e).slice(0, 60)}`;
        // best effort: notification failures never affect the signup
      }
    }
    res.json({ ok: true, storeSlug, ...(notifyResult ? { notify: notifyResult } : {}) });
  });

  app.post('/api/ai/extract-menu', async (req: Request, res: Response) => {
    const requestStartTs = Date.now();
    try {
      if (await overLimit('ai-extract', getClientIp(req), 80, 3600)) {
        res.status(429).json({ error: 'تم الوصول للحد الأقصى لاستخراج المنيو. حاول بعد ساعة.' });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'مفتاح Gemini API غير متوفر في إعدادات الخادم (Secrets). يرجى إضافته للمتابعة.',
        });
        return;
      }

      const body = (req.body || {}) as ExtractMenuRequestBody;
      const { fileName, mimeType, base64Data, textContent, files, businessName, language } = body;
      const withPhotos = body.withPhotos !== false;
      const inputFiles: ExtractMenuFileInput[] =
        Array.isArray(files) && files.length > 0
          ? files
          : base64Data || textContent
            ? [{ fileName, mimeType, base64Data, textContent }]
            : [];

      const cleanBase64 = (raw?: string): string =>
        String(raw || '')
          .replace(/^data:[^;]+;base64,/i, '')
          .replace(/\s+/g, '')
          .trim();

      const normalizeMime = (rawMime?: string, fName?: string): string => {
        const lowerMime = String(rawMime || '').trim().toLowerCase();
        if (lowerMime === 'image/jpg') return 'image/jpeg';
        if (
          lowerMime === 'image/jpeg' ||
          lowerMime === 'image/png' ||
          lowerMime === 'image/webp' ||
          lowerMime === 'image/gif' ||
          lowerMime === 'image/heic' ||
          lowerMime === 'image/heif' ||
          lowerMime === 'application/pdf'
        ) {
          return lowerMime;
        }
        const lowerName = String(fName || '').toLowerCase();
        if (lowerName.endsWith('.pdf')) return 'application/pdf';
        if (lowerName.endsWith('.png')) return 'image/png';
        if (lowerName.endsWith('.webp')) return 'image/webp';
        if (lowerName.endsWith('.gif')) return 'image/gif';
        return 'image/jpeg';
      };

      const validFiles = inputFiles
        .map((f) => ({
          fileName: f.fileName,
          mimeType: normalizeMime(f.mimeType, f.fileName),
          base64Data: cleanBase64(f.base64Data),
          textContent: f.textContent ? String(f.textContent).trim() : '',
        }))
        .filter((f) => Boolean(f.base64Data || f.textContent));

      if (validFiles.length === 0) {
        res.status(400).json({ error: 'يرجى رفع صورة أو أكثر للمنيو أو ملف PDF أو Excel أولاً.' });
        return;
      }

      const fileNamesList = validFiles.map((f, i) => f.fileName || `صفحة ${i + 1}`).join('، ');
      const promptText = `اقرأ واستخرج كل الأقسام والأصناف والأسعار من المنيو (${fileNamesList}) لنشاط "${businessName || 'متجر'}" (${language || 'العربية'}).
أرجع sections مرتبة (العروض ثم الرئيسية والمشويات ثم الساندوتشات ثم الإضافات والحلويات والمشروبات).
سمّ كل قسم باسمه المطبوع في المنيو بالظبط (مثلاً "صواني المشاوي" غير "صواني المندي")، وممنوع تدمج قسمين في قسم واحد أو تخترع اسم قسم غير موجود.
كل سطر في rows هو كائن بالحقول:
n = الاسم (إجباري), p = السعر (رقم أو 0), o = الخيارات مفصولة بـ / (إن وجدت), d = الوصف, img = وصف إنجليزي قصير لصورة الطبق (إجباري دائماً): 3-6 كلمات إنجليزية تصف الطبق الحقيقي كما يظهر في الصور.
d: انسخ حرفياً أي سطر مطبوع تحت اسم الصنف أو بجواره يصف مكوناته (مثل مكونات الصواني: "¼ فرخة + ¼ كفتة + 1 حواوشي + أرز + سلطات"). لو مفيش سطر وصف مطبوع سيب d فاضي، وممنوع تخترع وصفاً من عندك.
الأصناف متعددة الأسعار (مهم جداً): لو الصنف له أكثر من سعر مطبوع لأحجام أو أوزان مختلفة (مثل ربع / نص / كيلو أو صغير / وسط / كبير)، اكتب كل حجم مع سعره في o بهذا الشكل بالظبط: "ربع - 250 / نص - 500 / كيلو - 1000"، واكتب في p سعر أصغر حجم. ممنوع تسقط أي سعر مطبوع.
أمثلة لقيم img: grilled kofta skewers, stuffed vine leaves, fried tilapia plate, tahini sauce bowl, grilled whole chicken, green salad, beef steak, om ali dessert, mango kunafa, grilled lamb chops, fried shrimp.
مثال لسطر متعدد الأسعار: {"n":"ريش ضاني","p":"250","o":"ربع - 250 / نص - 500 / كيلو - 1000","d":"","img":"grilled lamb chops"}
مثال لسطر له وصف: {"n":"صينية السعادة","p":"400","o":"","d":"¼ فرخة + ¼ كفتة + ¼ سجق + ¼ ممبار + أرز + سلطات","img":"mixed grill tray"}
صور المنيو الحقيقية: لو القسم فيه صورة حقيقية للأكل مطبوعة في المنيو (صورة صينية أو طبق أو وجبة جنب أو فوق أسماء القسم)، أضفها في ph كعنصر: {"pg": رقم الصفحة بداية من 0 بترتيب الملفات, "box":[ymin,xmin,ymax,xmax] إحداثيات من 0 لـ 1000 تحيط الصورة المطبوعة فقط بدون أي نص, "of": اسم صنف واحد مطبوع بالظبط (مش اسم القسم) للصنف اللي الصورة بتمثله أو الأقرب لها}. لو مفيش صورة للقسم سيب ph فاضي.
الفروع والعناوين: لو المنيو فيه عنوان مطبوع لفرع أو أكثر (عنوان شارع أو مول أو منطقة)، اكتب كل فرع في branches بالحقول: address = العنوان فقط كما هو مطبوع بدون أي أرقام تليفون ولا اسم المطعم، name و city سيبهم فاضيين. ممنوع تخترع عنواناً أو فرعاً غير مطبوع، ولو مفيش عنوان مطبوع سيب branches فاضي. لا تعتبر رقم الواتساب أو الطلب العام فرعاً.
لا تكتب وصفاً من عندك ولا تخترع أسعاراً (لو بدون سعر اكتب 0). لو سعر صنف مش واضح اكتب 0 ومتتحذفش الصنف.`;

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      for (const f of validFiles) {
        if (f.base64Data && f.mimeType) {
          parts.push({
            inlineData: {
              mimeType: f.mimeType,
              data: f.base64Data,
            },
          });
        }
        if (f.textContent) {
          parts.push({
            text: `جدول المنيو (${f.fileName || 'Excel'}):\n${f.textContent.slice(0, 50000)}`,
          });
        }
      }
      parts.push({ text: promptText });

      const extractResponseSchema = {
        type: Type.OBJECT,
        properties: {
          branches: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                city: { type: Type.STRING },
                address: { type: Type.STRING },
                phone: { type: Type.STRING },
              },
              required: ['name', 'address'],
            },
          },
          sections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                cat: { type: Type.STRING },
                isOffer: { type: Type.BOOLEAN },
                ph: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      pg: { type: Type.INTEGER },
                      box: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                      of: { type: Type.STRING },
                    },
                    required: ['pg', 'box', 'of'],
                  },
                },
                rows: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      n: { type: Type.STRING },
                      p: { type: Type.STRING },
                      o: { type: Type.STRING },
                      d: { type: Type.STRING },
                      img: { type: Type.STRING },
                    },
                    required: ['n', 'p', 'img'],
                  },
                },
              },
              required: ['cat', 'rows'],
            },
          },
        },
        required: ['sections'],
      };

      const withModelTimeout = <T,>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> =>
        new Promise<T>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`MODEL_TIMEOUT_${label}`)), timeoutMs);
          promise.then(
            (val) => {
              clearTimeout(timer);
              resolve(val);
            },
            (err) => {
              clearTimeout(timer);
              reject(err);
            }
          );
        });

      let thinkingUnsupported = false;
      const callExtractModel = async (
        modelName: string,
        timeoutMs: number,
        thinkingLevel?: ThinkingLevel
      ): Promise<string> => {
        const genConfig = (tl?: ThinkingLevel) => ({
          systemInstruction:
            'Fast accurate Arabic & English restaurant menu extractor. Output compact valid JSON matching schema immediately.',
          temperature: 0.1,
          maxOutputTokens: 4096,
          responseMimeType: 'application/json' as const,
          responseSchema: extractResponseSchema,
          ...(tl ? { thinkingConfig: { thinkingLevel: tl } } : {}),
        });
        let response;
        try {
          response = await withModelTimeout(
            ai.models.generateContent({
              model: modelName,
              contents: { parts },
              config: genConfig(thinkingLevel),
            }),
            timeoutMs,
            modelName
          );
        } catch (firstErr: unknown) {
          // Some models reject a thinking level; retry once without it.
          const m = (firstErr instanceof Error ? firstErr.message : String(firstErr || '')).toLowerCase();
          if (thinkingLevel && m.includes('thinking level')) {
            thinkingUnsupported = true;
            response = await withModelTimeout(
              ai.models.generateContent({
                model: modelName,
                contents: { parts },
                config: genConfig(undefined),
              }),
              timeoutMs,
              modelName
            );
          } else {
            throw firstErr;
          }
        }
        const textOut = response.text;
        if (!textOut || !textOut.trim()) {
          const finishReason = String(response.candidates?.[0]?.finishReason || '');
          if (finishReason === 'SAFETY' || finishReason === 'RECITATION' || finishReason === 'PROHIBITED_CONTENT') {
            throw new Error('IMAGE_BLOCKED_SAFETY');
          }
          throw new Error('EMPTY_MODEL_RESPONSE');
        }
        return textOut;
      };

      const isTransientAiError = (err: unknown): boolean => {
        const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
        return (
          msg.includes('503') ||
          msg.includes('502') ||
          msg.includes('504') ||
          msg.includes('unavailable') ||
          msg.includes('high demand') ||
          msg.includes('overloaded') ||
          msg.includes('429') ||
          msg.includes('resource_exhausted') ||
          msg.includes('not_found') ||
          msg.includes('404') ||
          msg.includes('timeout') ||
          msg.includes('timed out') ||
          msg.includes('aborted') ||
          msg.includes('fetch failed') ||
          msg.includes('econnreset') ||
          msg.includes('empty_model_response')
        );
      };

      const attemptChain: Array<{
        model: string;
        timeoutMs: number;
        thinkingLevel?: ThinkingLevel;
        delayBeforeMs?: number;
      }> = [
        { model: 'gemini-3.1-flash-lite', timeoutMs: 14000, thinkingLevel: ThinkingLevel.MINIMAL },
        { model: 'gemini-4-hydrogen', timeoutMs: 22000, thinkingLevel: ThinkingLevel.MINIMAL, delayBeforeMs: 150 },
        { model: 'gemini-3.1-flash-lite', timeoutMs: 16000, thinkingLevel: ThinkingLevel.MINIMAL, delayBeforeMs: 300 },
      ];

      let responseRawText = '';
      let lastAiError: unknown = null;
      const attemptTrace: string[] = [];

      for (const step of attemptChain) {
        try {
          if (step.delayBeforeMs) {
            await new Promise((r) => setTimeout(r, step.delayBeforeMs));
          }
          responseRawText = await callExtractModel(
            step.model,
            step.timeoutMs,
            thinkingUnsupported ? undefined : step.thinkingLevel
          );
          attemptTrace.push(`${step.model}:ok`);
          lastAiError = null;
          break;
        } catch (err: unknown) {
          lastAiError = err;
          const shortErr = err instanceof Error ? err.message.slice(0, 180) : String(err).slice(0, 180);
          attemptTrace.push(`${step.model}:err(${shortErr.slice(0, 60)})`);
          console.warn(`[extract-menu] model=${step.model} error:`, shortErr);
          if (!isTransientAiError(err)) {
            throw err;
          }
        }
      }

      res.setHeader('X-Extract-Models', attemptTrace.join(' | ').slice(0, 500));
      if (lastAiError) {
        throw lastAiError;
      }

      interface RawMenuSection {
        cat?: string;
        isOffer?: boolean;
        ph?: Array<{ pg?: number; box?: number[]; of?: string }>;
        rows?: Array<string | Record<string, unknown>>;
      }
      interface RawMenuItem {
        name: string;
        category: string;
        price: number;
        description?: string;
        photoQuery?: string;
        variants?: string[];
        isOffer?: boolean;
        offerLabel?: string;
      }
      interface RawParsedMenu {
        categories?: string[];
        items?: RawMenuItem[];
        sections?: RawMenuSection[];
        branches?: Array<Record<string, unknown>>;
      }

      const parseExtractedMenuJson = (rawInput: string): RawParsedMenu => {
        let cleaned = (rawInput || '{}')
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();

        const firstBrace = cleaned.indexOf('{');
        const lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          cleaned = cleaned.slice(firstBrace, lastBrace + 1);
        }

        try {
          return JSON.parse(cleaned || '{}') as RawParsedMenu;
        } catch {
          // Salvage balanced section objects from truncated responses
          const secIdx = cleaned.indexOf('"sections"');
          const arrStart = secIdx >= 0 ? cleaned.indexOf('[', secIdx) : -1;
          const salvagedSections: RawMenuSection[] = [];

          if (arrStart >= 0) {
            let inStr = false;
            let escaped = false;
            let objDepth = 0;
            let objStart = -1;

            for (let i = arrStart + 1; i < cleaned.length; i++) {
              const ch = cleaned[i];
              if (inStr) {
                if (escaped) {
                  escaped = false;
                } else if (ch === '\\') {
                  escaped = true;
                } else if (ch === '"') {
                  inStr = false;
                }
                continue;
              }
              if (ch === '"') {
                inStr = true;
                continue;
              }
              if (ch === '{') {
                if (objDepth === 0) objStart = i;
                objDepth++;
              } else if (ch === '}') {
                objDepth--;
                if (objDepth === 0 && objStart >= 0) {
                  const candidateSlice = cleaned.slice(objStart, i + 1);
                  try {
                    const parsedObj = JSON.parse(candidateSlice) as RawMenuSection;
                    if (parsedObj && typeof parsedObj.cat === 'string' && Array.isArray(parsedObj.rows)) {
                      salvagedSections.push(parsedObj);
                    }
                  } catch {
                    // skip malformed object
                  }
                  objStart = -1;
                }
              }
            }
          }

          if (salvagedSections.length > 0) {
            return { sections: salvagedSections };
          }
          throw new Error('PARSE_EXTRACTED_MENU_FAILED');
        }
      };

      const parsed = parseExtractedMenuJson(responseRawText);

      const toAsciiDigits = (s: string) =>
        s.replace(/[٠-٩۰-۹]/g, (ch) => {
          const idx = '٠١٢٣٤٥٦٧٨٩'.indexOf(ch);
          if (idx >= 0) return String(idx);
          const idx2 = '۰۱۲۳۴۵۶۷۸۹'.indexOf(ch);
          return idx2 >= 0 ? String(idx2) : ch;
        });

      const extractVariantMinPrice = (variantsList: string[]): number | null => {
        const prices: number[] = [];
        for (const v of variantsList) {
          const norm = toAsciiDigits(v);
          const m = norm.match(/(?:[-:–—|=]|بـ\s*|\()\s*([0-9]+(?:\.[0-9]+)?)\s*(?:ج\.?م\.?|جنيه|ريال|درهم|egp|sar|aed)?\s*\)?$/i);
          if (m) {
            const num = Number(m[1]);
            if (Number.isFinite(num) && num > 0) prices.push(num);
          }
        }
        return prices.length > 0 ? Math.min(...prices) : null;
      };

      const parseCompactPrice = (rawPrice: string): number => {
        const norm = toAsciiDigits(rawPrice || '').replace(/,/g, '.');
        const m = norm.match(/([0-9]+(?:\.[0-9]+)?)/);
        if (!m) return 0;
        const n = Number(m[1]);
        return Number.isFinite(n) && n >= 0 ? n : 0;
      };

      const expandedItems: RawMenuItem[] = [];
      const sectionCategories: string[] = [];
      const menuPhotoBoxes: Array<{ cat: string; pg: number; box: number[]; of: string }> = [];

      if (Array.isArray(parsed.sections)) {
        for (const sec of parsed.sections) {
          const catName = String(sec?.cat || 'أصناف متنوعة').trim().slice(0, 80);
          if (catName) sectionCategories.push(catName);
          for (const ph of Array.isArray(sec?.ph) ? sec.ph : []) {
            if (ph && Array.isArray(ph.box) && ph.box.length === 4 && String(ph.of || '').trim()) {
              menuPhotoBoxes.push({ cat: catName, pg: Number(ph.pg) || 0, box: ph.box.map(Number), of: String(ph.of).trim() });
            }
          }
          const secIsOffer =
            Boolean(sec?.isOffer) ||
            /عروض|عرض|توفير|باقات|باقة|بوكسات|offers|deals/i.test(catName);
          const rows = Array.isArray(sec?.rows) ? sec.rows : [];
          for (const row of rows) {
            // Rows are objects {n,p,o,d,img}; tolerate legacy "a || b || c" strings.
            let cols: string[];
            if (row && typeof row === 'object') {
              const r = row as Record<string, unknown>;
              cols = [r.n, r.p, r.o, r.d, r.img].map((v) => String(v ?? '').trim());
            } else if (typeof row === 'string' && row.trim()) {
              cols = row.split('||').map((c) => c.trim());
            } else {
              continue;
            }
            const itemName = (cols[0] || '').trim();
            if (!itemName) continue;
            const parsedPrice = parseCompactPrice(cols[1] || '0');
            const variantsRaw = (cols[2] || '').trim();
            const variantsList = variantsRaw
              ? variantsRaw
                  .split(/\s*\/\s*/)
                  .map((v) => v.trim())
                  .filter(Boolean)
              : [];
            const descText = (cols[3] || '').trim();
            const photoText = (cols[4] || '').trim();
            const itemIsOffer =
              secIsOffer || /عرض|توفير|باقة|بوكس|offer|combo|bundle/i.test(itemName);
            expandedItems.push({
              name: itemName,
              category: catName || 'أصناف متنوعة',
              price: parsedPrice,
              variants: variantsList,
              description: descText,
              photoQuery: photoText,
              isOffer: itemIsOffer,
              offerLabel: itemIsOffer ? 'عرض خاص' : undefined,
            });
          }
        }
      }

      const rawItemsList = expandedItems.length > 0 ? expandedItems : parsed.items || [];

      const cleanedRaw = rawItemsList
        .filter((item) => item && typeof item.name === 'string' && item.name.trim().length > 0)
        .map((item, idx) => {
          const cleanVariants = Array.isArray(item.variants)
            ? item.variants
                .filter((v) => typeof v === 'string' && v.trim())
                .map((v) => toAsciiDigits(v).trim().slice(0, 120))
                .slice(0, 20)
            : [];
          const basePrice =
            Number.isFinite(Number(item.price)) && Number(item.price) >= 0 ? Number(item.price) : 0;
          const minVariantPrice = extractVariantMinPrice(cleanVariants);
          const resolvedPrice = basePrice > 0 ? basePrice : minVariantPrice ?? 0;
          const isOffer = Boolean(item.isOffer);
          const offerLabel = isOffer
            ? (item.offerLabel || 'عرض خاص').trim().slice(0, 60)
            : '';
          return {
            name: item.name.trim().slice(0, 160),
            category: (item.category || 'أصناف متنوعة').trim().slice(0, 80),
            price: resolvedPrice,
            description: (item.description || '').trim().slice(0, 400),
            photoQuery: (item.photoQuery || '').trim().slice(0, 80),
            variants: cleanVariants,
            isOffer,
            offerLabel,
            rawIdx: idx,
          };
        });

      cleanedRaw.sort((a, b) => {
        const rankDiff = getCategoryCulinaryRank(a.category) - getCategoryCulinaryRank(b.category);
        if (rankDiff !== 0) return rankDiff;
        const catCompare = a.category.localeCompare(b.category, 'ar');
        if (catCompare !== 0) return catCompare;
        return a.rawIdx - b.rawIdx;
      });

      // Real photo per dish, free sources only: Wikimedia Commons search, then
      // TheMealDB/TheCocktailDB, then a free AI-generated image (pollinations),
      // finally a bundled asset. Bounded to ~12s so extraction never hangs.
      let resolvedPhotoUrls: string[] = [];
      if (withPhotos && cleanedRaw.length > 0) {
        // Keep the whole request within the 60s function limit: model chain
        // worst case is ~52s, so photos get at most 8s and never past 50s total.
        const photoDeadline = Math.min(Date.now() + 8000, requestStartTs + 50000);
        resolvedPhotoUrls = new Array<string>(cleanedRaw.length).fill('');
        let cursor = 0;
        const POOL = 8;
        await Promise.all(
          Array.from({ length: Math.min(POOL, cleanedRaw.length) }, async () => {
            for (;;) {
              const i = cursor++;
              if (i >= cleanedRaw.length) return;
              const it = cleanedRaw[i];
              try {
                resolvedPhotoUrls[i] = await resolveItemPhotoUrl(
                  it.photoQuery || '',
                  it.name,
                  it.category,
                  i,
                  photoDeadline
                );
              } catch {
                resolvedPhotoUrls[i] = buildAiFoodPhotoUrl(it.photoQuery || '', it.name, it.category);
              }
            }
          })
        );
      }

      const resolvedItems = cleanedRaw.map((item, idx) => ({
        name: item.name,
        category: item.category,
        price: item.price,
        description: item.description,
        variants: item.variants,
        ...(item.isOffer ? { isOffer: true, offerLabel: item.offerLabel } : {}),
        imageUrl: strictAutoPhoto(item.name, item.category, resolvedPhotoUrls[idx] || ''),
        // no confident match = no photo (the menu then shows the icon card, never a wrong one)
        sortOrder: idx,
      }));

      // Real photos printed in the menu itself: crop each one out of the uploaded page and
      // attach it to the item it shows (this is the owner's own photo, never a stock/AI one).
      if (menuPhotoBoxes.length > 0 && REMOTE_STORE) {
        try {
          const sharp = (await import('sharp')).default;
          const normName = (x: string) => x.replace(/[\sـ]+/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
          const usedCrop = new Set<string>();
          for (const mb of menuPhotoBoxes.slice(0, 12)) {
            try {
              const f = validFiles[Math.min(Math.max(0, mb.pg), validFiles.length - 1)];
              if (!f || !f.base64Data || !/^image\/(jpeg|png|webp)/.test(f.mimeType)) continue;
              const buf = Buffer.from(f.base64Data, 'base64');
              const meta = await sharp(buf).rotate().metadata();
              const W = meta.width || 0;
              const H = meta.height || 0;
              if (!W || !H) continue;
              const [y0, x0, y1, x1] = mb.box.map((v) => Math.min(1000, Math.max(0, v)));
              // inset 4% each side: model boxes are loose and bleed menu border / price digits
              const insX = (x1 - x0) * 0.04;
              const insY = (y1 - y0) * 0.04;
              const left = Math.round(((x0 + insX) / 1000) * W);
              const top = Math.round(((y0 + insY) / 1000) * H);
              const width = Math.round(((x1 - x0 - 2 * insX) / 1000) * W);
              const height = Math.round(((y1 - y0 - 2 * insY) / 1000) * H);
              if (width < 60 || height < 60 || width > W * 0.7 || height > H * 0.7) continue;
              let target = resolvedItems.find(
                (it) => it.category === mb.cat && normName(it.name) === normName(mb.of)
              ) || resolvedItems.find((it) => normName(it.name) === normName(mb.of)) || (() => {
                // "of" named the section, not an item: a tray section's photo sits above its
                // first tray; a grill section's photo is its mixed platter. Anything else: skip.
                const inSec = resolvedItems.filter((it) => it.category === mb.cat);
                if (/صواني|صواني/.test(mb.cat)) return inSec.find((it) => isPlatterItem(it.name, '', '')) ;
                return inSec.find((it) => /مشكل/.test(it.name) && !/\+/.test(it.name));
              })();
              if (!target) continue;
              // the grill section's photo is its mixed platter, never one single cut (ريش etc.)
              if (/مشويات/.test(target.category) && !/مشكل/.test(target.name)) {
                const tCat = target.category;
                const mix = resolvedItems.find((it) => it.category === tCat && /مشكل/.test(it.name) && !/\+/.test(it.name));
                if (!mix) continue;
                target = mix;
              }
              if (!target || usedCrop.has(target.name + "|" + target.category)) continue;
              const out = await sharp(buf)
                .rotate()
                .extract({ left, top, width: Math.min(width, W - left), height: Math.min(height, H - top) })
                .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: false })
                .jpeg({ quality: 90, mozjpeg: true })
                .toBuffer();
              // Verify per item: the crop must clearly show THIS dish, otherwise the item keeps the icon card.
              if (Date.now() > requestStartTs + 48000) continue;
              let cropOk = false;
              try {
                const vr = await withModelTimeout(
                  ai.models.generateContent({
                    model: 'gemini-3.1-flash-lite',
                    contents: {
                      parts: [
                        { inlineData: { mimeType: 'image/jpeg', data: out.toString('base64') } },
                        {
                          text: `Menu item: "${target.name}" (section: ${target.category}). Does this photo clearly and mainly show exactly this dish or item? Answer match=false if it shows a different dish, a collage or mix of several different dishes or drinks, people, a logo, or if you are not sure. Reply JSON only: {"match": true|false}`,
                        },
                      ],
                    },
                    config: { temperature: 0, maxOutputTokens: 40, responseMimeType: 'application/json' },
                  }),
                  6000,
                  'crop-verify'
                );
                const vt = String((vr as { text?: string }).text || '');
                cropOk = /"match"\s*:\s*true/i.test(vt);
              } catch {
                cropOk = false;
              }
              if (!cropOk) continue;
              const id = crypto.createHash('sha1').update(out).digest('hex');
              await redisCmd(['SET', `ghazalo:media:v1:${id}`, `image/jpeg|${out.toString('base64')}`]);
              target.imageUrl = `/api/media/${id}`;
              usedCrop.add(target.name + '|' + target.category);
            } catch (cropErr) {
              console.warn('[extract-menu] crop failed', cropErr instanceof Error ? cropErr.message : cropErr);
            }
          }
        } catch {
          // crops are best-effort; items keep their normal photo logic
        }
      }

      const categorySet = new Set<string>();
      for (const item of resolvedItems) {
        categorySet.add(item.category);
      }
      for (const cat of [...sectionCategories, ...(parsed.categories || [])]) {
        if (typeof cat === 'string' && cat.trim()) {
          categorySet.add(cat.trim().slice(0, 80));
        }
      }

      const sortedCategories = Array.from(categorySet).sort((a, b) => {
        const rankDiff = getCategoryCulinaryRank(a) - getCategoryCulinaryRank(b);
        if (rankDiff !== 0) return rankDiff;
        return a.localeCompare(b, 'ar');
      });

      const detectedBranches = (Array.isArray(parsed.branches) ? parsed.branches : [])
        .slice(0, 10)
        .map((b) => ({
          // address only: never the printed restaurant name or phone numbers
          name: '',
          city: '',
          address: String(b?.address || '').trim().slice(0, 160),
          phone: '',
        }))
        .filter((b) => b.address.length >= 4);
      res.json({
        categories: sortedCategories,
        items: resolvedItems,
        branches: detectedBranches,
        photoBoxes: menuPhotoBoxes,
      });
    } catch (error: unknown) {
      const rawMessage = error instanceof Error ? error.message : String(error || '');
      const lower = rawMessage.toLowerCase();
      console.error('Gemini extract-menu error:', error);

      if (rawMessage === 'IMAGE_BLOCKED_SAFETY') {
        res.status(400).json({
          error: 'تعذر تحليل هذه الصورة تلقائياً. يرجى التأكد من وضوح صفحة المنيو فقط وإعادة المحاولة.',
        });
        return;
      }
      if (rawMessage === 'PARSE_EXTRACTED_MENU_FAILED' || rawMessage === 'EMPTY_MODEL_RESPONSE') {
        res.status(502).json({
          error: 'تعذر قراءة تفاصيل الأصناف من هذه الصورة. جرب تقريب الصورة على جزء أصغر أو التقاط صورة أوضح.',
        });
        return;
      }
      if (lower.includes('api_key') || lower.includes('permission_denied') || lower.includes('403')) {
        res.status(500).json({
          error: 'يرجى التحقق من صلاحية مفتاح Gemini API في إعدادات الخادم (Secrets).',
        });
        return;
      }
      if (lower.includes('404') || lower.includes('not_found')) {
        res.status(502).json({
          error: 'نموذج قراءة المنيو غير متاح مؤقتاً حالياً. اضغط إعادة المحاولة بعد لحظات.',
        });
        return;
      }
      if (lower.includes('413') || lower.includes('payload') || lower.includes('too large')) {
        res.status(413).json({
          error: 'حجم الصورة كبير جداً. يرجى اختيار صورة أصغر أو قصها ثم إعادة المحاولة.',
        });
        return;
      }
      if (
        lower.includes('503') ||
        lower.includes('unavailable') ||
        lower.includes('high demand') ||
        lower.includes('overloaded') ||
        lower.includes('timeout') ||
        lower.includes('econnreset')
      ) {
        res.status(503).json({
          error: 'خدمة تحليل المنيو تشهد ضغطاً مؤقتاً حالياً. اضغط "إعادة المحاولة" بعد لحظات أو ارفع صورة أوضح.',
        });
        return;
      }
      if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
        res.status(429).json({
          error: 'تم الوصول للحد الأقصى المؤقت لطلبات الذكاء الاصطناعي. يرجى الانتظار قليلاً والمحاولة مرة أخرى.',
        });
        return;
      }
      if (
        lower.includes('unsupported') ||
        lower.includes('invalid argument') ||
        lower.includes('unable to process input image') ||
        lower.includes('bad base64')
      ) {
        res.status(400).json({
          error: 'صيغة الصورة غير مدعومة أو تالفة. يرجى استخدام صورة بصيغة JPG أو PNG واضحة.',
        });
        return;
      }
      res.status(500).json({
        error: 'تعذر قراءة المنيو من هذه الصورة حالياً. جرب صورة أوضح أو أعد المحاولة.',
      });
    }
  });

  app.post('/api/ai/menu-chat', async (req: Request, res: Response) => {
    try {
      if (await overLimit('ai-chat', getClientIp(req), 60, 3600)) {
        res.status(429).json({ error: 'رسائل كثيرة. حاول بعد قليل.' });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'مفتاح Gemini API غير متوفر في إعدادات الخادم (Secrets).',
        });
        return;
      }
      const body = req.body as {
        shopName?: string;
        language?: 'ar' | 'en';
        country?: string;
        message?: string;
        history?: Array<{ role?: string; text?: string }>;
        deliveryInfo?: {
          deliveryFee?: number;
          freeDelivery?: boolean;
          freeDeliveryMinOrder?: number;
        };
        products?: Array<{
          id?: string;
          name?: string;
          category?: string;
          price?: number;
          originalPrice?: number;
          description?: string;
          variants?: string[];
          isOffer?: boolean;
          offerLabel?: string;
        }>;
      };
      const userMessage = String(body.message || '').trim().slice(0, 600);
      if (!userMessage) {
        res.status(400).json({ error: 'اكتب سؤالك للشيف أولاً.' });
        return;
      }
      const isEn = body.language === 'en';
      const catalog = Array.isArray(body.products)
        ? body.products
            .filter((p) => p && p.id && p.name)
            .slice(0, 120)
            .map((p) => ({
              id: String(p.id),
              name: String(p.name).slice(0, 120),
              category: String(p.category || '').slice(0, 60),
              price: Number(p.price || 0),
              originalPrice: p.originalPrice ? Number(p.originalPrice) : undefined,
              description: String(p.description || '').slice(0, 220),
              isOffer: Boolean(p.isOffer),
              offerLabel: p.offerLabel ? String(p.offerLabel).slice(0, 40) : undefined,
              variants: Array.isArray(p.variants) ? p.variants.slice(0, 8) : [],
            }))
        : [];
      if (catalog.length === 0) {
        res.status(400).json({ error: 'لا توجد أصناف في المنيو للترشيح حالياً.' });
        return;
      }
      const historyText = Array.isArray(body.history)
        ? body.history
            .slice(-6)
            .map((h) => `${h.role === 'user' ? 'Customer' : 'Chef'}: ${String(h.text || '').slice(0, 200)}`)
            .join('\n')
        : '';
      const deliverySummary = body.deliveryInfo
        ? body.deliveryInfo.freeDelivery
          ? 'Free delivery available'
          : `Delivery fee: ${Number(body.deliveryInfo.deliveryFee || 0)}`
        : '';
      const systemPrompt = isEn
        ? `You are the friendly AI Chef Assistant for "${body.shopName || 'the restaurant'}".
Help customers with ingredients, allergens/components, exact prices, sizes/weights (variants), offers, and dish recommendations ONLY from the provided JSON menu catalog below.
${deliverySummary ? `Delivery info: ${deliverySummary}` : ''}
Rules:
1. Never invent dish names, ingredients, prices, or IDs that are not in the catalog.
2. If asked about ingredients/components or prices, answer accurately using the dish's description, variants, price, and originalPrice from the catalog.
3. Pick 1 to 2 matching product IDs in recommendedProductIds (use exact "id" strings from the catalog).
4. Keep your reply warm, concise (2-3 sentences max), and helpful in English.
5. Provide 2-3 short followUpChips (under 4 words each) for quick replies.

Menu Catalog:
${JSON.stringify(catalog)}`
        : `أنت "الشيف الذكي" لمطعم "${body.shopName || 'المطعم'}".
مهمتك مساعدة العميل بلهجة دافئة وودودة للإجابة عن المكونات، الأسعار، الأوزان والأحجام (variants)، العروض، وترشيح أحلى وجبة من المنيو الفعلي فقط.
${deliverySummary ? `معلومات التوصيل: ${deliverySummary}` : ''}
القواعد الصارمة:
1. ممنوع تماماً اختراع أي صنف أو مكون أو سعر أو معرّف id مش موجود في قائمة المنيو المرفقة.
2. لو العميل سأل عن مكونات صنف أو سعره أو أوزانه/أحجامه، جاوب بدقة من حقول description و price و originalPrice و variants الموجودة في الكتالوج، وإذا لم يُذكر تفصيل المكونات وضح له الوصف المتاح بصدق.
3. اختار من 1 إلى 2 من أنسب الأصناف لطلب العميل وضع الـ id الحقيقي بتاعهم في recommendedProductIds.
4. اجعل ردك قصيراً ولطيفاً ومباشراً (جملتين أو 3 جمل بالكثير).
5. أضف 2 إلى 3 أزرار متابعة قصيرة في followUpChips (مثل: "كم السعر والحجم؟"، "مكونات الطبق ده"، "عروض التوفير").

قائمة المنيو الفعلية (${body.country || 'مصر'}):
${JSON.stringify(catalog)}`;
      const promptWithHistory = historyText
        ? `${systemPrompt}\n\nPrevious chat:\n${historyText}\n\nCustomer latest question: ${userMessage}`
        : `${systemPrompt}\n\nCustomer question: ${userMessage}`;
      const invokeChatModel = async (
        modelName: string,
        thinkingLevel?: ThinkingLevel
      ): Promise<string> => {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: promptWithHistory,
          config: {
            responseMimeType: 'application/json',
            ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                reply: { type: Type.STRING },
                recommendedProductIds: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                followUpChips: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['reply', 'recommendedProductIds'],
            },
          },
        });
        return response.text ?? '{}';
      };
      const isTransient = (err: unknown): boolean => {
        const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
        return (
          msg.includes('503') ||
          msg.includes('429') ||
          msg.includes('unavailable') ||
          msg.includes('quota') ||
          msg.includes('high demand') ||
          msg.includes('overloaded') ||
          msg.includes('404')
        );
      };
      let rawJson = '{}';
      try {
        rawJson = await invokeChatModel('gemini-4-hydrogen', ThinkingLevel.LOW);
      } catch (primaryErr) {
        if (!isTransient(primaryErr)) throw primaryErr;
        await new Promise((r) => setTimeout(r, 350));
        rawJson = await invokeChatModel('gemini-3.1-flash-lite');
      }
      const validIds = new Set(catalog.map((p) => p.id));
      let parsed: {
        reply?: string;
        recommendedProductIds?: string[];
        followUpChips?: string[];
      } = {};
      try {
        parsed = JSON.parse(rawJson.replace(/^```json\s*/i, '').replace(/```$/i, '').trim());
      } catch {
        parsed = { reply: isEn ? 'Here is a great pick for you from our menu:' : 'جرب ترشيح الشيف ده من المنيو:' };
      }
      const matchedIds = Array.isArray(parsed.recommendedProductIds)
        ? parsed.recommendedProductIds.map((id) => String(id)).filter((id) => validIds.has(id)).slice(0, 2)
        : [];
      const chips = Array.isArray(parsed.followUpChips)
        ? parsed.followUpChips.map((c) => String(c).trim()).filter(Boolean).slice(0, 3)
        : [];
      res.json({
        reply: String(parsed.reply || '').trim() || (isEn ? 'Here is what I recommend:' : 'ده أنسب اختيار ليك من المنيو:'),
        recommendedProductIds: matchedIds,
        followUpChips: chips,
      });
    } catch (error: unknown) {
      const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
      console.error('Gemini menu-chat error:', error);
      if (msg.includes('503') || msg.includes('429') || msg.includes('quota') || msg.includes('unavailable')) {
        res.status(503).json({
          error: 'الشيف الذكي مشغول لحظياً بسبب ضغط الطلبات — اضغط إعادة المحاولة أو استخدم اختيارات الشيف السريعة بالأسفل.',
        });
        return;
      }
      res.status(500).json({
        error: 'تعذر التواصل مع الشيف الذكي حالياً، يمكنك المتابعة باستخدام الاختيارات السريعة.',
      });
    }
  });

  if (!process.env.VERCEL) {
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: 'spa',
        plugins: [
          {
            name: 'disable-hmr-websocket-client',
            transform(code, id) {
              if (!id.includes('vite/dist/client/client.mjs')) return null;
              const startMarker = 'const transport = normalizeModuleRunnerTransport((() => {';
              const endMarker = '})());';
              const startIdx = code.indexOf(startMarker);
              const endIdx = startIdx >= 0 ? code.indexOf(endMarker, startIdx) : -1;
              if (startIdx >= 0 && endIdx > startIdx) {
                return (
                  code.slice(0, startIdx) +
                  'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });' +
                  code.slice(endIdx + endMarker.length)
                );
              }
              return null;
            },
          },
        ],
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(__dirname, 'dist');
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Ghazalo server listening on http://0.0.0.0:${PORT}`);
    });
  }
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

export default app;
