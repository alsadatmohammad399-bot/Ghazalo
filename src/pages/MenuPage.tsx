import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { DEMO_PROJECTS } from '../data/demoProjects';
import { buildFallbackStoreForSlug, findDemoStoreBySlug } from '../data/stores';
import {
  fetchProductsOnce,
  findShopBySlugOrId,
  subscribeToProducts,
  subscribeToShop,
} from '../services/firestoreService';
import type { Order, Product, Shop } from '../types';
import { fetchPublicStoreSnapshot, isPublicStoreDeleted } from '../utils/menuLink';
import {
  findLocalRestaurantBySlugOrShopId,
  getStoredAuthSession,
  tokenBelongsToShop,
  safeJsonParse,
} from '../utils/storeRegistry';
import { StorefrontPage } from './StorefrontPage';

interface MenuPageProps {
  forceZeroFeesGlobally: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

interface MenuRouterLocationState {
  shop?: Shop;
  products?: Product[];
}

function getTimestampMs(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object') {
    const maybe = val as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') {
      try {
        return maybe.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof maybe.seconds === 'number') {
      return maybe.seconds * 1000;
    }
  }
  return 0;
}

function savePublicLocalOrder(shopId: string, newOrder: Order): void {
  if (!shopId || shopId.startsWith('shop-')) return;
  try {
    const existing = safeJsonParse<Order[]>(
      localStorage.getItem(`ghazalo_orders_${shopId}`),
      []
    );
    const next = [newOrder, ...existing.filter((o) => o.id !== newOrder.id)];
    localStorage.setItem(`ghazalo_orders_${shopId}`, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
}

export const MenuPage: React.FC<MenuPageProps> = ({
  forceZeroFeesGlobally,
  darkMode,
  onToggleDarkMode,
}) => {
  const { slug: paramSlug } = useParams<{ slug?: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const routerState = (location.state as MenuRouterLocationState | null) || null;

  const { resolvedSlug, tableLabel } = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const shopParam = params.get('shop');
    const tbl = params.get('table') || '';

    let raw = paramSlug || shopParam || '';
    if (!raw) {
      const cleanPath = (location.pathname || '').replace(/^\/+|\/+$/g, '');
      if (cleanPath.toLowerCase().startsWith('menu/')) {
        raw = cleanPath.slice(5);
      } else if (cleanPath) {
        raw = cleanPath;
      }
    }

    if (raw) {
      try {
        raw = decodeURIComponent(raw);
      } catch {
        // keep raw
      }
    }

    return {
      resolvedSlug: raw.trim() || 'koshary-corner',
      tableLabel: tbl,
    };
  }, [paramSlug, location.pathname, location.search]);

  const [isDeletedShop, setIsDeletedShop] = useState(false);
  const [resolvedState, setResolvedState] = useState<{
    shop: Shop;
    products: Product[];
    isFallbackMenu: boolean;
    isLoading: boolean;
  }>(() => {
    const demoStoreMatch = findDemoStoreBySlug(resolvedSlug);
    const localRec = findLocalRestaurantBySlugOrShopId(resolvedSlug);
    const demoProjectMatch = DEMO_PROJECTS.find(
      (p) =>
        p.id.toLowerCase() === resolvedSlug.toLowerCase() ||
        p.shop.storeSlug?.toLowerCase() === resolvedSlug.toLowerCase()
    );

    if (routerState?.shop) {
      return {
        shop: routerState.shop,
        products: routerState.products || localRec?.products || [],
        isFallbackMenu: false,
        isLoading: false,
      };
    }

    if (localRec) {
      return {
        shop: localRec.shop,
        products:
          localRec.products && localRec.products.length > 0
            ? localRec.products
            : demoStoreMatch?.products || [],
        isFallbackMenu: false,
        isLoading: false,
      };
    }
    if (demoStoreMatch) {
      return {
        shop: demoStoreMatch.shop,
        products: demoStoreMatch.products,
        isFallbackMenu: false,
        isLoading: false,
      };
    }
    if (demoProjectMatch) {
      return {
        shop: demoProjectMatch.shop,
        products: demoProjectMatch.products,
        isFallbackMenu: false,
        isLoading: false,
      };
    }

    const placeholder = buildFallbackStoreForSlug(resolvedSlug);
    return {
      shop: placeholder.shop,
      products: [],
      isFallbackMenu: false,
      isLoading: true,
    };
  });

  useEffect(() => {
    let active = true;
    let unsubShop: (() => void) | null = null;
    let unsubProds: (() => void) | null = null;

    const demoStoreMatch = findDemoStoreBySlug(resolvedSlug);
    const localRec = findLocalRestaurantBySlugOrShopId(resolvedSlug);
    const demoProjectMatch = DEMO_PROJECTS.find(
      (p) =>
        p.id.toLowerCase() === resolvedSlug.toLowerCase() ||
        p.shop.storeSlug?.toLowerCase() === resolvedSlug.toLowerCase()
    );

    if (routerState?.shop) {
      setResolvedState({
        shop: routerState.shop,
        products: routerState.products || localRec?.products || [],
        isFallbackMenu: false,
        isLoading: false,
      });
    } else if (localRec) {
      setResolvedState({
        shop: localRec.shop,
        products:
          localRec.products && localRec.products.length > 0
            ? localRec.products
            : demoStoreMatch?.products || [],
        isFallbackMenu: false,
        isLoading: false,
      });
    } else if (demoStoreMatch) {
      setResolvedState({
        shop: demoStoreMatch.shop,
        products: demoStoreMatch.products,
        isFallbackMenu: false,
        isLoading: false,
      });
    } else if (demoProjectMatch) {
      setResolvedState({
        shop: demoProjectMatch.shop,
        products: demoProjectMatch.products,
        isFallbackMenu: false,
        isLoading: false,
      });
    } else {
      const placeholder = buildFallbackStoreForSlug(resolvedSlug);
      setResolvedState({
        shop: placeholder.shop,
        products: [],
        isFallbackMenu: false,
        isLoading: true,
      });
    }

    const resolveRemote = async () => {
      if (await isPublicStoreDeleted(resolvedSlug)) {
        if (!active) return;
        setIsDeletedShop(true);
        return;
      }
      const [fsShopRes, snapRes] = await Promise.allSettled([
        findShopBySlugOrId(resolvedSlug),
        fetchPublicStoreSnapshot(resolvedSlug),
      ]);
      if (!active) return;

      const fsShop = fsShopRes.status === 'fulfilled' ? fsShopRes.value : null;
      const remoteSnapshot = snapRes.status === 'fulfilled' ? snapRes.value : null;

      const localUpdatedMs = getTimestampMs(localRec?.shop?.updatedAt);
      const snapUpdatedMs = remoteSnapshot?.updatedAt || getTimestampMs(remoteSnapshot?.shop?.updatedAt);
      const fsUpdatedMs = getTimestampMs(fsShop?.updatedAt);

      // Determine freshest visual/store settings source while honoring Firestore subscription status if present
      const pickBestShop = (liveFs?: Shop | null): Shop | null => {
        const candidates: Array<{ shop: Shop; ts: number }> = [];
        if (liveFs) candidates.push({ shop: liveFs, ts: getTimestampMs(liveFs.updatedAt) });
        if (remoteSnapshot?.shop) candidates.push({ shop: remoteSnapshot.shop, ts: snapUpdatedMs });
        if (localRec?.shop) candidates.push({ shop: localRec.shop, ts: localUpdatedMs });
        if (candidates.length === 0) return null;
        candidates.sort((a, b) => b.ts - a.ts);
        const freshest = candidates[0].shop;
        if (!liveFs) return freshest;
        return {
          ...freshest,
          subscriptionStatus: liveFs.subscriptionStatus,
          approvedByAdmin: liveFs.approvedByAdmin,
          trialEndsAt: liveFs.trialEndsAt ?? freshest.trialEndsAt,
          subscriptionExpiresAt: liveFs.subscriptionExpiresAt ?? freshest.subscriptionExpiresAt,
          plan: liveFs.plan || freshest.plan,
        };
      };

      if (fsShop) {
        let initialProds: Product[] = [];
        try {
          initialProds = await fetchProductsOnce(fsShop.id);
        } catch {
          initialProds = [];
        }
        if (!active) return;

        const bestProds =
          initialProds.length > 0
            ? initialProds
            : remoteSnapshot?.products && remoteSnapshot.products.length > 0
              ? remoteSnapshot.products
              : localRec?.products && localRec.products.length > 0
                ? localRec.products
                : demoStoreMatch?.products || [];

        const initialBestShop = pickBestShop(fsShop) || fsShop;

        setResolvedState({
          shop: initialBestShop,
          products: bestProds,
          isFallbackMenu: false,
          isLoading: false,
        });

        unsubShop = subscribeToShop(
          fsShop.id,
          (liveShop) => {
            if (!liveShop || !active) return;
            const liveTs = getTimestampMs(liveShop.updatedAt);
            // If local or public snapshot is strictly newer (e.g. Store-Auth edit), preserve newer visual fields
            const freshestOffTs = Math.max(localUpdatedMs, snapUpdatedMs, fsUpdatedMs);
            if (liveTs >= freshestOffTs) {
              setResolvedState((prev) => ({
                ...prev,
                shop: liveShop,
                isFallbackMenu: false,
                isLoading: false,
              }));
            } else {
              const merged = pickBestShop(liveShop) || liveShop;
              setResolvedState((prev) => ({
                ...prev,
                shop: merged,
                isFallbackMenu: false,
                isLoading: false,
              }));
            }
          },
          () => {
            // ignore non-fatal public listener permission issues
          }
        );

        unsubProds = subscribeToProducts(
          fsShop.id,
          (liveProds) => {
            if (!active) return;
            if (liveProds.length > 0) {
              setResolvedState((prev) => ({
                ...prev,
                products: liveProds,
                isFallbackMenu: false,
                isLoading: false,
              }));
            }
          },
          () => {
            // ignore non-fatal public listener permission issues
          }
        );
        return;
      }

      if (remoteSnapshot) {
        const bestShop = pickBestShop(null) || remoteSnapshot.shop;
        const bestProds =
          remoteSnapshot.products.length > 0
            ? remoteSnapshot.products
            : localRec?.products && localRec.products.length > 0
              ? localRec.products
              : demoStoreMatch?.products || [];
        setResolvedState({
          shop: bestShop,
          products: bestProds,
          isFallbackMenu: false,
          isLoading: false,
        });
        return;
      }

      if (localRec || demoStoreMatch || demoProjectMatch || routerState?.shop) {
        setResolvedState((prev) => ({ ...prev, isLoading: false }));
        return;
      }

      // Truly unknown slug after checking Firestore & server public snapshot
      const generic = buildFallbackStoreForSlug(resolvedSlug);
      setResolvedState({
        shop: generic.shop,
        products: generic.products,
        isFallbackMenu: true,
        isLoading: false,
      });
    };

    void resolveRemote();

    return () => {
      active = false;
      unsubShop?.();
      unsubProds?.();
    };
  }, [resolvedSlug, routerState]);

  const storedSession = getStoredAuthSession();
  const hasOwnerSession = Boolean(storedSession.token && storedSession.lastStore);

  const ownerSlug = resolvedState.shop.storeSlug || resolvedSlug || '';
  const showOwnerEntry =
    Boolean(ownerSlug) &&
    !resolvedState.isLoading &&
    new URLSearchParams(location.search).get('explore') !== '1' &&
    !DEMO_PROJECTS.some((d) => d.shop.id === resolvedState.shop.id) &&
    !findDemoStoreBySlug(resolvedState.shop.storeSlug || resolvedState.shop.id);
  const ownerHref = `/login?owner=${encodeURIComponent(ownerSlug)}`;
  // The أكل templates (the platform default, and charcoal) already close the page with their own QR
  // card and a footer that carries the address, the map link and the phone. The app-level map block
  // and the empty owner strip below them added ~500px of unstyled page background after that footer,
  // which on the dark charcoal skin is a big black band under the last cards.
  const tplRaw = String(resolvedState.shop.menuTemplate || '').toLowerCase();
  const effectiveTpl = tplRaw === '' || tplRaw === 'classic' ? 'akeel' : tplRaw;
  const templateHasOwnFooter = effectiveTpl === 'akeel' || effectiveTpl === 'akeelcharcoal';
  const ownerMode = new URLSearchParams(location.search).get('owner') === '1';
  const isOwnerDeviceRaw =
    Boolean(storedSession.token) &&
    tokenBelongsToShop(storedSession.token, storedSession.lastStore, [ownerSlug, resolvedState.shop.id]);
  // The plain /menu/<shop> link is ALWAYS the customer view, even on the owner's own logged-in phone.
  // Owner tools show only when the owner explicitly opens the link with ?owner=1.
  const customerView = !ownerMode;
  const setCustomerView = (v: boolean) => {
    if (v) navigate(`/menu/${encodeURIComponent(ownerSlug)}`, { replace: true });
  };
  // Owner-only chrome (owner bar, dashboard back button) never shows in customer view.
  const isOwnerDevice = isOwnerDeviceRaw && !customerView;
  const ownerTapRef = useRef({ n: 0, t: 0 });
  // Old ?owner=1 links: nothing shows to visitors, anonymous visitors are sent straight to the owner login.
  useEffect(() => {
    // Visitors without a real owner token for THIS shop never see owner screens: just drop the param.
    if (ownerMode && showOwnerEntry && !isOwnerDevice) navigate(`/menu/${encodeURIComponent(ownerSlug)}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerMode, showOwnerEntry, isOwnerDevice]);

  const viewOnlyMenu =
    new URLSearchParams(location.search).get('explore') === '1' ||
    DEMO_PROJECTS.some((d) => d.shop.id === resolvedState.shop.id) ||
    Boolean(findDemoStoreBySlug(resolvedState.shop.storeSlug || resolvedState.shop.id));

  if (isDeletedShop) {
    return (
      <div dir="rtl" className="min-h-screen flex items-center justify-center p-6 bg-[#F6EFE2] text-[#2A1D10]" data-testid="deleted-shop">
        <div className="text-center space-y-2">
          <div className="text-5xl">🍽</div>
          <div className="text-xl font-black">المطعم ده اتحذف</div>
          <div className="text-sm font-bold opacity-70">الرابط ده مبقاش شغال.</div>
        </div>
      </div>
    );
  }

  return (
    <>
    {showOwnerEntry && isOwnerDevice && (
      <div dir="rtl" className="sticky top-0 z-[60] bg-[#111827] text-white px-3 py-2.5 shadow-lg">
        <div className="text-[11px] font-bold text-center mb-1.5 opacity-80">أنت داخل كصاحب المطعم</div>
        <div className="flex flex-wrap gap-2 justify-center">
          <a href={`/dashboard/${ownerSlug}`} className="bg-[#FACC15] text-black font-black text-sm px-4 py-2 rounded-full">⚙️ لوحة التحكم</a>
          <a href={`/dashboard/${ownerSlug}?settings=delivery`} className="bg-white text-black font-black text-sm px-4 py-2 rounded-full">🚚 سعر التوصيل والمناطق</a>
          <button type="button" onClick={() => setCustomerView(true)} className="bg-[#16A34A] text-white font-black text-sm px-4 py-2 rounded-full">👁 عرض كزبون (خروج من وضع المالك)</button>
        </div>
      </div>
    )}
    {showOwnerEntry && isOwnerDeviceRaw && customerView && (
      <div dir="rtl" className="flex justify-start px-3 pt-2 pb-0 bg-transparent">
        <a
          onClick={(e) => {
            // Instant in-app navigation (no page reload / splash) when the SPA router is available.
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            try {
              window.history.pushState({}, '', `/dashboard/${ownerSlug}`);
              window.dispatchEvent(new PopStateEvent('popstate'));
            } catch {
              window.location.href = `/dashboard/${ownerSlug}`;
            }
          }}
          href={`/dashboard/${ownerSlug}`}
          className="text-[11px] font-extrabold px-3 py-1 rounded-full border border-[#86EFAC] bg-[#DCFCE7] text-[#14532D]"
        >
          ⚙️ لوحة التحكم
        </a>
      </div>
    )}
    <StorefrontPage
      shop={resolvedState.shop}
      products={resolvedState.products}
      initialTableLabel={tableLabel}
      isFallbackMenu={resolvedState.isFallbackMenu}
      isLoading={resolvedState.isLoading}
      onCreateFreeStore={() => navigate('/signup')}
      forceZeroFeesGlobally={forceZeroFeesGlobally}
      darkMode={darkMode}
      onToggleDarkMode={onToggleDarkMode}
      onOrderPlaced={(newOrder) => savePublicLocalOrder(resolvedState.shop.id, newOrder)}
      viewOnly={viewOnlyMenu}
      trackAnalytics={
        !viewOnlyMenu &&
        !isOwnerDevice &&
        !resolvedState.isLoading &&
        !resolvedState.isFallbackMenu &&
        Boolean(resolvedState.shop.id)
      }
      onBack={() => {
        if (new URLSearchParams(location.search).get('explore') === '1') {
          navigate('/explore');
        } else if (isOwnerDevice) {
          navigate(`/dashboard/${ownerSlug}`);
        } else {
          navigate('/');
        }
      }}
      backLabel={new URLSearchParams(location.search).get('explore') === '1' ? 'استكشاف المطاعم' : isOwnerDevice ? 'لوحة التحكم' : 'الرئيسية'}
    />
    {showOwnerEntry && !templateHasOwnFooter && (String(resolvedState.shop.address || '').trim() || String(resolvedState.shop.city || '').trim()) && (
      <div dir="rtl" className="px-4 pt-6 max-w-3xl mx-auto">
        <div className="text-base font-extrabold mb-2">📍 موقعنا</div>
        <div className="text-sm font-semibold opacity-80 mb-2">
          {[resolvedState.shop.address, resolvedState.shop.city].filter(Boolean).join(' - ')}
        </div>
        <iframe
          title="map"
          loading="lazy"
          className="w-full rounded-2xl border-0"
          style={{ height: 220 }}
          src={`https://maps.google.com/maps?q=${encodeURIComponent([resolvedState.shop.address, resolvedState.shop.city, 'مصر'].filter(Boolean).join(' '))}&z=16&output=embed`}
        />
        {resolvedState.shop.googleMapsUrl && (
          <a href={resolvedState.shop.googleMapsUrl} target="_blank" rel="noreferrer" className="inline-block mt-2 text-sm font-extrabold underline">
            افتح في خرائط جوجل
          </a>
        )}
      </div>
    )}
    {showOwnerEntry && (
      <div dir="rtl" className="-mt-8 px-4 pt-0 pb-0 text-center bg-transparent">
        {isOwnerDevice ? (
          <a
            href={`/dashboard/${ownerSlug}`}
            className="inline-block border-2 border-current rounded-full px-5 py-2.5 text-sm font-extrabold opacity-80"
          >
            🔑 لوحة التحكم
          </a>
        ) : (
          <span
            role="presentation"
            onClick={() => {
              // hidden owner entry: 5 quick taps. Customers never see anything here.
              const now = Date.now();
              const t = (ownerTapRef.current.t && now - ownerTapRef.current.t < 2500 ? ownerTapRef.current.n : 0) + 1;
              ownerTapRef.current = { n: t, t: now };
              if (t >= 5) {
                ownerTapRef.current = { n: 0, t: 0 };
                navigate(ownerHref);
              }
            }}
            className="inline-block w-16 h-6 select-none"
          />
        )}
      </div>
    )}
    </>
  );
};
