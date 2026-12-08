import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  ChefHat,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Save,
  ScrollText,
  ShoppingCart,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { Order, Product, Shop } from '../types';
import { formatMoney } from '../utils/calculations';
import {
  EMPTY_INVENTORY,
  INVENTORY_UNITS,
  cairoDayKey,
  convertInventoryQty,
  fetchInventory,
  newAttendanceId,
  newEmployeeId,
  buildInsights,
  newInventoryItemId,
  newPurchaseId,
  newSupplierId,
  postPurchase,
  recipeLineCost,
  loadLocalInventory,
  localInventoryPending,
  localPendingEdits,
  mergeInventories,
  saveLocalInventory,
  saveInventory,
  summarizeAccounting,
  type AccountingSummary,
  type InventoryLoadError,
  type InventoryDoc,
  type InventoryItem,
  type Recipe,
  type RecipeLine,
} from '../utils/inventory';
import { BUILD_STAMP } from '../buildInfo';
import { fetchInboxOrders } from '../utils/orderInbox';
import { tx, useUiLang } from '../utils/uiLang';

interface InventoryPanelProps {
  shop: Shop;
  products: Product[];
  onClose: () => void;
}

type PanelTab = 'stock' | 'recipes' | 'purchases' | 'accounts' | 'hr' | 'insights' | 'log';

const CAIRO_TZ = 'Africa/Cairo';

function fmtWhen(at: number, isEn: boolean): string {
  return new Date(at).toLocaleString(isEn ? 'en-EG' : 'ar-EG', {
    timeZone: CAIRO_TZ,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    day: 'numeric',
    month: 'short',
  });
}

/** Short label for a Cairo day key, e.g. "الأحد ٣٠". */
function fmtDayKey(key: string, isEn: boolean): string {
  return new Date(`${key}T12:00:00Z`).toLocaleDateString(isEn ? 'en-EG' : 'ar-EG', {
    timeZone: CAIRO_TZ,
    weekday: 'short',
    day: 'numeric',
  });
}

const inputCls = 'sf-inp min-h-[38px] text-sm';
const labelCls = 'text-[11px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]';

function qtyStep(unit: string): number {
  const u = String(unit || '').trim();
  if (u === 'كجم' || u === 'كيلو' || u === 'kg' || u === 'لتر' || u === 'l') return 0.5;
  if (u === 'جرام' || u === 'جم' || u === 'g' || u === 'مل' || u === 'مللي' || u === 'ml') return 50;
  return 1;
}

function fmtQty(qty: number): string {
  const r = Math.round(qty * 1000) / 1000;
  return Number.isInteger(r) ? String(r) : String(r);
}

export const InventoryPanel: React.FC<InventoryPanelProps> = ({ shop, products, onClose }) => {
  const { isEn } = useUiLang();
  const [tab, setTab] = useState<PanelTab>('stock');
  const [doc, setDoc] = useState<InventoryDoc>(() => loadLocalInventory(shop.id) || EMPTY_INVENTORY);
  const [loading, setLoading] = useState<boolean>(() => !loadLocalInventory(shop.id));
  const [loadError, setLoadError] = useState<InventoryLoadError | null>(null);
  // 'synced' = the server has this doc, 'offline' = we are working from the device copy.
  const [syncState, setSyncState] = useState<'synced' | 'offline'>(() =>
    localInventoryPending(shop.id) ? 'offline' : 'synced'
  );
  // How many edits this device is holding that the server has not accepted yet.
  const [unsent, setUnsent] = useState<number>(() => localPendingEdits(shop.id));
  const hydratedRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [savedTick, setSavedTick] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string>('');

  // New item form
  const [nName, setNName] = useState('');
  const [nUnit, setNUnit] = useState('قطعة');
  const [nQty, setNQty] = useState('');
  const [nCost, setNCost] = useState('');
  const [nLow, setNLow] = useState('');

  // Purchase form
  const [pItemId, setPItemId] = useState('');
  const [pQty, setPQty] = useState('');
  const [pUnit, setPUnit] = useState('');
  const [pCost, setPCost] = useState('');
  const [pSupplierId, setPSupplierId] = useState('');
  const [pBusy, setPBusy] = useState(false);
  const [pError, setPError] = useState(false);

  // Supplier form
  const [sName, setSName] = useState('');
  const [sPhone, setSPhone] = useState('');

  // Employee form
  const [eName, setEName] = useState('');
  const [eRole, setERole] = useState('');
  const [ePhone, setEPhone] = useState('');
  const [eSalary, setESalary] = useState('');
  const [eShift, setEShift] = useState('');

  const todayKey = cairoDayKey(Date.now());

  const addEmployee = () => {
    const name = eName.trim();
    if (!name) return;
    setDoc((d) => ({
      ...d,
      employees: [
        ...d.employees,
        {
          id: newEmployeeId(),
          name,
          role: eRole.trim(),
          phone: ePhone.trim(),
          salary: Number(eSalary) || 0,
          shift: eShift.trim(),
        },
      ],
    }));
    setEName('');
    setERole('');
    setEPhone('');
    setESalary('');
    setEShift('');
    markEdited();
  };

  const removeEmployee = (id: string) => {
    setDoc((d) => ({
      ...d,
      employees: d.employees.filter((e) => e.id !== id),
      attendance: d.attendance.filter((a) => a.employeeId !== id),
    }));
    markEdited();
  };

  const setAttendance = (employeeId: string, present: boolean) => {
    setDoc((d) => {
      const rest = d.attendance.filter((a) => !(a.employeeId === employeeId && a.day === todayKey));
      return { ...d, attendance: [...rest, { id: newAttendanceId(), employeeId, day: todayKey, present }] };
    });
    markEdited();
  };

  const todayAttendance = (employeeId: string): boolean | null => {
    const a = doc.attendance.find((x) => x.employeeId === employeeId && x.day === todayKey);
    return a ? a.present : null;
  };

  const presentToday = doc.employees.filter((e) => todayAttendance(e.id) === true).length;

  // Accounting tab
  const [acctOrders, setAcctOrders] = useState<Order[] | null>(null);
  const [acctError, setAcctError] = useState(false);

  useEffect(() => {
    if ((tab !== 'accounts' && tab !== 'insights') || acctOrders !== null) return;
    let alive = true;
    setAcctError(false);
    void fetchInboxOrders(shop.id).then((r) => {
      if (!alive) return;
      if (r) setAcctOrders(r.orders);
      else setAcctError(true);
    });
    return () => {
      alive = false;
    };
  }, [tab, acctOrders, shop.id]);

  const payrollMonthly = useMemo(
    () => doc.employees.reduce((s, e) => s + (Number(e.salary) || 0), 0),
    [doc.employees]
  );

  const acct: AccountingSummary | null = useMemo(
    () => (acctOrders ? summarizeAccounting(acctOrders, doc.purchases, Date.now(), payrollMonthly) : null),
    [acctOrders, doc.purchases, payrollMonthly]
  );

  // The server is a background sync, never a gate: the panel always renders from the device copy.
  // Every refusal that needs a sign-in behaves the same way, whichever layer noticed it.
  const authLike = loadError === 'auth' || loadError === 'refused' || loadError === 'no-token';

  const load = async () => {
    setLoadError(null);
    const res = await fetchInventory(shop.id);
    if (res.ok) {
      const local = loadLocalInventory(shop.id);
      if (local && localInventoryPending(shop.id)) {
        // This device holds edits made while the session was refused. Merge them with whatever the
        // server has now (another device may have added stock in the meantime), then push.
        const merged = mergeInventories(res.doc, local);
        setDoc(merged);
        saveLocalInventory(shop.id, merged, true);
        const pushed = await saveInventory(shop.id, merged.items, merged.recipes, merged.suppliers, merged.employees, merged.attendance);
        if (pushed) {
          saveLocalInventory(shop.id, merged, false, 0);
          setDirty(false);
          setUnsent(0);
          setLoadError(null);
          setSyncState('synced');
        } else {
          setSyncState('offline');
        }
      } else {
        setDoc(res.doc);
        saveLocalInventory(shop.id, res.doc, false, 0);
        setDirty(false);
        setUnsent(0);
        setLoadError(null);
        setSyncState('synced');
      }
    } else {
      // No wall, no login screen: keep the device copy and say honestly why the server is missing.
      setLoadError(res.reason);
      setSyncState('offline');
    }
    hydratedRef.current = true;
    setLoading(false);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shop.id]);

  // Mirror every change to the device copy, so a refused session never loses what he typed.
  useEffect(() => {
    // Never write before the first sync decides, or the mount render would clear the pending flag
    // and drop edits made while the session was refused.
    if (!hydratedRef.current) return;
    saveLocalInventory(shop.id, doc, dirty || syncState === 'offline', unsent);
  }, [doc, shop.id, dirty, syncState]);

  const lowItems = useMemo(
    () => doc.items.filter((it) => it.lowAt > 0 && it.qty <= it.lowAt),
    [doc.items]
  );

  const stockValue = useMemo(
    () => doc.items.reduce((s, it) => s + it.qty * it.unitCost, 0),
    [doc.items]
  );

  const recipeSummary = useMemo(() => {
    const rows: Array<{ productId: string; name: string; cost: number | null; price: number }> = [];
    for (const [pid, r] of Object.entries(doc.recipes)) {
      const prod = products.find((p) => p.id === pid);
      let cost: number | null = 0;
      for (const line of r.lines) {
        const c = recipeLineCost(line, doc.items.find((it) => it.id === line.itemId));
        if (c === null) {
          cost = null;
          break;
        }
        cost += c;
      }
      rows.push({ productId: pid, name: r.productName || prod?.name || pid, cost, price: prod?.price || 0 });
    }
    return rows;
  }, [doc.recipes, doc.items, products]);

  const insights = useMemo(
    () =>
      buildInsights({
        items: doc.items,
        recipeRows: recipeSummary,
        acct,
        employees: doc.employees.length,
        presentToday,
      }),
    [doc.items, recipeSummary, acct, doc.employees.length, presentToday]
  );

  // One local edit = one unsent change, so the badge can say how much is really waiting.
  const markEdited = () => {
    setDirty(true);
    setUnsent((n) => n + 1);
  };

  const updateItem = (id: string, patch: Partial<InventoryItem>) => {
    setDoc((d) => ({
      ...d,
      items: d.items.map((it) => (it.id === id ? { ...it, ...patch, updatedAt: Date.now() } : it)),
    }));
    markEdited();
  };

  const removeItem = (id: string) => {
    setDoc((d) => {
      const recipes: Record<string, Recipe> = {};
      for (const [pid, r] of Object.entries(d.recipes)) {
        const lines = r.lines.filter((l) => l.itemId !== id);
        if (lines.length) recipes[pid] = { ...r, lines };
      }
      return { ...d, items: d.items.filter((it) => it.id !== id), recipes };
    });
    setConfirmDeleteId(null);
    markEdited();
  };

  const addItem = () => {
    const name = nName.trim();
    if (!name) return;
    const item: InventoryItem = {
      id: newInventoryItemId(),
      name,
      unit: nUnit,
      qty: Math.max(0, Number(nQty) || 0),
      unitCost: Math.max(0, Number(nCost) || 0),
      lowAt: Math.max(0, Number(nLow) || 0),
      updatedAt: Date.now(),
    };
    setDoc((d) => ({ ...d, items: [...d.items, item] }));
    setNName('');
    setNQty('');
    setNCost('');
    setNLow('');
    markEdited();
  };

  const selectedRecipe: Recipe = doc.recipes[selectedProductId] || {
    productName: products.find((p) => p.id === selectedProductId)?.name || '',
    lines: [],
  };

  const updateRecipe = (productId: string, recipe: Recipe | null) => {
    setDoc((d) => {
      const recipes = { ...d.recipes };
      if (recipe && recipe.lines.length) recipes[productId] = recipe;
      else delete recipes[productId];
      return { ...d, recipes };
    });
    markEdited();
  };

  const setRecipeLine = (productId: string, idx: number, patch: Partial<RecipeLine>) => {
    const prod = products.find((p) => p.id === productId);
    const cur = doc.recipes[productId] || { productName: prod?.name || '', lines: [] };
    const lines = cur.lines.map((l, i) => (i === idx ? { ...l, ...patch } : l));
    updateRecipe(productId, { ...cur, lines });
  };

  const addRecipeLine = (productId: string) => {
    if (!doc.items.length) return;
    const prod = products.find((p) => p.id === productId);
    const cur = doc.recipes[productId] || { productName: prod?.name || '', lines: [] };
    const first = doc.items[0];
    updateRecipe(productId, {
      ...cur,
      productName: cur.productName || prod?.name || '',
      lines: [...cur.lines, { itemId: first.id, qty: 1, unit: first.unit }],
    });
  };

  const removeRecipeLine = (productId: string, idx: number) => {
    const prod = products.find((p) => p.id === productId);
    const cur = doc.recipes[productId] || { productName: prod?.name || '', lines: [] };
    updateRecipe(productId, { ...cur, lines: cur.lines.filter((_, i) => i !== idx) });
  };

  const selectedCost = useMemo(() => {
    if (!selectedProductId) return null;
    let cost = 0;
    for (const line of selectedRecipe.lines) {
      const c = recipeLineCost(line, doc.items.find((it) => it.id === line.itemId));
      if (c === null) return null;
      cost += c;
    }
    return cost;
  }, [selectedProductId, selectedRecipe, doc.items]);

  // A shop that signs in with a password has no Firebase token to fall back on, so a token the
  // server no longer accepts can only be replaced by signing in again. Nothing on this device is
  // lost: the record is stored with pending=true and the panel merges it back on the next load.
  const signInAgain = () => {
    // Nothing is written here on purpose: the device copy already holds the edits (the persist
    // effect keeps it up to date), and writing this screen's in-memory doc would replace them with
    // whatever the panel happens to be showing.
    const slug = String((shop as unknown as { storeSlug?: string }).storeSlug || shop.id || '');
    window.location.assign(slug ? `/login?owner=${encodeURIComponent(slug)}` : '/login');
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(false);
    let toSave = doc;
    if (syncState === 'offline') {
      // Coming back from an offline stretch: the server may have gained items from another device,
      // so merge before replacing the server copy instead of overwriting it.
      const remote = await fetchInventory(shop.id);
      if (remote.ok) {
        toSave = mergeInventories(remote.doc, doc);
        setDoc(toSave);
      }
    }
    saveLocalInventory(shop.id, toSave, true);
    const ok = await saveInventory(shop.id, toSave.items, toSave.recipes, toSave.suppliers, toSave.employees, toSave.attendance);
    setSaving(false);
    setDirty(false);
    setSavedTick(true);
    setTimeout(() => setSavedTick(false), 2500);
    if (ok) {
      saveLocalInventory(shop.id, toSave, false, 0);
      setUnsent(0);
      setLoadError(null);
      setSyncState('synced');
      void load();
    } else {
      // Saved on the device; the server copy catches up when the session is valid again. Ask once
      // why it refused, so a dead session is shown as a dead session and not as a vague badge.
      const probe = await fetchInventory(shop.id);
      setLoadError(probe.ok ? null : probe.reason);
      setSyncState('offline');
    }
  };

  const monthSpend = useMemo(() => {
    const now = new Date();
    return doc.purchases
      .filter((p) => {
        const d = new Date(p.at);
        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
      })
      .reduce((s, p) => s + p.total, 0);
  }, [doc.purchases]);

  const addSupplier = () => {
    const name = sName.trim();
    if (!name) return;
    setDoc((d) => ({
      ...d,
      suppliers: [...d.suppliers, { id: newSupplierId(), name, phone: sPhone.trim(), notes: '' }],
    }));
    setSName('');
    setSPhone('');
    markEdited();
  };

  const submitPurchase = async () => {
    const qty = Number(pQty);
    const item = doc.items.find((it) => it.id === pItemId);
    if (!item || !(qty > 0) || pBusy) return;
    setPBusy(true);
    setPError(false);
    const supplier = doc.suppliers.find((s) => s.id === pSupplierId);
    const ok = await postPurchase(shop.id, {
      id: newPurchaseId(),
      supplierId: supplier?.id || '',
      supplierName: supplier?.name || '',
      notes: '',
      lines: [
        {
          itemId: item.id,
          qty,
          unit: pUnit || item.unit,
          unitCost: Number(pCost) || 0,
        },
      ],
    });
    setPBusy(false);
    if (ok) {
      setPItemId('');
      setPQty('');
      setPCost('');
      void load();
    } else {
      setPError(true);
    }
  };

  const tabBtn = (id: PanelTab, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      onClick={() => setTab(id)}
      className={`flex-1 min-h-[40px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
        tab === id
          ? 'bg-[#15803D] text-white'
          : 'bg-[#F6FBF7] dark:bg-[#0F1712] text-[#4B5B52] dark:text-[#A3B5AA] border border-[#CFE3D5] dark:border-[#2C3D32]'
      }`}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div className="sf-card w-full max-w-2xl h-[92vh] p-4 sm:p-5 shadow-xl flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#CFE3D5] dark:border-[#2C3D32]">
        <div className="flex items-center gap-2 min-w-0">
          <Boxes className="w-5 h-5 text-[#15803D] shrink-0" />
          <h3 className="text-lg font-extrabold leading-tight">
            {tx(isEn, 'المخزون والوصفات', 'Inventory & Recipes')}
          </h3>
          {lowItems.length > 0 && (
            <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] text-[10px] font-black">
              <AlertTriangle className="w-3 h-3" />
              {tx(isEn, `${lowItems.length} ناقص`, `${lowItems.length} low`)}
            </span>
          )}
          {!loading && authLike && (
            <button
              type="button"
              onClick={signInAgain}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#FEE2E2] text-[#991B1B] text-[10px] font-black"
              title={tx(
                isEn,
                'السيرفر رفض الجلسة. سجل دخول تاني وهتلاقي كل حاجة زي ما هي.',
                'The server refused this session. Sign in again and everything stays as it is.'
              )}
            >
              <AlertTriangle className="w-3 h-3" />
              {tx(isEn, 'انتهت الجلسة · سجل دخول تاني', 'Session ended · sign in again')}
            </button>
          )}
          {!loading && !authLike && unsent > 0 && (
            <span
              className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] text-[10px] font-black"
              title={tx(
                isEn,
                'فيه تعديلات محفوظة على الجهاز ولسه ماترفعتش للسيرفر.',
                'Changes are saved on this device and have not reached the server yet.'
              )}
            >
              <AlertTriangle className="w-3 h-3" />
              {tx(isEn, `غير متزامن · ${unsent} تعديل`, `Not synced · ${unsent} change${unsent === 1 ? '' : 's'}`)}
              <button
                type="button"
                onClick={() => void handleSave()}
                className="underline font-black"
              >
                {tx(isEn, 'إرسال', 'Send')}
              </button>
            </span>
          )}
          {!loading && !authLike && unsent === 0 && (loadError === 'network' || loadError === 'server') && (
            <button
              type="button"
              onClick={() => void load()}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E5E7EB] text-[#374151] text-[10px] font-black"
              title={tx(isEn, 'مش قادر أوصل للسيرفر. جرّب تاني.', 'Cannot reach the server. Try again.')}
            >
              <AlertTriangle className="w-3 h-3" />
              {tx(isEn, 'مش متصل بالسيرفر · حاول تاني', 'Not connected · retry')}
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void load()}
            className="sf-btn sf-icon-btn"
            title={tx(isEn, 'تحديث', 'Refresh')}
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="sf-btn sf-icon-btn"
            title={tx(isEn, 'إغلاق', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 py-3">
        {tabBtn('stock', tx(isEn, 'المخزون', 'Stock'), <Boxes className="w-3.5 h-3.5" />)}
        {tabBtn('recipes', tx(isEn, 'الوصفات', 'Recipes'), <ChefHat className="w-3.5 h-3.5" />)}
        {tabBtn('purchases', tx(isEn, 'المشتريات', 'Purchases'), <ShoppingCart className="w-3.5 h-3.5" />)}
        {tabBtn('accounts', tx(isEn, 'الحسابات', 'Accounts'), <Wallet className="w-3.5 h-3.5" />)}
        {tabBtn('hr', tx(isEn, 'الموظفين', 'Staff'), <Users className="w-3.5 h-3.5" />)}
        {tabBtn('insights', tx(isEn, 'تقارير', 'Reports'), <AlertTriangle className="w-3.5 h-3.5" />)}
        {tabBtn('log', tx(isEn, 'السجل', 'Log'), <ScrollText className="w-3.5 h-3.5" />)}
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#15803D]" />
        </div>
      ) : loadError ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 px-4 text-center">
          <p className="text-sm font-bold text-[#4B5B52] dark:text-[#A3B5AA] leading-relaxed">
            {authLike
              ? tx(
                  isEn,
                  loadError === 'no-token'
                    ? 'مفيش جلسة متجر محفوظة على الجهاز ده. سجّل الدخول بكلمة سر المتجر.'
                    : loadError === 'refused'
                      ? 'السيرفر رفض جلسة المتجر. سجّل الدخول تاني بإيميل المتجر وكلمة السر. الحساب اللي داخل بجوجل لازم يكون مربوط بصاحب المتجر، وإلا جوجل لوحده مش هيفتحه.'
                      : 'المخزون محتاج جلسة متجر سارية. جرّب إعادة المحاولة، ولو فضلت المشكلة سجّل الدخول بكلمة سر المتجر.',
                  loadError === 'no-token'
                    ? 'No shop session is saved on this device. Sign in with the shop password.'
                    : loadError === 'refused'
                      ? 'The server refused the shop session. Sign in again with the shop email and password. A Google account only opens a shop it is linked to as the owner.'
                      : 'Inventory needs a valid shop session. Try again, and if it still fails sign in with the shop password.'
                )
              : loadError === 'network'
                ? tx(
                    isEn,
                    'مفيش اتصال بالإنترنت. اتأكد من الشبكة وحاول تاني.',
                    'No internet connection. Check your network and try again.'
                  )
                : tx(isEn, 'تعذر تحميل المخزون.', 'Could not load inventory.')}
          </p>
          <p className="text-[10px] font-bold text-[#94A3B8] tabular-nums" dir="ltr">
            build {BUILD_STAMP} · code {loadError === 'no-token' ? 'no-session' : loadError}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {authLike && (
              <button
                type="button"
                onClick={() => window.location.assign('/login')}
                className="sf-btn-primary text-xs px-5"
              >
                {tx(isEn, 'تسجيل الدخول', 'Sign in')}
              </button>
            )}
            <button type="button" onClick={() => void load()} className="sf-btn-primary text-xs px-5">
              {tx(isEn, 'إعادة المحاولة', 'Retry')}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto space-y-3 pe-1">
          {tab === 'stock' && (
            <>
              {/* Stock value summary */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32]">
                  <div className={labelCls}>{tx(isEn, 'عدد الخامات', 'Items')}</div>
                  <div className="text-xl font-extrabold tabular-nums">{doc.items.length}</div>
                </div>
                <div className="p-3 rounded-2xl bg-[#DCFCE7] dark:bg-[#173323]">
                  <div className={labelCls}>{tx(isEn, 'قيمة المخزون', 'Stock value')}</div>
                  <div className="text-xl font-extrabold text-[#15803D] dark:text-[#4ADE80] tabular-nums">
                    {formatMoney(stockValue, shop.country)}
                  </div>
                </div>
              </div>

              {/* Add item */}
              <div className="p-3 rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] space-y-2">
                <b className="text-sm font-extrabold">{tx(isEn, 'إضافة خامة', 'Add stock item')}</b>
                <input
                  className={`${inputCls} w-full`}
                  placeholder={tx(isEn, 'اسم الخامة (مثال: لحمة، أرز، زيت)', 'Item name (e.g. beef, rice, oil)')}
                  value={nName}
                  onChange={(e) => setNName(e.target.value)}
                />
                <div className="grid grid-cols-2 gap-2">
                  <select className={inputCls} value={nUnit} onChange={(e) => setNUnit(e.target.value)}>
                    {INVENTORY_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                  <input
                    className={inputCls}
                    type="number"
                    min="0"
                    placeholder={tx(isEn, 'الكمية الحالية', 'Current qty')}
                    value={nQty}
                    onChange={(e) => setNQty(e.target.value)}
                  />
                  <input
                    className={inputCls}
                    type="number"
                    min="0"
                    placeholder={tx(isEn, 'سعر الوحدة (التكلفة)', 'Unit cost')}
                    value={nCost}
                    onChange={(e) => setNCost(e.target.value)}
                  />
                  <input
                    className={inputCls}
                    type="number"
                    min="0"
                    placeholder={tx(isEn, 'حد التنبيه (اختياري)', 'Low-stock alert (optional)')}
                    value={nLow}
                    onChange={(e) => setNLow(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  onClick={addItem}
                  disabled={!nName.trim()}
                  className="sf-btn-primary w-full min-h-[40px] text-sm disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  {tx(isEn, 'إضافة للمخزون', 'Add to stock')}
                </button>
              </div>

              {/* Items list */}
              {doc.items.length === 0 ? (
                <p className="text-center text-xs font-bold text-[#4B5B52] dark:text-[#A3B5AA] py-4">
                  {tx(
                    isEn,
                    'لسه مفيش خامات. أضف خاماتك فوق، وبعدين اربطها بالأصناف من تبويب الوصفات.',
                    'No stock items yet. Add items above, then link them to menu items in the Recipes tab.'
                  )}
                </p>
              ) : (
                doc.items.map((it) => {
                  const isLow = it.lowAt > 0 && it.qty <= it.lowAt;
                  return (
                    <div
                      key={it.id}
                      className={`p-3 rounded-2xl border space-y-2 ${
                        isLow
                          ? 'border-[#F59E0B] bg-[#FFFBEB] dark:bg-[#231A06]'
                          : 'border-[#CFE3D5] dark:border-[#2C3D32]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-extrabold text-sm">{it.name}</span>
                          <span className="text-[10px] font-bold text-[#4B5B52] dark:text-[#A3B5AA] ms-1.5">
                            {it.unit}
                          </span>
                          {isLow && (
                            <span className="ms-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] text-[9px] font-black">
                              <AlertTriangle className="w-2.5 h-2.5" />
                              {tx(isEn, 'ناقص', 'Low')}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => (confirmDeleteId === it.id ? removeItem(it.id) : setConfirmDeleteId(it.id))}
                          className={`min-h-[32px] px-2.5 rounded-xl text-[10px] font-extrabold inline-flex items-center gap-1 ${
                            confirmDeleteId === it.id
                              ? 'bg-[#DC2626] text-white'
                              : 'bg-[#FEE2E2] dark:bg-[#2A1212] text-[#DC2626]'
                          }`}
                        >
                          <Trash2 className="w-3 h-3" />
                          {confirmDeleteId === it.id ? tx(isEn, 'تأكيد الحذف؟', 'Confirm?') : tx(isEn, 'حذف', 'Delete')}
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateItem(it.id, {
                              qty: Math.max(0, Math.round((it.qty - qtyStep(it.unit)) * 1000) / 1000),
                            })
                          }
                          className="sf-btn sf-icon-btn shrink-0"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <input
                          className={`${inputCls} flex-1 text-center tabular-nums`}
                          type="number"
                          min="0"
                          value={it.qty}
                          onChange={(e) => updateItem(it.id, { qty: Math.max(0, Number(e.target.value) || 0) })}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateItem(it.id, { qty: Math.round((it.qty + qtyStep(it.unit)) * 1000) / 1000 })
                          }
                          className="sf-btn sf-icon-btn shrink-0"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <div className={labelCls}>{tx(isEn, 'الوحدة', 'Unit')}</div>
                          <select
                            className={`${inputCls} w-full`}
                            value={it.unit}
                            onChange={(e) => updateItem(it.id, { unit: e.target.value })}
                          >
                            {INVENTORY_UNITS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <div className={labelCls}>{tx(isEn, 'سعر الوحدة', 'Unit cost')}</div>
                          <input
                            className={`${inputCls} w-full tabular-nums`}
                            type="number"
                            min="0"
                            value={it.unitCost}
                            onChange={(e) => updateItem(it.id, { unitCost: Math.max(0, Number(e.target.value) || 0) })}
                          />
                        </div>
                        <div>
                          <div className={labelCls}>{tx(isEn, 'حد التنبيه', 'Alert at')}</div>
                          <input
                            className={`${inputCls} w-full tabular-nums`}
                            type="number"
                            min="0"
                            value={it.lowAt}
                            onChange={(e) => updateItem(it.id, { lowAt: Math.max(0, Number(e.target.value) || 0) })}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </>
          )}

          {tab === 'recipes' && (
            <>
              <p className="text-[11px] font-bold text-[#4B5B52] dark:text-[#A3B5AA] leading-relaxed">
                {tx(
                  isEn,
                  'اربط كل صنف في المنيو بالخامات اللي بيستهلكها. أول ما طلب يتأكد، الكمية بتتخصم من المخزون لوحدها، وبتعرف تكلفة كل صنف وربحه.',
                  'Link each menu item to the ingredients it uses. When an order is confirmed, stock is deducted automatically and you see each item\'s food cost and profit.'
                )}
              </p>

              {doc.items.length === 0 && (
                <p className="text-center text-xs font-bold text-[#92400E] bg-[#FEF3C7] rounded-2xl py-3 px-4">
                  {tx(isEn, 'أضف خامات من تبويب المخزون الأول.', 'Add stock items in the Stock tab first.')}
                </p>
              )}

              {/* Products with recipes */}
              {recipeSummary.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {recipeSummary.map((r) => {
                    const pct = r.cost !== null && r.price > 0 ? Math.round((r.cost / r.price) * 100) : null;
                    return (
                      <button
                        key={r.productId}
                        type="button"
                        onClick={() => setSelectedProductId(r.productId)}
                        className={`px-2.5 py-1.5 rounded-xl text-[10px] font-extrabold border ${
                          selectedProductId === r.productId
                            ? 'bg-[#15803D] text-white border-[#15803D]'
                            : 'bg-[#F6FBF7] dark:bg-[#0F1712] border-[#CFE3D5] dark:border-[#2C3D32]'
                        }`}
                      >
                        {r.name}
                        {pct !== null && <span className="tabular-nums"> · {pct}%</span>}
                      </button>
                    );
                  })}
                </div>
              )}

              <select
                className={`${inputCls} w-full`}
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
              >
                <option value="">{tx(isEn, 'اختار صنف من المنيو…', 'Pick a menu item…')}</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.category} · {formatMoney(p.price, shop.country, 0)}
                  </option>
                ))}
              </select>

              {selectedProductId && (
                <div className="p-3 rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] space-y-2.5">
                  <b className="text-sm font-extrabold">
                    {products.find((p) => p.id === selectedProductId)?.name || selectedRecipe.productName}
                  </b>
                  {selectedRecipe.lines.map((line, idx) => {
                    const item = doc.items.find((it) => it.id === line.itemId);
                    const cost = recipeLineCost(line, item);
                    return (
                      <div key={idx} className="flex items-center gap-1.5">
                        <select
                          className={`${inputCls} flex-1 min-w-0`}
                          value={line.itemId}
                          onChange={(e) => {
                            const nextItem = doc.items.find((it) => it.id === e.target.value);
                            setRecipeLine(selectedProductId, idx, {
                              itemId: e.target.value,
                              unit: nextItem?.unit || line.unit,
                            });
                          }}
                        >
                          {doc.items.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name}
                            </option>
                          ))}
                        </select>
                        <input
                          className={`${inputCls} w-16 text-center tabular-nums px-1`}
                          type="number"
                          min="0"
                          step="any"
                          value={line.qty}
                          onChange={(e) =>
                            setRecipeLine(selectedProductId, idx, { qty: Math.max(0, Number(e.target.value) || 0) })
                          }
                        />
                        <select
                          className={`${inputCls} w-[74px] px-1`}
                          value={line.unit}
                          onChange={(e) => setRecipeLine(selectedProductId, idx, { unit: e.target.value })}
                        >
                          {INVENTORY_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => removeRecipeLine(selectedProductId, idx)}
                          className="sf-btn sf-icon-btn shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[#DC2626]" />
                        </button>
                        {cost === null && item && (
                          <span className="text-[9px] font-black text-[#92400E] shrink-0">
                            {tx(isEn, 'وحدة غير متوافقة', 'Unit mismatch')}
                          </span>
                        )}
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => addRecipeLine(selectedProductId)}
                    disabled={!doc.items.length}
                    className="sf-btn w-full min-h-[38px] text-xs disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {tx(isEn, 'إضافة خامة للوصفة', 'Add ingredient')}
                  </button>

                  {/* Food cost panel */}
                  {selectedRecipe.lines.length > 0 &&
                    (() => {
                      const prod = products.find((p) => p.id === selectedProductId);
                      const price = prod?.price || 0;
                      const cost = selectedCost;
                      const profit = cost !== null ? price - cost : null;
                      const pct = cost !== null && price > 0 ? (cost / price) * 100 : null;
                      return (
                        <div className="grid grid-cols-3 gap-2 pt-1">
                          <div className="p-2.5 rounded-xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32] text-center">
                            <div className={labelCls}>{tx(isEn, 'التكلفة', 'Cost')}</div>
                            <div className="text-sm font-extrabold tabular-nums">
                              {cost !== null ? formatMoney(cost, shop.country) : '—'}
                            </div>
                          </div>
                          <div className="p-2.5 rounded-xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32] text-center">
                            <div className={labelCls}>{tx(isEn, 'الربح', 'Profit')}</div>
                            <div className="text-sm font-extrabold text-[#15803D] dark:text-[#4ADE80] tabular-nums">
                              {profit !== null ? formatMoney(profit, shop.country) : '—'}
                            </div>
                          </div>
                          <div className="p-2.5 rounded-xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32] text-center">
                            <div className={labelCls}>{tx(isEn, 'نسبة التكلفة', 'Cost %')}</div>
                            <div
                              className={`text-sm font-extrabold tabular-nums ${
                                pct !== null && pct > 40 ? 'text-[#DC2626]' : 'text-[#15803D] dark:text-[#4ADE80]'
                              }`}
                            >
                              {pct !== null ? `${Math.round(pct)}%` : '—'}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                </div>
              )}
            </>
          )}

          {tab === 'purchases' && (
            <>
              <div className="flex items-center gap-2">
                <div className="flex-1 rounded-2xl bg-[#DCFCE7] dark:bg-[#173323] p-3 text-center">
                  <div className="text-[10px] font-bold text-[#3F6B4F] dark:text-[#9FC9AE]">
                    {tx(isEn, 'مشتريات الشهر ده', 'Spend this month')}
                  </div>
                  <div className="text-lg font-extrabold text-[#14532D] dark:text-[#BBF7D9]">
                    {formatMoney(monthSpend)}
                  </div>
                </div>
                <div className="flex-1 rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32] p-3 text-center">
                  <div className="text-[10px] font-bold text-[#3F6B4F] dark:text-[#9FC9AE]">
                    {tx(isEn, 'عدد الفواتير', 'Purchases')}
                  </div>
                  <div className="text-lg font-extrabold">{doc.purchases.length}</div>
                </div>
              </div>

              {/* Record a purchase */}
              <div className="rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] p-3 space-y-2">
                <div className="text-xs font-extrabold">{tx(isEn, 'تسجيل شراء (بيضيف للمخزون)', 'Record a purchase (adds stock)')}</div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className={inputCls}
                    value={pItemId}
                    onChange={(e) => {
                      const it = doc.items.find((x) => x.id === e.target.value);
                      setPItemId(e.target.value);
                      setPUnit(it?.unit || '');
                      setPCost(it && it.unitCost ? String(it.unitCost) : '');
                    }}
                  >
                    <option value="">{tx(isEn, 'اختار الخامة…', 'Pick an item…')}</option>
                    {doc.items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} ({it.unit})
                      </option>
                    ))}
                  </select>
                  <select className={inputCls} value={pSupplierId} onChange={(e) => setPSupplierId(e.target.value)}>
                    <option value="">{tx(isEn, 'بدون مورد', 'No supplier')}</option>
                    {doc.suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <input
                    className={inputCls}
                    type="number"
                    inputMode="decimal"
                    placeholder={tx(isEn, 'الكمية', 'Quantity')}
                    value={pQty}
                    onChange={(e) => setPQty(e.target.value)}
                  />
                  <select className={inputCls} value={pUnit} onChange={(e) => setPUnit(e.target.value)}>
                    {INVENTORY_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                  <input
                    className={inputCls}
                    type="number"
                    inputMode="decimal"
                    placeholder={tx(isEn, 'سعر الوحدة (ج)', 'Unit price (EGP)')}
                    value={pCost}
                    onChange={(e) => setPCost(e.target.value)}
                  />
                  <div className={`${inputCls} flex items-center justify-between bg-[#F6FBF7] dark:bg-[#0F1712]`}>
                    <span className={labelCls}>{tx(isEn, 'الإجمالي', 'Total')}</span>
                    <span className="font-extrabold">{formatMoney((Number(pQty) || 0) * (Number(pCost) || 0))}</span>
                  </div>
                </div>
                {pError && (
                  <p className="text-xs font-bold text-[#B42318]">
                    {tx(isEn, 'تعذر تسجيل الشراء، حاول مرة أخرى.', 'Could not record the purchase, try again.')}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void submitPurchase()}
                  disabled={!pItemId || !(Number(pQty) > 0) || pBusy}
                  className="sf-btn-primary w-full min-h-[40px] text-sm disabled:opacity-50"
                >
                  {pBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingCart className="w-4 h-4" />}
                  {tx(isEn, 'سجّل الشراء', 'Record purchase')}
                </button>
              </div>

              {/* Suppliers */}
              <div className="rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] p-3 space-y-2">
                <div className="text-xs font-extrabold">{tx(isEn, 'الموردين', 'Suppliers')}</div>
                {doc.suppliers.length > 0 && (
                  <div className="space-y-1">
                    {doc.suppliers.map((s) => (
                      <div key={s.id} className="flex items-center justify-between text-xs font-bold">
                        <span>{s.name}</span>
                        <span className="tabular-nums text-[#4B5B52] dark:text-[#A3B5AA]">{s.phone}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    className={`${inputCls} flex-1`}
                    placeholder={tx(isEn, 'اسم المورد', 'Supplier name')}
                    value={sName}
                    onChange={(e) => setSName(e.target.value)}
                  />
                  <input
                    className={`${inputCls} w-28`}
                    placeholder={tx(isEn, 'تليفون', 'Phone')}
                    value={sPhone}
                    onChange={(e) => setSPhone(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={addSupplier}
                    disabled={!sName.trim()}
                    className="sf-btn min-h-[38px] px-3 text-xs disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[10px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                  {tx(isEn, 'الموردين بيتحفظوا مع زرار الحفظ تحت.', 'Suppliers are saved with the save button below.')}
                </p>
              </div>

              {/* Purchase history */}
              {doc.purchases.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-extrabold">{tx(isEn, 'آخر المشتريات', 'Recent purchases')}</div>
                  {doc.purchases.slice(0, 20).map((p) => (
                    <div key={p.id} className="p-3 rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                        <span>{p.supplierName || tx(isEn, 'بدون مورد', 'No supplier')}</span>
                        <span className="tabular-nums">{fmtWhen(p.at, isEn)}</span>
                      </div>
                      {p.lines.map((l, j) => (
                        <div key={j} className="flex items-center justify-between text-xs font-bold">
                          <span>
                            {l.name} × {fmtQty(l.qty)} {l.unit}
                          </span>
                          <span className="tabular-nums">{formatMoney(l.total)}</span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between text-xs font-extrabold pt-1 border-t border-[#CFE3D5] dark:border-[#2C3D32]">
                        <span>{tx(isEn, 'الإجمالي', 'Total')}</span>
                        <span className="tabular-nums">{formatMoney(p.total)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'accounts' && (
            <>
              {acctError ? (
                <p className="text-center text-xs font-bold text-[#B42318] py-6">
                  {tx(isEn, 'تعذر تحميل الطلبات، حاول مرة أخرى.', 'Could not load orders, try again.')}
                </p>
              ) : !acct ? (
                <p className="text-center text-xs font-bold text-[#4B5B52] dark:text-[#A3B5AA] py-6">
                  {tx(isEn, 'بيجهز الحسابات…', 'Preparing accounts…')}
                </p>
              ) : (
                <>
                  <p className="text-[10px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                    {tx(
                      isEn,
                      'المبيعات = الطلبات المؤكدة. المصروفات = المشتريات المسجلة. الربح التقديري = المبيعات − المصروفات.',
                      'Sales = confirmed orders. Expenses = recorded purchases. Estimated profit = sales − expenses.'
                    )}
                  </p>
                  {(
                    [
                      { t: tx(isEn, 'اليوم', 'Today'), s: acct.today, pay: false },
                      { t: tx(isEn, 'الشهر ده', 'This month'), s: acct.month, pay: true },
                    ] as const
                  ).map(({ t, s, pay }) => (
                    <div key={t} className="rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] p-3 space-y-2">
                      <div className="text-xs font-extrabold">{t}</div>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-xl bg-[#DCFCE7] dark:bg-[#173323] p-2">
                          <div className="text-[10px] font-bold text-[#3F6B4F] dark:text-[#9FC9AE]">
                            {tx(isEn, 'مبيعات', 'Sales')}
                          </div>
                          <div className="text-sm font-extrabold text-[#14532D] dark:text-[#BBF7D6]">{formatMoney(s.sales)}</div>
                          <div className="text-[10px] font-bold text-[#3F6B4F] dark:text-[#9FC9AE]">
                            {s.salesCount} {tx(isEn, 'طلب', 'orders')}
                          </div>
                        </div>
                        <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#2A1414] p-2">
                          <div className="text-[10px] font-bold text-[#991B1B] dark:text-[#FCA5A5]">
                            {tx(isEn, 'مصروفات', 'Expenses')}
                          </div>
                          <div className="text-sm font-extrabold text-[#7F1D1D] dark:text-[#FECACA]">{formatMoney(s.expenses)}</div>
                          <div className="text-[10px] font-bold text-[#991B1B] dark:text-[#FCA5A5]">
                            {s.expenseCount} {tx(isEn, 'شراية', 'purchases')}
                            {pay && payrollMonthly > 0 && (
                              <>
                                {' · '}
                                {tx(isEn, 'مرتبات', 'salaries')} {formatMoney(payrollMonthly)}
                              </>
                            )}
                          </div>
                        </div>
                        <div className="rounded-xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32] p-2">
                          <div className="text-[10px] font-bold text-[#3F6B4F] dark:text-[#9FC9AE]">
                            {tx(isEn, 'الربح التقديري', 'Est. profit')}
                          </div>
                          <div className={`text-sm font-extrabold ${s.profit >= 0 ? 'text-[#14532D] dark:text-[#BBF7D6]' : 'text-[#B42318]'}`}>
                            {formatMoney(s.profit)}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}

                  <div className="rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] p-3 space-y-1.5">
                    <div className="text-xs font-extrabold">{tx(isEn, 'آخر ٧ أيام', 'Last 7 days')}</div>
                    {acct.days.map((d) => (
                      <div key={d.key} className="flex items-center justify-between text-xs font-bold gap-2">
                        <span className="w-20 shrink-0">{fmtDayKey(d.key, isEn)}</span>
                        <span className="tabular-nums text-[#14532D] dark:text-[#BBF7D6]">{formatMoney(d.sales)}</span>
                        <span className="tabular-nums text-[#B42318]">{formatMoney(d.expenses)}</span>
                        <span className={`tabular-nums font-extrabold ${d.profit >= 0 ? '' : 'text-[#B42318]'}`}>
                          {formatMoney(d.profit)}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between text-[10px] font-bold text-[#4B5B52] dark:text-[#A3B5AA] gap-2 pt-1 border-t border-[#CFE3D5] dark:border-[#2C3D32]">
                      <span className="w-20 shrink-0">{tx(isEn, 'اليوم', 'Day')}</span>
                      <span>{tx(isEn, 'مبيعات', 'Sales')}</span>
                      <span>{tx(isEn, 'مصروفات', 'Expenses')}</span>
                      <span>{tx(isEn, 'الربح التقديري', 'Est. profit')}</span>
                    </div>
                  </div>
                  <p className="text-[10px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                    {tx(
                      isEn,
                      'الربح تقديري: مش بيحسب أي مصروفات تانية (إيجار، كهربا…)، وبيحسب المرتبات الشهرية كاملة في الشهر الحالي.',
                      'Profit is an estimate: it excludes other expenses (rent, electricity…), and counts the full monthly salaries in the current month.'
                    )}
                  </p>
                </>
              )}
            </>
          )}

          {tab === 'hr' && (
            <>
              <div className="flex items-center gap-2">
                <div className="flex-1 rounded-2xl bg-[#DCFCE7] dark:bg-[#173323] p-3 text-center">
                  <div className="text-[10px] font-bold text-[#3F6B4F] dark:text-[#9FC9AE]">
                    {tx(isEn, 'مرتبات الشهر', 'Monthly payroll')}
                  </div>
                  <div className="text-lg font-extrabold text-[#14532D] dark:text-[#BBF7D6]">
                    {formatMoney(payrollMonthly)}
                  </div>
                </div>
                <div className="flex-1 rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32] p-3 text-center">
                  <div className="text-[10px] font-bold text-[#3F6B4F] dark:text-[#9FC9AE]">
                    {tx(isEn, 'حضور النهارده', 'Present today')}
                  </div>
                  <div className="text-lg font-extrabold">
                    {presentToday} / {doc.employees.length}
                  </div>
                </div>
              </div>

              {/* Add employee */}
              <div className="rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] p-3 space-y-2">
                <div className="text-xs font-extrabold">{tx(isEn, 'إضافة موظف', 'Add employee')}</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    className={inputCls}
                    placeholder={tx(isEn, 'الاسم', 'Name')}
                    value={eName}
                    onChange={(e) => setEName(e.target.value)}
                  />
                  <input
                    className={inputCls}
                    placeholder={tx(isEn, 'الدور (شيف، كاشير…)', 'Role (chef, cashier…)')}
                    value={eRole}
                    onChange={(e) => setERole(e.target.value)}
                  />
                  <input
                    className={inputCls}
                    placeholder={tx(isEn, 'تليفون', 'Phone')}
                    value={ePhone}
                    onChange={(e) => setEPhone(e.target.value)}
                  />
                  <input
                    className={inputCls}
                    type="number"
                    inputMode="decimal"
                    placeholder={tx(isEn, 'المرتب الشهري (ج)', 'Monthly salary (EGP)')}
                    value={eSalary}
                    onChange={(e) => setESalary(e.target.value)}
                  />
                  <input
                    className={`${inputCls} col-span-2`}
                    placeholder={tx(isEn, 'الشيفت (مثال: ٩ ص - ٥ م)', 'Shift (e.g. 9 AM - 5 PM)')}
                    value={eShift}
                    onChange={(e) => setEShift(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  onClick={addEmployee}
                  disabled={!eName.trim()}
                  className="sf-btn-primary w-full min-h-[40px] text-sm disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  {tx(isEn, 'أضف الموظف', 'Add employee')}
                </button>
                <p className="text-[10px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                  {tx(
                    isEn,
                    'الموظفين والحضور بيتحفظوا مع زرار الحفظ تحت، والمرتبات بتدخل في حسابات الشهر.',
                    'Staff and attendance save with the save button below; salaries count in the monthly accounts.'
                  )}
                </p>
              </div>

              {/* Employee list with attendance */}
              {doc.employees.length === 0 ? (
                <p className="text-center text-xs font-bold text-[#4B5B52] dark:text-[#A3B5AA] py-4">
                  {tx(isEn, 'لسه مفيش موظفين. أضف أول موظف فوق.', 'No staff yet. Add the first one above.')}
                </p>
              ) : (
                <div className="space-y-2">
                  {doc.employees.map((emp) => {
                    const att = todayAttendance(emp.id);
                    return (
                      <div
                        key={emp.id}
                        className="p-3 rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-extrabold truncate">
                              {emp.name}
                              {emp.role && (
                                <span className="ms-1 text-[11px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                                  · {emp.role}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                              {emp.salary ? `${formatMoney(emp.salary)} ${tx(isEn, 'شهرياً', '/month')}` : ''}
                              {emp.shift ? ` · ${emp.shift}` : ''}
                              {emp.phone ? ` · ${emp.phone}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeEmployee(emp.id)}
                            className="sf-btn sf-icon-btn text-[#B42318] shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setAttendance(emp.id, true)}
                            className={`flex-1 min-h-[36px] rounded-xl text-xs font-extrabold transition-colors ${
                              att === true
                                ? 'bg-[#15803D] text-white'
                                : 'bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32]'
                            }`}
                          >
                            {tx(isEn, 'حاضر', 'Present')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setAttendance(emp.id, false)}
                            className={`flex-1 min-h-[36px] rounded-xl text-xs font-extrabold transition-colors ${
                              att === false
                                ? 'bg-[#B42318] text-white'
                                : 'bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32]'
                            }`}
                          >
                            {tx(isEn, 'غايب', 'Absent')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'insights' && (
            <>
              <div className="rounded-2xl bg-[#DCFCE7] dark:bg-[#173323] p-3">
                <div className="text-[11px] font-extrabold text-[#3F6B4F] dark:text-[#9FC9AE] mb-1">
                  {tx(isEn, 'ملخص النهارده', 'Daily summary')}
                </div>
                <p className="text-sm font-bold leading-relaxed">
                  {acct ? insights.summary : acctError ? 'مقدرتش أحمّل الطلبات. جرّب تاني.' : 'بحمّل الملخص…'}
                </p>
              </div>
              <div className="space-y-2">
                {insights.rows.map((r, i) => (
                  <div
                    key={i}
                    className={`p-3 rounded-2xl text-sm font-bold border ${
                      r.level === 'bad'
                        ? 'bg-[#FEE2E2] border-[#FCA5A5] text-[#991B1B]'
                        : r.level === 'warn'
                          ? 'bg-[#FEF3C7] border-[#FCD34D] text-[#92400E]'
                          : 'bg-[#F6FBF7] border-[#CFE3D5] text-[#14532D]'
                    }`}
                  >
                    {r.level === 'bad' ? '🔴 ' : r.level === 'warn' ? '🟡 ' : '✅ '}
                    {r.text}
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'log' && (
            <>
              {doc.log.length === 0 ? (
                <p className="text-center text-xs font-bold text-[#4B5B52] dark:text-[#A3B5AA] py-6">
                  {tx(
                    isEn,
                    'لسه مفيش حركات. خصم الطلبات والمشتريات والتعديلات اليدوية بتظهر هنا.',
                    'No movements yet. Order deductions, purchases and manual edits show up here.'
                  )}
                </p>
              ) : (
                doc.log.map((entry, i) => (
                  <div
                    key={`${entry.at}-${i}`}
                    className="p-3 rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                      <span>
                        {entry.kind === 'purchase'
                          ? tx(isEn, 'شراء', 'Purchase')
                          : entry.kind === 'manual'
                            ? tx(isEn, 'تعديل يدوي', 'Manual edit')
                            : `${tx(isEn, 'طلب', 'Order')} ${entry.orderNumber || ''}`}
                      </span>
                      <span className="tabular-nums">{fmtWhen(entry.at, isEn)}</span>
                    </div>
                    {entry.lines.map((l, j) => {
                      const item = doc.items.find((it) => it.id === l.itemId);
                      return (
                        <div key={j} className="flex items-center justify-between text-xs font-bold">
                          <span>{l.name}</span>
                          <span className="tabular-nums">
                            {l.delta > 0 ? '+' : ''}
                            {fmtQty(l.delta)} {item?.unit || ''} ←{' '}
                            {tx(isEn, 'باقي', 'left')} {fmtQty(l.qtyAfter)}
                            {l.short && (
                              <span className="ms-1 text-[#DC2626]">{tx(isEn, '(كان ناقص)', '(was short)')}</span>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </>
          )}
        </div>
      )}

      {/* Footer save bar */}
      {!loading && !loadError && (
        <div className="pt-3 border-t border-[#CFE3D5] dark:border-[#2C3D32] flex flex-col gap-2">
          {saveError && (
            <p className="text-xs font-bold text-[#B42318] text-center">
              {tx(isEn, 'تعذر الحفظ، تأكد من الإنترنت وحاول مرة أخرى.', 'Could not save. Check your connection and try again.')}
            </p>
          )}
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!dirty || saving}
            className="sf-btn-primary flex-1 min-h-[44px] text-sm disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving
              ? tx(isEn, 'بيحفظ…', 'Saving…')
              : savedTick
                ? tx(isEn, 'اتحفظ ✓', 'Saved ✓')
                : tx(isEn, 'حفظ المخزون والوصفات', 'Save inventory & recipes')}
          </button>
        </div>
      )}
    </div>
  );
};
