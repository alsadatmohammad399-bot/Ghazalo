import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BrowserRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { applyPageMeta } from './utils/pageMeta';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { Globe, Lock, LogOut, Mail, MessageCircle, RefreshCw } from 'lucide-react';
import { auth } from './firebase';
import {
  fetchProductsOnce,
  findShopBySlugOrId,
  getOwnerShops,
  getPlatformConfig,
  subscribeToOrders,
  subscribeToProducts,
  subscribeToShop,
  subscribeToTables,
} from './services/firestoreService';
const ExplorePage = React.lazy(() => import('./pages/ExplorePage').then((m) => ({ default: m.ExplorePage })));
import { getShopAccessState, isDemoStore } from './utils/calculations';
import { OrderSoundBadge } from './components/OrderSoundBadge';
import { fetchInboxOrders, fetchOrderSeq, playOrderBeep, postPosOrder, pushOrderStatus } from './utils/orderInbox';
import { getShopDisplayName, tx, useUiLang } from './utils/uiLang';
import { isUserActivated } from './utils/authHelpers';
import {
  clearPendingSignupMeta,
  loadPendingSignupMeta,
} from './components/AuthFormPanel';
import {
  clearAuthTokenKeepLastStore,
  findLocalRestaurantBySlugOrShopId,
  getPlatformSettingsLocal,
  getStoredAuthSession,
  safeJsonParse,
  savePlatformSettingsLocal,
  setAuthSessionStorage,
  storedOwnerTokenForShop,
  mintOwnerToken,
  revokeOwnerTokens,
  forgetOwnerToken,
  shopToDemoRecord,
  upsertLocalRestaurant,
} from './utils/storeRegistry';
import { DEMO_PROJECTS } from './data/demoProjects';
import { buildFallbackStoreForSlug, findDemoStoreBySlug } from './data/stores';
import { fetchPublicStoreSnapshot, syncPublicStoreSnapshot } from './utils/menuLink';
import { captureAdsAttribution, ensureGoogleAdsLoaded } from './utils/adsTracking';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PlatformLoader } from './components/PlatformLoader';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
const OnboardingPage = React.lazy(() => import('./pages/OnboardingPage').then((m) => ({ default: m.OnboardingPage })));
const DashboardPage = React.lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
import { StorefrontPage } from './pages/StorefrontPage';
const CashierPage = React.lazy(() => import('./pages/CashierPage').then((m) => ({ default: m.CashierPage })));
const CashierLinkPage = React.lazy(() => import('./pages/CashierLinkPage').then((m) => ({ default: m.CashierLinkPage })));
const OrdersPage = React.lazy(() => import('./pages/OrdersPage').then((m) => ({ default: m.OrdersPage })));
const ShareQrPage = React.lazy(() => import('./pages/ShareQrPage').then((m) => ({ default: m.ShareQrPage })));
const LandingLuxe = React.lazy(() => import('./pages/LandingLuxe').then((m) => ({ default: m.LandingLuxe })));
const LuxeSkin = React.lazy(() => import('./components/LuxeSkin'));
const AdminPage = React.lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));
import { MenuPage } from './pages/MenuPage';
import {
  ADMIN_PORTAL_KEY,
  SUBSCRIPTION_PRICING,
  SUPPORT_CONTACT,
  normalizeStoreSlug,
  type AppView,
  type DemoProject,
  type DemoRestaurantRecord,
  type Order,
  type Product,
  type Shop,
  type ShopTable,
} from './types';
import { clearLocalInventories } from './utils/inventory';

function loadLocalOrders(shopId: string): Order[] {
  try {
    return safeJsonParse<Order[]>(localStorage.getItem(`ghazalo_orders_${shopId}`), []);
  } catch {
    return [];
  }
}

function saveLocalOrders(shopId: string, orders: Order[]): void {
  try {
    localStorage.setItem(`ghazalo_orders_${shopId}`, JSON.stringify(orders));
  } catch {
    // ignore storage quota
  }
}

function loadLocalTables(shopId: string): ShopTable[] {
  try {
    return safeJsonParse<ShopTable[]>(localStorage.getItem(`ghazalo_tables_${shopId}`), []);
  } catch {
    return [];
  }
}

function saveLocalTables(shopId: string, tables: ShopTable[]): void {
  try {
    localStorage.setItem(`ghazalo_tables_${shopId}`, JSON.stringify(tables));
  } catch {
    // ignore storage quota
  }
}

function parseRouteTarget(): {
  isAdminRoute: boolean;
  shopTarget: string | null;
  dashboardTarget: string | null;
  authRoute: 'login' | 'signup' | null;
  tableLabel: string;
  shortcutMode: 'cashier' | 'dashboard' | null;
} {
  const pathname = window.location.pathname || '/';
  const params = new URLSearchParams(window.location.search);
  const portalParam = params.get('portal');
  const shopParam = params.get('shop');
  const tableLabel = params.get('table') || '';
  const modeParam = params.get('mode');

  const isAdminRoute =
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    Boolean(portalParam && portalParam === ADMIN_PORTAL_KEY);

  const menuPathMatch = pathname.match(/^\/menu\/([^/?#]+)\/?$/i);
  const legacyMenuMatch = pathname.match(/^\/([^/?#]+)\/menu\/?$/i);
  const rawMenuSegment = menuPathMatch
    ? menuPathMatch[1]
    : legacyMenuMatch
      ? legacyMenuMatch[1]
      : shopParam;
  let shopTarget: string | null = rawMenuSegment;
  if (shopTarget) {
    try {
      shopTarget = decodeURIComponent(shopTarget);
    } catch {
      // keep raw segment
    }
  }

  const dashboardMatch = pathname.match(/^\/dashboard\/([a-z0-9-]+)\/?$/i);
  const dashboardTarget = dashboardMatch ? dashboardMatch[1] : null;

  const authRoute =
    pathname === '/login' || pathname === '/login/'
      ? 'login'
      : pathname === '/signup' || pathname === '/signup/'
        ? 'signup'
        : null;

  const shortcutMode =
    modeParam === 'cashier' || modeParam === 'dashboard' ? modeParam : null;

  return { isAdminRoute, shopTarget, dashboardTarget, authRoute, tableLabel, shortcutMode };
}

interface AppShellProps {
  darkMode: boolean;
  setDarkMode: React.Dispatch<React.SetStateAction<boolean>>;
  forceZeroFeesGlobally: boolean;
  setForceZeroFeesGlobally: React.Dispatch<React.SetStateAction<boolean>>;
}

function AppShell({
  darkMode,
  setDarkMode,
  forceZeroFeesGlobally,
  setForceZeroFeesGlobally,
}: AppShellProps) {
  const { isEn, toggleLang } = useUiLang();
  const navigate = useNavigate();
  const location = useLocation();
  const [view, setView] = useState<AppView>('landing');
  const [authMode, setAuthMode] = useState<'signup' | 'login'>('signup');
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authSyncTick, setAuthSyncTick] = useState(0);
  const [authReady, setAuthReady] = useState(false);
  // Fast path: an owner device opening /dashboard/<slug> with a cached local copy of the shop skips every splash.
  const fastOwnerRef = useRef<boolean>(
    (() => {
      try {
        const t = parseRouteTarget().dashboardTarget;
        return Boolean(t && getStoredAuthSession().token && findLocalRestaurantBySlugOrShopId(t));
      } catch {
        return false;
      }
    })()
  );
  const [bootSplash, setBootSplash] = useState(() => !parseRouteTarget().shopTarget && !fastOwnerRef.current);

  const replacePathSafely = useCallback(
    (nextPath: string) => {
      try {
        if (location.pathname + location.search !== nextPath) {
          navigate(nextPath, { replace: true });
        }
      } catch {
        // ignore router restriction
      }
    },
    [location.pathname, location.search, navigate]
  );

  const pushPathSafely = useCallback(
    (nextPath: string) => {
      try {
        if (location.pathname + location.search !== nextPath) {
          navigate(nextPath);
        }
      } catch {
        // ignore router restriction
      }
    },
    [location.pathname, location.search, navigate]
  );

  useEffect(() => {
    if (!bootSplash) return;
    const timer = window.setTimeout(() => {
      setBootSplash(false);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [bootSplash]);

  // Safety net: the splash gate also waits on Firebase auth + shop hydration. If that
  // never settles (offline phone, blocked request, hung SDK) the visitor would sit on the
  // loading screen forever, so give up waiting after 8s and render the app with whatever
  // local state we have. The auth listener still lands later and corrects the view.
  useEffect(() => {
    if (authReady) return;
    const timer = window.setTimeout(() => {
      setAuthReady(true);
      setBootSplash(false);
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [authReady]);

  const [signupMeta, setSignupMeta] = useState<{
    fullName: string;
    businessName: string;
    storeSlug?: string;
    password?: string;
    country: string;
    contact: string;
  }>(
    () =>
      loadPendingSignupMeta() || {
        fullName: '',
        businessName: '',
        country: 'مصر',
        contact: '',
      }
  );

  // Active Merchant Shop State
  const [activeShopId, setActiveShopId] = useState<string | null>(null);
  const [activeShop, setActiveShop] = useState<Shop | null>(null);
  const [shopProducts, setShopProducts] = useState<Product[]>([]);
  const [shopOrders, setShopOrders] = useState<Order[]>([]);
  const [shopTables, setShopTables] = useState<ShopTable[]>([]);

  // Public Storefront / Demo State
  const [demoPreview, setDemoPreview] = useState<DemoProject | null>(null);
  const [demoReturnView, setDemoReturnView] = useState<'landing' | 'dashboard'>('landing');
  const [qrTargetShopId, setQrTargetShopId] = useState<string | null>(null);
  const [qrTableLabel, setQrTableLabel] = useState<string>('');
  const [publicShop, setPublicShop] = useState<Shop | null>(null);
  const [publicProducts, setPublicProducts] = useState<Product[]>([]);
  const [isFallbackMenu, setIsFallbackMenu] = useState(false);
  const [isPublicMenuLoading, setIsPublicMenuLoading] = useState(false);

  const handleSetThemeMode = (mode: 'light' | 'dark' | 'system') => {
    if (mode === 'system') {
      setDarkMode(window.matchMedia('(prefers-color-scheme: dark)').matches);
    } else {
      setDarkMode(mode === 'dark');
    }
  };

  const [pendingShortcutMode, setPendingShortcutMode] = useState<'cashier' | 'dashboard' | null>(null);

  const hydrateStoreSession = useCallback(
    async (
      slugOrId: string,
      recordOverride?: DemoRestaurantRecord | null,
      targetView?: AppView
    ): Promise<boolean> => {
      const localRec = recordOverride || findLocalRestaurantBySlugOrShopId(slugOrId);
      if (localRec) {
        setActiveShopId(localRec.shopId);
        setActiveShop(localRec.shop);
        const initialProducts = localRec.products || [];
        setShopProducts(initialProducts);
        setShopOrders(loadLocalOrders(localRec.shopId));
        setShopTables(loadLocalTables(localRec.shopId));
        if (targetView) setView(targetView);

        // Refetch when the cached record has no products, whatever the shop id shape:
        // server-owned shops (non 'shop-' ids) also live behind the public snapshot.
        if (initialProducts.length === 0) {
          void (async () => {
            try {
              const [fsProds, snap] = await Promise.all([
                fetchProductsOnce(localRec.shopId).catch(() => []),
                fetchPublicStoreSnapshot(localRec.storeSlug || slugOrId).catch(() => null),
              ]);
              const resolved = fsProds.length > 0 ? fsProds : snap?.products || [];
              if (resolved.length > 0) {
                setShopProducts(resolved);
                upsertLocalRestaurant(
                  shopToDemoRecord(localRec.shop, {
                    ...localRec,
                    products: resolved,
                  })
                );
              }
            } catch {
              // keep existing empty array
            }
          })();
        }
        return true;
      }

      // Firestore can be slow or fail outright on a cold start; never let that block hydration,
      // the public snapshot path below covers server-owned shops.
      const remoteShop = await findShopBySlugOrId(slugOrId).catch(() => null);
      if (remoteShop) {
        setActiveShopId(remoteShop.id);
        setActiveShop(remoteShop);
        const [fsProds, snap] = await Promise.all([
          fetchProductsOnce(remoteShop.id).catch(() => []),
          fetchPublicStoreSnapshot(remoteShop.storeSlug || slugOrId).catch(() => null),
        ]);
        const resolvedProds = fsProds.length > 0 ? fsProds : snap?.products || [];
        setShopProducts(resolvedProds);
        setShopOrders(loadLocalOrders(remoteShop.id));
        setShopTables(loadLocalTables(remoteShop.id));
        upsertLocalRestaurant(shopToDemoRecord(remoteShop, { products: resolvedProds }));
        if (targetView) setView(targetView);
        return true;
      }

      // Server-owned shop on a device that has no local copy: hydrate from the public snapshot
      // (only when this device holds a merchant session).
      if (getStoredAuthSession().token) {
        try {
          const snapOnly = await fetchPublicStoreSnapshot(slugOrId);
          if (snapOnly && snapOnly.shop) {
            const snapProds = snapOnly.products || [];
            setActiveShopId(snapOnly.shop.id);
            setActiveShop(snapOnly.shop);
            setShopProducts(snapProds);
            setShopOrders(loadLocalOrders(snapOnly.shop.id));
            setShopTables(loadLocalTables(snapOnly.shop.id));
            upsertLocalRestaurant(shopToDemoRecord(snapOnly.shop, { products: snapProds }));
            if (targetView) setView(targetView);
            return true;
          }
        } catch {
          // fall through
        }
      }

      return false;
    },
    []
  );

  // Detect URL /admin, /login, /signup, /menu/{slug}, /dashboard/{slug}, ?portal=..., ?shop=..., or ?mode=...
  useEffect(() => {
    const applyRouteFromLocation = () => {
      const { isAdminRoute, shopTarget, dashboardTarget, authRoute, tableLabel, shortcutMode } =
        parseRouteTarget();
      if (isAdminRoute) {
        setQrTargetShopId(null);
        setView('admin');
        return;
      }
      if (shopTarget) {
        setDemoPreview(null);
        setQrTargetShopId(shopTarget);
        setQrTableLabel(tableLabel);
        setView('storefront');
        return;
      }
      if (authRoute) {
        setQrTargetShopId(null);
        setAuthMode(authRoute);
        setView(authRoute);
        return;
      }
      if (dashboardTarget) {
        setQrTargetShopId(null);
        const storedSession = getStoredAuthSession();
        if (storedSession.token) {
          void hydrateStoreSession(dashboardTarget, null, 'dashboard');
          // Background refresh: only adopt the server copy when it is newer than the cached one.
          void (async () => {
            try {
              const loc = findLocalRestaurantBySlugOrShopId(dashboardTarget);
              const snap = await fetchPublicStoreSnapshot(dashboardTarget);
              const snapProds = snap?.products || [];
              // Adopt the server copy when it is newer, or whenever the cached copy has no
              // products at all (a stale empty record must never hide the live menu).
              const adoptForEmpty = (loc?.products || []).length === 0 && snapProds.length > 0;
              if (loc && snap?.shop && snapProds.length > 0 && (adoptForEmpty || (snap.updatedAt || 0) > (loc.updatedAt || 0))) {
                setActiveShop(snap.shop);
                setShopProducts(snap.products || []);
                upsertLocalRestaurant(shopToDemoRecord(snap.shop, { ...loc, products: snap.products || [] }));
              }
            } catch {
              // keep cached copy
            }
          })();
        } else {
          try {
            localStorage.setItem('lastStore', dashboardTarget);
          } catch {
            // ignore
          }
          setAuthMode('login');
          setView('login');
        }
        return;
      }
      if (location.pathname === '/onboarding') {
        setQrTargetShopId(null);
        setView('onboarding');
        return;
      }
      if (shortcutMode) {
        setPendingShortcutMode(shortcutMode);
      }
    };

    applyRouteFromLocation();
  }, [hydrateStoreSession, location.pathname, location.search]);

  // Subscribe / Resolve Public Customer Menu when viewing via ?shop=:slug (no login or localStorage required)
  useEffect(() => {
    if (!qrTargetShopId || demoPreview) return;
    let active = true;
    let unsubShop: (() => void) | null = null;
    let unsubProds: (() => void) | null = null;

    const demoStoreMatch = findDemoStoreBySlug(qrTargetShopId);
    const localRec = findLocalRestaurantBySlugOrShopId(qrTargetShopId);
    const demoProjectMatch = DEMO_PROJECTS.find(
      (p) =>
        p.id.toLowerCase() === qrTargetShopId.toLowerCase() ||
        p.shop.storeSlug?.toLowerCase() === qrTargetShopId.toLowerCase()
    );

    if (localRec) {
      setPublicShop(localRec.shop);
      setPublicProducts(localRec.products || []);
      setIsFallbackMenu(false);
      setIsPublicMenuLoading(false);
    } else if (demoStoreMatch) {
      setPublicShop(demoStoreMatch.shop);
      setPublicProducts(demoStoreMatch.products);
      setIsFallbackMenu(false);
      setIsPublicMenuLoading(false);
    } else if (demoProjectMatch) {
      setPublicShop(demoProjectMatch.shop);
      setPublicProducts(demoProjectMatch.products);
      setIsFallbackMenu(false);
      setIsPublicMenuLoading(false);
    } else {
      setIsFallbackMenu(false);
      setIsPublicMenuLoading(true);
    }

    const resolveAndSubscribe = async () => {
      const [fsShop, remoteSnapshot] = await Promise.all([
        findShopBySlugOrId(qrTargetShopId).catch(() => null),
        fetchPublicStoreSnapshot(qrTargetShopId).catch(() => null),
      ]);
      if (!active) return;

      const localUpdated = localRec?.updatedAt || 0;
      const snapUpdated = remoteSnapshot?.updatedAt || 0;

      if (fsShop) {
        const fsProds = await fetchProductsOnce(fsShop.id).catch(() => []);
        if (!active) return;

        const chosenProducts =
          fsProds.length > 0
            ? fsProds
            : localRec?.products && localRec.products.length > 0
              ? localRec.products
              : remoteSnapshot?.products || [];

        const preferRemoteSnap = Boolean(remoteSnapshot && snapUpdated > localUpdated);
        const mergedShop: Shop = preferRemoteSnap && remoteSnapshot
          ? {
              ...remoteSnapshot.shop,
              subscriptionStatus: fsShop.subscriptionStatus,
              plan: fsShop.plan,
              subscriptionExpiresAt: fsShop.subscriptionExpiresAt,
              trialEndsAt: fsShop.trialEndsAt,
              approvedByAdmin: fsShop.approvedByAdmin,
              approvedAt: fsShop.approvedAt,
            }
          : localRec && localUpdated > snapUpdated
            ? {
                ...localRec.shop,
                subscriptionStatus: fsShop.subscriptionStatus,
                plan: fsShop.plan,
                subscriptionExpiresAt: fsShop.subscriptionExpiresAt,
                trialEndsAt: fsShop.trialEndsAt,
                approvedByAdmin: fsShop.approvedByAdmin,
                approvedAt: fsShop.approvedAt,
              }
            : fsShop;

        setPublicShop(mergedShop);
        setPublicProducts(chosenProducts);
        setIsFallbackMenu(false);
        setIsPublicMenuLoading(false);

        unsubShop = subscribeToShop(
          fsShop.id,
          (s) => {
            if (s && active) setPublicShop(s);
          },
          () => {
            // non-fatal listener error
          }
        );
        unsubProds = subscribeToProducts(
          fsShop.id,
          (p) => {
            if (active && p.length > 0) setPublicProducts(p);
          },
          () => {
            // non-fatal listener error
          }
        );
        return;
      }

      if (remoteSnapshot && (!localRec || snapUpdated >= localUpdated)) {
        setPublicShop(remoteSnapshot.shop);
        setPublicProducts(remoteSnapshot.products || []);
        setIsFallbackMenu(false);
        setIsPublicMenuLoading(false);
        return;
      }

      if (!localRec && !demoStoreMatch && !demoProjectMatch) {
        const generic = buildFallbackStoreForSlug(qrTargetShopId);
        setPublicShop(generic.shop);
        setPublicProducts(generic.products);
        setIsFallbackMenu(true);
        setIsPublicMenuLoading(false);
      } else {
        setIsPublicMenuLoading(false);
      }
    };

    void resolveAndSubscribe();

    return () => {
      active = false;
      unsubShop?.();
      unsubProds?.();
    };
  }, [qrTargetShopId, demoPreview]);

  // Listen to Firebase Auth state AND honor persisted localStorage ("token" + "lastStore") auto-redirect
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (user && !isUserActivated(user)) {
        try {
          await user.reload();
        } catch {
          // ignore reload failure if offline
        }
      }
      setCurrentUser(user);
      setAuthSyncTick((t) => t + 1);

      const { isAdminRoute, shopTarget, dashboardTarget, authRoute, shortcutMode } =
        parseRouteTarget();
      const isSpecialRoute = Boolean(isAdminRoute || shopTarget);
      const isRootHome =
        !isSpecialRoute &&
        !authRoute &&
        !dashboardTarget &&
        !shortcutMode &&
        window.location.pathname !== '/onboarding';

      if (user && isUserActivated(user)) {
        try {
          const shops = await getOwnerShops(user.uid);
          // The shop named in the URL wins over "this account's first shop". An owner who has more
          // than one shop (or who opens a shop that lives in the server registry) must be able to
          // open the one they asked for instead of being pulled back to their first shop.
          const wantedRaw = (dashboardTarget || '').trim();
          const wantedSlug = wantedRaw ? normalizeStoreSlug(wantedRaw) || wantedRaw : '';
          const urlShop =
            wantedRaw && shops.length > 0
              ? shops.find(
                  (s) =>
                    s.id === wantedRaw ||
                    s.id === wantedSlug ||
                    normalizeStoreSlug(s.storeSlug || '') === wantedSlug
                ) || null
              : null;
          const urlHydrated =
            wantedRaw && !urlShop
              ? await hydrateStoreSession(
                  wantedRaw,
                  null,
                  shortcutMode === 'cashier' ? 'cashier' : 'dashboard'
                )
              : false;
          const shopsToOpen = urlShop ? [urlShop, ...shops.filter((s) => s !== urlShop)] : shops;
          if (urlHydrated) {
            // The shop in the URL is open (a server shop this account holds the owner token for).
          } else if (shopsToOpen.length > 0) {
            const firstShop = shopsToOpen[0];
            const firstSlug = firstShop.storeSlug || firstShop.id;
            setActiveShopId(firstShop.id);
            setActiveShop(firstShop);
            upsertLocalRestaurant(
              shopToDemoRecord(firstShop, { email: user.email || '' })
            );
            // Mint a durable owner token so inventory/orders keep working after the Firebase
            // session is gone (tab closed, Android Chrome dropping it). Falls back to the marker.
            const durable = await mintOwnerToken(firstShop.id, firstSlug);
            if (!durable) setAuthSessionStorage(firstSlug, `fb-${user.uid}`);
            if (!isSpecialRoute && !authRoute && !isRootHome) {
              const modeTarget = shortcutMode || pendingShortcutMode;
              setView(modeTarget === 'cashier' ? 'cashier' : 'dashboard');
              if (modeTarget !== 'cashier') {
                replacePathSafely(`/dashboard/${firstSlug}`);
              }
              if (pendingShortcutMode) setPendingShortcutMode(null);
            }
          } else if (!isSpecialRoute && !isRootHome) {
            // No Firestore shop: the restaurant may live only in the server store (created through the
            // local fallback). Look it up by this account before showing the signup wizard.
            let recovered = false;
            try {
              const idToken = await user.getIdToken();
              const r = await fetch('/api/my-shops', { headers: { Authorization: `Bearer ${idToken}` } });
              const d = (await r.json().catch(() => null)) as {
                ok?: boolean;
                shops?: Array<{ shop: Shop; products: Product[] }>;
              } | null;
              const hit = d?.ok && d.shops && d.shops.length > 0 ? d.shops[0] : null;
              if (hit?.shop) {
                const slug = hit.shop.storeSlug || hit.shop.id;
                setActiveShopId(hit.shop.id);
                setActiveShop(hit.shop);
                setShopProducts(hit.products || []);
                upsertLocalRestaurant(shopToDemoRecord(hit.shop, { email: user.email || '' }, hit.products || []));
                const durableHit = await mintOwnerToken(hit.shop.id, slug);
                if (!durableHit) setAuthSessionStorage(slug, `fb-${user.uid}`);
                const modeTarget = shortcutMode || pendingShortcutMode;
                setView(modeTarget === 'cashier' ? 'cashier' : 'dashboard');
                if (modeTarget !== 'cashier') replacePathSafely(`/dashboard/${slug}`);
                recovered = true;
              }
            } catch {
              // fall through to the normal flow
            }
            if (recovered) {
              // done: the owner's existing restaurant is open
            } else if (authRoute === 'login') {
              // stay on the login form (server-owned shops log in with name + password)
            } else if (authRoute || window.location.pathname === '/onboarding') {
              const pending = loadPendingSignupMeta();
              if (pending) {
                setSignupMeta((prev) => (prev.contact ? prev : pending));
              }
              setView('onboarding');
              replacePathSafely('/onboarding');
            }
          }
        } catch {
          // handled gracefully
        }
      } else {
        const storedSession = getStoredAuthSession();
        const targetSlug = dashboardTarget || storedSession.lastStore;
        if (storedSession.token && targetSlug) {
          const modeTarget = shortcutMode || pendingShortcutMode;
          const nextView =
            !isSpecialRoute && !authRoute && (!isRootHome || !new URLSearchParams(window.location.search).has('home'))
              ? modeTarget === 'cashier'
                ? 'cashier'
                : 'dashboard'
              : undefined;
          let hydrated = await hydrateStoreSession(targetSlug, null, nextView);
          for (let i = 0; !hydrated && i < 2; i++) {
            await new Promise((r) => setTimeout(r, 1500));
            hydrated = await hydrateStoreSession(targetSlug, null, nextView);
          }
          if (hydrated && nextView === 'dashboard') {
            const rec = findLocalRestaurantBySlugOrShopId(targetSlug);
            replacePathSafely(`/dashboard/${rec?.storeSlug || targetSlug}`);
          } else if (!hydrated) {
            setActiveShopId(null);
            setActiveShop(null);
          }
        } else {
          setActiveShopId(null);
          setActiveShop(null);
          setShopProducts([]);
          setShopOrders([]);
          setShopTables([]);
        }
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [hydrateStoreSession, pendingShortcutMode]);

  // Real-time Firestore subscriptions for Merchant's Active Shop (when authenticated with Firebase)
  useEffect(() => {
    if (!activeShopId || !currentUser || !isUserActivated(currentUser)) return;
    if (!activeShopId.startsWith('shop-')) return;

    const unsubShop = subscribeToShop(activeShopId, (s) => {
      // Branches are not stored in Firestore (rules); keep the ones we already have.
      if (s) setActiveShop((prev) => (prev && prev.id === s.id && !s.branches && prev.branches ? { ...s, branches: prev.branches } : s));
    });
    const unsubProducts = subscribeToProducts(activeShopId, (prods) => {
      setShopProducts(prods);
    });
    let seenOrderIds: Set<string> | null = null;
    const unsubOrders = subscribeToOrders(activeShopId, currentUser.uid, (ords) => {
      if (seenOrderIds === null) {
        seenOrderIds = new Set(ords.map((o) => o.id));
      } else {
        const fresh = ords.filter((o) => !seenOrderIds!.has(o.id));
        fresh.forEach((o) => seenOrderIds!.add(o.id));
        if (fresh.some((o) => o.source !== 'cashier')) playOrderBeep();
      }
      // Keep menu orders that only live in the server inbox (e.g. awaiting WhatsApp).
      setShopOrders((prev) => {
        const ids = new Set(ords.map((o) => o.id));
        const keep = prev.filter((o) => !ids.has(o.id) && o.source === 'menu');
        return keep.length ? [...ords, ...keep].sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)) : ords;
      });
    });
    const unsubTables = subscribeToTables(activeShopId, (tbls) => {
      setShopTables(tbls);
    });
    return () => {
      unsubShop();
      unsubProducts();
      unsubOrders();
      unsubTables();
    };
  }, [activeShopId, currentUser, authSyncTick]);

  // A Google-signed-in owner should not have to type a shop password to see live numbers: trade the
  // live Firebase session for a durable merchant token as soon as the shop is known. The token is
  // saved for that shop, so inventory, the order inbox and analytics keep working even after the
  // browser drops the Firebase session.
  useEffect(() => {
    if (!activeShopId || !activeShop) return;
    if (!auth.currentUser) return;
    if (storedOwnerTokenForShop(activeShopId)) return;
    // Already holding a signed merchant token for this device: nothing to mint.
    if ((getStoredAuthSession().token || '').split('.').length === 2) return;
    void mintOwnerToken(activeShopId, activeShop.storeSlug || activeShopId);
  }, [activeShopId, activeShop]);

  // Orders from shared menu links arrive through a lightweight server inbox. Every shop id
  // starts with 'shop-' (Firestore-backed and registry shops alike), so poll the inbox for
  // any shop with a merchant session; the merge is id-based, so Firestore-mirrored orders
  // that were also copied to the inbox dedupe cleanly.
  const inboxSeqRef = useRef<number | null>(null);
  useEffect(() => {
    if (!activeShopId) return;
    if (!getStoredAuthSession().token) return;
    const shopId = activeShopId;
    inboxSeqRef.current = null;
    let stopped = false;
    const inboxSeen = new Map<string, string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const merge = (incoming: Order[], resetAt = 0) => {
      setShopOrders((prev) => {
        // The owner zeroed this shop's data: anything this device still holds from before that
        // moment is gone, not merged back in.
        const kept = resetAt > 0 ? prev.filter((o) => Number(o.createdAt || 0) >= resetAt) : prev;
        const byId = new Map(kept.map((o) => [o.id, o]));
        incoming.forEach((o) => byId.set(o.id, { ...byId.get(o.id), ...o }));
        const next = Array.from(byId.values()).sort(
          (a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)
        );
        saveLocalOrders(shopId, next);
        return next;
      });
    };
    const tick = async () => {
      if (stopped) return;
      const hidden = typeof document !== 'undefined' && document.hidden;
      if (!hidden) {
        const seq = await fetchOrderSeq(shopId);
        if (seq !== null && seq !== inboxSeqRef.current) {
          const first = inboxSeqRef.current === null;
          const data = await fetchInboxOrders(shopId);
          if (data) {
            inboxSeqRef.current = data.seq;
            // Beep only for a real new order: first seen as 'new', or just confirmed via WhatsApp.
            const ring = data.orders.some(
              (o) => o.status === 'new' && o.source !== 'cashier' && inboxSeen.get(o.id) !== 'new'
            );
            data.orders.forEach((o) => inboxSeen.set(o.id, String(o.status)));
            merge(data.orders, data.resetAt || 0);
            if (!first && ring) playOrderBeep();
          }
        }
      }
      timer = setTimeout(() => void tick(), hidden ? 20000 : 2000);
    };
    void tick();
    const onVis = () => {
      if (!document.hidden) {
        if (timer) clearTimeout(timer);
        void tick();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [activeShopId, view]);

  const handleAuthComplete = async (meta: {
    fullName: string;
    businessName: string;
    storeSlug?: string;
    password?: string;
    country: string;
    contact: string;
  }) => {
    setSignupMeta(meta);
    const user = auth.currentUser;
    if (!user) return;
    setCurrentUser(user);
    setAuthSyncTick((t) => t + 1);
    const shops = await getOwnerShops(user.uid);
    if (shops.length > 0) {
      const firstShop = shops[0];
      const firstSlug = firstShop.storeSlug || firstShop.id;
      setActiveShopId(firstShop.id);
      setActiveShop(firstShop);
      const durableNew = await mintOwnerToken(firstShop.id, firstSlug);
      if (!durableNew) setAuthSessionStorage(firstSlug, `fb-${user.uid}`);
      replacePathSafely(`/dashboard/${firstSlug}`);
      setView('dashboard');
    } else {
      replacePathSafely('/onboarding');
      setView('onboarding');
    }
  };

  // On logout: remove ONLY "token", keep "lastStore" so login input stays pre-filled
  const handleLogout = async () => {
    // Logging out revokes the durable owner token server-side, so a copied value stops working.
    if (activeShopId) {
      await revokeOwnerTokens(activeShopId, activeShop?.storeSlug || getStoredAuthSession().lastStore || '');
    } else {
      forgetOwnerToken(getStoredAuthSession().lastStore || '');
    }
    clearAuthTokenKeepLastStore();
    // The inventory panel keeps a device copy so it can work without a session; a sign-out must
    // take that copy with it, or the next person at this browser could read the shop's stock.
    clearLocalInventories();
    if (auth.currentUser) {
      try {
        await signOut(auth);
      } catch {
        // ignore offline signOut error
      }
    }
    setActiveShopId(null);
    setActiveShop(null);
    setShopProducts([]);
    setShopOrders([]);
    setShopTables([]);
    setAuthMode('login');
    replacePathSafely('/login');
    setView('login');
  };

  const hasMerchantSession = Boolean(
    (currentUser && isUserActivated(currentUser)) ||
      (getStoredAuthSession().token && activeShop)
  );

  const fastOwnerReady = fastOwnerRef.current && view === 'dashboard' && Boolean(activeShop);
  if (view !== 'storefront' && !fastOwnerReady && (bootSplash || !authReady)) {
    return <PlatformLoader subtitle="جاري تحميل المنصة..." />;
  }

  if (view === 'landing') {
    return (
      <LandingPage
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        isAuthenticated={hasMerchantSession}
        onNavigateAuth={(mode) => {
          setAuthMode(mode);
          pushPathSafely(`/${mode}`);
          setView(mode);
        }}
        onNavigateDashboard={async () => {
          if (currentUser && !activeShop) {
            const shops = await getOwnerShops(currentUser.uid);
            if (shops.length > 0) {
              const slug = shops[0].storeSlug || shops[0].id;
              setActiveShopId(shops[0].id);
              setActiveShop(shops[0]);
              replacePathSafely(`/dashboard/${slug}`);
              setView('dashboard');
            } else {
              replacePathSafely('/onboarding');
              setView('onboarding');
            }
          } else if (activeShop) {
            replacePathSafely(`/dashboard/${activeShop.storeSlug || activeShop.id}`);
            setView('dashboard');
          } else {
            replacePathSafely('/onboarding');
            setView('onboarding');
          }
        }}
        onOpenDemoMenu={(demo) => {
          setDemoReturnView('landing');
          setDemoPreview(demo);
          setQrTargetShopId(null);
          setQrTableLabel('');
          setView('storefront');
        }}
        onOpenStoreMenu={(storeSlug) => {
          setDemoPreview(null);
          setQrTargetShopId(storeSlug);
          setQrTableLabel('');
          pushPathSafely(`/menu/${storeSlug}`);
          setView('storefront');
        }}
        onAuthComplete={(meta) => void handleAuthComplete(meta)}
        onStoreLoginSuccess={({ storeSlug, shopId, record }) => {
          const finalSlug = record?.storeSlug || storeSlug || shopId;
          replacePathSafely(`/dashboard/${finalSlug}`);
          void hydrateStoreSession(finalSlug, record, 'dashboard');
        }}
      />
    );
  }

  if (view === 'signup' || view === 'login') {
    return (
      <AuthPage
        initialMode={authMode}
        onBack={() => {
          replacePathSafely('/');
          setView('landing');
        }}
        onAuthComplete={(meta) => void handleAuthComplete(meta)}
        onStoreLoginSuccess={({ storeSlug, shopId, record }) => {
          const finalSlug = record?.storeSlug || storeSlug || shopId;
          replacePathSafely(`/dashboard/${finalSlug}`);
          void hydrateStoreSession(finalSlug, record, 'dashboard');
        }}
      />
    );
  }

  if (view === 'onboarding' && currentUser && isUserActivated(currentUser)) {
    return (
      <OnboardingPage
        ownerId={currentUser.uid}
        ownerName={signupMeta.fullName || currentUser.displayName || 'تاجر'}
        ownerEmail={currentUser.email || ''}
        initialBusinessName={signupMeta.businessName}
        initialStoreSlug={signupMeta.storeSlug}
        initialContact={signupMeta.contact}
        initialPassword={signupMeta.password}
        initialCountry={signupMeta.country}
        onCancel={() => {
          replacePathSafely('/');
          setView('landing');
        }}
        onCompleted={(newShop, createdProducts) => {
          clearPendingSignupMeta();
          const slug = newShop.storeSlug || newShop.id;
          const initialProducts = createdProducts || [];
          setActiveShopId(newShop.id);
          setActiveShop(newShop);
          setShopProducts(initialProducts);
          void syncPublicStoreSnapshot(newShop, initialProducts);
          replacePathSafely(`/dashboard/${slug}`);
          setView('dashboard');
        }}
      />
    );
  }

  if (view === 'storefront') {
    if (demoPreview) {
      return (
        <StorefrontPage
          key={`${demoPreview.shop.id}-${demoPreview.shop.menuTemplate}-${demoPreview.shop.themeColor}-${demoPreview.shop.themeMode}`}
          shop={demoPreview.shop}
          products={demoPreview.products}
          isDemo
          forceZeroFeesGlobally={forceZeroFeesGlobally}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onBack={() => {
            setDemoPreview(null);
            setView(demoReturnView);
          }}
          backLabel={demoReturnView === 'dashboard' ? 'لوحة التحكم' : 'الرئيسية'}
        />
      );
    }

    if (qrTargetShopId) {
      const resolvedPublic = publicShop
        ? { shop: publicShop, products: publicProducts }
        : buildFallbackStoreForSlug(qrTargetShopId);
      return (
        <StorefrontPage
          shop={resolvedPublic.shop}
          products={resolvedPublic.products}
          initialTableLabel={qrTableLabel}
          isDemo={isDemoStore(resolvedPublic.shop)}
          isFallbackMenu={isFallbackMenu}
          isLoading={isPublicMenuLoading}
          onCreateFreeStore={() => {
            setQrTargetShopId(null);
            setIsFallbackMenu(false);
            setAuthMode('signup');
            pushPathSafely('/signup');
            setView('signup');
          }}
          forceZeroFeesGlobally={forceZeroFeesGlobally}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onOrderPlaced={(newOrder) => {
            if (!resolvedPublic.shop.id.startsWith('shop-')) {
              const existing = loadLocalOrders(resolvedPublic.shop.id);
              const next = [newOrder, ...existing.filter((o) => o.id !== newOrder.id)];
              saveLocalOrders(resolvedPublic.shop.id, next);
              if (activeShopId === resolvedPublic.shop.id) {
                setShopOrders(next);
              }
            }
          }}
          onBack={() => {
            setQrTargetShopId(null);
            setIsFallbackMenu(false);
            if (activeShop) {
              replacePathSafely(`/dashboard/${activeShop.storeSlug || activeShop.id}`);
              setView('dashboard');
            } else {
              replacePathSafely('/');
              setView('landing');
            }
          }}
          backLabel={activeShop ? 'لوحة التحكم' : 'الرئيسية'}
        />
      );
    }

    if (activeShop) {
      return (
        <StorefrontPage
          shop={activeShop}
          products={shopProducts}
          initialTableLabel={qrTableLabel}
          forceZeroFeesGlobally={forceZeroFeesGlobally}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onOrderPlaced={(newOrder) => {
            if (!activeShop.id.startsWith('shop-')) {
              setShopOrders((prev) => {
                const next = [newOrder, ...prev.filter((o) => o.id !== newOrder.id)];
                saveLocalOrders(activeShop.id, next);
                return next;
              });
            }
          }}
          onBack={() => {
            replacePathSafely(`/dashboard/${activeShop.storeSlug || activeShop.id}`);
            setView('dashboard');
          }}
          backLabel="لوحة التحكم"
        />
      );
    }
  }

  if (view === 'admin') {
    return (
      <AdminPage
        onBack={() => {
          if (activeShop) {
            replacePathSafely(`/dashboard/${activeShop.storeSlug || activeShop.id}`);
            setView('dashboard');
          } else {
            replacePathSafely('/');
            setView('landing');
          }
        }}
        onPlatformConfigChange={(settings) => {
          setForceZeroFeesGlobally(Boolean(settings.forceZeroFeesGlobally));
        }}
        onPreviewShop={(shopItem) => {
          const targetSlug = shopItem.storeSlug || shopItem.id;
          setDemoPreview(null);
          setQrTargetShopId(null);
          setQrTableLabel('');
          navigate(`/menu/${targetSlug}`, {
            state: { shop: shopItem },
          });
        }}
      />
    );
  }

  // Enforce trial expiration (48 hours from signup) & Admin-only approval on Merchant Portal views
  if (
    activeShop &&
    hasMerchantSession &&
    (view === 'dashboard' || view === 'cashier' || view === 'orders' || view === 'share')
  ) {
    const shopAccess = getShopAccessState(activeShop);
    if (!shopAccess.isActive) {
      const waText = encodeURIComponent(
        `مرحباً إدارة غزالو، أرغب في تفعيل منيو مطعم (${activeShop.nameAr})`
      );
      const mailSubject = encodeURIComponent(`تفعيل منيو ${activeShop.nameAr} - Ghazalo`);

      const expiredShopName = getShopDisplayName(activeShop, isEn);
      return (
        <div
          dir={isEn ? 'ltr' : 'rtl'}
          className="min-h-screen bg-[#F6FBF7] dark:bg-[#0F1712] text-[#14201A] dark:text-[#E8F2EB] flex items-center justify-center p-4"
        >
          <div className="max-w-[520px] w-full sf-card p-6 sm:p-7 space-y-5 relative">
            <button
              type="button"
              onClick={toggleLang}
              className={`absolute top-4 ${
                isEn ? 'right-4' : 'left-4'
              } px-3 py-1.5 rounded-full bg-[#DCFCE7] dark:bg-[#173323] text-[#14532D] dark:text-[#BBF7D0] border border-[#86EFAC] dark:border-[#2C3D32] text-xs font-extrabold inline-flex items-center gap-1`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isEn ? 'عربي' : 'EN'}</span>
            </button>
            <div className="text-center space-y-3 pt-2">
              <div className="w-16 h-16 rounded-[20px] bg-[#DCFCE7] dark:bg-[#173323] text-[#15803D] dark:text-[#BBF7D0] border border-[#86EFAC] dark:border-[#2C3D32] mx-auto flex items-center justify-center">
                <Lock className="w-8 h-8" />
              </div>

              <div className="space-y-1.5">
                <h1 className="text-xl sm:text-2xl font-black text-[#14201A] dark:text-[#E8F2EB] leading-snug">
                  {tx(
                    isEn,
                    'المنيو محتاج تفعيل، تواصل مع إدارة غزالو لتفعيله',
                    'This menu needs activating — contact the Ghazalo team to activate it'
                  )}
                </h1>
                <p className="text-sm font-bold text-[#4B5B52] dark:text-[#A3B5AA] leading-relaxed">
                  {tx(isEn, 'تم إيقاف متجر ', 'Store ')}
                  <span className="text-[#15803D] dark:text-[#BBF7D0] font-black">"{expiredShopName}"</span>{' '}
                  {tx(
                    isEn,
                    'لحين التفعيل من الإدارة. جميع أصنافك وبياناتك محفوظة بأمان.',
                    'is paused pending activation. All your menu items and data are safely preserved.'
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-4 rounded-[18px] border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#F6FBF7] dark:bg-[#173323] space-y-1">
                <div className="font-extrabold text-sm text-[#14201A] dark:text-[#E8F2EB]">
                  {tx(isEn, 'الباقة الشهرية (30 يوم)', 'Monthly Plan (30 days)')}
                </div>
                <div className="text-xl font-black text-[#15803D] dark:text-[#BBF7D0] tabular-nums">
                  {SUBSCRIPTION_PRICING.MONTHLY_EGP} {tx(isEn, 'جنيه / شهري', 'EGP / month')}
                </div>
              </div>

              <div className="p-4 rounded-[18px] border-2 border-[#15803D] bg-[#DCFCE7] dark:bg-[#173323] space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-extrabold text-sm text-[#14201A] dark:text-[#E8F2EB]">
                    {tx(isEn, 'الباقة السنوية (365 يوم)', 'Yearly Plan (365 days)')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-[#FACC15] text-[#14201A] text-[11px] font-black">
                    {tx(
                      isEn,
                      `وفّر ${SUBSCRIPTION_PRICING.YEARLY_SAVINGS_EGP} جنيه`,
                      `Save ${SUBSCRIPTION_PRICING.YEARLY_SAVINGS_EGP} EGP`
                    )}
                  </span>
                </div>
                <div className="text-xl font-black text-[#15803D] dark:text-[#BBF7D0] tabular-nums">
                  <span className="block text-xs font-bold line-through opacity-50">{SUBSCRIPTION_PRICING.YEARLY_LIST_EGP}</span>
                  {SUBSCRIPTION_PRICING.YEARLY_EGP} {tx(isEn, 'جنيه / سنوي', 'EGP / year')}
                </div>
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-[#CFE3D5] dark:border-[#2C3D32]">
              <a
                href={`https://wa.me/${SUPPORT_CONTACT.WHATSAPP_NUMBER}?text=${waText}`}
                target="_blank"
                rel="noreferrer"
                className="sf-btn-primary w-full text-sm"
              >
                <MessageCircle className="w-4 h-4" />
                <span>
                  {tx(isEn, 'تواصل للتفعيل واتساب:', 'Activate via WhatsApp:')} {SUPPORT_CONTACT.PHONE_DISPLAY}
                </span>
              </a>

              <a
                href={`mailto:${SUPPORT_CONTACT.EMAIL}?subject=${mailSubject}`}
                className="sf-btn-mint w-full text-sm"
              >
                <Mail className="w-4 h-4" />
                <span dir="ltr">{SUPPORT_CONTACT.EMAIL}</span>
              </a>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    const localRec = findLocalRestaurantBySlugOrShopId(
                      activeShop.storeSlug || activeShop.id
                    );
                    if (localRec) {
                      setActiveShop(localRec.shop);
                    }
                    if (currentUser && activeShop.id.startsWith('shop-')) {
                      try {
                        const shops = await getOwnerShops(currentUser.uid);
                        if (shops.length > 0) setActiveShop(shops[0]);
                      } catch {
                        // ignore
                      }
                    }
                  }}
                  className="sf-btn text-xs text-[#15803D] dark:text-[#BBF7D0]"
                >
                  <RefreshCw className="w-4 h-4" />
                  {tx(isEn, 'تحديث الحالة', 'Refresh Status')}
                </button>

                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="sf-btn text-xs text-[#4B5B52] dark:text-[#A3B5AA]"
                >
                  <LogOut className="w-4 h-4" />
                  {tx(isEn, 'تسجيل الخروج', 'Log Out')}
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }
  }

  if (view === 'cashier' && activeShop && hasMerchantSession) {
    return (
      <>
        <OrderSoundBadge />
      <CashierPage
        shop={activeShop}
        products={shopProducts}
        tables={shopTables}
        orders={shopOrders}
        forceZeroFeesGlobally={forceZeroFeesGlobally}
        onBackDashboard={() => setView('dashboard')}
        onOrderCreated={(newOrder) => {
          // Registry shops keep orders in the server inbox; Firestore-backed shops also get
          // them via the Firestore write inside CashierPage. Doing both dedupes by id.
          setShopOrders((prev) => {
            const next = [newOrder, ...prev.filter((o) => o.id !== newOrder.id)];
            saveLocalOrders(activeShop.id, next);
            return next;
          });
          void postPosOrder(activeShop.id, newOrder);
        }}
        onOrderStatusChange={(orderId, nextStatus) => {
          void pushOrderStatus(activeShop.id, orderId, nextStatus);
          setShopOrders((prev) => {
            const next = prev.map((o) =>
              o.id === orderId ? { ...o, status: nextStatus } : o
            );
            saveLocalOrders(activeShop.id, next);
            return next;
          });
        }}
      />
      </>
    );
  }

  if (view === 'orders' && activeShop && hasMerchantSession) {
    return (
      <>
        <OrderSoundBadge />
      <OrdersPage
        shop={activeShop}
        orders={shopOrders}
        onBackDashboard={() => setView('dashboard')}
        onOpenCashier={() => setView('cashier')}
        onOrderStatusUpdated={(orderId, nextStatus) => {
          void pushOrderStatus(activeShop.id, orderId, nextStatus);
          setShopOrders((prev) => {
            const next = prev.map((o) =>
              o.id === orderId ? { ...o, status: nextStatus } : o
            );
            saveLocalOrders(activeShop.id, next);
            return next;
          });
        }}
      />
      </>
    );
  }

  if (view === 'share' && activeShop && hasMerchantSession) {
    return (
      <ShareQrPage
        shop={activeShop}
        tables={shopTables}
        onBackDashboard={() => setView('dashboard')}
        onLocalTableAdd={(label) => {
          const newTbl: ShopTable = {
            id: `tbl-${Date.now()}`,
            shopId: activeShop.id,
            shopOwnerId: activeShop.ownerId,
            label,
          };
          setShopTables((prev) => {
            const next = [...prev, newTbl];
            saveLocalTables(activeShop.id, next);
            return next;
          });
        }}
        onLocalTableDelete={(tableId) => {
          setShopTables((prev) => {
            const next = prev.filter((t) => t.id !== tableId);
            saveLocalTables(activeShop.id, next);
            return next;
          });
        }}
        onOpenStorefront={(tbl) => {
          const slug = activeShop.storeSlug || activeShop.id;
          setDemoPreview(null);
          setQrTargetShopId(null);
          setQrTableLabel(tbl || '');
          void syncPublicStoreSnapshot(activeShop, shopProducts);
          navigate(`/menu/${slug}${tbl ? `?table=${encodeURIComponent(tbl)}` : ''}`, {
            state: { shop: activeShop, products: shopProducts },
          });
        }}
      />
    );
  }

  if (activeShop && hasMerchantSession) {
    return (
      <>
        <OrderSoundBadge />
      <DashboardPage
        shop={activeShop}
        products={shopProducts}
        orders={shopOrders}
        userName={
          currentUser?.displayName || signupMeta.fullName || activeShop.nameAr || 'تاجر Ghazalo'
        }
        userEmail={
          currentUser?.email ||
          signupMeta.contact ||
          activeShop.whatsapp ||
          ''
        }
        isAdminUser={false}
        forceZeroFeesGlobally={forceZeroFeesGlobally}
        darkMode={darkMode}
        onSetThemeMode={handleSetThemeMode}
        onShopUpdated={(updated) => setActiveShop(updated)}
        onProductsUpdated={(updatedProducts) => setShopProducts(updatedProducts)}
        onOpenStorefront={() => {
          const slug = activeShop.storeSlug || activeShop.id;
          setDemoPreview(null);
          setQrTargetShopId(null);
          setQrTableLabel('');
          void syncPublicStoreSnapshot(activeShop, shopProducts);
          navigate(`/menu/${slug}`, {
            state: { shop: activeShop, products: shopProducts },
          });
        }}
        onTryDemoWithStyle={({ templateId, themeColor, themeMode }) => {
          const baseDemo = DEMO_PROJECTS[0];
          const styledDemo: DemoProject = {
            ...baseDemo,
            shop: {
              ...baseDemo.shop,
              menuTemplate: templateId,
              themeColor,
              themeMode,
            },
          };
          setDemoReturnView('dashboard');
          setDemoPreview(styledDemo);
          setQrTargetShopId(null);
          setQrTableLabel('');
          setView('storefront');
        }}
        onOpenCashier={() => setView('cashier')}
        onOpenOrders={() => setView('orders')}
        onOpenShareQr={() => setView('share')}
        onOpenAdmin={() => {
          // Admin portal is private URL only
        }}
        onLogout={() => void handleLogout()}
      />
      </>
    );
  }

  if (luxePreviewOn() && window.location.pathname === '/') {
    return <React.Suspense fallback={<PlatformLoader />}><LandingLuxe /></React.Suspense>;
  }

  return (
    <LandingPage
      darkMode={darkMode}
      onToggleDarkMode={() => setDarkMode((d) => !d)}
      isAuthenticated={false}
      onNavigateAuth={(mode) => {
        setAuthMode(mode);
        pushPathSafely(`/${mode}`);
        setView(mode);
      }}
      onNavigateDashboard={() => setView('onboarding')}
      onOpenDemoMenu={(demo) => {
        setDemoReturnView('landing');
        setDemoPreview(demo);
        setQrTargetShopId(null);
        setQrTableLabel('');
        setView('storefront');
      }}
      onOpenStoreMenu={(storeSlug) => {
        setDemoPreview(null);
        setQrTargetShopId(storeSlug);
        setQrTableLabel('');
        pushPathSafely(`/menu/${storeSlug}`);
        setView('storefront');
      }}
      onAuthComplete={(meta) => void handleAuthComplete(meta)}
      onStoreLoginSuccess={({ storeSlug, shopId, record }) => {
        const finalSlug = record?.storeSlug || storeSlug || shopId;
        replacePathSafely(`/dashboard/${finalSlug}`);
        void hydrateStoreSession(finalSlug, record, 'dashboard');
      }}
    />
  );
}

/** Preview flag for the black/gold 3D look on owner pages: open any page with ?luxe=1 (kept for the browser session), ?luxe=0 turns it off. */
function luxePreviewOn(): boolean {
  try {
    const q = new URLSearchParams(window.location.search).get('luxe');
    if (q === '1') sessionStorage.setItem('gz-luxe', '1');
    if (q === '0') sessionStorage.removeItem('gz-luxe');
    if (sessionStorage.getItem('gz-luxe') !== '1') return false;
    const p = window.location.pathname;
    return p === '/' || p === '/login' || p === '/signup' || p === '/onboarding' || p.startsWith('/dashboard') || p === '/luxe';
  } catch {
    return false;
  }
}

function AppRouter() {
  const [darkMode, setDarkMode] = useState(false);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [forceZeroFeesGlobally, setForceZeroFeesGlobally] = useState<boolean>(
    () => getPlatformSettingsLocal().forceZeroFeesGlobally
  );

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Capture Google Ads attribution (gclid/UTM) and load Google Ads tag if configured
  useEffect(() => {
    captureAdsAttribution();
    ensureGoogleAdsLoaded();
  }, []);

  // Apply Dark Mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  // Fetch global platform configuration (Global "الغاء كل الرسوم والضرايب لكل المطاعم" toggle)
  useEffect(() => {
    const syncPlatformConfig = async () => {
      try {
        const res = await fetch('/api/platform-config');
        if (res.ok) {
          const cfg = (await res.json()) as { forceZeroFeesGlobally?: boolean };
          const val = Boolean(cfg.forceZeroFeesGlobally);
          setForceZeroFeesGlobally(val);
          savePlatformSettingsLocal({ forceZeroFeesGlobally: val });
          return;
        }
      } catch {
        // fallback below
      }
      try {
        const fsCfg = await getPlatformConfig();
        setForceZeroFeesGlobally(Boolean(fsCfg.forceZeroFeesGlobally));
        savePlatformSettingsLocal({ forceZeroFeesGlobally: Boolean(fsCfg.forceZeroFeesGlobally) });
      } catch {
        // ignore offline error
      }
    };
    void syncPlatformConfig();
  }, []);

  const appShellNode = (
    <AppShell
      darkMode={darkMode}
      setDarkMode={setDarkMode}
      forceZeroFeesGlobally={forceZeroFeesGlobally}
      setForceZeroFeesGlobally={setForceZeroFeesGlobally}
    />
  );

  const menuPageNode = (
    <MenuPage
      forceZeroFeesGlobally={forceZeroFeesGlobally}
      darkMode={darkMode}
      onToggleDarkMode={() => setDarkMode((d) => !d)}
    />
  );

  return (
    <>
      {luxePreviewOn() && <React.Suspense fallback={null}><LuxeSkin /></React.Suspense>}
      {mapsQuotaExceeded && (
        <div
          dir="ltr"
          className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm flex items-center justify-center gap-3"
        >
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
          <button
            type="button"
            onClick={() => setMapsQuotaExceeded(false)}
            aria-label="Dismiss"
            className="text-amber-950 font-bold px-2 py-0.5 rounded hover:bg-amber-200/60 shrink-0"
          >
            ✕
          </button>
        </div>
      )}
      <Routes>
        <Route path="/" element={appShellNode} />
        <Route path="/login" element={appShellNode} />
        <Route path="/signup" element={appShellNode} />
        <Route path="/onboarding" element={appShellNode} />
        <Route path="/admin/*" element={appShellNode} />
        <Route path="/dashboard/*" element={appShellNode} />
        <Route path="/luxe" element={<React.Suspense fallback={<PlatformLoader />}><LandingLuxe /></React.Suspense>} />
        <Route path="/explore" element={<ExplorePage darkMode={darkMode} />} />
        <Route path="/menu/:slug" element={menuPageNode} />
        <Route path="/:slug/menu" element={menuPageNode} />
        <Route path="*" element={menuPageNode} />
      </Routes>
    </>
  );
}

// Keeps the document head in step with client-side navigation: the server sends the right meta for
// the first load, and this covers moving between routes without a reload.
function RouteMeta() {
  const location = useLocation();
  useEffect(() => {
    applyPageMeta(location.pathname);
  }, [location.pathname]);
  return null;
}

export default function App() {
  const cm = window.location.pathname.match(/^\/c\/([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9_-]{20,128})\/?$/);
  if (cm) return <React.Suspense fallback={<PlatformLoader />}><CashierLinkPage shopId={cm[1]} linkKey={cm[2]} /></React.Suspense>;
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <RouteMeta />
        <React.Suspense fallback={<PlatformLoader />}>
          <AppRouter />
        </React.Suspense>
      </BrowserRouter>
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
