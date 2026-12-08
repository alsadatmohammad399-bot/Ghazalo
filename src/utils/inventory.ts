import { ownerFetch, type OwnerFetchError, ownerCredential } from './storeRegistry';

export interface InventoryItem {
  id: string;
  name: string;
  unit: string;
  qty: number;
  unitCost: number;
  lowAt: number;
  updatedAt?: number;
}

export interface RecipeLine {
  itemId: string;
  qty: number;
  unit: string;
}

export interface Recipe {
  productName: string;
  lines: RecipeLine[];
}

export interface InventoryLogLine {
  itemId: string;
  name: string;
  delta: number;
  qtyAfter: number;
  short?: boolean;
}

export interface InventoryLogEntry {
  at: number;
  kind: string;
  orderId?: string;
  orderNumber?: string;
  lines: InventoryLogLine[];
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  notes: string;
}

export interface PurchaseLine {
  itemId: string;
  name: string;
  qty: number;
  unit: string;
  unitCost: number;
  total: number;
}

export interface Purchase {
  id: string;
  at: number;
  supplierId: string;
  supplierName: string;
  lines: PurchaseLine[];
  total: number;
  notes: string;
}

export interface Employee {
  id: string;
  name: string;
  role: string;
  phone: string;
  salary: number;
  shift: string;
}

export interface AttendanceEntry {
  id: string;
  employeeId: string;
  day: string;
  present: boolean;
}

export interface InventoryDoc {
  items: InventoryItem[];
  recipes: Record<string, Recipe>;
  log: InventoryLogEntry[];
  suppliers: Supplier[];
  purchases: Purchase[];
  employees: Employee[];
  attendance: AttendanceEntry[];
  updatedAt: number;
}

export const EMPTY_INVENTORY: InventoryDoc = { items: [], recipes: {}, log: [], suppliers: [], purchases: [], employees: [], attendance: [], updatedAt: 0 };

export const INVENTORY_UNITS = ['قطعة', 'كجم', 'جرام', 'لتر', 'مل', 'علبة', 'كيس', 'زجاجة', 'صنية', 'دستة'];

const UNIT_TABLE: Record<string, { fam: 'w' | 'v'; factor: number }> = {
  'كجم': { fam: 'w', factor: 1000 },
  'كيلو': { fam: 'w', factor: 1000 },
  kg: { fam: 'w', factor: 1000 },
  'جرام': { fam: 'w', factor: 1 },
  'جم': { fam: 'w', factor: 1 },
  g: { fam: 'w', factor: 1 },
  'لتر': { fam: 'v', factor: 1000 },
  l: { fam: 'v', factor: 1000 },
  'مل': { fam: 'v', factor: 1 },
  'مللي': { fam: 'v', factor: 1 },
  ml: { fam: 'v', factor: 1 },
};

/** Convert a quantity between compatible units (weight, volume, or identical units). Null when incompatible. */
export function convertInventoryQty(qty: number, from: string, to: string): number | null {
  const f = String(from || '').trim();
  const t = String(to || '').trim();
  if (!f || !t) return null;
  if (f === t) return qty;
  const F = UNIT_TABLE[f] || UNIT_TABLE[f.toLowerCase()];
  const T = UNIT_TABLE[t] || UNIT_TABLE[t.toLowerCase()];
  if (F && T && F.fam === T.fam) return (qty * F.factor) / T.factor;
  return null;
}

/** Cost of one recipe line for a single serving, in the item's stock unit price. Null when units don't convert. */
export function recipeLineCost(line: RecipeLine, item: InventoryItem | undefined): number | null {
  if (!item) return null;
  const used = convertInventoryQty(line.qty, line.unit, item.unit);
  if (used === null) return null;
  return used * item.unitCost;
}

export function newInventoryItemId(): string {
  return `inv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function parseInventoryDoc(j: Partial<InventoryDoc>): InventoryDoc {
  return {
    items: Array.isArray(j.items) ? j.items : [],
    recipes: j.recipes && typeof j.recipes === 'object' ? j.recipes : {},
    log: Array.isArray(j.log) ? j.log : [],
    suppliers: Array.isArray(j.suppliers) ? j.suppliers : [],
    purchases: Array.isArray(j.purchases) ? j.purchases : [],
    employees: Array.isArray(j.employees) ? j.employees : [],
    attendance: Array.isArray(j.attendance) ? j.attendance : [],
    updatedAt: Number(j.updatedAt) || 0,
  };
}

const INV_LOCAL_PREFIX = 'ghazalo_inv_local_v1_';

/** Device-local copy of a shop's inventory, so the panel always has data to show even when the
 *  server refuses the session (expired token, offline, wrong account). The server stays the
 *  source of truth; this is the fallback the owner can keep working from. */
export function inventoryLocalKey(shopId: string): string {
  return `${INV_LOCAL_PREFIX}${String(shopId || '').trim()}`;
}

type LocalInventoryRecord = { v: 2; pending: boolean; edits?: number; doc: InventoryDoc };

function readLocalRecord(shopId: string): LocalInventoryRecord | null {
  try {
    const raw = localStorage.getItem(inventoryLocalKey(shopId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalInventoryRecord> & Partial<InventoryDoc>;
    if (parsed && parsed.v === 2 && parsed.doc) {
      return { v: 2, pending: Boolean(parsed.pending), edits: Number(parsed.edits) || 0, doc: parseInventoryDoc(parsed.doc) };
    }
    // Older shape: the doc was stored bare.
    return { v: 2, pending: false, doc: parseInventoryDoc(parsed as Partial<InventoryDoc>) };
  } catch {
    return null;
  }
}

export function loadLocalInventory(shopId: string): InventoryDoc | null {
  return readLocalRecord(shopId)?.doc || null;
}

/** How many local edits this device is still holding for the shop (0 when everything is sent). */
export function localPendingEdits(shopId: string): number {
  return Number(readLocalRecord(shopId)?.edits) || 0;
}

/** True when this device holds edits the server has not accepted yet. */
export function localInventoryPending(shopId: string): boolean {
  return Boolean(readLocalRecord(shopId)?.pending);
}

export function saveLocalInventory(shopId: string, doc: InventoryDoc, pending = false, edits = 0): void {
  try {
    const rec: LocalInventoryRecord = { v: 2, pending, edits: Math.max(0, Math.floor(Number(edits) || 0)), doc };
    localStorage.setItem(inventoryLocalKey(shopId), JSON.stringify(rec));
  } catch {
    // storage full or blocked: the in-memory panel still works
  }
}

/** Merge a device copy into the server copy without losing either side's work. Used before a save
 *  that follows an offline stretch: the server may have gained items from another device while this
 *  one was refused, and a plain replace would delete them. Local wins on the same id (the owner's
 *  latest edit), anything only the server has is kept. */
export function mergeInventories(remote: InventoryDoc, local: InventoryDoc): InventoryDoc {
  // Last write wins per item, by the item's own updatedAt: an older device copy must never
  // overwrite a change another device saved later. Ties fall to the local copy.
  const byId = <T extends { id: string; updatedAt?: number }>(base: T[], extra: T[]): T[] => {
    const map = new Map<string, T>();
    for (const it of base) if (it && it.id) map.set(it.id, it);
    for (const it of extra) {
      if (!it || !it.id) continue;
      const prev = map.get(it.id);
      if (!prev || (Number(it.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) map.set(it.id, it);
    }
    return Array.from(map.values());
  };
  const logKey = (e: InventoryLogEntry) => `${e.at}-${e.kind}-${e.orderId || ''}`;
  const logMap = new Map<string, InventoryLogEntry>();
  for (const e of remote.log || []) logMap.set(logKey(e), e);
  for (const e of local.log || []) logMap.set(logKey(e), e);
  const attendanceKey = (a: AttendanceEntry) => `${a.employeeId}-${a.day}`;
  const attMap = new Map<string, AttendanceEntry>();
  for (const a of remote.attendance || []) attMap.set(attendanceKey(a), a);
  for (const a of local.attendance || []) attMap.set(attendanceKey(a), a);
  return {
    items: byId(remote.items || [], local.items || []),
    recipes: { ...(remote.recipes || {}), ...(local.recipes || {}) },
    log: Array.from(logMap.values()).sort((a, b) => b.at - a.at).slice(0, 100),
    suppliers: byId(remote.suppliers || [], local.suppliers || []),
    purchases: byId(remote.purchases || [], local.purchases || []),
    employees: byId(remote.employees || [], local.employees || []),
    attendance: Array.from(attMap.values()),
    updatedAt: Math.max(Number(remote.updatedAt) || 0, Number(local.updatedAt) || 0),
  };
}

/** Drop every shop's device copy. Called on an explicit sign-out so stock is not readable from a
 *  signed-out browser. */
export function clearLocalInventories(): void {
  try {
    const doomed: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(INV_LOCAL_PREFIX)) doomed.push(key);
    }
    doomed.forEach((key) => localStorage.removeItem(key));
  } catch {
    // storage blocked: nothing to clear
  }
}

/** Why a load failed, so the panel can say something the owner can act on:
 *  'auth' = no valid credential (session ended / wrong account), 'network' = the request never
 *  reached the server, 'server' = the server answered with an error. */
// 'no-token' = nothing saved on this device, 'refused' = a token exists but the server said no.
// Keeping them apart tells an owner which of the two they are looking at.
export type InventoryLoadError = OwnerFetchError | 'no-token' | 'refused';

export type InventoryLoadResult =
  | { ok: true; doc: InventoryDoc }
  | { ok: false; reason: InventoryLoadError };

export async function fetchInventory(shopId: string): Promise<InventoryLoadResult> {
  const res = await ownerFetch(`/api/inventory/${encodeURIComponent(shopId)}`);
  if (!res.ok) {
    if (res.reason === 'auth') {
      const cred = await ownerCredential(false, shopId);
      return { ok: false, reason: cred ? 'refused' : 'no-token' };
    }
    return { ok: false, reason: res.reason };
  }
  try {
    return { ok: true, doc: parseInventoryDoc((await res.response.json()) as Partial<InventoryDoc>) };
  } catch {
    return { ok: false, reason: 'server' };
  }
}

export async function saveInventory(
  shopId: string,
  items: InventoryItem[],
  recipes: Record<string, Recipe>,
  suppliers: Supplier[] = [],
  employees: Employee[] = [],
  attendance: AttendanceEntry[] = []
): Promise<boolean> {
  const res = await ownerFetch(`/api/inventory/${encodeURIComponent(shopId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items, recipes, suppliers, employees, attendance }),
  });
  return res.ok;
}

export function newSupplierId(): string {
  return `sup-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function newEmployeeId(): string {
  return `emp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function newAttendanceId(): string {
  return `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// ---- Accounting (phase 3): sales from confirmed orders, expenses from purchases. ----

/** Statuses that count as real sales: anything confirmed by the shop or the customer's WhatsApp send. */
export const SALES_STATUSES = ['new', 'preparing', 'ready', 'completed'];

const dayKeyFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Cairo calendar day key (YYYY-MM-DD) for a timestamp. */
export function cairoDayKey(at: number): string {
  return dayKeyFmt.format(new Date(at));
}

export interface DaySummary {
  key: string;
  sales: number;
  salesCount: number;
  expenses: number;
  expenseCount: number;
  profit: number;
}

export interface AccountingSummary {
  today: DaySummary;
  month: DaySummary;
  days: DaySummary[];
}

/** Aggregate orders + purchases into today / this-month / last-7-days summaries (Cairo days).
 *  payrollMonthly (sum of employee salaries) counts once in the month view, as its own line. */
export function summarizeAccounting(
  orders: Array<{ status?: string; total?: number; createdAt?: unknown }>,
  purchases: Array<{ at: number; total: number }>,
  nowMs: number,
  payrollMonthly = 0
): AccountingSummary {
  const blank = (key: string): DaySummary => ({ key, sales: 0, salesCount: 0, expenses: 0, expenseCount: 0, profit: 0 });
  const todayKey = cairoDayKey(nowMs);
  const monthKey = todayKey.slice(0, 7);
  const today = blank(todayKey);
  const month = blank(monthKey);
  const byDay = new Map<string, DaySummary>();
  // Last 7 Cairo days, oldest first.
  const dayList: DaySummary[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = blank(cairoDayKey(nowMs - i * 86400000));
    byDay.set(d.key, d);
    dayList.push(d);
  }
  const add = (bucket: DaySummary, sales: number, expenses: number) => {
    bucket.sales += sales;
    bucket.expenses += expenses;
    if (sales) bucket.salesCount += 1;
    if (expenses) bucket.expenseCount += 1;
    bucket.profit = Math.round((bucket.sales - bucket.expenses) * 100) / 100;
  };
  for (const o of orders) {
    if (!o.status || !SALES_STATUSES.includes(o.status)) continue;
    const at = Number(o.createdAt) || 0;
    const total = Number(o.total) || 0;
    if (!at || !total) continue;
    const key = cairoDayKey(at);
    if (key === todayKey) add(today, total, 0);
    if (key.startsWith(monthKey)) add(month, total, 0);
    const d = byDay.get(key);
    if (d) add(d, total, 0);
  }
  for (const p of purchases) {
    const at = Number(p.at) || 0;
    const total = Number(p.total) || 0;
    if (!at || !total) continue;
    const key = cairoDayKey(at);
    if (key === todayKey) add(today, 0, total);
    if (key.startsWith(monthKey)) add(month, 0, total);
    const d = byDay.get(key);
    if (d) add(d, 0, total);
  }
  if (payrollMonthly > 0) {
    month.expenses += payrollMonthly;
    month.profit = Math.round((month.sales - month.expenses) * 100) / 100;
  }
  return { today, month, days: dayList };
}

export function newPurchaseId(): string {
  return `pur-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Record a supplier purchase: the server adds stock, updates weighted-average cost, and logs it. */
export async function postPurchase(
  shopId: string,
  purchase: { id: string; supplierId: string; supplierName: string; notes: string; lines: Array<{ itemId: string; qty: number; unit: string; unitCost: number }> }
): Promise<boolean> {
  const res = await ownerFetch(`/api/inventory/${encodeURIComponent(shopId)}/purchase`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(purchase),
  });
  return res.ok;
}

// ---------- Phase 5: plain-Arabic reports and alerts (rule-based, no external AI cost) ----------

export interface InsightRow {
  level: 'bad' | 'warn' | 'ok';
  text: string;
}

export interface InsightsResult {
  rows: InsightRow[];
  summary: string;
}

const egp = (n: number) => `${Math.round(n).toLocaleString('ar-EG')} جنيه`;

/** Build Arabic alerts + a daily summary from stock, recipes, accounting and staff data. */
export function buildInsights(input: {
  items: InventoryItem[];
  recipeRows: Array<{ name: string; cost: number | null; price: number }>;
  acct: AccountingSummary | null;
  employees: number;
  presentToday: number;
  highCostPct?: number;
}): InsightsResult {
  const limit = input.highCostPct ?? 40;
  const rows: InsightRow[] = [];
  const out = input.items.filter((it) => it.qty <= 0);
  const low = input.items.filter((it) => it.qty > 0 && it.lowAt > 0 && it.qty <= it.lowAt);
  for (const it of out) rows.push({ level: 'bad', text: `${it.name} خلص من المخزون. اطلبه في أقرب وقت.` });
  for (const it of low) {
    rows.push({ level: 'warn', text: `${it.name} قرّب يخلص: فاضل ${it.qty} ${it.unit} بس.` });
  }
  for (const r of input.recipeRows) {
    if (r.cost === null || r.price <= 0) continue;
    const pct = Math.round((r.cost / r.price) * 100);
    if (r.cost > r.price) {
      rows.push({ level: 'bad', text: `${r.name} بتتباع بخسارة: تكلفته ${egp(r.cost)} وسعره ${egp(r.price)}.` });
    } else if (pct > limit) {
      rows.push({ level: 'warn', text: `${r.name} تكلفته عالية (${pct.toLocaleString('ar-EG')}٪ من السعر). فكّر ترفع السعر أو تقلل الكمية.` });
    }
  }
  if (input.employees > 0 && input.presentToday === 0) {
    rows.push({ level: 'warn', text: 'لسه ماسجلتش حضور النهارده.' });
  }
  const parts: string[] = [];
  if (input.acct) {
    const t = input.acct.today;
    const m = input.acct.month;
    parts.push(
      t.salesCount === 0 && t.sales === 0
        ? 'النهارده لسه مفيش مبيعات.'
        : `النهارده بعت بـ ${egp(t.sales)} من ${t.salesCount.toLocaleString('ar-EG')} طلب.`
    );
    if (t.expenses > 0) parts.push(`صرفت ${egp(t.expenses)} مشتريات.`);
    parts.push(
      m.profit >= 0
        ? `ربح الشهر لحد دلوقتي ${egp(m.profit)}.`
        : `الشهر لحد دلوقتي خسارة ${egp(-m.profit)} (المصروفات أكتر من المبيعات).`
    );
  }
  if (rows.length === 0) rows.push({ level: 'ok', text: 'كله تمام: مفيش تنبيهات دلوقتي.' });
  else parts.push(`عندك ${rows.length.toLocaleString('ar-EG')} تنبيه محتاج انتباه.`);
  return { rows, summary: parts.join(' ') };
}
