import { EGYPT_AREAS, EGYPT_GOVERNORATES } from '../data/egyptAreas';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CashierLinkCard } from '../components/CashierLinkCard';
import {
  BarChart3,
  Boxes,
  Bell,
  Check,
  ChefHat,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  Globe,
  Home,
  ImagePlus,
  LayoutGrid,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Megaphone,
  Menu,
  MessageCircle,
  Monitor,
  Moon,
  Palette,
  Phone,
  Plus,
  Printer,
  QrCode,
  Settings,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  TrendingUp,
  Utensils,
  X,
} from 'lucide-react';
import { InventoryPanel } from '../components/InventoryPanel';
import { MenuTemplateShowcase } from '../components/MenuTemplateShowcase';
import { MultiMenuUploader } from '../components/MultiMenuUploader';
import { newBranchesOnly, cleanAutoBranches, type DetectedBranch } from '../utils/branchDetect';
import { MenuTextPaste } from '../components/MenuTextPaste';
import { OfferTextPaste } from '../components/OfferTextPaste';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { QrCodeImage, downloadQrPng, downloadQrPosterPdf } from '../components/QrToolkit';
import { StoreLocationPicker } from '../components/StoreLocationPicker';
import { StorefrontPage } from './StorefrontPage';
import { fetchMenuAnalyticsResult, type MenuAnalytics } from '../utils/menuAnalytics';
import { auth } from '../firebase';
import {
  addProduct,
  addProductsBatch,
  ensureFirestoreShop,
  backfillShopMissingPhotos,
  deleteProduct,
  renameShopCategory,
  updateProduct,
  updateShop,
} from '../services/firestoreService';
import { parseCoordinatesFromGoogleMapsUrl, sanitizeExternalUrl, normalizeSocialUrl } from '../utils/adsTracking';
import {
  formatMoney,
  getShopAccessState,
  getShopThemeHex,
} from '../utils/calculations';
import { resolveDishPhotoClient } from '../utils/dishPhotoResolver';
import { compressCoverFile, compressLogoFile, compressProductPhotoFile, uploadDishPhotoHQ } from '../utils/logoUpload';
import { prepareMenuFileForAi } from '../utils/menuFilePrep';
import { getCategoryCulinaryRank, sortProductsCulinary } from '../utils/menuSorting';
import { MENU_TEMPLATES } from '../utils/menuTemplates';
import { getProductOptions, parseVariantsInput } from '../utils/productVariants';
import {
  copyMenuLink,
  getAbsoluteMenuUrl,
  getWhatsAppShareUrl,
  syncPublicStoreSnapshot,
} from '../utils/menuLink';
import {
  deriveShopSlug,
  findLocalRestaurantBySlugOrShopId,
  shopToDemoRecord,
  upsertLocalRestaurant,
} from '../utils/storeRegistry';
import {
  getShopDisplayName,
  translateTemplateMeta,
  translateThemeColor,
  tx,
  useUiLang,
} from '../utils/uiLang';
import {
  SUBSCRIPTION_PRICING,
  SUPPORT_CONTACT,
  getMenuTemplateConfig,
  normalizeMenuTemplateId,
  type ExtractedMenuItem,
  type MenuTemplateId,
  type Order,
  type Product,
  type Shop,
  type ShopBranch,
} from '../types';

const SETTINGS_DEEPLINK_ONCE = {
  v: typeof window !== 'undefined' && /[?&]settings=delivery/.test(window.location.search),
};

/** Zeros for the whole window, used only when the numbers cannot be loaded: the sheet still opens
 *  with a quiet note instead of a dead end. */
function emptyMenuAnalytics(): MenuAnalytics {
  const days: Array<{ d: string; views: number; intents: number; orders: number }> = [];
  for (let i = 29; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 86400000);
    days.push({
      d: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      views: 0,
      intents: 0,
      orders: 0,
    });
  }
  const zeros = { views: 0, intents: 0, orders: 0 };
  return {
    today: days[days.length - 1].d,
    days,
    sums: { today: zeros, d7: zeros, d30: zeros },
    viewsSince: '',
  };
}

interface DashboardPageProps {
  shop: Shop;
  products: Product[];
  orders: Order[];
  userName: string;
  userEmail: string;
  isAdminUser?: boolean;
  forceZeroFeesGlobally?: boolean;
  darkMode: boolean;
  onSetThemeMode: (mode: 'light' | 'dark' | 'system') => void;
  onShopUpdated?: (updated: Shop) => void;
  onProductsUpdated?: (products: Product[]) => void;
  onOpenStorefront: () => void;
  onTryDemoWithStyle?: (options: {
    templateId: MenuTemplateId;
    themeColor: string;
    themeMode: 'light' | 'dark';
  }) => void;
  onOpenCashier: () => void;
  onOpenOrders: () => void;
  onOpenShareQr: () => void;
  onOpenAdmin: () => void;
  onLogout: () => void;
}

const LEGACY_DEFAULT_DELIVERY_TIME = ['30-45 دقيقة', '30-45 mins'];

export const DashboardPage: React.FC<DashboardPageProps> = ({
  shop,
  products,
  orders,
  userName,
  userEmail,
  isAdminUser = false,
  forceZeroFeesGlobally = false,
  darkMode,
  onSetThemeMode,
  onShopUpdated,
  onProductsUpdated,
  onOpenStorefront,
  onTryDemoWithStyle,
  onOpenCashier,
  onOpenOrders,
  onOpenShareQr,
  onOpenAdmin,
  onLogout,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [productsModalOpen, setProductsModalOpen] = useState(false);
  const [offersModalOpen, setOffersModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [designModalOpen, setDesignModalOpen] = useState(false);
  const [reportsModalOpen, setReportsModalOpen] = useState(false);
  const [inventoryModalOpen, setInventoryModalOpen] = useState(false);
  const [subscriptionModalOpen, setSubscriptionModalOpen] = useState(false);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  useEffect(() => {
    try {
      if (SETTINGS_DEEPLINK_ONCE.v || new URLSearchParams(window.location.search).get('settings') === 'delivery') {
        SETTINGS_DEEPLINK_ONCE.v = false;
        setSettingsModalOpen(true);
      }
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [selectedSubscriptionPlan, setSelectedSubscriptionPlan] = useState<'monthly' | 'yearly'>('yearly');
  const [menuLinkCopied, setMenuLinkCopied] = useState(false);
  const { isEn, setLang } = useUiLang();
  // Menu analytics: how many people opened the menu and how many ordered (server-side counters).
  const [analyticsModalOpen, setAnalyticsModalOpen] = useState(false);
  const [analytics, setAnalytics] = useState<MenuAnalytics | null>(null);
  const [analyticsBusy, setAnalyticsBusy] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');
  // The analytics call was refused for auth: only signing in again can bring the numbers back.
  const [analyticsAuthFailed, setAnalyticsAuthFailed] = useState(false);
  const [analyticsRefresh, setAnalyticsRefresh] = useState(0);
  useEffect(() => {
    if (!shop.id || shop.id.startsWith('demo')) return;
    let cancelled = false;
    setAnalyticsBusy(true);
    void fetchMenuAnalyticsResult(shop.id, shop.storeSlug || '').then((res) => {
      if (cancelled) return;
      if (res.data) {
        setAnalytics(res.data);
        setAnalyticsError('');
        setAnalyticsAuthFailed(false);
      } else {
        setAnalyticsAuthFailed(res.authFailed);
        setAnalyticsError(tx(isEn, 'تعذر تحميل الأرقام دلوقتي. جرّب تاني.', 'Could not load the numbers right now. Try again.'));
      }
      setAnalyticsBusy(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shop.id, shop.storeSlug, analyticsRefresh, analyticsModalOpen]);
  // Zeros plus a quiet note when the numbers cannot be loaded, so the card and the sheet never dead-end.
  const analyticsView = analytics ?? (analyticsBusy ? null : emptyMenuAnalytics());
  const [themePref, setThemePref] = useState<'فاتح' | 'داكن' | 'النظام'>(darkMode ? 'داكن' : 'فاتح');

  const latestProductsRef = useRef<Product[]>(products);
  const replaceMenuPendingRef = useRef(false);
  const [replaceMenuArmed, setReplaceMenuArmed] = useState(false);
  useEffect(() => {
    latestProductsRef.current = products;
  }, [products]);

  // Product Form State
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodVariants, setProdVariants] = useState('');
  const [prodBarcode, setProdBarcode] = useState('');
  const [addingProd, setAddingProd] = useState(false);

  // Inline Edit Product State
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [editProdImage, setEditProdImage] = useState('');
  const [editProdImageBusy, setEditProdImageBusy] = useState(false);
  const [editProdName, setEditProdName] = useState('');
  const [editProdPrice, setEditProdPrice] = useState('');
  const [editProdDesc, setEditProdDesc] = useState('');
  const [editProdVariants, setEditProdVariants] = useState('');
  const [savingProdEdit, setSavingProdEdit] = useState(false);

  // Offer Form State
  const [offerName, setOfferName] = useState('');
  const [offerCategory, setOfferCategory] = useState('عروض خاصة');
  const [offerOriginalPrice, setOfferOriginalPrice] = useState('');
  const [offerSalePrice, setOfferSalePrice] = useState('');
  const [offerLabel, setOfferLabel] = useState('عرض خاص');
  const [addingOffer, setAddingOffer] = useState(false);
  const [offerImage, setOfferImage] = useState('');
  const [offerImageBusy, setOfferImageBusy] = useState(false);
  const [offerPhotoBusyId, setOfferPhotoBusyId] = useState<string | null>(null);
  const [offerBulkBusy, setOfferBulkBusy] = useState<{ done: number; total: number } | null>(null);
  const [offerAiBusy, setOfferAiBusy] = useState<{ done: number; total: number } | null>(null);
  const [offerAiNote, setOfferAiNote] = useState('');

  // Photo Backfill message inside Products Manager
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMessage, setAiMessage] = useState('');
  // Real food photos uploaded by the owner, matched to menu items automatically (owner can fix by hand).
  type PhotoMatchRow = { key: string; url: string; itemId: string; confidence: number; label: string };
  const [matchRows, setMatchRows] = useState<PhotoMatchRow[]>([]);
  const [matchBusy, setMatchBusy] = useState(false);
  const [matchMsg, setMatchMsg] = useState('');
  const dishPhotosInputRef = useRef<HTMLInputElement | null>(null);

  // Settings (Design, Template, Brand Logo, Cover, Delivery & Optional Fees) form state
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [editNameAr, setEditNameAr] = useState(shop.nameAr);
  const [editWhatsapp, setEditWhatsapp] = useState(shop.whatsapp || '');
  const [editAddress, setEditAddress] = useState(shop.address || '');
  const [editBranches, setEditBranches] = useState<ShopBranch[]>(cleanAutoBranches(shop.branches) || []);
  const [editTemplate, setEditTemplate] = useState<MenuTemplateId>(
    normalizeMenuTemplateId(shop.menuTemplate)
  );
  const [editThemeColor, setEditThemeColor] = useState(shop.themeColor || 'أخضر');
  const [editThemeMode, setEditThemeMode] = useState<'light' | 'dark'>(
    shop.themeMode === 'dark' ? 'dark' : 'light'
  );
  const [editLogoUrl, setEditLogoUrl] = useState(shop.logoUrl || '');
  const [editShowLogoOnItems, setEditShowLogoOnItems] = useState(
    shop.showLogoOnItems !== undefined ? shop.showLogoOnItems : true
  );
  const [logoError, setLogoError] = useState('');
  const [editCoverImage, setEditCoverImage] = useState(shop.coverImage || '');
  const [coverError, setCoverError] = useState('');
  const [designSavedToast, setDesignSavedToast] = useState('');

  // Delivery & Optional Fees (All OFF by default)
  const editsInitializedRef = useRef(false);
  const snapExtraRef = useRef<Partial<Shop>>({});
  const [editDeliveryFee, setEditDeliveryFee] = useState(String(shop.deliveryFee ?? 0));
  const [editFreeDelivery, setEditFreeDelivery] = useState(Boolean(shop.freeDelivery));
  const [editDeliveryByArea, setEditDeliveryByArea] = useState(Boolean(shop.deliveryByArea || snapExtraRef.current.deliveryByArea));
  const [editFreeDeliveryMinOrder, setEditFreeDeliveryMinOrder] = useState(
    shop.freeDeliveryMinOrder ? String(shop.freeDeliveryMinOrder) : ''
  );
  const [editDeliveryTime, setEditDeliveryTime] = useState(LEGACY_DEFAULT_DELIVERY_TIME.includes((shop.deliveryTime || '').trim()) ? '' : shop.deliveryTime || '');
  const [editGovernorate, setEditGovernorate] = useState(shop.deliveryGovernorate || '');
  const [editAreas, setEditAreas] = useState<Array<{ name: string; fee: string }>>(
    (shop.deliveryAreas || []).map((a) => ({ name: a.name, fee: String(a.fee) }))
  );
  const [newAreaName, setNewAreaName] = useState('');
  const [editRequireWa, setEditRequireWa] = useState(shop.waConfirmOptOut !== true);
  const [editVfc, setEditVfc] = useState(shop.vodafoneCashNumber || '');
  const [editEnableServiceFee, setEditEnableServiceFee] = useState(Boolean(shop.enableServiceFee));
  const [editServiceFeePct, setEditServiceFeePct] = useState(
    shop.serviceFeePct ? String(shop.serviceFeePct) : '0'
  );
  const [editEnableVat, setEditEnableVat] = useState(Boolean(shop.enableVat));
  const [editVatPct, setEditVatPct] = useState(shop.vatPct ? String(shop.vatPct) : '0');
  const [editEnablePackagingFee, setEditEnablePackagingFee] = useState(
    Boolean(shop.enablePackagingFee)
  );
  const [editPackagingFee, setEditPackagingFee] = useState(
    shop.packagingFee ? String(shop.packagingFee) : '0'
  );
  const [deliverySavedToast, setDeliverySavedToast] = useState('');
  const [editFacebookUrl, setEditFacebookUrl] = useState(shop.facebookUrl || '');
  const [editInstagramUrl, setEditInstagramUrl] = useState(shop.instagramUrl || '');
  const [editTiktokUrl, setEditTiktokUrl] = useState(shop.tiktokUrl || '');
  const [editGoogleMapsUrl, setEditGoogleMapsUrl] = useState(shop.googleMapsUrl || '');
  const [editCity, setEditCity] = useState(shop.city || '');
  const [editLatitude, setEditLatitude] = useState<number | undefined>(shop.latitude);
  const [editLongitude, setEditLongitude] = useState<number | undefined>(shop.longitude);
  const [editGoogleAdsId, setEditGoogleAdsId] = useState(shop.googleAdsId || '');
  const [editGoogleAdsConversionLabel, setEditGoogleAdsConversionLabel] = useState(
    shop.googleAdsConversionLabel || ''
  );

  // Quick Rename & Location Map Modals
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [renameArInput, setRenameArInput] = useState(shop.nameAr);
  const [renameEnInput, setRenameEnInput] = useState(shop.nameEn || '');
  const [savingRename, setSavingRename] = useState(false);
  const [renameSavedToast, setRenameSavedToast] = useState('');

  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [locationSavedToast, setLocationSavedToast] = useState('');

  // Unlimited Categories Manager state
  const [newCatInput, setNewCatInput] = useState('');
  const [editingCatTarget, setEditingCatTarget] = useState<string | null>(null);
  const [editingCatValue, setEditingCatValue] = useState('');
  const [catBusy, setCatBusy] = useState(false);
  const [confirmDeleteCat, setConfirmDeleteCat] = useState<string | null>(null);
  const [promoCopied, setPromoCopied] = useState(false);

  const [savingSettings, setSavingSettings] = useState(false);
  const [activatingRoyal, setActivatingRoyal] = useState(false);
  const [activatingTemplateId, setActivatingTemplateId] = useState<MenuTemplateId | null>(null);
  const [quickSelectedTemplate, setQuickSelectedTemplate] = useState<MenuTemplateId>(() =>
    normalizeMenuTemplateId(shop.menuTemplate)
  );
  const [royalActivatedToast, setRoyalActivatedToast] = useState('');
  const [templateCardToast, setTemplateCardToast] = useState('');
  const [templatePreviewConfig, setTemplatePreviewConfig] = useState<{
    templateId: MenuTemplateId;
    themeColor: string;
    themeMode: 'light' | 'dark';
  } | null>(null);
  const presetTemplateOnOpenRef = useRef<MenuTemplateId | null>(null);

  useEffect(() => {
    setQuickSelectedTemplate(normalizeMenuTemplateId(shop.menuTemplate));
  }, [shop.menuTemplate]);

  useEffect(() => {
    const anyOpen = settingsModalOpen || designModalOpen || locationModalOpen;
    const wasOpen = editsInitializedRef.current;
    editsInitializedRef.current = anyOpen;
    // Fill the edit fields only when a modal opens. Re-running on every `shop` update
    // (realtime snapshots, local saves) wiped what the owner was typing, e.g. the delivery fee.
    if (!anyOpen || wasOpen) return;
    const presetTpl = presetTemplateOnOpenRef.current;
    presetTemplateOnOpenRef.current = null;
    setEditNameAr(shop.nameAr);
    setEditWhatsapp(shop.whatsapp || '');
    setEditCity(shop.city || '');
    setEditAddress(shop.address || '');
    setEditBranches(cleanAutoBranches(shop.branches) || []);
    setEditTemplate(presetTpl || normalizeMenuTemplateId(shop.menuTemplate));
    setEditThemeColor(shop.themeColor || 'أخضر');
    setEditThemeMode(shop.themeMode === 'dark' ? 'dark' : 'light');
    setEditLogoUrl(shop.logoUrl || '');
    setEditShowLogoOnItems(shop.showLogoOnItems !== undefined ? shop.showLogoOnItems : true);
    setEditCoverImage(shop.coverImage || '');
    setEditDeliveryFee(String(shop.deliveryFee ?? 0));
    setEditFreeDelivery(Boolean(shop.freeDelivery));
    setEditDeliveryByArea(Boolean(shop.deliveryByArea || snapExtraRef.current.deliveryByArea));
    setEditFreeDeliveryMinOrder(
      shop.freeDeliveryMinOrder ? String(shop.freeDeliveryMinOrder) : ''
    );
    setEditDeliveryTime(LEGACY_DEFAULT_DELIVERY_TIME.includes((shop.deliveryTime || '').trim()) ? '' : shop.deliveryTime || '');
    setEditGovernorate(shop.deliveryGovernorate || snapExtraRef.current.deliveryGovernorate || '');
    setEditAreas((shop.deliveryAreas || snapExtraRef.current.deliveryAreas || []).map((a) => ({ name: a.name, fee: String(a.fee) })));
    {
      const sx = snapExtraRef.current as Partial<Shop>;
      setEditRequireWa((shop.waConfirmOptOut ?? sx.waConfirmOptOut) !== true);
      if (!shop.whatsapp && sx.whatsapp) setEditWhatsapp(String(sx.whatsapp));
    }
    setEditVfc(shop.vodafoneCashNumber || snapExtraRef.current.vodafoneCashNumber || '');
    setEditEnableServiceFee(Boolean(shop.enableServiceFee));
    setEditServiceFeePct(shop.serviceFeePct ? String(shop.serviceFeePct) : '0');
    setEditEnableVat(Boolean(shop.enableVat));
    setEditVatPct(shop.vatPct ? String(shop.vatPct) : '0');
    setEditEnablePackagingFee(Boolean(shop.enablePackagingFee));
    setEditPackagingFee(shop.packagingFee ? String(shop.packagingFee) : '0');
    setEditFacebookUrl(shop.facebookUrl || '');
    setEditInstagramUrl(shop.instagramUrl || '');
    setEditTiktokUrl(shop.tiktokUrl || '');
    setEditGoogleMapsUrl(shop.googleMapsUrl || '');
    const parsedFromUrl = parseCoordinatesFromGoogleMapsUrl(shop.googleMapsUrl);
    setEditLatitude(
      typeof shop.latitude === 'number' && Number.isFinite(shop.latitude)
        ? shop.latitude
        : parsedFromUrl?.lat
    );
    setEditLongitude(
      typeof shop.longitude === 'number' && Number.isFinite(shop.longitude)
        ? shop.longitude
        : parsedFromUrl?.lng
    );
    setEditGoogleAdsId(shop.googleAdsId || '');
    setEditGoogleAdsConversionLabel(shop.googleAdsConversionLabel || '');
    setDeliverySavedToast('');
    setDesignSavedToast('');
    setLocationSavedToast('');
    setLogoError('');
    setCoverError('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsModalOpen, designModalOpen, locationModalOpen]);

  useEffect(() => {
    if (!renameModalOpen) return;
    setRenameArInput(shop.nameAr);
    setRenameEnInput(shop.nameEn || '');
    setRenameSavedToast('');
  }, [renameModalOpen, shop.nameAr, shop.nameEn]);

  const storeSlug = useMemo(() => deriveShopSlug(shop), [shop]);
  const menuUrl = getAbsoluteMenuUrl(shop);
  const handleCopyMenuUrl = async () => {
    const ok = await copyMenuLink(menuUrl);
    if (ok) {
      setMenuLinkCopied(true);
      setTimeout(() => setMenuLinkCopied(false), 2600);
    }
  };
  const shopAccess = useMemo(() => getShopAccessState(shop), [shop]);
  const isPaidSubscription =
    shopAccess.reason === 'monthly' ||
    shopAccess.reason === 'yearly' ||
    shopAccess.reason === 'active';
  const daysRemaining = shopAccess.daysLeft;
  const hoursRemaining = shopAccess.hoursLeft;

  const canUseFirestore = Boolean(
    auth.currentUser && auth.currentUser.uid === shop.ownerId
  );

  // Banner source: the number may live in the dashboard shop, the local record, or the public menu snapshot.
  const [waKnown, setWaKnown] = useState('');
  // Fields the Firestore rules don't store live only in the public snapshot; load them once so the form never resets.
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const r = await fetch(`/api/public-stores/${encodeURIComponent(storeSlug)}`);
        if (!r.ok) return;
        const j = await r.json();
        if (!off && j?.shop) snapExtraRef.current = j.shop;
      } catch { /* ignore */ }
    })();
    return () => { off = true; };
  }, [storeSlug]);
  useEffect(() => {
    if (shop.whatsapp?.trim()) return;
    let off = false;
    (async () => {
      try {
        const r = await fetch(`/api/public-stores/${encodeURIComponent(storeSlug)}`);
        if (!r.ok) return;
        const j = await r.json();
        const n = String(j?.shop?.whatsapp || j?.shop?.phone || '').trim();
        if (!off && n) setWaKnown(n);
      } catch { /* ignore */ }
    })();
    return () => { off = true; };
  }, [shop.whatsapp, storeSlug]);
  const hasWhatsapp = Boolean(
    shop.whatsapp?.trim() || waKnown || (editWhatsapp.trim() && !settingsModalOpen && editWhatsapp.trim() !== (shop.whatsapp || ''))
  );

  const persistShopLocal = (updates: Partial<Shop>): Shop => {
    const updatedShop: Shop = { ...shop, ...updates, updatedAt: Date.now() };
    const existing = findLocalRestaurantBySlugOrShopId(shop.id) || findLocalRestaurantBySlugOrShopId(storeSlug);
    upsertLocalRestaurant(
      shopToDemoRecord(
        updatedShop,
        {
          email: existing?.email || userEmail,
          phone: existing?.phone || updatedShop.whatsapp || '',
          password: existing?.password,
          resetCode: existing?.resetCode,
          resetCodeExpiresAt: existing?.resetCodeExpiresAt,
        },
        latestProductsRef.current
      )
    );
    void syncPublicStoreSnapshot(updatedShop, latestProductsRef.current);
    onShopUpdated?.(updatedShop);
    return updatedShop;
  };

  const persistProductsLocal = (nextProducts: Product[]) => {
    latestProductsRef.current = nextProducts;
    const updatedShop: Shop = { ...shop, updatedAt: Date.now() };
    const existing = findLocalRestaurantBySlugOrShopId(shop.id) || findLocalRestaurantBySlugOrShopId(storeSlug);
    upsertLocalRestaurant(
      shopToDemoRecord(
        updatedShop,
        {
          email: existing?.email || userEmail,
          phone: existing?.phone || shop.whatsapp || '',
          password: existing?.password,
          resetCode: existing?.resetCode,
          resetCodeExpiresAt: existing?.resetCodeExpiresAt,
        },
        nextProducts
      )
    );
    void syncPublicStoreSnapshot(updatedShop, nextProducts);
    onProductsUpdated?.(nextProducts);
  };

  // Safety net: if the owner's item list is empty but the published menu still has items
  // (for example a failed replace/import), bring them back once per session.
  const lastReplaceAtRef = useRef(0);
  useEffect(() => {
    if (canUseFirestore && shop.id) void ensureFirestoreShop(shop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canUseFirestore, shop.id]);
  const [importWarn, setImportWarn] = useState('');
  const [restoreInfo, setRestoreInfo] = useState<{ count: number; busy: boolean; err: string } | null>(null);
  const restoreFromPublished = async (): Promise<boolean> => {
    try {
      const slugKey = shop.storeSlug || shop.id;
      const r = await fetch(`/api/public-stores/${encodeURIComponent(slugKey)}`, { cache: 'no-store' });
      const d = (await r.json().catch(() => null)) as { found?: boolean; products?: Product[] } | null;
      const list = d?.found && Array.isArray(d.products) ? d.products : [];
      if (list.length === 0 || latestProductsRef.current.length > 0) return false;
      const items: ExtractedMenuItem[] = list.map((p, i) => ({
        name: p.name,
        category: p.category || 'أصناف متنوعة',
        price: Number(p.price) || 0,
        description: p.description || '',
        imageUrl: p.imageUrl || '',
        variants: p.variants || [],
        sortOrder: typeof p.sortOrder === 'number' ? p.sortOrder : i,
        isOffer: Boolean(p.isOffer),
        originalPrice: p.originalPrice,
        offerLabel: p.offerLabel,
      })) as ExtractedMenuItem[];
      let ok = 0;
      for (const it of items) {
        try {
          await addProductsBatch(shop.id, shop.ownerId, [it]);
          ok++;
        } catch {
          if (ok === 0 && (await ensureFirestoreShop(shop))) {
            try {
              await addProductsBatch(shop.id, shop.ownerId, [it]);
              ok++;
              continue;
            } catch {
              // fall through
            }
          }
          // keep going; report the count below
        }
      }
      if (ok === 0) {
        setRestoreInfo({ count: list.length, busy: false, err: 'تعذر الاسترجاع، جرّب تاني.' });
        return false;
      }
      setRestoreInfo(null);
      return true;
    } catch {
      return false;
    }
  };
  useEffect(() => {
    if (!canUseFirestore || products.length > 0) {
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(async () => {
      if (cancelled || latestProductsRef.current.length > 0) return;
      if (replaceMenuPendingRef.current || Date.now() - lastReplaceAtRef.current < 90000) return;
      try {
        const slugKey = shop.storeSlug || shop.id;
        const r = await fetch(`/api/public-stores/${encodeURIComponent(slugKey)}`, { cache: 'no-store' });
        const d = (await r.json().catch(() => null)) as { found?: boolean; products?: Product[] } | null;
        const n = d?.found && Array.isArray(d.products) ? d.products.length : 0;
        if (n === 0 || cancelled) return;
        const key = `ghazalo-autorestore-${shop.id}`;
        if (sessionStorage.getItem(key)) {
          setRestoreInfo({ count: n, busy: false, err: '' });
          return;
        }
        sessionStorage.setItem(key, '1');
        setRestoreInfo({ count: n, busy: true, err: '' });
        const done = await restoreFromPublished();
        if (!done) setRestoreInfo({ count: n, busy: false, err: '' });
      } catch {
        // ignore
      }
    }, 3500);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canUseFirestore, products.length, shop.id]);

  const activeProductsCount = useMemo(
    () => products.filter((p) => p.available !== false).length,
    [products]
  );

  const todayOrdersCount = useMemo(
    () => orders.filter((ord) => ord.status !== 'cancelled').length,
    [orders]
  );

  const todaySales = useMemo(
    () => orders.reduce((sum, ord) => sum + (ord.status === 'awaiting_whatsapp' || ord.status === 'awaiting_payment' || ord.status === 'cancelled' ? 0 : Number(ord.total) || 0), 0),
    [orders]
  );

  const sortedProducts = useMemo(() => sortProductsCulinary(products), [products]);
  const offerProducts = useMemo(
    () => sortedProducts.filter((p) => Boolean(p.isOffer)),
    [sortedProducts]
  );

  const categoryBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of sortedProducts) {
      const cat = p.category || 'أصناف متنوعة';
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return Object.entries(counts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => getCategoryCulinaryRank(a.name) - getCategoryCulinaryRank(b.name));
  }, [sortedProducts]);

  const maxCatCount = useMemo(
    () => Math.max(1, ...categoryBreakdown.map((c) => c.count)),
    [categoryBreakdown]
  );

  const newOrders = useMemo(
    () => orders.filter((o) => o.status === 'new'),
    [orders]
  );

  const handleToggleOpen = async () => {
    const nextOpen = !shop.isOpen;
    persistShopLocal({ isOpen: nextOpen });
    if (canUseFirestore) {
      try {
        await updateShop(shop.id, { isOpen: nextOpen });
      } catch {
        // local state updated
      }
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodName.trim() || !prodCategory.trim()) return;
    setAddingProd(true);
    try {
      const variantsList = parseVariantsInput(prodVariants);
      const parsedOptions = getProductOptions({ price: Number(prodPrice) || 0, variants: variantsList });
      const explicitPrices = parsedOptions
        .filter((o) => o.hasExplicitPrice && o.price > 0)
        .map((o) => o.price);
      const basePrice =
        Number(prodPrice) > 0
          ? Number(prodPrice)
          : explicitPrices.length > 0
            ? Math.min(...explicitPrices)
            : 0;

      const payload = {
        name: prodName.trim(),
        category: prodCategory.trim(),
        price: basePrice,
        description: prodDesc.trim(),
        variants: variantsList,
        barcode: prodBarcode.trim(),
        imageUrl: resolveDishPhotoClient(prodName.trim(), ''),
      };
      const localItem: Product = {
        id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        shopId: shop.id,
        shopOwnerId: shop.ownerId,
        available: true,
        ...payload,
      };
      persistProductsLocal([localItem, ...products]);
      if (canUseFirestore) {
        try {
          await addProduct(shop.id, shop.ownerId, payload);
        } catch {
          // persisted locally
        }
      }
      setProdName('');
      setProdPrice('');
      setProdDesc('');
      setProdVariants('');
      setProdBarcode('');
    } finally {
      setAddingProd(false);
    }
  };

  const startEditProduct = (product: Product) => {
    if (editingProdId === product.id) {
      setEditingProdId(null);
      return;
    }
    setEditingProdId(product.id);
    setEditProdName(product.name);
    setEditProdPrice(String(product.price ?? 0));
    setEditProdDesc(product.description || '');
    setEditProdImage(product.imageUrl || '');
    setEditProdVariants((product.variants || []).join('، '));
  };

  const handleSaveProductEdit = async (productId: string) => {
    if (!editProdName.trim()) return;
    setSavingProdEdit(true);
    try {
      const variantsList = parseVariantsInput(editProdVariants);
      const parsedOptions = getProductOptions({
        price: Number(editProdPrice) || 0,
        variants: variantsList,
      });
      const explicitPrices = parsedOptions
        .filter((o) => o.hasExplicitPrice && o.price > 0)
        .map((o) => o.price);
      const resolvedPrice =
        Number(editProdPrice) > 0
          ? Number(editProdPrice)
          : explicitPrices.length > 0
            ? Math.min(...explicitPrices)
            : 0;

      const updates = {
        name: editProdName.trim(),
        price: resolvedPrice,
        description: editProdDesc.trim(),
        variants: variantsList,
        imageUrl: editProdImage.trim(),
      };
      persistProductsLocal(
        products.map((p) => (p.id === productId ? { ...p, ...updates } : p))
      );
      if (canUseFirestore) {
        try {
          await updateProduct(shop.id, productId, updates);
        } catch {
          // updated locally
        }
      }
      setEditingProdId(null);
    } finally {
      setSavingProdEdit(false);
    }
  };

  const handleAddOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerName.trim()) return;
    const sale = Math.max(0, Number(offerSalePrice) || 0);
    const orig = Math.max(sale, Number(offerOriginalPrice) || Math.round(sale * 1.25));
    setAddingOffer(true);
    try {
      const payload = {
        name: offerName.trim(),
        category: offerCategory.trim() || 'عروض خاصة',
        price: sale,
        originalPrice: orig,
        isOffer: true,
        offerLabel: offerLabel.trim() || 'عرض خاص',
        imageUrl: offerImage || resolveDishPhotoClient(offerName.trim(), ''),
      };
      const localOffer: Product = {
        id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        shopId: shop.id,
        shopOwnerId: shop.ownerId,
        available: true,
        ...payload,
      };
      persistProductsLocal([localOffer, ...products]);
      if (canUseFirestore) {
        try {
          await addProduct(shop.id, shop.ownerId, payload);
        } catch {
          // persisted locally
        }
      }
      setOfferName('');
      setOfferOriginalPrice('');
      setOfferSalePrice('');
      setOfferLabel('عرض خاص');
      setOfferImage('');
    } finally {
      setAddingOffer(false);
    }
  };

  // Upload or change a photo of an offer already in the offers list (same HQ path as dish photos).
  const handleSetOfferPhoto = async (p: Product, f: File) => {
    setOfferPhotoBusyId(p.id);
    try {
      let url = '';
      try {
        url = await uploadDishPhotoHQ(f);
      } catch {
        url = await compressProductPhotoFile(f);
      }
      persistProductsLocal(latestProductsRef.current.map((x) => (x.id === p.id ? { ...x, imageUrl: url } : x)));
      if (canUseFirestore) {
        try {
          await updateProduct(shop.id, p.id, { imageUrl: url });
        } catch {
          // saved locally and on the public menu
        }
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'تعذر معالجة الصورة');
    } finally {
      setOfferPhotoBusyId(null);
    }
  };

  // Bulk offer photos: pick several photos at once; they are assigned to the visible
  // offers in the same top-to-bottom order the owner sees in the list below.
  const handleBulkOfferPhotos = async (files: File[]) => {
    const targets = offerProducts;
    const n = Math.min(files.length, targets.length);
    if (n === 0) return;
    setOfferBulkBusy({ done: 0, total: n });
    try {
      for (let i = 0; i < n; i += 1) {
        const target = targets[i];
        let url = '';
        try {
          url = await uploadDishPhotoHQ(files[i]);
        } catch {
          try {
            url = await compressProductPhotoFile(files[i]);
          } catch {
            continue;
          }
        }
        const next = latestProductsRef.current.map((x) => (x.id === target.id ? { ...x, imageUrl: url } : x));
        persistProductsLocal(next);
        if (canUseFirestore) {
          try {
            await updateProduct(shop.id, target.id, { imageUrl: url });
          } catch {
            // saved locally and on the public menu
          }
        }
        setOfferBulkBusy({ done: i + 1, total: n });
      }
    } finally {
      setOfferBulkBusy(null);
    }
  };

  // Offer photos -> offers: each uploaded offer photo is read by the same free AI
  // extraction used for menu photos, then added as an offer with that photo attached.
  const handleOfferPhotoFiles = async (files: File[]) => {
    if (!files.length || offerAiBusy) return;
    setOfferAiNote('');
    setOfferAiBusy({ done: 0, total: files.length });
    let added = 0;
    let unread = 0;
    try {
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        try {
          const prepared = await prepareMenuFileForAi(f);
          let photoUrl = '';
          try {
            photoUrl = await uploadDishPhotoHQ(f);
          } catch {
            try {
              photoUrl = await compressProductPhotoFile(f);
            } catch {
              photoUrl = '';
            }
          }
          const ctrl = new AbortController();
          const timer = window.setTimeout(() => ctrl.abort(), 90000);
          let res: Response;
          try {
            res = await fetch('/api/ai/extract-menu', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                files: [prepared.payload],
                businessName: shop.nameAr || 'متجري',
                language: isEn ? 'en' : 'ar',
                withPhotos: false,
              }),
              signal: ctrl.signal,
            });
          } finally {
            window.clearTimeout(timer);
          }
          if (!res.ok) throw new Error(`extract ${res.status}`);
          const data = (await res.json()) as { items?: ExtractedMenuItem[] };
          const items = (data.items || []).filter((it) => it && String(it.name || '').trim());
          if (items.length === 0) {
            unread += 1;
          } else {
            await handleExtractedOffersChunk(
              items.map((it) => ({ ...it, imageUrl: String(it.imageUrl || '').startsWith('/api/media/') ? it.imageUrl : photoUrl || it.imageUrl }))
            );
            added += items.length;
          }
        } catch {
          unread += 1;
        }
        setOfferAiBusy({ done: i + 1, total: files.length });
      }
    } finally {
      setOfferAiBusy(null);
      setOfferAiNote(
        tx(
          isEn,
          added > 0
            ? `اتضاف ${added} عرض من ${files.length} صورة${unread ? ` — ${unread} صورة متقرتش كويس` : ''}`
            : 'مقدرتش أقرا عروض من الصور دي. جرب صورة أوضح أو الصق النص في الصندوق السحري تحت.',
          added > 0
            ? `${added} offers added from ${files.length} photo(s)${unread ? ` — ${unread} photo(s) unreadable` : ''}`
            : 'Could not read offers from these photos. Try a clearer photo or paste the text below.'
        )
      );
    }
  };

  // Realistic food photos for parsed offers: the AI hero shot built from the offer's
  // contents is the default card image. A photo the owner uploads by hand for an offer
  // is never touched (those handlers run after creation), and if photo generation is
  // unreachable the flyer/stock image stays as the fallback.
  const assignOfferFoodPhotos = async (items: ExtractedMenuItem[]): Promise<ExtractedMenuItem[]> => {
    try {
      const resp = await fetch('/api/offer-photo-urls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: items.map((it) => ({ name: it.name, description: it.description || '', category: it.category || 'عروض خاصة' })),
        }),
      });
      if (!resp.ok) return items;
      const data = (await resp.json()) as { urls?: string[] };
      const urls = Array.isArray(data.urls) ? data.urls : [];
      if (!urls.length) return items;
      const out = items.map((it, i) => (urls[i] && !String(it.imageUrl || '').startsWith('/api/media/') ? { ...it, imageUrl: urls[i] } : it));
      // Warm the server cache in the background so the first menu visit already has the photo.
      out.forEach((it) => {
        if (typeof it.imageUrl === 'string' && it.imageUrl.startsWith('/api/ai-photo')) {
          void fetch(it.imageUrl).catch(() => undefined);
        }
      });
      return out;
    } catch {
      return items;
    }
  };

  // Magic paste in the offers manager: everything pasted there becomes an offer.
  const handleExtractedOffersChunk = async (items: ExtractedMenuItem[]) => {
    const withPhotos = await assignOfferFoodPhotos(items);
    await handleExtractedProductsChunk(
      withPhotos.map((it) => ({
        ...it,
        isOffer: true,
        offerLabel: it.offerLabel || 'عرض خاص',
        category: it.category || 'عروض خاصة',
      }))
    );
  };

  const handleBackfillShopPhotos = async () => {
    if (aiBusy) return;
    setAiBusy(true);
    setAiMessage('');
    try {
      // Items with no photo, or only the generic stock picture, get a real AI photo of that exact dish.
      const isPlaceholder = (u?: string) => !u || !u.trim() || u.includes('/src/assets/images/');
      // Platters / trays / combos never get an auto photo: only the owner's own tray
      // picture is right for them (a single-dish photo there is a wrong photo).
      const isPlatterItem = (p: { name?: string; category?: string }) =>
        /صينية|صواني|بوكس|كومبو|باقة|وجبة مشتركة|تشكيلة|مشكل|platter|combo|box meal|family meal/i.test(
          `${p.name || ''} ${p.category || ''}`
        );
      const platterSkipped = products.filter((p) => isPlaceholder(p.imageUrl) && isPlatterItem(p)).length;
      const targets = products.filter((p) => isPlaceholder(p.imageUrl) && !isPlatterItem(p));
      const platterNote =
        platterSkipped > 0
          ? tx(
              isEn,
              ' الصواني والأطباق المشتركة ارفعلها صور من عندك.',
              ' Upload your own photos for the platters and shared trays.'
            )
          : '';
      if (targets.length === 0) {
        setAiMessage(
          platterSkipped > 0
            ? tx(
                isEn,
                'الصواني والأطباق المشتركة محتاجة صور من عندك — ارفع صورة الصينية نفسها.',
                'Platters and shared trays need your own photos - upload the real tray picture.'
              )
            : tx(isEn, 'كل أصنافك فيها صور بالفعل.', 'All your items already have photos.')
        );
        return;
      }
      setAiMessage(tx(isEn, `جاري تجهيز صور لـ ${targets.length} صنف... استنى شوية.`, `Preparing photos for ${targets.length} items... please wait.`));
      const resp = await fetch('/api/dish-photo-urls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: targets.map((p) => ({ name: p.name, category: p.category })) }),
      });
      const data = (await resp.json()) as { urls?: string[] };
      const urls = data.urls || [];
      const results: Record<string, string> = {};
      let done = 0;
      let idx = 0;
      const worker = async () => {
        while (idx < targets.length) {
          const i = idx++;
          try {
            const r = urls[i] ? await fetch(urls[i]) : null;
            const ct = r ? r.headers.get('content-type') || '' : '';
            if (r && r.ok && ct.startsWith('image/')) results[targets[i].id] = urls[i];
          } catch {
            // leave this item as it was
          }
          done += 1;
          setAiMessage(tx(isEn, `جاري تجهيز الصور: ${done} من ${targets.length}`, `Preparing photos: ${done} of ${targets.length}`));
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      const okIds = Object.keys(results);
      if (okIds.length > 0) {
        persistProductsLocal(
          latestProductsRef.current.map((p) => (results[p.id] ? { ...p, imageUrl: results[p.id] } : p))
        );
        if (canUseFirestore) {
          for (const id of okIds) {
            try {
              await updateProduct(shop.id, id, { imageUrl: results[id] });
            } catch {
              // saved locally and on the public menu
            }
          }
        }
      }
      const failed = targets.length - okIds.length;
      setAiMessage(
        okIds.length === 0
          ? tx(isEn, 'تعذر توليد الصور دلوقتي، جرب تاني بعد شوية.', 'Could not generate photos right now. Please try again shortly.')
          : tx(
              isEn,
              `تم ✅ اتضافت صور لـ ${okIds.length} صنف${failed > 0 ? `، و${failed} صنف مقدرناش نجهزله صورة دلوقتي (اضغط الزرار تاني)` : ''}.${platterNote}`,
              `Done ✅ Added photos to ${okIds.length} items${failed > 0 ? `; ${failed} could not be generated now (tap again)` : ''}.`
            )
      );
    } catch {
      setAiMessage(
        tx(isEn, 'تعذر تحديث الصور حالياً، يرجى المحاولة مرة أخرى.', 'Could not update photos right now. Please try again.')
      );
    } finally {
      setAiBusy(false);
    }
  };

  const shrinkPhotoToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 900;
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        const ctx = c.getContext('2d');
        if (!ctx) { URL.revokeObjectURL(url); reject(new Error('canvas')); return; }
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.8).split(',')[1] || '');
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
      img.src = url;
    });

  const handlePickDishPhotos = async (fileList: FileList | null) => {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/')).slice(0, 40);
    if (!files.length || matchBusy) return;
    if (products.length === 0) {
      setMatchMsg(tx(isEn, 'ضيف أصناف الأول وبعدين ارفع الصور.', 'Add menu items first, then upload photos.'));
      return;
    }
    setMatchBusy(true);
    setMatchRows([]);
    const itemsPayload = products.map((p) => ({ id: p.id, name: p.name, category: p.category }));
    const rows: PhotoMatchRow[] = [];
    let done = 0;
    let failed = 0;
    try {
      for (let i = 0; i < files.length; i += 4) {
        const chunk = files.slice(i, i + 4);
        setMatchMsg(tx(isEn, `جاري التعرف على الصور: ${done} من ${files.length}`, `Matching photos: ${done} of ${files.length}`));
        const imgs: Array<{ key: string; data: string }> = [];
        for (let j = 0; j < chunk.length; j++) {
          try { imgs.push({ key: `p${i + j}`, data: await shrinkPhotoToBase64(chunk[j]) }); } catch { failed += 1; }
        }
        if (imgs.length) {
          try {
            const r = await fetch('/api/match-dish-photos', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ images: imgs, items: itemsPayload }),
            });
            const d = (await r.json()) as { results?: Array<{ key: string; ok: boolean; url?: string; itemId?: string | null; confidence?: number; label?: string }> };
            for (const x of d.results || []) {
              if (x.ok && x.url) rows.push({ key: x.key, url: x.url, itemId: x.itemId || '', confidence: x.confidence || 0, label: x.label || '' });
              else failed += 1;
            }
          } catch { failed += imgs.length; }
        }
        done += chunk.length;
        setMatchRows([...rows]);
      }
      const matched = rows.filter((r) => r.itemId).length;
      setMatchMsg(
        rows.length === 0
          ? tx(isEn, 'ما قدرناش نقرأ الصور، جرب تاني.', 'Could not read the photos, try again.')
          : tx(
              isEn,
              `اتعرفنا على ${matched} من ${rows.length} صورة. راجع الربط وصحح أي صورة غلط من القائمة، وبعدين اضغط تطبيق.${failed ? ` (${failed} صورة فشلت)` : ''}`,
              `Matched ${matched} of ${rows.length} photos. Review, fix any wrong match, then tap Apply.${failed ? ` (${failed} failed)` : ''}`
            )
      );
    } finally {
      setMatchBusy(false);
      if (dishPhotosInputRef.current) dishPhotosInputRef.current.value = '';
    }
  };

  const handleApplyMatchedPhotos = async () => {
    const chosen: Record<string, string> = {};
    for (const r of matchRows) if (r.itemId) chosen[r.itemId] = r.url; // last photo wins if two point to one item
    const ids = Object.keys(chosen);
    if (!ids.length) {
      setMatchMsg(tx(isEn, 'اختار صنف لصورة واحدة على الأقل.', 'Pick an item for at least one photo.'));
      return;
    }
    setMatchBusy(true);
    try {
      persistProductsLocal(latestProductsRef.current.map((p) => (chosen[p.id] ? { ...p, imageUrl: chosen[p.id] } : p)));
      if (canUseFirestore) {
        for (const id of ids) {
          try { await updateProduct(shop.id, id, { imageUrl: chosen[id] }); } catch { /* saved locally and on the public menu */ }
        }
      }
      setMatchRows([]);
      setMatchMsg(tx(isEn, `تم ✅ اتحطت الصور على ${ids.length} صنف.`, `Done ✅ Photos applied to ${ids.length} items.`));
    } finally {
      setMatchBusy(false);
    }
  };

  const handleToggleProductOffer = async (product: Product) => {
    const enabling = !product.isOffer;
    const updates = {
      isOffer: enabling,
      originalPrice: enabling
        ? product.originalPrice && product.originalPrice > product.price
          ? product.originalPrice
          : Math.round((product.price || 100) * 1.2)
        : 0,
      offerLabel: enabling ? product.offerLabel || 'عرض خاص' : '',
    };
    persistProductsLocal(
      products.map((p) => (p.id === product.id ? { ...p, ...updates } : p))
    );
    if (canUseFirestore) {
      try {
        await updateProduct(shop.id, product.id, updates);
      } catch {
        // updated locally
      }
    }
  };

  const handleToggleAvailability = async (product: Product) => {
    const nextAvail = !product.available;
    persistProductsLocal(
      products.map((p) => (p.id === product.id ? { ...p, available: nextAvail } : p))
    );
    if (canUseFirestore) {
      try {
        await updateProduct(shop.id, product.id, { available: nextAvail });
      } catch {
        // updated locally
      }
    }
  };

  const handleDeleteProductItem = async (productId: string) => {
    persistProductsLocal(products.filter((p) => p.id !== productId));
    if (canUseFirestore) {
      try {
        await deleteProduct(shop.id, productId);
      } catch {
        // deleted locally
      }
    }
  };

  const handleRenameCategory = async (oldCat: string, nextCatRaw: string) => {
    const nextCat = nextCatRaw.trim();
    if (!nextCat || nextCat === oldCat) {
      setEditingCatTarget(null);
      return;
    }
    setCatBusy(true);
    try {
      persistProductsLocal(
        products.map((p) => ((p.category || 'أصناف متنوعة') === oldCat ? { ...p, category: nextCat } : p))
      );
      if (canUseFirestore) {
        try {
          await renameShopCategory(shop.id, oldCat, nextCat);
        } catch {
          // updated locally
        }
      }
      setEditingCatTarget(null);
    } finally {
      setCatBusy(false);
    }
  };

  const handleDeleteCategory = async (catName: string, mode: 'move' | 'remove') => {
    setCatBusy(true);
    try {
      const targetFallbackCat = tx(isEn, 'أصناف متنوعة', 'General');
      if (mode === 'move') {
        persistProductsLocal(
          products.map((p) =>
            (p.category || 'أصناف متنوعة') === catName ? { ...p, category: targetFallbackCat } : p
          )
        );
        if (canUseFirestore) {
          try {
            await renameShopCategory(shop.id, catName, targetFallbackCat);
          } catch {
            // updated locally
          }
        }
      } else {
        const idsToRemove = products
          .filter((p) => (p.category || 'أصناف متنوعة') === catName)
          .map((p) => p.id);
        persistProductsLocal(
          products.filter((p) => (p.category || 'أصناف متنوعة') !== catName)
        );
        if (canUseFirestore) {
          await Promise.allSettled(idsToRemove.map((id) => deleteProduct(shop.id, id)));
        }
      }
      setConfirmDeleteCat(null);
    } finally {
      setCatBusy(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoError('');
    try {
      const compressed = await compressLogoFile(file);
      setEditLogoUrl(compressed);
      setEditShowLogoOnItems(true);
    } catch (err: unknown) {
      setLogoError(
        err instanceof Error ? err.message : tx(isEn, 'تعذر رفع اللوجو', 'Failed to upload logo')
      );
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCoverError('');
    try {
      const compressed = await compressCoverFile(file);
      setEditCoverImage(compressed);
    } catch (err: unknown) {
      setCoverError(
        err instanceof Error
          ? err.message
          : tx(isEn, 'تعذر رفع صورة الخلفية', 'Failed to upload cover photo')
      );
    }
  };

  const handleExtractedProductsChunk = async (items: ExtractedMenuItem[]) => {
    if (!items || items.length === 0) return;
    if (replaceMenuPendingRef.current) {
      // Full replace: runs once, on the first extracted chunk after the owner confirmed.
      replaceMenuPendingRef.current = false;
      lastReplaceAtRef.current = Date.now();
      setReplaceMenuArmed(false);
      const old = latestProductsRef.current;
      const nk = (n: string) =>
        (n || '').replace(/[\sـ]+/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
      const ownerPhotoByName = new Map<string, string>();
      for (const op of old) {
        if (op.imageUrl && (op.imageUrl.startsWith('/api/media/') || op.imageUrl.startsWith('data:'))) {
          ownerPhotoByName.set(nk(op.name), op.imageUrl);
        }
      }
      try {
        localStorage.setItem(`ghazalo-menu-backup-${shop.id}`, JSON.stringify({ at: Date.now(), products: old }));
      } catch {
        // backup file was already downloaded
      }
      items = items.map((it) => {
        const keep = ownerPhotoByName.get(nk(it.name));
        return keep ? { ...it, imageUrl: keep } : it;
      });
      persistProductsLocal([]);
      latestProductsRef.current = [];
      if (canUseFirestore) {
        void Promise.allSettled(old.map((p) => deleteProduct(shop.id, p.id)));
      }
    }
    // Re-uploading a menu photo UPDATES items that already exist (same name + section):
    // new prices, tiers and description replace the old extraction, owner-uploaded photos
    // are kept, old AI/stock photos are replaced. Only truly new items are added.
    const normKey = (n: string, c: string) =>
      `${(n || '').replace(/[\sـ]+/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')}|${(c || '')
        .replace(/[\sـ]+/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')}`;
    const isOwnerPhoto = (u?: string) => !!u && (u.startsWith('/api/media/') || u.startsWith('data:'));
    const existingByKey = new Map<string, Product>();
    for (const ep of latestProductsRef.current) existingByKey.set(normKey(ep.name, ep.category), ep);
    const updates = new Map<string, Partial<Product>>();
    const freshItems: ExtractedMenuItem[] = [];
    for (const it of items) {
      const ex = existingByKey.get(normKey(it.name, it.category || 'أصناف متنوعة'));
      if (ex && !updates.has(ex.id)) {
        updates.set(ex.id, {
          price: Number(it.price) || 0,
          description: it.description || ex.description || '',
          variants: it.variants || [],
          imageUrl: isOwnerPhoto(ex.imageUrl) ? ex.imageUrl : String(it.imageUrl || ''),
        });
      } else if (!ex) {
        freshItems.push(it);
      }
    }
    if (updates.size > 0) {
      persistProductsLocal(
        latestProductsRef.current.map((p) => (updates.has(p.id) ? { ...p, ...updates.get(p.id)! } : p))
      );
      if (canUseFirestore) {
        for (const [pid, patch] of updates) {
          try {
            await updateProduct(shop.id, pid, patch);
          } catch {
            // saved locally and on the public menu
          }
        }
      }
    }
    items = freshItems;
    if (items.length === 0) return;
    const addedLocal: Product[] = items.map((item, idx) => ({
      id: `prod-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      shopId: shop.id,
      shopOwnerId: shop.ownerId,
      name: item.name,
      category: item.category || 'أصناف متنوعة',
      price: Number(item.price) || 0,
      description: item.description || '',
      variants: item.variants || [],
      imageUrl: item.imageUrl || '',
      available: true,
      sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : idx,
      isOffer: Boolean(item.isOffer),
      originalPrice: item.originalPrice,
      offerLabel: item.offerLabel,
    }));
    const merged = [...addedLocal, ...latestProductsRef.current];
    persistProductsLocal(merged);
    if (canUseFirestore) {
      try {
        let res: { ok: number; failed: number };
        try {
          res = await addProductsBatch(shop.id, shop.ownerId, items);
        } catch (firstErr) {
          // Most likely the shop has no Firestore document yet (local-only signup): create it, retry once.
          if (!(await ensureFirestoreShop(shop))) throw firstErr;
          res = await addProductsBatch(shop.id, shop.ownerId, items);
        }
        if (res && res.failed > 0) {
          setImportWarn(`اتحفظ ${res.ok} صنف وتعذر حفظ ${res.failed}. ارفع الصورة تاني أو ضيفهم يدوي.`);
        }
      } catch {
        setImportWarn('تعذر حفظ الأصناف المستخرجة على حسابك. اتأكد إن إيميلك مفعّل وجرّب تاني، ولو استمرت كلمنا على واتساب.');
      }
    }
  };

  // Branch address(es) printed on an uploaded menu photo become branches automatically.
  // A phone printed there is only stored on that branch; the ordering WhatsApp is never changed.
  // Older auto-created branches carried the printed name and phones: clean them once for the owner.
  useEffect(() => {
    const cleaned = cleanAutoBranches(shop.branches);
    if (!cleaned || cleaned === shop.branches) return;
    const updatedShop = persistShopLocal({ branches: cleaned });
    snapExtraRef.current = { ...snapExtraRef.current, ...updatedShop };
    void (async () => {
      if (canUseFirestore) {
        try {
          await updateShop(shop.id, { branches: cleaned });
        } catch {
          // kept locally and on the public snapshot
        }
      }
      try {
        await syncPublicStoreSnapshot(updatedShop, latestProductsRef.current);
      } catch {
        // ignore
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shop.id]);

  const branchChainRef = useRef<Promise<number>>(Promise.resolve(0));
  const handleDetectedBranches = (found: DetectedBranch[]): Promise<number> => {
    // Pages are read in parallel; apply their branches one after another so none is lost.
    const next = branchChainRef.current.catch(() => 0).then(() => applyDetectedBranches(found));
    branchChainRef.current = next;
    return next;
  };
  const applyDetectedBranches = async (found: DetectedBranch[]): Promise<number> => {
    const current: Shop = { ...shop, ...snapExtraRef.current };
    const existing = (current.branches || []).length
      ? current.branches!
      : current.address
        ? [{ name: 'الفرع الرئيسي', city: current.city || '', address: current.address }]
        : [];
    const fresh = newBranchesOnly(existing, found);
    if (fresh.length === 0) return 0;
    // address only: neutral branch names, never the printed restaurant name or phones
    const added = fresh.map((b, i) => ({
      name: existing.length + i === 0 ? 'الفرع الرئيسي' : `الفرع ${existing.length + i + 1}`,
      city: '',
      address: b.address,
    }));
    let updates: Partial<Shop>;
    if (existing.length === 0 && added.length === 1) {
      updates = { address: added[0].address };
    } else {
      const merged = [...(current.branches || []).length ? current.branches! : existing, ...added].slice(0, 12);
      updates = { branches: merged };
    }
    const updatedShop = persistShopLocal(updates);
    if (updates.branches) setEditBranches(updates.branches);
    if (updates.address !== undefined) {
      setEditAddress(updates.address || '');
    }
    if (canUseFirestore) {
      try {
        await updateShop(shop.id, updates);
      } catch {
        // kept locally and on the public snapshot
      }
    }
    snapExtraRef.current = { ...snapExtraRef.current, ...updatedShop };
    try {
      await syncPublicStoreSnapshot(updatedShop, latestProductsRef.current);
    } catch {
      // ignore
    }
    return added.length;
  };

  const buildSettingsUpdates = (): Partial<Shop> => {
    const parsedDeliveryFee = editFreeDelivery
      ? 0
      : Math.max(0, Number(editDeliveryFee) || 0);
    return {
      nameAr: editNameAr.trim() || shop.nameAr,
      whatsapp: editWhatsapp.trim(),
      city: editCity.trim(),
      address: editAddress.trim(),
      branches: editBranches
        .map((b) => ({ ...b, name: (b.name || '').trim(), city: (b.city || '').trim(), address: (b.address || '').trim() }))
        .filter((b) => b.name || b.address)
        .slice(0, 12),
      menuTemplate: editTemplate,
      themeColor: editThemeColor,
      themeMode: editThemeMode,
      logoUrl: editLogoUrl,
      showLogoOnItems: Boolean(editLogoUrl && editShowLogoOnItems),
      coverImage: editCoverImage,
      deliveryFee: parsedDeliveryFee,
      freeDelivery: Boolean(editFreeDelivery),
      deliveryByArea: Boolean(editDeliveryByArea),
      freeDeliveryMinOrder: Math.max(0, Number(editFreeDeliveryMinOrder) || 0),
      deliveryTime: editDeliveryTime.trim(),
      deliveryGovernorate: editGovernorate,
      deliveryAreas: editAreas
        .map((a) => ({ name: a.name.trim(), fee: Math.max(0, Number(a.fee) || 0) }))
        .filter((a) => a.name),
      requireWhatsappConfirm: editRequireWa,
      waConfirmOptOut: !editRequireWa,
      vodafoneCashNumber: editVfc.replace(/[^0-9+]/g, '').slice(0, 20),
      enableServiceFee: Boolean(editEnableServiceFee),
      serviceFeePct: editEnableServiceFee
        ? Math.max(0, Math.min(100, Number(editServiceFeePct) || 0))
        : 0,
      enableVat: Boolean(editEnableVat),
      vatPct: editEnableVat ? Math.max(0, Math.min(100, Number(editVatPct) || 0)) : 0,
      enablePackagingFee: Boolean(editEnablePackagingFee),
      packagingFee: editEnablePackagingFee ? Math.max(0, Number(editPackagingFee) || 0) : 0,
      facebookUrl: normalizeSocialUrl(editFacebookUrl, 'facebook'),
      instagramUrl: normalizeSocialUrl(editInstagramUrl, 'instagram'),
      tiktokUrl: normalizeSocialUrl(editTiktokUrl, 'tiktok'),
      googleMapsUrl: sanitizeExternalUrl(editGoogleMapsUrl),
      ...(typeof editLatitude === 'number' &&
      typeof editLongitude === 'number' &&
      Number.isFinite(editLatitude) &&
      Number.isFinite(editLongitude)
        ? { latitude: Number(editLatitude.toFixed(6)), longitude: Number(editLongitude.toFixed(6)) }
        : {}),
      googleAdsId: editGoogleAdsId.trim(),
      googleAdsConversionLabel: editGoogleAdsConversionLabel.trim(),
    };
  };

  const activateTemplate = async (
    templateId: MenuTemplateId,
    themeOptions?: { themeColor?: string; themeMode?: 'light' | 'dark' }
  ) => {
    const normalized = normalizeMenuTemplateId(templateId);
    setActivatingTemplateId(normalized);
    setActivatingRoyal(normalized === 'royal');
    setSavingSettings(true);
    setDesignSavedToast('');
    setRoyalActivatedToast('');
    setTemplateCardToast('');
    try {
      const updates: Partial<Shop> = {
        menuTemplate: normalized,
        ...(themeOptions?.themeColor ? { themeColor: themeOptions.themeColor } : {}),
        ...(themeOptions?.themeMode ? { themeMode: themeOptions.themeMode } : {}),
      };
      setEditTemplate(normalized);
      setQuickSelectedTemplate(normalized);
      if (themeOptions?.themeColor) setEditThemeColor(themeOptions.themeColor);
      if (themeOptions?.themeMode) setEditThemeMode(themeOptions.themeMode);

      const updatedShop = persistShopLocal(updates);
      if (canUseFirestore) {
        try {
          await updateShop(shop.id, updates);
        } catch {
          // local Shop state + public snapshot already synced
        }
      }
      const synced = await syncPublicStoreSnapshot(updatedShop, latestProductsRef.current);
      if (!synced) {
        setDesignSavedToast(
          tx(
            isEn,
            'القالب اتغير لكن المنيو العام متحدثش - سجّل خروج وادخل تاني عشان يتحدث فوراً',
            'Template changed but the public menu did not update - please log out and back in'
          )
        );
      }

      const tplName = translateTemplateMeta(
        normalized,
        getMenuTemplateConfig(normalized).name,
        '',
        isEn
      ).name;
      const doneMsg = tx(
        isEn,
        `تم تفعيل "${tplName}" وتحديث منيو متجرك فوراً ✅`,
        `"${tplName}" template activated immediately ✅`
      );
      setDesignSavedToast(doneMsg);
      setTemplateCardToast(doneMsg);
      window.setTimeout(() => setTemplateCardToast(''), 4000);
      if (normalized === 'royal') {
        setRoyalActivatedToast(
          tx(
            isEn,
            'تم تفعيل القالب الملكي وشيف الذكاء الاصطناعي على منيوك الآن ✅',
            'Royal Template & AI Chef activated on your menu ✅'
          )
        );
        window.setTimeout(() => setRoyalActivatedToast(''), 4000);
      }
    } finally {
      setActivatingTemplateId(null);
      setActivatingRoyal(false);
      setSavingSettings(false);
    }
  };

  const handleSaveDesignOnly = async () => {
    await activateTemplate(editTemplate, {
      themeColor: editThemeColor,
      themeMode: editThemeMode,
    });
  };

  const handleQuickActivateRoyal = async () => {
    await activateTemplate('royal');
  };

  const handleOpenTemplateStudioFor = (templateId?: MenuTemplateId) => {
    if (templateId) {
      presetTemplateOnOpenRef.current = templateId;
      setEditTemplate(templateId);
    }
    setDesignModalOpen(true);
  };

  const openTemplatePreview = (
    templateId: MenuTemplateId,
    themeColor = editThemeColor || shop.themeColor || 'أخضر',
    themeMode: 'light' | 'dark' = shop.themeMode === 'dark' ? 'dark' : 'light'
  ) => {
    setTemplatePreviewConfig({
      templateId: normalizeMenuTemplateId(templateId),
      themeColor,
      themeMode,
    });
  };

  const handleLaunchDemoWithStyle = (
    templateId: MenuTemplateId,
    themeColor = editThemeColor || shop.themeColor || 'أخضر',
    themeMode: 'light' | 'dark' = editThemeMode
  ) => {
    setDesignModalOpen(false);
    setSettingsModalOpen(false);
    onTryDemoWithStyle?.({
      templateId,
      themeColor,
      themeMode,
    });
  };

  const handleSaveDeliveryOnly = async () => {
    setSavingSettings(true);
    try {
      const updates = buildSettingsUpdates();
      const updatedShop = persistShopLocal(updates);
      setWaKnown((updates.whatsapp || '').trim());
      snapExtraRef.current = { ...snapExtraRef.current, ...updatedShop };
      let cloudFailed = false;
      let cloudReason = '';
      if (canUseFirestore) {
        // Send only the delivery fields so an unrelated legacy field can't block this save.
        const deliveryPatch: Partial<Shop> = {
          deliveryFee: updates.deliveryFee,
          freeDelivery: updates.freeDelivery,
          freeDeliveryMinOrder: updates.freeDeliveryMinOrder,
          deliveryTime: updates.deliveryTime,
        };
        try {
          await updateShop(shop.id, {
            deliveryGovernorate: updates.deliveryGovernorate,
            deliveryAreas: updates.deliveryAreas,
            requireWhatsappConfirm: updates.requireWhatsappConfirm,
            vodafoneCashNumber: updates.vodafoneCashNumber,
          });
        } catch (err) {
          console.error('delivery areas cloud save failed (kept locally and on the public menu)', err);
        }
        try {
          await updateShop(shop.id, deliveryPatch);
          if (updates.whatsapp) await updateShop(shop.id, { whatsapp: updates.whatsapp }).catch(() => {});
        } catch (err) {
          cloudFailed = true;
          const raw = err instanceof Error ? err.message : String(err);
          cloudReason = /permission|insufficient/i.test(raw) ? 'permission-denied' : raw.slice(0, 60);
          console.error('delivery settings cloud save failed', err);
        }
      }
      try {
        await syncPublicStoreSnapshot(updatedShop, latestProductsRef.current);
      } catch {
        // public snapshot sync is best effort
      }
      setDeliverySavedToast(
        cloudFailed
          ? tx(
              isEn,
              `اتحفظ على الجهاز بس، فشل الحفظ على السيرفر (${cloudReason}). جرب تاني`,
              `Saved on this device only, cloud save failed (${cloudReason}). Try again`
            )
          : tx(isEn, 'تم حفظ اعدادات التوصيل بنجاح', 'Delivery settings saved successfully')
      );
      setTimeout(() => setDeliverySavedToast(''), 3000);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const socialChecks: { raw: string; platform: 'facebook' | 'instagram' | 'tiktok'; label: string }[] = [
      { raw: editFacebookUrl, platform: 'facebook', label: 'فيسبوك' },
      { raw: editInstagramUrl, platform: 'instagram', label: 'إنستجرام' },
      { raw: editTiktokUrl, platform: 'tiktok', label: 'تيك توك' },
    ];
    const badSocial = socialChecks.find((c) => c.raw.trim() && !normalizeSocialUrl(c.raw, c.platform));
    if (badSocial) {
      window.alert(
        tx(
          isEn,
          `رابط ${badSocial.label} مش مفهوم. اكتبه كامل زي https://www.tiktok.com/@اسمك أو @اسم الحساب بس.`,
          `The ${badSocial.label} link is not understood. Use a full https:// link or @handle.`
        )
      );
      return;
    }
    setSavingSettings(true);
    try {
      const updates = buildSettingsUpdates();
      const updatedShop = persistShopLocal(updates);
      setWaKnown((updates.whatsapp || '').trim());
      if (canUseFirestore) {
        try {
          const {
            deliveryGovernorate: _g, deliveryAreas: _a, requireWhatsappConfirm: _r, waConfirmOptOut: _o, vodafoneCashNumber: _v, deliveryByArea: _b, branches: _br,
            ...rulesSafe
          } = updates;
          await updateShop(shop.id, rulesSafe);
        } catch {
          // saved locally
        }
        try {
          await updateShop(shop.id, {
            deliveryGovernorate: updates.deliveryGovernorate,
            deliveryAreas: updates.deliveryAreas,
            requireWhatsappConfirm: updates.requireWhatsappConfirm,
            vodafoneCashNumber: updates.vodafoneCashNumber,
          });
        } catch { /* kept on the public snapshot */ }
      }
      snapExtraRef.current = { ...snapExtraRef.current, ...updatedShop };
      await syncPublicStoreSnapshot(updatedShop, latestProductsRef.current);
      setSettingsModalOpen(false);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveQuickRename = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanAr = renameArInput.trim();
    const cleanEn = renameEnInput.trim();
    if (!cleanAr) return;
    setSavingRename(true);
    setRenameSavedToast('');
    try {
      const updates: Partial<Shop> = {
        nameAr: cleanAr,
        nameEn: cleanEn,
      };
      setEditNameAr(cleanAr);
      const updatedShop = persistShopLocal(updates);
      if (canUseFirestore) {
        try {
          await updateShop(shop.id, updates);
        } catch {
          // saved locally
        }
      }
      await syncPublicStoreSnapshot(updatedShop, latestProductsRef.current);
      setRenameSavedToast(
        tx(isEn, 'تم تغيير اسم المطعم بنجاح ✅', 'Restaurant name updated ✅')
      );
      window.setTimeout(() => {
        setRenameModalOpen(false);
        setRenameSavedToast('');
      }, 850);
    } finally {
      setSavingRename(false);
    }
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLocation(true);
    setLocationSavedToast('');
    try {
      const hasCoords =
        typeof editLatitude === 'number' &&
        typeof editLongitude === 'number' &&
        Number.isFinite(editLatitude) &&
        Number.isFinite(editLongitude);
      const updates: Partial<Shop> = {
        city: editCity.trim(),
        address: editAddress.trim(),
        googleMapsUrl: sanitizeExternalUrl(editGoogleMapsUrl),
        ...(hasCoords
          ? {
              latitude: Number((editLatitude as number).toFixed(6)),
              longitude: Number((editLongitude as number).toFixed(6)),
            }
          : {}),
      };
      const updatedShop = persistShopLocal(updates);
      if (canUseFirestore) {
        try {
          await updateShop(shop.id, updates);
        } catch {
          // saved locally
        }
      }
      await syncPublicStoreSnapshot(updatedShop, latestProductsRef.current);
      setLocationSavedToast(
        tx(isEn, 'تم حفظ موقع المطعم على الخريطة ✅', 'Restaurant map location saved ✅')
      );
      window.setTimeout(() => {
        setLocationModalOpen(false);
        setLocationSavedToast('');
      }, 900);
    } finally {
      setSavingLocation(false);
    }
  };

  const displayShopName = getShopDisplayName(shop, isEn);

  if (templatePreviewConfig) {
    const previewShop: Shop = {
      ...shop,
      menuTemplate: templatePreviewConfig.templateId,
      themeColor: templatePreviewConfig.themeColor,
      themeMode: templatePreviewConfig.themeMode,
    };
    const previewTplMeta = translateTemplateMeta(
      templatePreviewConfig.templateId,
      getMenuTemplateConfig(templatePreviewConfig.templateId).name,
      '',
      isEn
    );
    const isAlreadyActive =
      normalizeMenuTemplateId(shop.menuTemplate) === templatePreviewConfig.templateId &&
      (shop.themeColor || 'أخضر') === templatePreviewConfig.themeColor &&
      (shop.themeMode === 'dark' ? 'dark' : 'light') === templatePreviewConfig.themeMode;

    return (
      <div dir={isEn ? 'ltr' : 'rtl'} className="min-h-screen">
        {/* Live Merchant Store Template Preview Bar */}
        <div className="bg-[#0E1526] text-[#F5F1E8] border-b border-[#C9A35B]/45 px-4 py-3">
          <div className="max-w-[960px] mx-auto space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Eye className="w-4 h-4 text-[#C9A35B] shrink-0" />
                <span className="text-xs sm:text-sm font-black truncate">
                  {tx(
                    isEn,
                    `معاينة القالب على منيو "${displayShopName}" — ${previewTplMeta.name}`,
                    `Template Preview on "${displayShopName}" — ${previewTplMeta.name}`
                  )}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={Boolean(activatingTemplateId) || isAlreadyActive}
                  onClick={async () => {
                    await activateTemplate(templatePreviewConfig.templateId, {
                      themeColor: templatePreviewConfig.themeColor,
                      themeMode: templatePreviewConfig.themeMode,
                    });
                    setTemplatePreviewConfig(null);
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-[#C9A35B] hover:opacity-95 disabled:opacity-60 text-[#0E1526] text-xs font-black inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-opacity"
                >
                  {activatingTemplateId === templatePreviewConfig.templateId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  {isAlreadyActive
                    ? tx(isEn, 'مفعّل على متجرك', 'Already Active')
                    : tx(isEn, 'تأكيد وتفعيل القالب', 'Confirm & Activate')}
                </button>
                <button
                  type="button"
                  onClick={() => setTemplatePreviewConfig(null)}
                  className="px-3 py-1.5 rounded-xl bg-[#1B2540] hover:bg-[#233052] text-[#F5F1E8] border border-[#2A3550] text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  {tx(isEn, 'إغلاق المعاينة', 'Close Preview')}
                </button>
              </div>
            </div>

            {/* Switch live between all templates on the owner's actual menu */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {MENU_TEMPLATES.map((tpl) => {
                const selected = templatePreviewConfig.templateId === tpl.id;
                const meta = translateTemplateMeta(tpl.id, tpl.name, '', isEn);
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() =>
                      setTemplatePreviewConfig((prev) =>
                        prev ? { ...prev, templateId: tpl.id } : null
                      )
                    }
                    className={`px-3 py-1 rounded-full text-[11px] font-extrabold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#C9A35B] border-[#C9A35B] text-[#0E1526]'
                        : 'bg-[#1B2540] border-[#2A3550] text-[#F5F1E8]/85 hover:border-[#C9A35B]/60'
                    }`}
                  >
                    {meta.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <StorefrontPage
          key={`preview-${previewShop.id}-${previewShop.menuTemplate}-${previewShop.themeColor}-${previewShop.themeMode}`}
          shop={previewShop}
          products={products}
          isDemo
          hideDemoBanner
          forceZeroFeesGlobally={forceZeroFeesGlobally}
          darkMode={templatePreviewConfig.themeMode === 'dark'}
          onToggleDarkMode={() =>
            setTemplatePreviewConfig((prev) =>
              prev ? { ...prev, themeMode: prev.themeMode === 'dark' ? 'light' : 'dark' } : null
            )
          }
          onBack={() => setTemplatePreviewConfig(null)}
          backLabel={tx(isEn, 'العودة للوحة التحكم', 'Back to Dashboard')}
        />
      </div>
    );
  }

  return (
    <div dir={isEn ? 'ltr' : 'rtl'} className="min-h-screen bg-[#F6FBF7] dark:bg-[#0F1712] pb-24">
      <div className="no-print">
      {/* Top Sofrtek Trial / Paid Subscription Yellow Banner (#FEF9C3 matching HTML prototype).
          Hidden for demo shops: they have no trial to count down. */}
      {!shopAccess.isDemo && (
      <div className="bg-[#FEF9C3] border-b border-[#FACC15]/50 text-[#14201A] px-4 py-2.5">
        <div className="max-w-[560px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold">
          <div className="flex items-center gap-1.5 tabular-nums">
            <Sparkles className="w-4 h-4 text-[#15803D] shrink-0" />
            {isPaidSubscription ? (
              <span>
                {tx(
                  isEn,
                  `مفعل حتى تاريخ ${shopAccess.expirationDateFormatted} (متبقي ${daysRemaining} يوم)`,
                  `Active until ${shopAccess.expirationDateFormatted} (${daysRemaining} days left)`
                )}
              </span>
            ) : (
              <span>
                {tx(
                  isEn,
                  hoursRemaining > 48
                    ? `تجربة مجانية - باقي ${daysRemaining} أيام`
                    : `تجربة مجانية - باقي ${hoursRemaining} ساعة`,
                  hoursRemaining > 48
                    ? `Free trial - ${daysRemaining} days left`
                    : `Free trial - ${hoursRemaining} hours left`
                )}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectedSubscriptionPlan('monthly');
                setSubscriptionModalOpen(true);
              }}
              className="px-3 py-1 rounded-full bg-[#15803D] text-white text-[11px] font-extrabold"
            >
              {tx(isEn, `شهري ${SUBSCRIPTION_PRICING.MONTHLY_EGP}ج`, `Monthly ${SUBSCRIPTION_PRICING.MONTHLY_EGP}`)}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedSubscriptionPlan('yearly');
                setSubscriptionModalOpen(true);
              }}
              className="px-3 py-1 rounded-full bg-[#14201A] text-white text-[11px] font-extrabold"
            >
              {tx(isEn, `سنوي ${SUBSCRIPTION_PRICING.YEARLY_EGP}ج`, `Yearly ${SUBSCRIPTION_PRICING.YEARLY_EGP}`)}
            </button>
            <a
              href={`https://wa.me/${SUPPORT_CONTACT.WHATSAPP_NUMBER}?text=${encodeURIComponent(
                `مرحباً Ghazalo، أرغب في تفعيل اشتراك مطعم ${shop.nameAr} (${storeSlug})`
              )}`}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#CFE3D5] text-[#14532D] text-[11px] font-extrabold inline-flex items-center gap-1"
            >
              <MessageCircle className="w-3 h-3" />
              {tx(isEn, 'واتساب', 'WhatsApp')}
            </a>
          </div>
        </div>
      </div>
      )}

      {/* 1-Day Expiration Urgent Alert */}
      {shopAccess.isExpiringSoon && (
        <div className="bg-[#FEF9C3] border-b border-[#FACC15] text-[#14201A] px-4 py-2 text-center text-xs font-extrabold flex flex-wrap items-center justify-center gap-2">
          <span>
            {tx(
              isEn,
              'باقي أقل من ٢٤ ساعة، فعّل دلوقتي عشان المنيو ميوقفش',
              'Less than 24 hours left! Activate now so your menu stays live'
            )}
          </span>
          <button
            type="button"
            onClick={() => setSubscriptionModalOpen(true)}
            className="px-3 py-1 rounded-full bg-[#15803D] text-white text-xs font-extrabold"
          >
            {tx(isEn, 'فعل الاشتراك الآن', 'Activate Now')}
          </button>
        </div>
      )}

      {/* Sticky Header — Centered 560px Sofrtek rhythm */}
      <header className="sticky top-0 z-30 bg-[#FFFFFF] dark:bg-[#18231C] border-b border-[#CFE3D5] dark:border-[#2C3D32]">
        <div className="max-w-[560px] mx-auto px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="sf-btn sf-icon-btn-lg"
              aria-label={tx(isEn, 'القائمة', 'Menu')}
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => void handleToggleOpen()}
              className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold border-[1.5px] transition-colors ${
                shop.isOpen
                  ? 'bg-[#DCFCE7] dark:bg-[#173323] text-[#14532D] dark:text-[#BBF7D0] border-[#86EFAC] dark:border-[#15803D]'
                  : 'bg-[#FFFFFF] dark:bg-[#18231C] border-[#CFE3D5] text-[#4B5B52]'
              }`}
            >
              {tx(isEn, 'لوحة التحكم · ', 'Dashboard · ')}
              {shop.isOpen ? tx(isEn, 'مفتوح', 'Open') : tx(isEn, 'مغلق', 'Closed')}
            </button>
          </div>

          <div className="flex items-center gap-1.5 relative">
            <button
              type="button"
              onClick={() => setLang(isEn ? 'ar' : 'en')}
              className="sf-btn min-h-[40px] px-2.5 text-xs"
              title={tx(isEn, 'تغيير اللغة إلى الإنجليزية', 'Switch to Arabic')}
            >
              <Globe className="w-3.5 h-3.5 text-[#15803D]" />
              <span>{isEn ? 'عربي' : 'EN'}</span>
            </button>

            <PWAInstallButton
              variant="compact"
              label={tx(isEn, 'التطبيق', 'App')}
            />

            <button
              type="button"
              onClick={() => setBellOpen((prev) => !prev)}
              className="sf-btn sf-icon-btn-lg relative"
              aria-label={tx(isEn, 'الإشعارات', 'Notifications')}
            >
              <Bell className="w-5 h-5" />
              <span
                className={`absolute -top-1 ${
                  isEn ? '-right-1' : '-left-1'
                } w-5 h-5 rounded-full bg-[#15803D] text-white text-[11px] font-extrabold flex items-center justify-center tabular-nums`}
              >
                {Math.max(1, newOrders.length)}
              </span>
            </button>

            {bellOpen && (
              <div
                className={`absolute ${
                  isEn ? 'right-0' : 'left-0'
                } top-12 w-72 sf-card shadow-xl z-40 space-y-2`}
              >
                <div className="flex items-center justify-between font-extrabold text-sm">
                  <span>{tx(isEn, 'الإشعارات', 'Notifications')}</span>
                  <button type="button" onClick={() => setBellOpen(false)}>
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="rounded-2xl bg-[#DCFCE7] dark:bg-[#173323] p-3 text-xs font-bold text-[#14532D] dark:text-[#BBF7D0]">
                  {tx(
                    isEn,
                    'مرحباً بك! متجرك جاهز لاستقبال الطلبات بدون أي عمولة.',
                    'Welcome! Your store is ready to receive commission-free orders.'
                  )}
                </div>
                {newOrders.slice(0, 3).map((ord) => (
                  <div
                    key={ord.id}
                    onClick={() => {
                      setBellOpen(false);
                      onOpenOrders();
                    }}
                    className="cursor-pointer rounded-2xl bg-[#FEF9C3] p-3 text-xs font-bold text-[#14201A]"
                  >
                    {tx(isEn, 'طلب جديد', 'New Order')} #{ord.orderNumber} -{' '}
                    {formatMoney(ord.total, shop.country)}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Centered 560px Sofrtek Stack */}
      <main className="max-w-[560px] mx-auto px-4 pt-3.5 space-y-3.5">
        {/* Welcome Heading */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[26px] sm:text-[30px] font-extrabold text-[#14201A] dark:text-[#E8F2EB] leading-snug">
              {tx(isEn, `أهلاً بيك في ${displayShopName}`, `Welcome to ${displayShopName}`)}
            </h1>
            <p className="text-sm font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
              {tx(
                isEn,
                'تابع المبيعات والطلبات من مكان واحد',
                'Track your sales, menu, and orders in one place'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRenameModalOpen(true)}
              className="sf-btn min-h-[42px] px-3 text-xs text-[#14532D] dark:text-[#BBF7D0] border-[#86EFAC] bg-[#DCFCE7]/60 dark:bg-[#173323]"
            >
              <Edit3 className="w-4 h-4 text-[#15803D]" />
              <span>{tx(isEn, 'تغيير اسم المطعم', 'Rename Store')}</span>
            </button>
            <button
              type="button"
              onClick={() => setLocationModalOpen(true)}
              className="sf-btn min-h-[42px] px-3 text-xs text-[#15803D] dark:text-[#BBF7D0]"
            >
              <MapPin className="w-4 h-4" />
              <span>{tx(isEn, 'موقعي على الخريطة', 'Store Map')}</span>
              {(typeof shop.latitude === 'number' && typeof shop.longitude === 'number') ||
              shop.googleMapsUrl ? (
                <span className="w-2 h-2 rounded-full bg-[#15803D] shrink-0" />
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => setSettingsModalOpen(true)}
              className="sf-btn min-h-[42px] px-3 text-xs text-[#15803D] dark:text-[#BBF7D0]"
            >
              <Settings className="w-4 h-4" />
              <span>{tx(isEn, 'التوصيل والقالب', 'Settings')}</span>
            </button>
            <button
              type="button"
              onClick={onOpenStorefront}
              className="sf-btn-primary min-h-[42px] px-4 text-xs font-black"
            >
              <span>{tx(isEn, '👁 عرض المنيو', '👁 View Menu')}</span>
            </button>
          </div>
        </div>

        {!hasWhatsapp && (
          <div className="rounded-2xl border border-[#FCD34D] bg-[#FEF3C7] p-3.5 space-y-2">
            <div className="text-sm font-black text-[#92400E]">
              {tx(isEn, 'ضيف رقم واتساب المطعم عشان الطلبات توصلك وتتأكد', 'Add your restaurant WhatsApp number so orders reach you and get confirmed')}
            </div>
            <p className="text-xs font-bold text-[#92400E]">
              {tx(isEn, 'من غير رقم واتساب، الطلب بيتسجل بس مفيش رسالة بتروحلك على واتساب. ضيف الرقم من إعدادات المتجر.', 'Without a WhatsApp number, orders are saved but no WhatsApp message reaches you. Add it in settings.')}
            </p>
            <button type="button" onClick={() => setSettingsModalOpen(true)} className="sf-btn-primary min-h-[40px] px-4 text-xs">
              {tx(isEn, 'إضافة رقم الواتساب', 'Add WhatsApp number')}
            </button>
          </div>
        )}

        {/* QR & Direct Menu Link Card + Yellow Cashier POS Button (exact Sofrtek `dash()` rhythm) */}
        <div className="sf-card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <b className="text-base font-extrabold">{tx(isEn, 'رمز QR للمنيو', 'Menu QR Code')}</b>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopyMenuUrl()}
                className="px-3 py-1.5 rounded-full bg-[#15803D] text-white text-xs font-extrabold inline-flex items-center gap-1"
              >
                {menuLinkCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>
                  {menuLinkCopied
                    ? tx(isEn, 'تم نسخ اللينك ✅', 'Copied ✅')
                    : tx(isEn, 'نسخ اللينك', 'Copy Link')}
                </span>
              </button>
              <a
                href={getWhatsAppShareUrl(menuUrl)}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-full bg-[#DCFCE7] dark:bg-[#173323] text-[#14532D] dark:text-[#BBF7D0] text-xs font-extrabold inline-flex items-center gap-1"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>{tx(isEn, 'مشاركة', 'Share')}</span>
              </a>
            </div>
          </div>

          <div
            dir="ltr"
            className="text-[11px] font-bold text-[#15803D] dark:text-[#BBF7D0] bg-[#F6FBF7] dark:bg-[#0F1712] px-3 py-2 rounded-xl border border-[#CFE3D5] dark:border-[#2C3D32] break-all text-left"
          >
            {menuUrl}
          </div>

          <div className="flex items-center gap-3">
            <div className="shrink-0 bg-white p-1.5 rounded-2xl border border-[#CFE3D5]">
              <QrCodeImage value={menuUrl} size={130} />
            </div>
            <div className="flex-1 flex flex-col gap-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => void downloadQrPng(menuUrl, `${shop.nameAr}-qr.png`)}
                  className="sf-btn-primary w-full min-h-[42px] text-xs sm:text-sm"
                >
                  {tx(isEn, 'تحميل PNG', 'Download')}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="sf-btn w-full min-h-[42px] text-xs sm:text-sm text-[#15803D] dark:text-[#BBF7D0]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {tx(isEn, 'طباعة QR', 'Print QR')}
                </button>
              </div>
              <button
                type="button"
                onClick={() => void downloadQrPosterPdf(menuUrl, shop.nameAr || shop.nameEn || '', `${shop.storeSlug || 'menu'}-qr-print.pdf`)}
                className="sf-btn-primary w-full min-h-[42px] text-xs sm:text-sm"
              >
                {tx(isEn, '📄 تحميل QR PDF جاهز للطباعة', 'Print-ready QR PDF')}
              </button>
              <button
                type="button"
                onClick={onOpenStorefront}
                className="sf-btn w-full min-h-[42px] text-sm"
              >
                {tx(isEn, 'عرض المنيو', 'View Menu')}
              </button>
              <button
                type="button"
                onClick={() => window.location.assign('/explore')}
                className="sf-btn w-full min-h-[42px] text-sm"
              >
                {tx(isEn, 'استكشاف المطاعم', 'Explore restaurants')}
              </button>
              <button
                type="button"
                onClick={onOpenShareQr}
                className="sf-btn w-full min-h-[42px] text-sm"
              >
                {tx(isEn, 'رموز الطاولات', 'Table QRs')}
              </button>
              <button
                type="button"
                onClick={onOpenCashier}
                className="sf-btn-yellow w-full min-h-[42px] text-sm"
              >
                {tx(isEn, 'الكاشير', 'Cashier POS')}
              </button>
              <button
                type="button"
                onClick={() => setInventoryModalOpen(true)}
                className="sf-btn w-full min-h-[42px] text-sm"
              >
                {tx(isEn, 'المخزون والوصفات', 'Inventory & Recipes')}
              </button>
            </div>
          </div>
        </div>

        {!shop.id.startsWith('demo') && <CashierLinkCard shopId={shop.id} />}

        {/* KPI Cards: 2-column grid + Active Items card */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="sf-card space-y-1">
            <span className="text-xs font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
              {tx(isEn, 'طلبات اليوم', "Today's Orders")}
            </span>
            <h2 className="text-2xl font-extrabold text-[#14201A] dark:text-[#E8F2EB] tabular-nums">
              {todayOrdersCount}
            </h2>
          </div>

          <div className="sf-card space-y-1">
            <span className="text-xs font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
              {tx(isEn, 'مبيعات اليوم', "Today's Sales")}
            </span>
            <h2 className="text-2xl font-extrabold text-[#15803D] dark:text-[#4ADE80] tabular-nums">
              {formatMoney(todaySales, shop.country, 0)}
            </h2>
          </div>
        </div>

        <div
          onClick={() => setProductsModalOpen(true)}
          className="sf-card cursor-pointer hover:border-[#15803D] transition-colors space-y-1"
        >
          <span className="text-xs font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
            {tx(isEn, 'الأصناف النشطة', 'Active Items')}
          </span>
          <h2 className="text-2xl font-extrabold text-[#14201A] dark:text-[#E8F2EB] tabular-nums">
            {activeProductsCount}
          </h2>
        </div>

        {/* Menu analytics: opens vs orders */}
        <div
          onClick={() => setAnalyticsModalOpen(true)}
          className="sf-card cursor-pointer hover:border-[#15803D] transition-colors space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <b className="text-base font-extrabold">{tx(isEn, 'إحصائيات المنيو', 'Menu Analytics')}</b>
            <span className="text-xs font-extrabold text-[#15803D] dark:text-[#4ADE80]">
              {tx(isEn, 'التفاصيل', 'Details')}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32] p-3 space-y-1">
              <span className="text-[11px] font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
                {tx(isEn, 'فتحوا المنيو النهاردة', 'Menu opens today')}
              </span>
              <div className="text-2xl font-extrabold text-[#14201A] dark:text-[#E8F2EB] tabular-nums">
                {analyticsView ? analyticsView.sums.today.views : '—'}
              </div>
            </div>
            <div className="rounded-2xl bg-[#DCFCE7] dark:bg-[#173323] p-3 space-y-1">
              <span className="text-[11px] font-semibold text-[#14532D] dark:text-[#BBF7D0]">
                {tx(isEn, 'طلبوا من المنيو النهاردة', 'Menu orders today')}
              </span>
              <div className="text-2xl font-extrabold text-[#15803D] dark:text-[#4ADE80] tabular-nums">
                {analyticsView ? analyticsView.sums.today.orders : '—'}
              </div>
            </div>
          </div>
          <div className="text-xs font-bold text-[#4B5B52] dark:text-[#A3B5AA] tabular-nums">
            {analytics
              ? tx(
                  isEn,
                  `آخر ٧ أيام: ${analytics.sums.d7.views} فتحوا المنيو · ${analytics.sums.d7.orders} طلب`,
                  `Last 7 days: ${analytics.sums.d7.views} menu opens · ${analytics.sums.d7.orders} orders`
                )
              : analyticsBusy
                ? tx(isEn, 'بنحسب الأرقام…', 'Loading the numbers…')
                : analyticsError
                  ? tx(
                      isEn,
                      'الأرقام مش متاحة دلوقتي · اضغط للتفاصيل',
                      'Numbers unavailable right now · tap for details'
                    )
                  : tx(isEn, 'اضغط لعرض الأرقام', 'Tap to see the numbers')}
          </div>
        </div>

        {/* Category Breakdown Horizontal Bar Chart */}
        <div className="sf-card space-y-3">
          <div className="flex items-center justify-between">
            <b className="text-base font-extrabold">
              {tx(isEn, 'الأصناف حسب التصنيف', 'Items by Category')}
            </b>
            <button
              type="button"
              onClick={() => setProductsModalOpen(true)}
              className="text-xs font-extrabold text-[#15803D] dark:text-[#4ADE80] hover:underline"
            >
              {tx(isEn, 'إدارة الأصناف', 'Manage Items')}
            </button>
          </div>

          {categoryBreakdown.length === 0 ? (
            <div className="text-center py-5 space-y-3">
              <p className="text-xs font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                {tx(
                  isEn,
                  'المتجر فارغ حالياً. أضف أصنافك يدوياً أو ارفع صورة المنيو بالذكاء الاصطناعي.',
                  'Your store is empty. Add items manually or upload a menu photo with AI.'
                )}
              </p>
              <button
                type="button"
                onClick={() => setProductsModalOpen(true)}
                className="sf-btn-primary text-xs px-5"
              >
                {tx(isEn, 'إضافة أصناف الآن', 'Add Items Now')}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {categoryBreakdown.slice(0, 6).map((cat) => {
                const widthPct = Math.max(12, Math.round((cat.count / maxCatCount) * 100));
                return (
                  <div key={cat.name} className="flex items-center gap-2.5">
                    <span className="w-24 text-xs font-bold truncate shrink-0">{cat.name}</span>
                    <div className="flex-1">
                      <div
                        style={{ width: `${widthPct}%` }}
                        className="h-3.5 rounded-full bg-[#15803D]"
                      />
                    </div>
                    <span className="text-xs font-bold text-[#4B5B52] dark:text-[#A3B5AA] tabular-nums w-6 text-end">
                      {cat.count}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Quick Actions Grid */}
        <b className="block text-base font-extrabold">{tx(isEn, 'خطوات سريعة', 'Quick Actions')}</b>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onOpenCashier}
            className="sf-card text-start hover:border-[#15803D] transition-colors space-y-1 cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-[#FACC15] text-[#14201A] flex items-center justify-center">
              <Monitor className="w-4 h-4" />
            </div>
            <div className="font-extrabold text-sm">{tx(isEn, 'الكاشير', 'Cashier')}</div>
            <div className="text-xs font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
              {tx(isEn, 'بيع من الصالة', 'In-store POS')}
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenOrders}
            className="sf-card text-start hover:border-[#15803D] transition-colors space-y-1 cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-[#DCFCE7] dark:bg-[#173323] text-[#15803D] dark:text-[#BBF7D0] flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div className="font-extrabold text-sm">{tx(isEn, 'الطلبات', 'Orders')}</div>
            <div className="text-xs font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
              {tx(isEn, 'متابعة طلبات اليوم', "Track today's orders")}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setProductsModalOpen(true)}
            className="sf-card text-start hover:border-[#15803D] transition-colors space-y-1 cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-[#DCFCE7] dark:bg-[#173323] text-[#15803D] dark:text-[#BBF7D0] flex items-center justify-center">
              <Boxes className="w-4 h-4" />
            </div>
            <div className="font-extrabold text-sm">{tx(isEn, 'الأصناف', 'Items & Menu')}</div>
            <div className="text-xs font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
              {tx(isEn, 'الأسعار والتوفر والصور', 'Prices & dish photos')}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setOffersModalOpen(true)}
            className="sf-card text-start bg-[#DCFCE7]/50 dark:bg-[#173323]/60 hover:border-[#15803D] transition-colors space-y-1 cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-[#15803D] text-white flex items-center justify-center">
              <Tag className="w-4 h-4" />
            </div>
            <div className="font-extrabold text-sm">
              {tx(isEn, `قائمة العروض (${offerProducts.length})`, `Offers (${offerProducts.length})`)}
            </div>
            <div className="text-xs font-semibold text-[#14532D] dark:text-[#BBF7D0]">
              {tx(isEn, 'إضافة وإدارة الخصومات', 'Deals & discounts')}
            </div>
          </button>

          {/* Featured New Template Card: Royal VIP + AI Chef */}
          <div className="col-span-2 rounded-[22px] bg-[#0E1526] text-[#F5F1E8] border-[1.5px] border-[#C9A35B]/65 p-4 sm:p-5 space-y-3.5 shadow-md">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div className="w-11 h-11 rounded-2xl bg-[#1B2540] border border-[#C9A35B]/60 text-[#C9A35B] flex items-center justify-center shrink-0">
                  <ChefHat className="w-6 h-6" />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-black text-sm sm:text-base text-[#F5F1E8]">
                      {tx(isEn, 'القالب الملكي الجديد + شيف الذكاء الاصطناعي', 'New Royal VIP Template + AI Chef')}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-[#C9A35B] text-[#0E1526] whitespace-nowrap">
                      {normalizeMenuTemplateId(shop.menuTemplate) === 'royal'
                        ? tx(isEn, 'مفعّل حالياً', 'Active Now')
                        : tx(isEn, 'جديد', 'New')}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#F5F1E8]/80 leading-relaxed">
                    {tx(
                      isEn,
                      'تصميم فاخر مع شات شيف ذكي يرد على عملائك عن المكونات والأسعار والعروض مباشرة.',
                      'Luxury layout with built-in AI Chef chat answering customer ingredient & pricing questions.'
                    )}
                  </p>
                </div>
              </div>
            </div>

            {royalActivatedToast && (
              <div className="rounded-xl bg-[#1B2540] border border-[#C9A35B] px-3.5 py-2 text-xs font-extrabold text-[#DCB877] text-center">
                {royalActivatedToast}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  openTemplatePreview(
                    'royal',
                    shop.themeColor || 'أخضر',
                    shop.themeMode === 'dark' ? 'dark' : 'light'
                  )
                }
                className="min-h-[40px] px-3.5 rounded-xl bg-[#1B2540] hover:bg-[#233052] text-[#F5F1E8] border border-[#C9A35B]/45 text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Eye className="w-3.5 h-3.5 text-[#C9A35B]" />
                {tx(isEn, 'معاينة القالب', 'Preview Template')}
              </button>

              {normalizeMenuTemplateId(shop.menuTemplate) === 'royal' ? (
                <button
                  type="button"
                  onClick={onOpenStorefront}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#C9A35B] hover:opacity-95 text-[#0E1526] text-xs font-black inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-opacity"
                >
                  <Check className="w-3.5 h-3.5" />
                  {tx(isEn, 'مفعّل · فتح منيو متجري', 'Active · Open My Menu')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={activatingRoyal}
                  onClick={() => void handleQuickActivateRoyal()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#C9A35B] hover:opacity-95 disabled:opacity-60 text-[#0E1526] text-xs font-black inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-opacity"
                >
                  {activatingRoyal ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  {activatingRoyal
                    ? tx(isEn, 'جاري التفعيل...', 'Activating...')
                    : tx(isEn, 'تفعيل القالب', 'Activate Template')}
                </button>
              )}

              {onTryDemoWithStyle && (
                <button
                  type="button"
                  onClick={() =>
                    handleLaunchDemoWithStyle(
                      'royal',
                      shop.themeColor || 'أخضر',
                      shop.themeMode === 'dark' ? 'dark' : 'light'
                    )
                  }
                  className="min-h-[40px] px-3.5 rounded-xl bg-transparent hover:bg-[#1B2540] text-[#DCB877] border border-[#C9A35B]/60 text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {tx(isEn, 'تجربة المنيو التجريبي', 'Try Demo Menu')}
                </button>
              )}
            </div>
          </div>

          {/* Active Template Studio & Direct Template Switcher Card */}
          <div className="col-span-2 sf-card space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => handleOpenTemplateStudioFor(quickSelectedTemplate)}
                className="flex items-center gap-3 text-start flex-1 min-w-[200px] cursor-pointer"
              >
                <div
                  style={{ backgroundColor: `${getShopThemeHex(shop.themeColor)}18` }}
                  className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border border-[#CFE3D5] dark:border-[#2C3D32]"
                >
                  <Palette style={{ color: getShopThemeHex(shop.themeColor) }} className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-extrabold text-sm flex items-center gap-2 flex-wrap">
                    <span>{tx(isEn, 'قالب ومظهر المنيو', 'Menu Template & Theme')}</span>
                    <span className="text-xs font-black text-[#15803D] dark:text-[#BBF7D0]">
                      ·{' '}
                      {translateTemplateMeta(
                        getMenuTemplateConfig(shop.menuTemplate).id,
                        getMenuTemplateConfig(shop.menuTemplate).name,
                        '',
                        isEn
                      ).name}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-[#4B5B52] dark:text-[#A3B5AA] flex items-center gap-2">
                    <span
                      style={{ backgroundColor: getShopThemeHex(shop.themeColor) }}
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                    />
                    <span>
                      {translateThemeColor(shop.themeColor || 'أخضر', isEn)} ·{' '}
                      {shop.themeMode === 'dark' ? tx(isEn, 'داكن', 'Dark') : tx(isEn, 'فاتح', 'Light')}
                    </span>
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleOpenTemplateStudioFor(quickSelectedTemplate)}
                className="sf-btn min-h-[38px] px-3 text-xs whitespace-nowrap shrink-0"
              >
                <Palette className="w-3.5 h-3.5" />
                {tx(isEn, 'تخصيص المظهر', 'Customize Style')}
              </button>
            </div>

            {/* Instant Template Selector Pills */}
            <div className="flex flex-wrap gap-1.5">
              {MENU_TEMPLATES.map((tpl) => {
                const isSelected = quickSelectedTemplate === tpl.id;
                const isActiveOnShop = normalizeMenuTemplateId(shop.menuTemplate) === tpl.id;
                const meta = translateTemplateMeta(tpl.id, tpl.name, '', isEn);
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setQuickSelectedTemplate(tpl.id)}
                    aria-pressed={isSelected}
                    className={`px-3 py-1.5 rounded-full text-xs font-extrabold border inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                      isSelected
                        ? tpl.id === 'royal'
                          ? 'bg-[#0E1526] border-[#C9A35B] text-[#DCB877]'
                          : 'bg-[#DCFCE7] dark:bg-[#173323] border-[#15803D] text-[#14532D] dark:text-[#BBF7D0]'
                        : 'bg-[#FFFFFF] dark:bg-[#18231C] border-[#CFE3D5] dark:border-[#2C3D32] text-[#4B5B52] dark:text-[#A3B5AA] hover:border-[#15803D]'
                    }`}
                  >
                    {isActiveOnShop && <Check className="w-3 h-3 text-[#15803D] dark:text-[#4ADE80]" />}
                    <span>{meta.name}</span>
                  </button>
                );
              })}
            </div>

            {templateCardToast && (
              <div className="rounded-xl bg-[#DCFCE7] dark:bg-[#173323] border border-[#86EFAC] dark:border-[#2C3D32] px-3.5 py-2 text-xs font-extrabold text-[#14532D] dark:text-[#BBF7D0] text-center">
                {templateCardToast}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  openTemplatePreview(
                    quickSelectedTemplate,
                    shop.themeColor || 'أخضر',
                    shop.themeMode === 'dark' ? 'dark' : 'light'
                  )
                }
                className="sf-btn min-h-[40px] px-3.5 text-xs whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" />
                {tx(isEn, 'معاينة القالب', 'Preview Template')}
              </button>
              <button
                type="button"
                disabled={Boolean(activatingTemplateId)}
                onClick={() => void activateTemplate(quickSelectedTemplate)}
                className="sf-btn-primary min-h-[40px] px-4 text-xs whitespace-nowrap"
              >
                {activatingTemplateId === quickSelectedTemplate ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {activatingTemplateId === quickSelectedTemplate
                  ? tx(isEn, 'جاري التفعيل...', 'Activating...')
                  : tx(isEn, 'تفعيل القالب', 'Activate Template')}
              </button>
              {onTryDemoWithStyle && (
                <button
                  type="button"
                  onClick={() =>
                    handleLaunchDemoWithStyle(
                      quickSelectedTemplate,
                      shop.themeColor || 'أخضر',
                      shop.themeMode === 'dark' ? 'dark' : 'light'
                    )
                  }
                  className="sf-btn-mint min-h-[40px] px-3.5 text-xs whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {tx(isEn, 'تجربة المنيو التجريبي', 'Try Demo')}
                </button>
              )}
              <button
                type="button"
                onClick={onOpenStorefront}
                className="sf-btn min-h-[40px] px-3.5 text-xs whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" />
                {tx(isEn, 'منيوك الحالي', 'Live Menu')}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="col-span-2 sf-card text-start hover:border-[#15803D] transition-colors flex flex-row items-center gap-3 cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-[#DCFCE7] dark:bg-[#173323] text-[#15803D] dark:text-[#BBF7D0] flex items-center justify-center shrink-0">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <div className="font-extrabold text-sm">
                {tx(isEn, '🚚 سعر التوصيل ومناطق التوصيل والروابط', 'Delivery fee, delivery areas & links')}
              </div>
              <div className="text-xs font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
                {tx(isEn, 'اضغط هنا لتغيير سعر التوصيل وإضافة المناطق (وفيسبوك وإنستجرام وخرائط جوجل)', 'Tap to set delivery fee, add areas, social links and Maps')}
              </div>
            </div>
          </button>
        </div>

        {/* Self-Marketing & Google Ads Readiness Card */}
        <div className="sf-card space-y-3 border-[#86EFAC]/70 dark:border-[#2C3D32]">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#DCFCE7] dark:bg-[#173323] text-[#15803D] dark:text-[#BBF7D0] flex items-center justify-center shrink-0">
                <Megaphone className="w-5 h-5" />
              </div>
              <div>
                <b className="text-sm font-extrabold block">
                  {tx(isEn, 'التسويق الذاتي ومضاعفة المبيعات (Google Ads)', 'Self-Marketing & Google Ads Boost')}
                </b>
                <span className="text-[11px] font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
                  {tx(
                    isEn,
                    'منيوك متوافق مع حملات جوجل ويحسب تحويلات الطلبات تلقائياً',
                    'Your menu tracks ad leads & purchases cleanly for higher sales'
                  )}
                </span>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-[#DCFCE7] dark:bg-[#173323] text-[#15803D] dark:text-[#BBF7D0] text-[10px] font-black shrink-0 inline-flex items-center gap-1">
              <TrendingUp className="w-3 h-3" />
              {shop.googleAdsId ? tx(isEn, 'Ads متصل', 'Ads Connected') : tx(isEn, 'جاهز لـ Ads', 'Ads Ready')}
            </span>
          </div>

          <div className="rounded-xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32] p-3 text-xs font-semibold text-[#14201A] dark:text-[#E8F2EB] leading-relaxed">
            {tx(
              isEn,
              `اطلب الآن أونلاين من منيو ${displayShopName} وتصفح كل الأطباق والأسعار والعروض الحصرية بدون تطبيقات! 🍽️👇\n${menuUrl}`,
              `Order online directly from ${displayShopName}! Browse all dishes, prices, and special deals in seconds: 🍽️👇\n${menuUrl}`
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const postText = tx(
                  isEn,
                  `اطلب الآن أونلاين من منيو ${displayShopName} وتصفح كل الأطباق والأسعار والعروض الحصرية! 🍽️👇\n${menuUrl}`,
                  `Order online directly from ${displayShopName}! Browse all dishes, prices, and special deals in seconds: 🍽️👇\n${menuUrl}`
                );
                const ok = await copyMenuLink(postText);
                if (ok) {
                  setPromoCopied(true);
                  window.setTimeout(() => setPromoCopied(false), 2600);
                }
              }}
              className="sf-btn-primary min-h-[38px] px-3.5 text-xs flex-1"
            >
              {promoCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {promoCopied
                ? tx(isEn, 'تم نسخ بوست التسويق ✅', 'Promo Post Copied ✅')
                : tx(isEn, 'نسخ بوست التسويق لمنصاتك', 'Copy Promo Post')}
            </button>
            <button
              type="button"
              onClick={() => setSettingsModalOpen(true)}
              className="sf-btn min-h-[38px] px-3 text-xs"
            >
              <TrendingUp className="w-3.5 h-3.5 text-[#15803D]" />
              {tx(isEn, 'ربط Google Ads', 'Setup Google Ads')}
            </button>
          </div>
        </div>

        {/* Continuous Technical Support After Delivery Card */}
        <div className="sf-card flex flex-wrap items-center justify-between gap-3 bg-[#DCFCE7]/40 dark:bg-[#173323]/40">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-xl bg-[#15803D] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <b className="text-sm font-extrabold block">
                {tx(isEn, 'دعم فني مستمر بعد التسليم', 'Continuous Technical Support')}
              </b>
              <p className="text-[11px] font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
                {tx(
                  isEn,
                  'فريق غزالو معك يومياً لتحديث المنيو، ربط الدومين، وحل أي استفسار فوراً.',
                  'Our team stays with you daily for menu updates, QR printing, and live assistance.'
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={`https://wa.me/${SUPPORT_CONTACT.WHATSAPP_NUMBER}?text=${encodeURIComponent(
                `مرحباً دعم Ghazalo الفني، أحتاج مساعدة بخصوص متجر ${shop.nameAr} (${storeSlug})`
              )}`}
              target="_blank"
              rel="noreferrer"
              className="sf-btn-primary min-h-[36px] px-3 text-xs"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              {tx(isEn, 'دعم فوري', 'Live Support')}
            </a>
          </div>
        </div>

        {/* PWA App Install Banner */}
        <PWAInstallButton variant="card" />

        {/* Needs Attention + Recent Orders */}
        <div className="sf-card space-y-2.5">
          <b className="text-base font-extrabold">{tx(isEn, 'يحتاج انتباهك', 'Needs Attention')}</b>
          {newOrders.length === 0 ? (
            <p className="text-sm font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
              {tx(
                isEn,
                'لا شيء ينتظرك الآن. ستظهر هنا الطلبات الجديدة والأصناف التي نفدت',
                'Nothing pending right now'
              )}
            </p>
          ) : (
            <div className="space-y-2">
              {newOrders.slice(0, 3).map((ord) => (
                <div
                  key={ord.id}
                  onClick={onOpenOrders}
                  className="cursor-pointer rounded-2xl bg-[#FEF9C3] p-3 flex items-center justify-between text-xs font-bold text-[#14201A]"
                >
                  <span>
                    {tx(isEn, 'طلب جديد', 'New Order')} #{ord.orderNumber}
                  </span>
                  <span className="tabular-nums">{formatMoney(ord.total, shop.country)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="sf-card space-y-2.5">
          <b className="text-base font-extrabold">{tx(isEn, 'آخر الطلبات', 'Recent Orders')}</b>
          {orders.length === 0 ? (
            <p className="text-sm font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
              {tx(
                isEn,
                'لا توجد طلبات بعد. ستظهر هنا أول ما يطلب زبائنك من المنيو',
                'No orders yet'
              )}
            </p>
          ) : (
            <div className="space-y-2">
              {orders.slice(0, 4).map((ord) => (
                <div
                  key={ord.id}
                  onClick={onOpenOrders}
                  className="cursor-pointer rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32] p-3 flex items-center justify-between text-xs font-bold"
                >
                  <span>
                    #{ord.orderNumber} · {ord.customerName || tx(isEn, 'عميل', 'Customer')}
                  </span>
                  <span className="text-[#15803D] dark:text-[#4ADE80] tabular-nums">
                    {formatMoney(ord.total, shop.country)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Floating Green WhatsApp Support Button (.wa from Sofrtek) */}
      <a
        href={`https://wa.me/${SUPPORT_CONTACT.WHATSAPP_NUMBER}`}
        target="_blank"
        rel="noreferrer"
        aria-label={tx(isEn, 'واتساب', 'WhatsApp Support')}
        className={`fixed bottom-5 ${
          isEn ? 'right-4' : 'left-4'
        } z-30 min-h-[52px] px-4 rounded-full bg-[#15803D] hover:bg-[#166534] text-white font-extrabold text-sm shadow-lg inline-flex items-center gap-1.5`}
      >
        <MessageCircle className="w-5 h-5" />
        <span>{tx(isEn, 'واتساب', 'WhatsApp')}</span>
      </a>

      {/* Side Drawer (`sideM()` from Sofrtek) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-[#14201A]/50 backdrop-blur-xs" onClick={() => setDrawerOpen(false)} />
          <div className="relative z-10 w-[290px] max-w-[85vw] bg-[#F6FBF7] dark:bg-[#0F1712] h-full p-4 flex flex-col justify-between overflow-y-auto shadow-2xl">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between pb-2">
                <b className="text-xl font-extrabold">{tx(isEn, 'القائمة', 'Menu')}</b>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="sf-btn min-h-[40px] w-10 px-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-2 text-sm font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onOpenStorefront();
                  }}
                  className="sf-btn w-full justify-start"
                >
                  <Utensils className="w-4 h-4 text-[#15803D]" />
                  {tx(isEn, 'المنيو', 'Store Menu')}
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="sf-btn-mint w-full justify-start"
                >
                  <Home className="w-4 h-4" />
                  {tx(isEn, 'الرئيسية', 'Home')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setProductsModalOpen(true);
                  }}
                  className="sf-btn w-full justify-start"
                >
                  <LayoutGrid className="w-4 h-4 text-[#15803D]" />
                  {tx(isEn, 'الأصناف والمنيو AI', 'Items & AI Menu')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setOffersModalOpen(true);
                  }}
                  className="sf-btn w-full justify-start"
                >
                  <Tag className="w-4 h-4 text-[#15803D]" />
                  {tx(isEn, `قائمة العروض (${offerProducts.length})`, `Offers (${offerProducts.length})`)}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setBellOpen(true);
                  }}
                  className="sf-btn w-full justify-start"
                >
                  <Bell className="w-4 h-4 text-[#15803D]" />
                  {tx(isEn, 'الإشعارات', 'Notifications')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onOpenShareQr();
                  }}
                  className="sf-btn w-full justify-start"
                >
                  <Share2 className="w-4 h-4 text-[#15803D]" />
                  {tx(isEn, 'مشاركة المنيو', 'Share Menu & QR')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onOpenOrders();
                  }}
                  className="sf-btn w-full justify-start"
                >
                  <ShoppingBag className="w-4 h-4 text-[#15803D]" />
                  {tx(isEn, 'الطلبات', 'Orders')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setReportsModalOpen(true);
                  }}
                  className="sf-btn w-full justify-start"
                >
                  <BarChart3 className="w-4 h-4 text-[#15803D]" />
                  {tx(isEn, 'التقارير', 'Reports')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setAnalyticsModalOpen(true);
                  }}
                  className="sf-btn w-full justify-start"
                >
                  <TrendingUp className="w-4 h-4 text-[#15803D]" />
                  {tx(isEn, 'إحصائيات المنيو', 'Menu Analytics')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setInventoryModalOpen(true);
                  }}
                  className="sf-btn w-full justify-start"
                >
                  <Boxes className="w-4 h-4 text-[#15803D]" />
                  {tx(isEn, 'المخزون والوصفات', 'Inventory & Recipes')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setSettingsModalOpen(true);
                  }}
                  className="sf-btn w-full justify-start"
                >
                  <Settings className="w-4 h-4 text-[#15803D]" />
                  {tx(isEn, 'الإعدادات والتوصيل', 'Settings & Delivery')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setContactModalOpen(true);
                  }}
                  className="sf-btn w-full justify-start"
                >
                  <Phone className="w-4 h-4 text-[#15803D]" />
                  {tx(isEn, 'تواصل معانا', 'Contact Us')}
                </button>
              </div>
            </div>

            {/* Bottom Account Card inside Drawer */}
            <div className="sf-card mt-4 space-y-2.5 text-xs font-bold">
              <div>
                <div className="font-extrabold text-sm text-[#14201A] dark:text-[#E8F2EB] truncate">
                  {userName}
                </div>
                <div className="text-[#4B5B52] dark:text-[#A3B5AA] truncate" dir="ltr">
                  {userEmail}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  setSubscriptionModalOpen(true);
                }}
                className="w-full text-start text-[#15803D] dark:text-[#BBF7D0] hover:underline"
              >
                {tx(isEn, 'الاشتراك والدفع', 'Subscription & Billing')}
              </button>

              <div className="flex items-center justify-between pt-1">
                <span>{tx(isEn, 'اللغة', 'Language')}</span>
                <div className="inline-flex gap-1">
                  {(
                    [
                      { code: 'ar' as const, label: 'عربي' },
                      { code: 'en' as const, label: 'English' },
                    ] as const
                  ).map((item) => {
                    const active = item.code === (isEn ? 'en' : 'ar');
                    return (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => setLang(item.code)}
                        className={active ? 'sf-chip-on px-2.5 py-1 text-[11px]' : 'sf-chip px-2.5 py-1 text-[11px]'}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span>{tx(isEn, 'المظهر', 'Theme')}</span>
                <div className="inline-flex gap-1">
                  {(
                    [
                      { id: 'فاتح' as const, label: tx(isEn, 'فاتح', 'Light'), mode: 'light' as const },
                      { id: 'داكن' as const, label: tx(isEn, 'داكن', 'Dark'), mode: 'dark' as const },
                      { id: 'النظام' as const, label: tx(isEn, 'النظام', 'Auto'), mode: 'system' as const },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setThemePref(m.id);
                        onSetThemeMode(m.mode);
                      }}
                      className={themePref === m.id ? 'sf-chip-on px-2 py-1 text-[11px]' : 'sf-chip px-2 py-1 text-[11px]'}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <PWAInstallButton
                variant="drawer"
                label={tx(isEn, 'تثبيت التطبيق', 'Install App')}
              />

              <button
                type="button"
                onClick={onLogout}
                className="sf-btn w-full min-h-[42px] text-xs"
              >
                <LogOut className="w-4 h-4" />
                {tx(isEn, 'تسجيل الخروج', 'Sign Out')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Products Manager + Gemini AI Modal */}
      {productsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14201A]/50 backdrop-blur-xs">
          <div className="sf-card max-w-2xl w-full p-5 sm:p-6 max-h-[90vh] flex flex-col justify-between shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#CFE3D5] dark:border-[#2C3D32]">
              <h3 className="text-lg font-extrabold">
                {tx(isEn, 'الأصناف والأسعار', 'Manage Menu Items & Prices')}
              </h3>
              <button
                type="button"
                onClick={() => setProductsModalOpen(false)}
                className="sf-btn min-h-[38px] w-10 px-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-4 flex-1 pe-1">
              {/* Multi-Image + File AI Extract */}
              <div className="bg-[#DCFCE7]/50 dark:bg-[#173323]/60 rounded-2xl p-4 border border-[#86EFAC] dark:border-[#2C3D32] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-extrabold text-sm text-[#14532D] dark:text-[#BBF7D0] flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#15803D]" />
                    {tx(isEn, 'رفع صور المنيو (صورة أو عدة صفحات)', 'Upload Menu Photos (Single or Multiple Pages)')}
                  </div>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => void handleBackfillShopPhotos()}
                    className="sf-btn min-h-[38px] px-3 text-xs text-[#14532D]"
                  >
                    {aiBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                    {tx(isEn, 'تعبئة صور للأصناف', 'Auto-fill Dish Photos')}
                  </button>
                </div>

                <div className="rounded-xl border border-dashed border-[#86EFAC] bg-white/70 dark:bg-[#18231C] p-3 space-y-2">
                  <div className="text-sm font-black text-[#14532D] dark:text-[#BBF7D0]">
                    {tx(isEn, 'ارفع صور أكلك الحقيقية', 'Upload your real food photos')}
                  </div>
                  <p className="text-xs font-bold text-[#3F6B4F] dark:text-[#9FC9AE]">
                    {tx(isEn, 'ارفع كل الصور مرة واحدة والمنصة تحط كل صورة على الصنف الصح. تقدر تصحح أي صورة بإيدك.', 'Upload all photos at once and each one is matched to its menu item. You can fix any match by hand.')}
                  </p>
                  <input
                    ref={dishPhotosInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => void handlePickDishPhotos(e.target.files)}
                  />
                  <button
                    type="button"
                    disabled={matchBusy}
                    onClick={() => dishPhotosInputRef.current?.click()}
                    className="sf-btn-primary min-h-[42px] w-full px-4 text-sm"
                  >
                    {matchBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                    {tx(isEn, 'اختار صور الأكل', 'Choose food photos')}
                  </button>
                  {matchMsg && (
                    <div className="rounded-lg bg-[#F0FDF4] dark:bg-[#173323] px-3 py-2 text-sm font-extrabold text-[#14532D] dark:text-[#BBF7D0]">{matchMsg}</div>
                  )}
                  {matchRows.length > 0 && (
                    <div className="space-y-2">
                      {matchRows.map((r) => (
                        <div key={r.key} className="flex items-center gap-2 rounded-xl border border-[#CFE3D5] dark:border-[#2C3D32] p-2">
                          <img src={r.url} alt="" className="w-16 h-16 rounded-lg object-cover shrink-0" />
                          <div className="flex-1 min-w-0 space-y-1">
                            <select
                              value={r.itemId}
                              onChange={(e) => setMatchRows((rows) => rows.map((x) => (x.key === r.key ? { ...x, itemId: e.target.value } : x)))}
                              className="w-full rounded-lg border border-[#CFE3D5] dark:border-[#2C3D32] bg-white dark:bg-[#18231C] px-2 py-2 text-sm font-bold"
                            >
                              <option value="">{tx(isEn, 'مش مربوطة بصنف', 'Not linked')}</option>
                              {products.map((p) => (
                                <option key={p.id} value={p.id}>{p.name}</option>
                              ))}
                            </select>
                            <div className="text-[11px] font-bold text-[#6B7F72]">
                              {r.itemId
                                ? r.confidence >= 0.75
                                  ? tx(isEn, 'ربط واثق ✅', 'Confident match ✅')
                                  : tx(isEn, 'راجع الربط ده', 'Please check this match')
                                : tx(isEn, 'ما لقيناش صنف مناسب، اختار بإيدك', 'No match found, pick manually')}
                              {r.label ? ` · ${r.label}` : ''}
                            </div>
                          </div>
                        </div>
                      ))}
                      <button
                        type="button"
                        disabled={matchBusy}
                        onClick={() => void handleApplyMatchedPhotos()}
                        className="sf-btn-primary min-h-[44px] w-full px-4 text-sm"
                      >
                        {tx(isEn, 'تطبيق الصور على الأصناف', 'Apply photos to items')}
                      </button>
                    </div>
                  )}
                </div>

                {(aiMessage || aiBusy) && (
                  <div className="w-full rounded-xl bg-[#FFFFFF] dark:bg-[#18231C] border border-[#86EFAC] px-3 py-2 text-sm font-extrabold text-[#14532D] dark:text-[#BBF7D0] flex items-center gap-2">
                    {aiBusy && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
                    <span>{aiMessage}</span>
                  </div>
                )}

                <div className="w-full rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] p-3 space-y-2">
                  <button
                    type="button"
                    data-testid="replace-menu-btn"
                    className="sf-btn min-h-[40px] px-3 text-xs font-extrabold"
                    onClick={() => {
                      const cur = latestProductsRef.current;
                      if (!window.confirm(`هيتم مسح ${cur.length} صنف قديم واستبدالهم بالمنيو الجديد اللي هترفعه (الطلبات والفروع والحساب مش هيتغيروا). هننزل نسخة احتياطية من الأصناف القديمة الأول. تكمل؟`)) return;
                      try {
                        const blob = new Blob([JSON.stringify(cur, null, 2)], { type: 'application/json' });
                        const a = document.createElement('a');
                        a.href = URL.createObjectURL(blob);
                        a.download = `menu-backup-${shop.storeSlug || shop.id}-${Date.now()}.json`;
                        a.click();
                      } catch {
                        // localStorage backup is still written on replace
                      }
                      replaceMenuPendingRef.current = true;
                      setReplaceMenuArmed(true);
                    }}
                  >
                    استبدال المنيو بالكامل
                  </button>
                  {replaceMenuArmed && (
                    <p className="text-xs font-extrabold text-[#991B1B]">
                      جاهز: ارفع صور المنيو الجديدة تحت وهيتم مسح القديم واستبداله. الصور اللي رفعتها بنفسك بتفضل على نفس الصنف.
                    </p>
                  )}
                </div>
                <MultiMenuUploader
                  compact
                  businessName={shop.nameAr}
                  language={shop.menuLanguage || 'العربية'}
                  isEn={isEn}
                  onExtractedChunk={handleExtractedProductsChunk}
                  onBranchesDetected={handleDetectedBranches}
                />

                <MenuTextPaste isEn={isEn} onAdd={handleExtractedProductsChunk} />

              </div>

              {/* Unlimited Categories Manager */}
              <div className="bg-[#FFFFFF] dark:bg-[#18231C] rounded-2xl p-4 border border-[#CFE3D5] dark:border-[#2C3D32] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-sm">
                      {tx(isEn, `إدارة الأقسام (${categoryBreakdown.length})`, `Manage Categories (${categoryBreakdown.length})`)}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#DCFCE7] dark:bg-[#173323] text-[#15803D] dark:text-[#BBF7D0] text-[10px] font-black">
                      {tx(isEn, 'أقسام وأصناف غير محدودة', 'Unlimited Items & Categories')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newCatInput}
                    onChange={(e) => setNewCatInput(e.target.value)}
                    placeholder={tx(isEn, 'أضف قسماً جديداً (مثال: بيتزا إيطالي)', 'Add new category (e.g. Italian Pizza)')}
                    className="sf-inp min-h-[38px] text-xs flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = newCatInput.trim();
                      if (!val) return;
                      setProdCategory(val);
                      setNewCatInput('');
                    }}
                    className="sf-btn-primary min-h-[38px] px-3.5 text-xs shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {tx(isEn, 'تحديد القسم', 'Use Category')}
                  </button>
                </div>

                {categoryBreakdown.length > 0 && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pe-1">
                    {categoryBreakdown.map((cat) => {
                      const isRenaming = editingCatTarget === cat.name;
                      const isConfirmDel = confirmDeleteCat === cat.name;
                      return (
                        <div
                          key={cat.name}
                          className="rounded-xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32] px-3 py-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            {isRenaming ? (
                              <div className="flex items-center gap-1.5 flex-1">
                                <input
                                  type="text"
                                  value={editingCatValue}
                                  onChange={(e) => setEditingCatValue(e.target.value)}
                                  className="sf-inp min-h-[32px] py-1 text-xs flex-1"
                                />
                                <button
                                  type="button"
                                  disabled={catBusy}
                                  onClick={() => void handleRenameCategory(cat.name, editingCatValue)}
                                  className="px-2.5 py-1 rounded-lg bg-[#15803D] text-white font-bold"
                                >
                                  {tx(isEn, 'حفظ', 'Save')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingCatTarget(null)}
                                  className="px-2 py-1 rounded-lg border border-[#CFE3D5] font-bold"
                                >
                                  {tx(isEn, 'إلغاء', 'Cancel')}
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setProdCategory(cat.name)}
                                  className="flex items-center gap-2 font-extrabold text-start min-w-0 hover:text-[#15803D]"
                                >
                                  <span className="truncate">{cat.name}</span>
                                  <span className="px-2 py-0.5 rounded-full bg-[#DCFCE7] dark:bg-[#173323] text-[#15803D] dark:text-[#BBF7D0] text-[10px] font-black tabular-nums">
                                    {cat.count}
                                  </span>
                                </button>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCatTarget(cat.name);
                                      setEditingCatValue(cat.name);
                                      setConfirmDeleteCat(null);
                                    }}
                                    aria-label={tx(isEn, 'تعديل اسم القسم', 'Rename category')}
                                    className="p-1.5 rounded-lg bg-white dark:bg-[#18231C] border border-[#CFE3D5] dark:border-[#2C3D32] text-[#4B5B52] hover:text-[#15803D]"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmDeleteCat(isConfirmDel ? null : cat.name)
                                    }
                                    aria-label={tx(isEn, 'حذف القسم', 'Delete category')}
                                    className="p-1.5 rounded-lg bg-white dark:bg-[#18231C] border border-[#CFE3D5] dark:border-[#2C3D32] text-[#4B5B52] hover:text-rose-600"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>

                          {isConfirmDel && (
                            <div className="mt-2 pt-2 border-t border-[#CFE3D5] dark:border-[#2C3D32] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span className="font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                                {tx(isEn, 'ماذا تفعل بالأصناف داخل القسم؟', 'Action for items in this category?')}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={catBusy}
                                  onClick={() => void handleDeleteCategory(cat.name, 'move')}
                                  className="px-2.5 py-1 rounded-lg bg-[#15803D] text-white font-bold"
                                >
                                  {tx(isEn, 'نقل إلى أصناف متنوعة', 'Move to General')}
                                </button>
                                <button
                                  type="button"
                                  disabled={catBusy}
                                  onClick={() => void handleDeleteCategory(cat.name, 'remove')}
                                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold"
                                >
                                  {tx(isEn, 'حذف القسم وأصنافه', 'Delete All')}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Add Product Form */}
              <form
                onSubmit={handleAddProduct}
                className="bg-[#F6FBF7] dark:bg-[#0F1712] rounded-2xl p-4 border border-[#CFE3D5] dark:border-[#2C3D32] space-y-3"
              >
                <div className="font-extrabold text-sm">
                  {tx(isEn, 'إضافة صنف يدوي', 'Add Item Manually')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    required
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    placeholder={tx(isEn, 'اسم الصنف', 'Item name')}
                    className="sf-inp min-h-[42px] text-xs"
                  />
                  <input
                    type="text"
                    required
                    value={prodCategory}
                    onChange={(e) => setProdCategory(e.target.value)}
                    placeholder={tx(isEn, 'التصنيف (مثال: مشويات)', 'Category (e.g. Grills)')}
                    className="sf-inp min-h-[42px] text-xs"
                  />
                  <input
                    type="number"
                    required={!prodVariants.trim()}
                    min={0}
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value)}
                    placeholder={
                      prodVariants.trim()
                        ? tx(isEn, 'السعر الأساسي (تلقائي)', 'Base price (auto)')
                        : tx(isEn, 'السعر', 'Price')
                    }
                    className="sf-inp min-h-[42px] text-xs tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={prodDesc}
                    onChange={(e) => setProdDesc(e.target.value)}
                    placeholder={tx(
                      isEn,
                      'وصف أو تفاصيل العرض كما هي في المنيو',
                      'Description or meal details'
                    )}
                    className="sf-inp min-h-[42px] text-xs"
                  />
                  <input
                    type="text"
                    value={prodBarcode}
                    onChange={(e) => setProdBarcode(e.target.value)}
                    placeholder={tx(isEn, 'الباركود (اختياري)', 'Barcode (optional)')}
                    className="sf-inp min-h-[42px] text-xs"
                  />
                </div>
                <input
                  type="text"
                  value={prodVariants}
                  onChange={(e) => setProdVariants(e.target.value)}
                  placeholder={tx(
                    isEn,
                    'خيارات وأسعار (اختياري، افصل بفاصلة: 2 فرخة - 550، 4 فرخة - 1000)',
                    'Options & prices (optional, comma-separated: Small - 80, Large - 140)'
                  )}
                  className="sf-inp min-h-[42px] text-xs"
                />
                <button
                  type="submit"
                  disabled={addingProd}
                  className="sf-btn-primary min-h-[42px] px-5 text-xs"
                >
                  <Plus className="w-4 h-4" />
                  {addingProd
                    ? tx(isEn, 'جاري الإضافة...', 'Adding...')
                    : tx(isEn, 'إضافة الصنف', 'Add Item')}
                </button>
              </form>

              {/* Products List */}
              {importWarn && (
                <p className="text-sm font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl p-3 mb-2" data-testid="import-warn">
                  {importWarn}
                </p>
              )}
              <div className="space-y-2">
                {sortedProducts.length === 0 ? (
                  <p className="text-center text-sm font-bold text-[#4B5B52] py-6">
                    {restoreInfo && (
                      <span className="block mb-2">
                        <button
                          type="button"
                          data-testid="restore-published-btn"
                          disabled={restoreInfo.busy}
                          className="sf-btn min-h-[40px] px-3 text-xs font-extrabold"
                          onClick={async () => {
                            setRestoreInfo({ ...restoreInfo, busy: true, err: '' });
                            const done = await restoreFromPublished();
                            if (!done) setRestoreInfo((p) => (p ? { ...p, busy: false } : p));
                          }}
                        >
                          {restoreInfo.busy ? 'جاري استرجاع المنيو...' : `استرجاع ${restoreInfo.count} صنف من المنيو المنشور`}
                        </button>
                        {restoreInfo.err && <span className="block text-xs text-red-600 mt-1">{restoreInfo.err}</span>}
                      </span>
                    )}
                    {tx(isEn, 'لا توجد أصناف مضافة حتى الآن.', 'No items added yet.')}
                  </p>
                ) : (
                  sortedProducts.map((p) => {
                    const pOptions = getProductOptions(p);
                    const isEditingThis = editingProdId === p.id;
                    return (
                      <div
                        key={p.id}
                        className="bg-[#F6FBF7] dark:bg-[#0F1712] rounded-2xl p-3 text-xs space-y-2.5 border border-[#CFE3D5] dark:border-[#2C3D32]"
                      >
                        <div className="flex flex-col gap-2.5">
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="relative w-14 h-14 rounded-xl bg-[#FFFFFF] dark:bg-[#18231C] flex items-center justify-center shrink-0 overflow-hidden border border-[#CFE3D5] dark:border-[#2C3D32]">
                              {p.imageUrl ? (
                                <img loading="lazy" decoding="async"
                                  src={p.imageUrl}
                                  alt={p.name}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <Utensils className="w-4 h-4 text-[#15803D]" />
                              )}
                              {shop.logoUrl && shop.showLogoOnItems && (
                                <img loading="lazy" decoding="async"
                                  src={shop.logoUrl}
                                  alt={tx(isEn, 'شعار', 'Logo')}
                                  className="w-3.5 h-3.5 rounded-full object-cover border border-white absolute top-0.5 right-0.5 bg-white"
                                />
                              )}
                            </div>
                            <div className="flex-1 min-w-0 space-y-1">
                              <div className="font-extrabold text-sm leading-snug break-words">{p.name}</div>
                              <div className="text-[#4B5B52] dark:text-[#A3B5AA] font-semibold text-xs leading-relaxed break-words">
                                {p.category} · <span className="whitespace-nowrap tabular-nums">{formatMoney(p.price, shop.country)}</span>
                                {p.isOffer && p.originalPrice
                                  ? tx(isEn, ` (بدلاً من ${p.originalPrice})`, ` (was ${p.originalPrice})`)
                                  : ''}
                              </div>
                              {p.description && (
                                <div className="text-[11px] text-[#4B5B52] dark:text-[#A3B5AA] line-clamp-1">
                                  {p.description}
                                </div>
                              )}
                              {pOptions.length > 0 && (
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  {pOptions.map((opt) => (
                                    <span
                                      key={opt.raw}
                                      className="px-2 py-0.5 rounded-lg bg-[#DCFCE7] dark:bg-[#173323] text-[#14532D] dark:text-[#BBF7D0] text-[10px] font-extrabold tabular-nums"
                                    >
                                      {opt.label}
                                      {opt.hasExplicitPrice ? ` · ${opt.price}` : ''}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap w-full">
                            <button
                              type="button"
                              onClick={() => startEditProduct(p)}
                              className={`p-1.5 rounded-xl border ${
                                isEditingThis
                                  ? 'bg-[#15803D] text-white border-[#15803D]'
                                  : 'bg-[#FFFFFF] dark:bg-[#18231C] text-[#4B5B52] border-[#CFE3D5] dark:border-[#2C3D32]'
                              }`}
                              aria-label={tx(isEn, 'تعديل', 'Edit')}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleProductOffer(p)}
                              className={`px-2.5 py-1 rounded-xl font-bold inline-flex items-center gap-1 ${
                                p.isOffer
                                  ? 'bg-[#FACC15] text-[#14201A]'
                                  : 'bg-[#FFFFFF] dark:bg-[#18231C] text-[#4B5B52] border border-[#CFE3D5] dark:border-[#2C3D32]'
                              }`}
                            >
                              <Tag className="w-3 h-3" />
                              {tx(isEn, 'عرض', 'Offer')}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleAvailability(p)}
                              className={`px-3 py-1 rounded-full font-extrabold ${
                                p.available !== false
                                  ? 'bg-[#15803D] text-white'
                                  : 'bg-[#FFFFFF] border border-[#CFE3D5] text-[#4B5B52]'
                              }`}
                            >
                              {p.available !== false
                                ? tx(isEn, 'متوفر', 'In Stock')
                                : tx(isEn, 'نفد', 'Out')}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteProductItem(p.id)}
                              className="p-1.5 text-[#4B5B52] hover:text-amber-700"
                              aria-label={tx(isEn, 'حذف', 'Delete')}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {isEditingThis && (
                          <div className="pt-2 border-t border-[#CFE3D5] dark:border-[#2C3D32] space-y-2">
                            <div className="flex items-center gap-3">
                              <div className="w-16 h-16 rounded-xl overflow-hidden border border-[#CFE3D5] dark:border-[#2C3D32] bg-white flex items-center justify-center shrink-0">
                                {editProdImage ? (
                                  <img src={editProdImage} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                                ) : (
                                  <Utensils className="w-5 h-5 text-[#15803D]" />
                                )}
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <label className="sf-btn min-h-[36px] px-3 text-xs cursor-pointer inline-flex items-center">
                                  {editProdImageBusy
                                    ? tx(isEn, 'جاري المعالجة...', 'Processing...')
                                    : tx(isEn, 'تغيير صورة الصنف', 'Change item photo')}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={async (e) => {
                                      const f = e.target.files?.[0];
                                      e.target.value = '';
                                      if (!f) return;
                                      setEditProdImageBusy(true);
                                      try {
                                        try {
                                          // High-quality path: permanent media URL (up to 1600px).
                                          setEditProdImage(await uploadDishPhotoHQ(f));
                                        } catch {
                                          // Fallback: small Firestore data URL (legacy behaviour).
                                          setEditProdImage(await compressProductPhotoFile(f));
                                        }
                                      } catch (err) {
                                        window.alert(err instanceof Error ? err.message : 'تعذر معالجة الصورة');
                                      } finally {
                                        setEditProdImageBusy(false);
                                      }
                                    }}
                                  />
                                </label>
                                {editProdImage && (
                                  <button
                                    type="button"
                                    onClick={() => setEditProdImage('')}
                                    className="sf-btn min-h-[36px] px-3 text-xs"
                                  >
                                    {tx(isEn, 'حذف الصورة', 'Remove photo')}
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <input
                                type="text"
                                value={editProdName}
                                onChange={(e) => setEditProdName(e.target.value)}
                                placeholder={tx(isEn, 'اسم الصنف', 'Item name')}
                                className="sm:col-span-2 sf-inp min-h-[38px] text-xs"
                              />
                              <input
                                type="number"
                                min={0}
                                value={editProdPrice}
                                onChange={(e) => setEditProdPrice(e.target.value)}
                                placeholder={tx(isEn, 'السعر', 'Price')}
                                className="sf-inp min-h-[38px] text-xs tabular-nums"
                              />
                            </div>
                            <input
                              type="text"
                              value={editProdDesc}
                              onChange={(e) => setEditProdDesc(e.target.value)}
                              placeholder={tx(isEn, 'الوصف أو نص العرض', 'Description or offer text')}
                              className="sf-inp min-h-[38px] text-xs"
                            />
                            <input
                              type="text"
                              value={editProdVariants}
                              onChange={(e) => setEditProdVariants(e.target.value)}
                              placeholder={tx(
                                isEn,
                                'الخيارات والأسعار (افصل بفاصلة)',
                                'Options & prices (comma-separated)'
                              )}
                              className="sf-inp min-h-[38px] text-xs"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingProdId(null)}
                                className="sf-btn min-h-[36px] px-3 text-xs"
                              >
                                {tx(isEn, 'إلغاء', 'Cancel')}
                              </button>
                              <button
                                type="button"
                                disabled={savingProdEdit}
                                onClick={() => void handleSaveProductEdit(p.id)}
                                className="sf-btn-primary min-h-[36px] px-4 text-xs"
                              >
                                <Check className="w-3.5 h-3.5" />
                                {savingProdEdit
                                  ? tx(isEn, 'جاري الحفظ...', 'Saving...')
                                  : tx(isEn, 'حفظ التعديل', 'Save Changes')}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Offers Manager Modal */}
      {offersModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14201A]/50 backdrop-blur-xs">
          <div className="sf-card max-w-2xl w-full p-5 sm:p-6 max-h-[90vh] flex flex-col justify-between shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#CFE3D5] dark:border-[#2C3D32]">
              <div className="flex items-center gap-2">
                <Tag className="w-5 h-5 text-[#15803D]" />
                <h3 className="text-lg font-extrabold">
                  {tx(isEn, 'إدارة قائمة العروض والخصومات', 'Manage Offers & Discounts')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOffersModalOpen(false)}
                className="sf-btn min-h-[38px] w-10 px-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-4 flex-1 pe-1">
              <form
                onSubmit={handleAddOffer}
                className="bg-[#DCFCE7] dark:bg-[#173323] rounded-2xl p-4 border border-[#86EFAC] dark:border-[#2C3D32] space-y-3"
              >
                <div className="font-extrabold text-sm text-[#14532D] dark:text-[#BBF7D0]">
                  {tx(isEn, 'إضافة عرض جديد لقائمة العروض', 'Add a New Offer')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={offerName}
                    onChange={(e) => setOfferName(e.target.value)}
                    placeholder={tx(
                      isEn,
                      'اسم العرض (مثال: بوكس المشويات العائلي)',
                      'Offer title (e.g. Family Grill Box)'
                    )}
                    className="sf-inp min-h-[42px] text-xs"
                  />
                  <input
                    type="text"
                    value={offerCategory}
                    onChange={(e) => setOfferCategory(e.target.value)}
                    placeholder={tx(isEn, 'القسم (مثال: عروض خاصة)', 'Category (e.g. Special Offers)')}
                    className="sf-inp min-h-[42px] text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="number"
                    required
                    min={1}
                    value={offerOriginalPrice}
                    onChange={(e) => setOfferOriginalPrice(e.target.value)}
                    placeholder={tx(isEn, 'السعر قبل الخصم', 'Original price')}
                    className="sf-inp min-h-[42px] text-xs tabular-nums"
                  />
                  <input
                    type="number"
                    required
                    min={0}
                    value={offerSalePrice}
                    onChange={(e) => setOfferSalePrice(e.target.value)}
                    placeholder={tx(isEn, 'سعر العرض بعد الخصم', 'Sale price')}
                    className="sf-inp min-h-[42px] text-xs tabular-nums"
                  />
                  <input
                    type="text"
                    value={offerLabel}
                    onChange={(e) => setOfferLabel(e.target.value)}
                    placeholder={tx(isEn, 'شارة (مثال: عرض اليوم)', 'Badge (e.g. Hot Deal)')}
                    className="sf-inp min-h-[42px] text-xs"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-xl overflow-hidden border border-[#86EFAC] dark:border-[#2C3D32] bg-white flex items-center justify-center shrink-0">
                    {offerImage ? (
                      <img src={offerImage} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    ) : (
                      <ImagePlus className="w-5 h-5 text-[#15803D]" />
                    )}
                  </div>
                  <label className="sf-btn min-h-[38px] px-3 text-xs cursor-pointer inline-flex items-center">
                    {offerImageBusy
                      ? tx(isEn, 'جاري رفع الصورة...', 'Uploading photo...')
                      : tx(isEn, 'صورة العرض (اختياري)', 'Offer photo (optional)')}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        setOfferImageBusy(true);
                        try {
                          try {
                            setOfferImage(await uploadDishPhotoHQ(f));
                          } catch {
                            setOfferImage(await compressProductPhotoFile(f));
                          }
                        } catch (err) {
                          window.alert(err instanceof Error ? err.message : 'تعذر معالجة الصورة');
                        } finally {
                          setOfferImageBusy(false);
                        }
                      }}
                    />
                  </label>
                  {offerImage && (
                    <button type="button" onClick={() => setOfferImage('')} className="sf-btn min-h-[38px] px-3 text-xs">
                      {tx(isEn, 'إزالة الصورة', 'Remove photo')}
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={addingOffer}
                  className="sf-btn-primary min-h-[42px] px-5 text-xs"
                >
                  <Plus className="w-4 h-4" />
                  {addingOffer
                    ? tx(isEn, 'جاري إضافة العرض...', 'Publishing offer...')
                    : tx(isEn, 'نشر العرض في المنيو', 'Publish Offer')}
                </button>
              </form>

              <div className="rounded-2xl border border-dashed border-[#15803D]/60 bg-white/60 dark:bg-[#0F1712]/60 p-3.5 space-y-2.5">
                <div className="font-extrabold text-sm flex items-center gap-1.5 text-[#14532D] dark:text-[#BBF7D0]">
                  <ImagePlus className="w-4 h-4 text-[#15803D]" />
                  {tx(isEn, 'ارفع صور العروض وهتتضاف لوحدها', 'Upload offer photos, they are added automatically')}
                </div>
                <div className="text-[11px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                  {tx(
                    isEn,
                    'اختار صورة أو كذا صورة لعروضك (زي صورة المنيو بالظبط): كل صورة تتقرا وتتحول لعرض بالسعر والوصف بالترتيب، وبنحطله صورة أكل حقيقية (فوتوغرافيا) من محتوياته تلقائياً. ولو عندك صورة لأكلك من مطبخك تقدر ترفعها لأي عرض من زرار الصورة جنبه وهي اللي تظهر.',
                    'Pick one or several offer photos (just like menu photos): each is read and turned into an offer with price and description, in order, and we set a real food photograph matching its contents automatically. If you have a photo of your own food, set it on any offer with the photo button next to it and it is the one shown.'
                  )}
                </div>
                <label className="sf-btn-primary min-h-[40px] px-4 text-xs cursor-pointer inline-flex items-center gap-1.5 w-fit disabled:opacity-40">
                  {offerAiBusy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {tx(isEn, `جاري قراءة صورة ${Math.min(offerAiBusy.done + 1, offerAiBusy.total)} من ${offerAiBusy.total}...`, `Reading photo ${Math.min(offerAiBusy.done + 1, offerAiBusy.total)} of ${offerAiBusy.total}...`)}
                    </>
                  ) : (
                    <>
                      <ImagePlus className="w-4 h-4" />
                      {tx(isEn, 'اختار صور العروض', 'Choose offer photos')}
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    disabled={Boolean(offerAiBusy)}
                    onChange={(e) => {
                      const fs = Array.from(e.target.files || []);
                      e.target.value = '';
                      if (fs.length) void handleOfferPhotoFiles(fs);
                    }}
                  />
                </label>
                {offerAiNote && (
                  <div className="text-[11px] font-extrabold text-[#15803D] dark:text-[#BBF7D0]">{offerAiNote}</div>
                )}
              </div>

              <OfferTextPaste isEn={isEn} onAdd={handleExtractedOffersChunk} />

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="font-extrabold text-sm">
                    {tx(
                      isEn,
                      `العروض النشطة حالياً (${offerProducts.length})`,
                      `Active Offers (${offerProducts.length})`
                    )}
                  </div>
                  {offerProducts.length > 0 && (
                    <label className="sf-btn min-h-[36px] px-3 text-xs cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-40">
                      {offerBulkBusy ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          {tx(isEn, `جاري رفع ${offerBulkBusy.done} من ${offerBulkBusy.total}...`, `Uploading ${offerBulkBusy.done}/${offerBulkBusy.total}...`)}
                        </>
                      ) : (
                        <>
                          <ImagePlus className="w-4 h-4" />
                          {tx(isEn, 'رفع صور للعروض بالترتيب', 'Upload offer photos in order')}
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        disabled={Boolean(offerBulkBusy)}
                        onChange={(e) => {
                          const fs = Array.from(e.target.files || []);
                          e.target.value = '';
                          if (fs.length) void handleBulkOfferPhotos(fs);
                        }}
                      />
                    </label>
                  )}
                </div>
                {offerProducts.length > 0 && (
                  <div className="text-[11px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                    {tx(
                      isEn,
                      'لو رفعت كذا صورة مرة واحدة: أول صورة تروح لأول عرض في القايمة، والتانية للي بعده وهكذا. وتقدر تغير صورة أي عرض لوحده من زرار الصورة جنبه.',
                      'With several photos at once: the first photo goes to the first offer in the list, the second to the next, and so on. You can replace any single offer photo with its own button.'
                    )}
                  </div>
                )}
                {offerProducts.length === 0 ? (
                  <div className="text-center text-xs font-bold text-[#4B5B52] py-4 bg-[#F6FBF7] dark:bg-[#0F1712] rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32]">
                    {tx(
                      isEn,
                      'لا توجد عروض مفعلة بعد. أضف عرضاً جديداً أو اختر صنفاً من بالأسفل.',
                      'No active offers yet. Create one above or promote an item below.'
                    )}
                  </div>
                ) : (
                  offerProducts.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 bg-[#DCFCE7]/50 dark:bg-[#173323] rounded-2xl p-3 border border-[#86EFAC] dark:border-[#2C3D32] text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-extrabold truncate">
                          {p.name}{' '}
                          <span className="text-[#15803D] dark:text-[#4ADE80]">
                            · {p.offerLabel || tx(isEn, 'عرض خاص', 'Special Offer')}
                          </span>
                        </div>
                        <div className="font-bold text-[#4B5B52] dark:text-[#A3B5AA] tabular-nums">
                          {p.originalPrice ? (
                            <span className="line-through opacity-60 me-2">
                              {formatMoney(p.originalPrice, shop.country, 0)}
                            </span>
                          ) : null}
                          <span className="text-[#15803D] dark:text-[#4ADE80] font-extrabold">
                            {formatMoney(p.price, shop.country, 0)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <label className="sf-btn min-h-[36px] px-2.5 text-xs cursor-pointer inline-flex items-center" title={tx(isEn, 'تغيير صورة العرض', 'Change offer photo')}>
                          {offerPhotoBusyId === p.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <ImagePlus className="w-4 h-4" />
                          )}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              if (f) void handleSetOfferPhoto(p, f);
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => void handleToggleProductOffer(p)}
                          className="sf-btn min-h-[36px] px-3 text-xs shrink-0"
                        >
                          {tx(isEn, 'إيقاف العرض', 'Disable Offer')}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {sortedProducts.filter((p) => !p.isOffer).length > 0 && (
                <div className="space-y-2">
                  <div className="font-extrabold text-sm">
                    {tx(
                      isEn,
                      'أو أضف أصنافاً من المنيو إلى قائمة العروض:',
                      'Or promote existing menu items:'
                    )}
                  </div>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pe-1">
                    {sortedProducts
                      .filter((p) => !p.isOffer)
                      .map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 bg-[#F6FBF7] dark:bg-[#0F1712] rounded-2xl p-2.5 border border-[#CFE3D5] dark:border-[#2C3D32] text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-bold truncate">{p.name}</div>
                            <div className="text-[#4B5B52] tabular-nums">
                              {formatMoney(p.price, shop.country, 0)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleToggleProductOffer(p)}
                            className="sf-btn-primary min-h-[34px] px-3 text-xs shrink-0"
                          >
                            {tx(isEn, '+ إضافة للعروض', '+ Add to Offers')}
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Settings, Delivery, Fees & Design Modal */}
      {settingsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14201A]/50 backdrop-blur-xs">
          <form
            onSubmit={handleSaveSettings}
            className="sf-card max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">
                {tx(isEn, 'إعدادات المتجر والتوصيل والقالب', 'Store, Delivery & Template Settings')}
              </h3>
              <button
                type="button"
                onClick={() => setSettingsModalOpen(false)}
                className="sf-btn min-h-[40px] w-10 px-0 shrink-0"
              >
                <X className="w-5 h-5 shrink-0" />
              </button>
            </div>

            {/* Interface Language Switch inside Settings */}
            <div className="flex items-center justify-between rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#F6FBF7] dark:bg-[#0F1712] px-4 py-2.5">
              <span className="text-xs font-extrabold">{tx(isEn, 'لغة لوحة التحكم', 'Interface Language')}</span>
              <div className="inline-flex gap-1">
                <button
                  type="button"
                  onClick={() => setLang('ar')}
                  className={!isEn ? 'sf-chip-on px-3 py-1 text-xs' : 'sf-chip px-3 py-1 text-xs'}
                >
                  عربي
                </button>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={isEn ? 'sf-chip-on px-3 py-1 text-xs' : 'sf-chip px-3 py-1 text-xs'}
                >
                  English
                </button>
              </div>
            </div>

            {/* Delivery Settings */}
            <div className="rounded-2xl border-2 border-[#86EFAC] dark:border-[#2C3D32] bg-[#DCFCE7]/50 dark:bg-[#173323]/60 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-extrabold text-sm text-[#14532D] dark:text-[#BBF7D0]">
                  {tx(isEn, 'اعدادات التوصيل', 'Delivery Settings')}
                </h4>
                <button
                  type="button"
                  onClick={() => setEditFreeDelivery((v) => !v)}
                  className={`px-3 py-1 rounded-full text-xs font-extrabold transition-colors ${
                    editFreeDelivery
                      ? 'bg-[#15803D] text-white'
                      : 'bg-[#FFFFFF] dark:bg-[#18231C] border border-[#CFE3D5] dark:border-[#2C3D32]'
                  }`}
                >
                  {tx(isEn, 'التوصيل مجاني', 'Free Delivery')}: {editFreeDelivery ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {tx(isEn, 'سعر التوصيل (جنيه)', 'Delivery Fee (EGP)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editFreeDelivery ? '0' : editDeliveryFee}
                    onFocus={() => {
                      if (editFreeDelivery) {
                        setEditFreeDelivery(false);
                        if (!Number(editDeliveryFee)) setEditDeliveryFee('');
                      }
                    }}
                    onChange={(e) => {
                      setEditDeliveryFee(e.target.value);
                      if (Number(e.target.value) > 0) setEditFreeDelivery(false);
                    }}
                    placeholder={tx(isEn, 'مثال: 20', 'e.g. 20')}
                    className="sf-inp min-h-[42px] text-sm tabular-nums disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {tx(isEn, 'وقت التوصيل المتوقع', 'Estimated Delivery Time')}
                  </label>
                  <input
                    type="text"
                    value={editDeliveryTime}
                    onChange={(e) => setEditDeliveryTime(e.target.value)}
                    placeholder={tx(isEn, '30-45 دقيقة', '30-45 mins')}
                    className="sf-inp min-h-[42px] text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  {tx(
                    isEn,
                    'الحد الأدنى للطلب للتوصيل المجاني (اختياري)',
                    'Minimum Order for Free Delivery (optional)'
                  )}
                </label>
                <input
                  type="number"
                  min={0}
                  value={editFreeDeliveryMinOrder}
                  onChange={(e) => setEditFreeDeliveryMinOrder(e.target.value)}
                  placeholder={tx(
                    isEn,
                    'مثال: 200 (لو الطلب فوق 200 جنيه التوصيل مجاني)',
                    'e.g. 200 (free delivery on orders above 200)'
                  )}
                  className="sf-inp min-h-[42px] text-sm tabular-nums"
                />
              </div>

              {/* Delivery fee by area */}
              <div className="rounded-2xl border border-[#86EFAC] dark:border-[#2C3D32] bg-[#FFFFFF] dark:bg-[#18231C] p-3 space-y-2.5">
                <div className="font-extrabold text-sm text-[#14532D] dark:text-[#BBF7D0]">
                  {tx(isEn, 'سعر التوصيل حسب المنطقة', 'Delivery fee by area')}
                </div>
                <label className="flex items-center gap-2 rounded-xl bg-[#DCFCE7] dark:bg-[#173323] px-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editDeliveryByArea}
                    onChange={(e) => setEditDeliveryByArea(e.target.checked)}
                    className="w-4 h-4 accent-[#15803D]"
                  />
                  <span className="text-xs font-extrabold">
                    {tx(isEn, 'سعر التوصيل على حسب المنطقة (من غير سعر ثابت)', 'Delivery fee depends on the area (no fixed fee)')}
                  </span>
                </label>
                <p className="text-[11px] font-semibold opacity-70">
                  {tx(isEn, 'اختار المحافظة وهتظهر المناطق اللي حواليك، حدد سعر كل منطقة. العميل هيختار منطقته وقت الطلب والسعر يتغير لوحده. لو مفيش مناطق مضافة هيتحسب السعر العادي فوق.', 'Pick your governorate, set a price per area. Customers choose their area at checkout. With no areas the normal fee above applies.')}
                </p>
                <select
                  value={editGovernorate}
                  onChange={(e) => setEditGovernorate(e.target.value)}
                  className="sf-inp min-h-[42px] text-sm"
                >
                  <option value="">{tx(isEn, 'اختر المحافظة', 'Choose governorate')}</option>
                  {EGYPT_GOVERNORATES.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
                {editGovernorate && (
                  <div className="flex flex-wrap gap-1.5">
                    {(EGYPT_AREAS[editGovernorate] || [])
                      .filter((n) => !editAreas.some((a) => a.name === n))
                      .map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setEditAreas((prev) => [...prev, { name: n, fee: String(Number(editDeliveryFee) || 0) }])}
                          className="sf-chip px-2.5 py-1 text-xs"
                        >
                          + {n}
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => {
                        const names = EGYPT_AREAS[editGovernorate] || [];
                        setEditAreas((prev) => [
                          ...prev,
                          ...names.filter((n) => !prev.some((a) => a.name === n)).map((n) => ({ name: n, fee: String(Number(editDeliveryFee) || 0) })),
                        ]);
                      }}
                      className="sf-chip-on px-2.5 py-1 text-xs"
                    >
                      {tx(isEn, 'إضافة كل المناطق', 'Add all areas')}
                    </button>
                  </div>
                )}
                {editAreas.length > 0 && (
                  <div className="space-y-1.5">
                    {editAreas.map((a, i) => (
                      <div key={a.name + i} className="flex items-center gap-2">
                        <div className="flex-1 text-sm font-bold">{a.name}</div>
                        <input
                          type="number"
                          min={0}
                          value={a.fee}
                          onChange={(e) =>
                            setEditAreas((prev) => prev.map((x, j) => (j === i ? { ...x, fee: e.target.value } : x)))
                          }
                          className="sf-inp w-24 min-h-[38px] text-sm tabular-nums"
                          placeholder="0"
                        />
                        <span className="text-xs font-bold opacity-70">{tx(isEn, 'جنيه', 'EGP')}</span>
                        <button
                          type="button"
                          onClick={() => setEditAreas((prev) => prev.filter((_, j) => j !== i))}
                          className="w-8 h-8 rounded-lg bg-[#FEE2E2] text-[#B91C1C] font-black text-sm"
                          aria-label="remove"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newAreaName}
                    onChange={(e) => setNewAreaName(e.target.value)}
                    placeholder={tx(isEn, 'منطقة تانية (اكتب اسمها)', 'Another area (type name)')}
                    className="sf-inp min-h-[38px] text-sm flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const n = newAreaName.trim();
                      if (!n || editAreas.some((a) => a.name === n)) return;
                      setEditAreas((prev) => [...prev, { name: n, fee: String(Number(editDeliveryFee) || 0) }]);
                      setNewAreaName('');
                    }}
                    className="sf-btn-mint px-3 text-xs"
                  >
                    {tx(isEn, 'إضافة', 'Add')}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setEditRequireWa((v) => !v)}
                className={`w-full px-3 py-2.5 rounded-xl text-xs font-extrabold text-start transition-colors ${
                  editRequireWa ? 'bg-[#15803D] text-white' : 'bg-[#FFFFFF] dark:bg-[#18231C] border border-[#CFE3D5] dark:border-[#2C3D32]'
                }`}
              >
                {tx(isEn, 'تأكيد الطلب بعد ما العميل يبعت رسالة الواتساب (واتساب بيفتح تلقائي دايماً لو في رقم)', 'Confirm the order after the WhatsApp message is sent (WhatsApp always opens automatically when a number is set)')}: {editRequireWa ? 'ON' : 'OFF'}
              </button>

              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold">
                  {tx(isEn, 'رقم فودافون كاش (يظهر للعميل لما يختار الدفع بفودافون كاش)', 'Vodafone Cash number (shown to customers who pay by Vodafone Cash)')}
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  dir="ltr"
                  value={editVfc}
                  onChange={(e) => setEditVfc(e.target.value)}
                  placeholder="01xxxxxxxxx"
                  className="sf-inp"
                />
                <p className="text-[11px] font-semibold opacity-70">
                  {tx(isEn, 'طلبات فودافون كاش بتفضل "في انتظار الدفع" لحد ما تدوس تأكيد بعد ما الفلوس توصلك.', 'Vodafone Cash orders stay "awaiting payment" until you confirm the money arrived.')}
                </p>
              </div>

              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSaveDeliveryOnly()}
                className="sf-btn-primary w-full min-h-[42px] text-xs"
              >
                {savingSettings
                  ? tx(isEn, 'جاري الحفظ...', 'Saving...')
                  : tx(isEn, 'حفظ اعدادات التوصيل', 'Save Delivery Settings')}
              </button>
              {deliverySavedToast && (
                <div className="text-xs font-extrabold text-[#15803D] dark:text-[#4ADE80] text-center">
                  {deliverySavedToast}
                </div>
              )}
            </div>

            {/* Fees & Taxes (All OFF by default) */}
            <div className="rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#F6FBF7] dark:bg-[#0F1712] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-extrabold text-sm">
                  {tx(isEn, 'الرسوم والضرائب (معطلة افتراضياً)', 'Fees & Taxes (OFF by default)')}
                </h4>
                <span className="text-[11px] font-bold text-[#15803D]">
                  {tx(isEn, 'سعر الأكل + التوصيل = الإجمالي', 'Subtotal + Delivery = Total')}
                </span>
              </div>

              {forceZeroFeesGlobally && (
                <div className="rounded-xl bg-[#FEF9C3] border border-[#FACC15] px-3 py-2 text-[11px] font-extrabold text-[#14201A]">
                  {tx(
                    isEn,
                    'تنبيه: تم إلغاء جميع الرسوم والضرائب لكل المطاعم على مستوى المنصة من لوحة الأدمن.',
                    'Note: All fees & taxes are globally disabled across the platform by Admin.'
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 text-xs font-bold py-1">
                <span>{tx(isEn, 'تفعيل رسوم الخدمة', 'Enable Service Fee')}</span>
                <div className="flex items-center gap-2">
                  {editEnableServiceFee && (
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={editServiceFeePct}
                      onChange={(e) => setEditServiceFeePct(e.target.value)}
                      placeholder="%"
                      className="w-16 px-2 py-1 rounded-xl border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#FFFFFF] dark:bg-[#18231C] text-center tabular-nums"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setEditEnableServiceFee((v) => !v)}
                    className={`px-3 py-1 rounded-full text-[11px] font-extrabold ${
                      editEnableServiceFee
                        ? 'bg-[#15803D] text-white'
                        : 'bg-[#FFFFFF] border border-[#CFE3D5] text-[#4B5B52]'
                    }`}
                  >
                    {editEnableServiceFee ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs font-bold py-1">
                <span>{tx(isEn, 'تفعيل الضريبة / VAT', 'Enable VAT / Tax')}</span>
                <div className="flex items-center gap-2">
                  {editEnableVat && (
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={editVatPct}
                      onChange={(e) => setEditVatPct(e.target.value)}
                      placeholder="%"
                      className="w-16 px-2 py-1 rounded-xl border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#FFFFFF] dark:bg-[#18231C] text-center tabular-nums"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setEditEnableVat((v) => !v)}
                    className={`px-3 py-1 rounded-full text-[11px] font-extrabold ${
                      editEnableVat
                        ? 'bg-[#15803D] text-white'
                        : 'bg-[#FFFFFF] border border-[#CFE3D5] text-[#4B5B52]'
                    }`}
                  >
                    {editEnableVat ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs font-bold py-1">
                <span>{tx(isEn, 'تفعيل رسوم التغليف', 'Enable Packaging Fee')}</span>
                <div className="flex items-center gap-2">
                  {editEnablePackagingFee && (
                    <input
                      type="number"
                      min={0}
                      value={editPackagingFee}
                      onChange={(e) => setEditPackagingFee(e.target.value)}
                      placeholder={tx(isEn, 'ج', 'EGP')}
                      className="w-16 px-2 py-1 rounded-xl border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#FFFFFF] dark:bg-[#18231C] text-center tabular-nums"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setEditEnablePackagingFee((v) => !v)}
                    className={`px-3 py-1 rounded-full text-[11px] font-extrabold ${
                      editEnablePackagingFee
                        ? 'bg-[#15803D] text-white'
                        : 'bg-[#FFFFFF] border border-[#CFE3D5] text-[#4B5B52]'
                    }`}
                  >
                    {editEnablePackagingFee ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">
                {tx(isEn, 'اسم النشاط', 'Restaurant Name')}
              </label>
              <input
                type="text"
                value={editNameAr}
                onChange={(e) => setEditNameAr(e.target.value)}
                className="sf-inp"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">
                  {tx(isEn, 'رقم واتساب الطلبات', 'Orders WhatsApp Number')}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={editWhatsapp}
                  onChange={(e) => setEditWhatsapp(e.target.value)}
                  placeholder="01xxxxxxxxx"
                  className="sf-inp"
                />
                {!editWhatsapp.trim() && (
                  <p className="text-[11px] font-bold mt-1 text-[#B45309]">
                    {tx(isEn, 'ضيف رقم واتساب مطعمك هنا عشان الطلبات توصلك.', 'Add your restaurant WhatsApp number so orders reach you.')}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">
                  {tx(isEn, 'العنوان', 'Address')}
                </label>
                <input
                  type="text"
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="sf-inp"
                />
              </div>
            </div>

            {/* Template Switcher + Live Preview */}
            <div className="space-y-2.5 pt-1">
              <label className="block text-xs font-extrabold">
                {tx(isEn, 'شكل وقالب المنيو', 'Menu Template & Live Preview')}
              </label>
              <MenuTemplateShowcase
                selectedTemplate={editTemplate}
                activeShopTemplate={normalizeMenuTemplateId(shop.menuTemplate)}
                onSelectTemplate={setEditTemplate}
                onPreviewMyStore={(tpl) =>
                  openTemplatePreview(tpl, editThemeColor, editThemeMode)
                }
                onActivateTemplate={(tpl) =>
                  void activateTemplate(tpl, {
                    themeColor: editThemeColor,
                    themeMode: editThemeMode,
                  })
                }
                activatingTemplate={Boolean(activatingTemplateId)}
                onTryDemo={
                  onTryDemoWithStyle
                    ? (tpl) => handleLaunchDemoWithStyle(tpl, editThemeColor, editThemeMode)
                    : undefined
                }
                themeColor={editThemeColor}
                themeMode={editThemeMode}
                shopName={editNameAr || displayShopName}
                logoUrl={editLogoUrl}
                showLogoOnItems={editShowLogoOnItems}
                coverImage={editCoverImage}
                isEn={isEn}
                sampleItemName={sortedProducts[0]?.name}
                sampleItemCategory={sortedProducts[0]?.category}
                sampleItemPrice={sortedProducts[0]?.price}
              />
            </div>

            {/* Color Picker + Display Mode */}
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold">
                  {tx(isEn, 'لون الهوية', 'Brand Accent Color')}
                </label>
                <div className="flex flex-wrap gap-2">
                  {['أخضر', 'برتقالي', 'أحمر', 'أزرق مخضر', 'أسود', 'لون آخر'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditThemeColor(c)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 ${
                        editThemeColor === c
                          ? 'border-[#15803D] bg-[#DCFCE7] dark:bg-[#173323] text-[#14532D] dark:text-[#BBF7D0]'
                          : 'border-[#CFE3D5] dark:border-[#2C3D32]'
                      }`}
                    >
                      <span
                        style={{ backgroundColor: getShopThemeHex(c) }}
                        className="w-3 h-3 rounded-full"
                      />
                      {translateThemeColor(c, isEn)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#F6FBF7] dark:bg-[#0F1712] px-4 py-2.5">
                <span className="text-xs font-extrabold">
                  {tx(isEn, 'مظهر عرض المنيو للعملاء', 'Public Menu Display Mode')}
                </span>
                <div className="inline-flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditThemeMode('light')}
                    className={`${
                      editThemeMode === 'light' ? 'sf-chip-on' : 'sf-chip'
                    } px-3 py-1 text-xs inline-flex items-center gap-1`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    {tx(isEn, 'فاتح', 'Light')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditThemeMode('dark')}
                    className={`${
                      editThemeMode === 'dark' ? 'sf-chip-on' : 'sf-chip'
                    } px-3 py-1 text-xs inline-flex items-center gap-1`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    {tx(isEn, 'داكن', 'Dark')}
                  </button>
                </div>
              </div>
            </div>

            {/* Brand Logo Editor */}
            <div className="rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#F6FBF7] dark:bg-[#0F1712] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold">
                  {tx(isEn, 'لوجو المطعم على الأصناف', 'Store Logo on Dish Cards')}
                </span>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleLogoUpload(e)}
                  className="hidden"
                />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="sf-btn-primary min-h-[36px] px-3 text-xs"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    {editLogoUrl ? tx(isEn, 'تغيير', 'Change') : tx(isEn, 'رفع لوجو', 'Upload Logo')}
                  </button>
                  {editLogoUrl && (
                    <button
                      type="button"
                      onClick={() => setEditLogoUrl('')}
                      className="sf-btn min-h-[36px] px-2.5 text-xs"
                    >
                      {tx(isEn, 'حذف', 'Remove')}
                    </button>
                  )}
                </div>
              </div>
              {logoError && <p className="text-xs font-bold text-amber-800">{logoError}</p>}
              {editLogoUrl && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <img loading="lazy" decoding="async"
                      src={editLogoUrl}
                      alt={tx(isEn, 'شعار', 'Logo')}
                      className="w-9 h-9 rounded-full object-cover border border-white bg-white shadow-xs"
                    />
                    <span className="text-xs font-semibold">
                      {tx(isEn, 'شارة دائرية على زاوية كل صنف', 'Circular badge on each item corner')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditShowLogoOnItems((v) => !v)}
                    className={`px-3 py-1 rounded-full text-xs font-bold ${
                      editShowLogoOnItems
                        ? 'bg-[#15803D] text-white'
                        : 'bg-[#FFFFFF] border border-[#CFE3D5]'
                    }`}
                  >
                    {editShowLogoOnItems ? tx(isEn, 'مفعل', 'Active') : tx(isEn, 'متوقف', 'Paused')}
                  </button>
                </div>
              )}
            </div>

            {/* Restaurant Cover */}
            <div className="rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#F6FBF7] dark:bg-[#0F1712] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold">
                    {tx(isEn, 'خلفية المطعم (ورا الاسم واللوجو)', 'Store Cover Banner')}
                  </div>
                  <div className="text-[11px] font-medium text-[#4B5B52] dark:text-[#A3B5AA]">
                    {tx(
                      isEn,
                      'صورة تظهر خلف اسم مطعمك واللوجو في أعلى المنيو',
                      'Displayed behind your logo & name at the top of the menu'
                    )}
                  </div>
                </div>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleCoverUpload(e)}
                  className="hidden"
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="sf-btn-primary min-h-[36px] px-3 text-xs"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    {editCoverImage
                      ? tx(isEn, 'تغيير', 'Change')
                      : tx(isEn, 'رفع خلفية', 'Upload Cover')}
                  </button>
                  {editCoverImage && (
                    <button
                      type="button"
                      onClick={() => setEditCoverImage('')}
                      className="sf-btn min-h-[36px] px-2.5 text-xs"
                    >
                      {tx(isEn, 'حذف', 'Remove')}
                    </button>
                  )}
                </div>
              </div>
              {coverError && <p className="text-xs font-bold text-amber-800">{coverError}</p>}
              <div className="relative h-24 rounded-2xl overflow-hidden border border-[#CFE3D5] dark:border-[#2C3D32] flex items-end p-3">
                {editCoverImage ? (
                  <>
                    <img loading="lazy" decoding="async"
                      src={editCoverImage}
                      alt={tx(isEn, 'خلفية المطعم', 'Restaurant Cover')}
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-slate-950/15" />
                  </>
                ) : (
                  <div
                    style={{ backgroundColor: `${getShopThemeHex(editThemeColor)}18` }}
                    className="absolute inset-0"
                  />
                )}
                <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                  {editLogoUrl ? (
                    <img loading="lazy" decoding="async"
                      src={editLogoUrl}
                      alt={tx(isEn, 'شعار', 'Logo')}
                      className="w-10 h-10 rounded-xl object-cover border-2 border-white bg-white shadow-xs shrink-0"
                    />
                  ) : (
                    <div
                      style={{ backgroundColor: getShopThemeHex(editThemeColor) }}
                      className="w-10 h-10 rounded-xl text-white font-extrabold text-sm flex items-center justify-center shrink-0"
                    >
                      {(editNameAr || 'م').trim().slice(0, 1)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div
                      className={`font-extrabold text-xs truncate ${
                        editCoverImage ? 'text-white' : 'text-[#14201A] dark:text-[#E8F2EB]'
                      }`}
                    >
                      {editNameAr || displayShopName}
                    </div>
                    <div
                      className={`text-[10px] font-bold ${
                        editCoverImage ? 'text-[#BBF7D0]' : 'text-[#15803D]'
                      }`}
                    >
                      {tx(isEn, 'معاينة الخلفية واللوجو', 'Cover & Logo Preview')}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Social Media + Google Maps + Google Ads Integration */}
            <div className="rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#F6FBF7] dark:bg-[#0F1712] p-4 space-y-3">
              <div className="font-extrabold text-sm flex items-center gap-2 text-[#14532D] dark:text-[#BBF7D0]">
                <Share2 className="w-4 h-4 text-[#15803D]" />
                {tx(isEn, 'ربط منصات التواصل والموقع الجغرافي', 'Social Platforms & Google Maps Location')}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold mb-1">
                    {tx(isEn, 'رابط صفحة Facebook', 'Facebook URL')}
                  </label>
                  <input
                    type="text"
                    inputMode="url"
                    dir="ltr"
                    value={editFacebookUrl}
                    onChange={(e) => setEditFacebookUrl(e.target.value)}
                    placeholder="https://facebook.com/yourpage"
                    className="sf-inp min-h-[40px] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1">
                    {tx(isEn, 'رابط حساب Instagram', 'Instagram URL')}
                  </label>
                  <input
                    type="text"
                    inputMode="url"
                    dir="ltr"
                    value={editInstagramUrl}
                    onChange={(e) => setEditInstagramUrl(e.target.value)}
                    placeholder="https://instagram.com/youraccount"
                    className="sf-inp min-h-[40px] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1">
                    {tx(isEn, 'رابط حساب TikTok', 'TikTok URL')}
                  </label>
                  <input
                    type="text"
                    inputMode="url"
                    dir="ltr"
                    value={editTiktokUrl}
                    onChange={(e) => setEditTiktokUrl(e.target.value)}
                    placeholder="https://www.tiktok.com/@youraccount"
                    className="sf-inp min-h-[40px] text-xs"
                  />
                  <div className="text-[10px] font-bold opacity-70 mt-1">
                    {tx(isEn, 'اكتب اللينك كامل أو @اسم الحساب', 'Full link or @handle')}
                  </div>
                </div>
              </div>
              <div className="pt-2 border-t border-[#CFE3D5] dark:border-[#2C3D32] space-y-2" data-testid="branches-editor">
                <div className="font-extrabold text-xs text-[#14532D] dark:text-[#BBF7D0]">
                  {tx(isEn, 'الفروع (تظهر للزبون في المنيو)', 'Branches (shown to customers on the menu)')}
                </div>
                {editBranches.map((b, i) => (
                  <div key={i} className="rounded-xl border border-[#CFE3D5] dark:border-[#2C3D32] p-2 space-y-1.5">
                    <div className="flex gap-1.5">
                      <input
                        value={b.name || ''}
                        onChange={(e) => setEditBranches((prev) => prev.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                        placeholder={tx(isEn, 'اسم الفرع', 'Branch name')}
                        className="sf-inp min-h-[40px] text-xs flex-1"
                      />
                      <button
                        type="button"
                        onClick={() => setEditBranches((prev) => prev.filter((_, j) => j !== i))}
                        className="px-3 rounded-lg border border-red-300 text-red-600 text-xs font-extrabold"
                      >
                        {tx(isEn, 'حذف', 'Remove')}
                      </button>
                    </div>
                    <input
                      value={b.city || ''}
                      onChange={(e) => setEditBranches((prev) => prev.map((x, j) => (j === i ? { ...x, city: e.target.value } : x)))}
                      placeholder={tx(isEn, 'المدينة', 'City')}
                      className="sf-inp min-h-[40px] text-xs w-full"
                    />
                    <input
                      value={b.address || ''}
                      onChange={(e) => setEditBranches((prev) => prev.map((x, j) => (j === i ? { ...x, address: e.target.value } : x)))}
                      placeholder={tx(isEn, 'العنوان', 'Address')}
                      className="sf-inp min-h-[40px] text-xs w-full"
                    />
                    <input
                      dir="ltr"
                      value={b.googleMapsUrl || ''}
                      onChange={(e) => setEditBranches((prev) => prev.map((x, j) => (j === i ? { ...x, googleMapsUrl: e.target.value } : x)))}
                      placeholder="https://maps.google.com/..."
                      className="sf-inp min-h-[40px] text-xs w-full"
                    />
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setEditBranches((prev) => [...prev, { name: '' }])}
                  className="w-full min-h-[40px] rounded-xl border border-dashed border-[#15803D] text-[#15803D] text-xs font-extrabold"
                >
                  {tx(isEn, '+ أضف فرع', '+ Add branch')}
                </button>
                <div className="text-[11px] opacity-70">
                  {tx(isEn, 'لما يكون عندك فرعين أو أكتر بيظهر اختيار الفرع للزبون أعلى المنيو. اضغط حفظ بعد التعديل.', 'With 2+ branches customers see a branch picker above the menu. Press save after editing.')}
                </div>
              </div>
              <div className="pt-2 border-t border-[#CFE3D5] dark:border-[#2C3D32] space-y-2">
                <div className="font-extrabold text-xs flex items-center gap-1.5 text-[#14532D] dark:text-[#BBF7D0]">
                  <MapPin className="w-3.5 h-3.5 text-[#15803D]" />
                  {tx(isEn, 'تحديد موقع المطعم على الخريطة', 'Pin Restaurant Location on Map')}
                </div>
                <StoreLocationPicker
                  latitude={editLatitude}
                  longitude={editLongitude}
                  googleMapsUrl={editGoogleMapsUrl}
                  shopName={editNameAr || displayShopName}
                  city={editCity}
                  address={editAddress}
                  isEn={isEn}
                  heightClass="h-52"
                  onChange={(next) => {
                    setEditLatitude(next.latitude);
                    setEditLongitude(next.longitude);
                    setEditGoogleMapsUrl(next.googleMapsUrl);
                  }}
                />
              </div>

              <div className="pt-2 border-t border-[#CFE3D5] dark:border-[#2C3D32] space-y-2">
                <div className="font-extrabold text-xs flex items-center gap-1.5 text-[#14532D] dark:text-[#BBF7D0]">
                  <TrendingUp className="w-3.5 h-3.5 text-[#15803D]" />
                  {tx(isEn, 'تتبع حملات إعلانات جوجل (Google Ads Ready)', 'Google Ads Conversion Tracking (Optional)')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    dir="ltr"
                    value={editGoogleAdsId}
                    onChange={(e) => setEditGoogleAdsId(e.target.value)}
                    placeholder="Google Ads ID (e.g. AW-123456789)"
                    className="sf-inp min-h-[38px] text-xs"
                  />
                  <input
                    type="text"
                    dir="ltr"
                    value={editGoogleAdsConversionLabel}
                    onChange={(e) => setEditGoogleAdsConversionLabel(e.target.value)}
                    placeholder={tx(isEn, 'تسمية التحويل (Conversion Label)', 'Conversion Label (optional)')}
                    className="sf-inp min-h-[38px] text-xs"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="sf-btn-primary w-full text-sm"
            >
              {savingSettings
                ? tx(isEn, 'جاري الحفظ...', 'Saving...')
                : tx(isEn, 'حفظ التعديلات', 'Save Changes')}
            </button>
          </form>
        </div>
      )}

      {/* Quick Design & Templates Studio Modal */}
      {designModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14201A]/55 backdrop-blur-xs">
          <div className="sf-card max-w-xl w-full max-h-[92vh] flex flex-col justify-between p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#CFE3D5] dark:border-[#2C3D32]">
              <div className="flex items-center gap-2">
                <Palette style={{ color: getShopThemeHex(editThemeColor) }} className="w-5 h-5" />
                <h3 className="text-lg font-extrabold">
                  {tx(isEn, 'استوديو قوالب ومظهر المنيو', 'Menu Template & Theme Studio')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDesignModalOpen(false)}
                className="sf-btn min-h-[36px] w-9 px-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-4 flex-1 pe-1">
              <MenuTemplateShowcase
                selectedTemplate={editTemplate}
                activeShopTemplate={normalizeMenuTemplateId(shop.menuTemplate)}
                onSelectTemplate={setEditTemplate}
                onPreviewMyStore={(tpl) =>
                  openTemplatePreview(tpl, editThemeColor, editThemeMode)
                }
                onActivateTemplate={(tpl) =>
                  void activateTemplate(tpl, {
                    themeColor: editThemeColor,
                    themeMode: editThemeMode,
                  })
                }
                activatingTemplate={Boolean(activatingTemplateId)}
                onTryDemo={
                  onTryDemoWithStyle
                    ? (tpl) => handleLaunchDemoWithStyle(tpl, editThemeColor, editThemeMode)
                    : undefined
                }
                themeColor={editThemeColor}
                themeMode={editThemeMode}
                shopName={displayShopName}
                logoUrl={shop.logoUrl || ''}
                showLogoOnItems={Boolean(shop.showLogoOnItems)}
                coverImage={shop.coverImage || ''}
                isEn={isEn}
                sampleItemName={sortedProducts[0]?.name}
                sampleItemCategory={sortedProducts[0]?.category}
                sampleItemPrice={sortedProducts[0]?.price}
              />

              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold">
                  {tx(isEn, 'لون الهوية الرئيسي في المنيو', 'Menu Brand Accent Color')}
                </label>
                <div className="flex flex-wrap gap-2">
                  {['أخضر', 'برتقالي', 'أحمر', 'أزرق مخضر', 'أسود', 'لون آخر'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditThemeColor(c)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer ${
                        editThemeColor === c
                          ? 'border-[#15803D] bg-[#DCFCE7] dark:bg-[#173323] text-[#14532D] dark:text-[#BBF7D0]'
                          : 'border-[#CFE3D5] dark:border-[#2C3D32]'
                      }`}
                    >
                      <span
                        style={{ backgroundColor: getShopThemeHex(c) }}
                        className="w-3 h-3 rounded-full"
                      />
                      {translateThemeColor(c, isEn)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#F6FBF7] dark:bg-[#0F1712] px-4 py-2.5">
                <span className="text-xs font-extrabold">
                  {tx(isEn, 'وضع إضاءة المنيو للعملاء', 'Menu Lighting Mode')}
                </span>
                <div className="inline-flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditThemeMode('light')}
                    className={`${
                      editThemeMode === 'light' ? 'sf-chip-on' : 'sf-chip'
                    } px-3 py-1 text-xs inline-flex items-center gap-1`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    {tx(isEn, 'فاتح', 'Light')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditThemeMode('dark')}
                    className={`${
                      editThemeMode === 'dark' ? 'sf-chip-on' : 'sf-chip'
                    } px-3 py-1 text-xs inline-flex items-center gap-1`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    {tx(isEn, 'داكن', 'Dark')}
                  </button>
                </div>
              </div>

              {designSavedToast && (
                <div className="rounded-2xl bg-[#DCFCE7] dark:bg-[#173323] border border-[#86EFAC] dark:border-[#2C3D32] px-4 py-2.5 text-xs font-extrabold text-[#14532D] dark:text-[#BBF7D0] text-center">
                  {designSavedToast}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-[#CFE3D5] dark:border-[#2C3D32] flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => openTemplatePreview(editTemplate, editThemeColor, editThemeMode)}
                className="sf-btn min-h-[44px] px-3.5 text-xs sm:text-sm whitespace-nowrap"
              >
                <Eye className="w-4 h-4 shrink-0" />
                {tx(isEn, 'معاينة القالب', 'Preview Template')}
              </button>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSaveDesignOnly()}
                className="sf-btn-primary flex-1 min-h-[44px] text-xs sm:text-sm whitespace-nowrap"
              >
                <Check className="w-4 h-4 shrink-0" />
                {savingSettings
                  ? tx(isEn, 'جاري التفعيل...', 'Applying...')
                  : tx(isEn, 'تفعيل القالب', 'Activate Template')}
              </button>
              {onTryDemoWithStyle && (
                <button
                  type="button"
                  onClick={() =>
                    handleLaunchDemoWithStyle(editTemplate, editThemeColor, editThemeMode)
                  }
                  className="sf-btn-mint min-h-[44px] px-3.5 text-xs sm:text-sm whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  {tx(isEn, 'تجربة المنيو التجريبي', 'Try Demo Menu')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reports Modal */}
      {/* Inventory & Recipes (Phase 1 of restaurant management) */}
      {inventoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#14201A]/50 backdrop-blur-xs">
          <InventoryPanel shop={shop} products={products} onClose={() => setInventoryModalOpen(false)} />
        </div>
      )}

      {reportsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14201A]/50 backdrop-blur-xs">
          <div className="sf-card max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">{tx(isEn, 'ملخص التقارير', 'Reports Summary')}</h3>
              <button
                type="button"
                onClick={() => setReportsModalOpen(false)}
                className="sf-btn min-h-[36px] w-9 px-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-sm font-bold">
              <div className="flex justify-between p-3 rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32]">
                <span>{tx(isEn, 'إجمالي الطلبات', 'Total Orders')}</span>
                <span className="tabular-nums">{orders.length}</span>
              </div>
              <div className="flex justify-between p-3 rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32]">
                <span>{tx(isEn, 'طلبات الكاشير', 'Cashier POS Orders')}</span>
                <span className="tabular-nums">
                  {orders.filter((o) => o.source === 'cashier').length}
                </span>
              </div>
              <div className="flex justify-between p-3 rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32]">
                <span>{tx(isEn, 'طلبات المنيو', 'Online Menu Orders')}</span>
                <span className="tabular-nums">
                  {orders.filter((o) => o.source === 'menu').length}
                </span>
              </div>
              <div className="flex justify-between p-3 rounded-2xl bg-[#DCFCE7] dark:bg-[#173323]">
                <span>{tx(isEn, 'إجمالي المبيعات', 'Total Sales')}</span>
                <span className="text-[#15803D] dark:text-[#BBF7D0] tabular-nums">
                  {formatMoney(todaySales, shop.country)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Menu Analytics Modal: how many opened the menu, how many ordered */}
      {analyticsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14201A]/50 backdrop-blur-xs"
          onClick={() => setAnalyticsModalOpen(false)}
        >
          <div
            className="sf-card max-w-md w-full p-5 sm:p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">{tx(isEn, 'إحصائيات المنيو', 'Menu Analytics')}</h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAnalyticsRefresh((n) => n + 1)}
                  className="sf-btn min-h-[36px] px-2.5 text-xs"
                  aria-label={tx(isEn, 'تحديث', 'Refresh')}
                >
                  <Loader2 className={`w-3.5 h-3.5 ${analyticsBusy ? 'animate-spin' : ''}`} />
                  {tx(isEn, 'تحديث', 'Refresh')}
                </button>
                <button
                  type="button"
                  onClick={() => setAnalyticsModalOpen(false)}
                  className="sf-btn min-h-[36px] w-10 shrink-0 px-0"
                  aria-label={tx(isEn, 'إغلاق', 'Close')}
                >
                  <X className="h-4 w-4 shrink-0" />
                </button>
              </div>
            </div>

            {!analytics && analyticsAuthFailed ? (
              <div className="rounded-2xl border border-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1414] dark:border-[#7F1D1D] p-3 space-y-2">
                <div className="text-[11px] font-bold leading-relaxed text-[#991B1B] dark:text-[#FCA5A5]">
                  {tx(
                    isEn,
                    'السيرفر رفض جلسة المتجر، فالأرقام مش هتظهر غير لما تسجل دخول تاني. التحديث لوحده مش هيفيد.',
                    'The server refused the shop session, so the numbers stay hidden until you sign in again. Refresh alone cannot fix it.'
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const slug = String((shop as unknown as { storeSlug?: string }).storeSlug || shop.id || '');
                    window.location.assign(slug ? `/login?owner=${encodeURIComponent(slug)}` : '/login');
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B91C1C] px-4 text-xs font-black text-white"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  {tx(isEn, 'انتهت الجلسة · سجل دخول تاني', 'Session ended · sign in again')}
                </button>
              </div>
            ) : !analytics && analyticsError ? (
              <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] dark:bg-[#2A2410] dark:border-[#5A4A16] p-2.5 text-[11px] font-bold leading-relaxed text-[#92400E] dark:text-[#FCD34D]">
                {tx(
                  isEn,
                  'مقدرناش نجيب الأرقام دلوقتي، فالأرقام اللي تحت بتظهر صفر لحد ما التحميل يرجع. اضغط «تحديث».',
                  'Could not load the numbers right now, so the numbers below show zero until loading works. Tap Refresh.'
                )}
              </div>
            ) : null}

            {analyticsView ? (
              <>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32] p-2.5 space-y-0.5">
                    <div className="text-[10px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                      {tx(isEn, 'فتحوا المنيو', 'Menu opens')}
                    </div>
                    <div className="text-xl font-extrabold tabular-nums">{analyticsView.sums.today.views}</div>
                  </div>
                  <div className="rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32] p-2.5 space-y-0.5">
                    <div className="text-[10px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                      {tx(isEn, 'فتحوا صفحة الطلب', 'Order form opened')}
                    </div>
                    <div className="text-xl font-extrabold tabular-nums">{analyticsView.sums.today.intents}</div>
                  </div>
                  <div className="rounded-2xl bg-[#DCFCE7] dark:bg-[#173323] p-2.5 space-y-0.5">
                    <div className="text-[10px] font-bold text-[#14532D] dark:text-[#BBF7D0]">
                      {tx(isEn, 'طلبوا من المنيو', 'Ordered from menu')}
                    </div>
                    <div className="text-xl font-extrabold text-[#15803D] dark:text-[#4ADE80] tabular-nums">
                      {analyticsView.sums.today.orders}
                    </div>
                  </div>
                </div>
                <div className="text-center text-[11px] font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                  {tx(isEn, 'أرقام النهاردة', "Today's numbers")}
                </div>

                <div className="space-y-2 text-sm font-bold">
                  <div className="flex justify-between p-3 rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32]">
                    <span>{tx(isEn, 'آخر ٧ أيام', 'Last 7 days')}</span>
                    <span className="tabular-nums">
                      {tx(
                        isEn,
                        `${analyticsView.sums.d7.views} فتح · ${analyticsView.sums.d7.orders} طلب`,
                        `${analyticsView.sums.d7.views} opens · ${analyticsView.sums.d7.orders} orders`
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between p-3 rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] border border-[#CFE3D5] dark:border-[#2C3D32]">
                    <span>{tx(isEn, 'آخر ٣٠ يوم', 'Last 30 days')}</span>
                    <span className="tabular-nums">
                      {tx(
                        isEn,
                        `${analyticsView.sums.d30.views} فتح · ${analyticsView.sums.d30.orders} طلب`,
                        `${analyticsView.sums.d30.views} opens · ${analyticsView.sums.d30.orders} orders`
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between p-3 rounded-2xl bg-[#DCFCE7] dark:bg-[#173323]">
                    <span>{tx(isEn, 'نسبة الطلب النهاردة', 'Order rate today')}</span>
                    <span className="text-[#15803D] dark:text-[#BBF7D0] tabular-nums">
                      {analyticsView.sums.today.views === 0
                        ? tx(isEn, 'لسه مفيش زيارات النهاردة', 'No visits today yet')
                        : analyticsView.sums.today.orders >= analyticsView.sums.today.views
                          ? tx(isEn, '100%+', '100%+')
                          : `${Math.round((analyticsView.sums.today.orders / analyticsView.sums.today.views) * 100)}%`}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <b className="block text-sm font-extrabold">{tx(isEn, 'آخر ٧ أيام يوماً بيوم', 'Last 7 days, day by day')}</b>
                  {(() => {
                    const last7 = analyticsView.days.slice(-7);
                    const maxViews = Math.max(1, ...last7.map((row) => row.views));
                    return last7.map((row) => {
                      const pct = Math.round((row.views / maxViews) * 100);
                      const label = `${row.d.slice(8, 10)}/${row.d.slice(5, 7)}`;
                      return (
                        <div key={row.d} className="flex items-center gap-2">
                          <span className="w-11 text-[11px] font-bold tabular-nums text-[#4B5B52] dark:text-[#A3B5AA]">{label}</span>
                          <div className="flex-1 h-3 rounded-full bg-[#E7F1EA] dark:bg-[#173323] overflow-hidden">
                            <div style={{ width: `${pct}%` }} className="h-full rounded-full bg-[#15803D]" />
                          </div>
                          <span className="w-24 text-[11px] font-extrabold tabular-nums text-end">
                            {tx(isEn, `${row.views} فتح · ${row.orders} طلب`, `${row.views} opens · ${row.orders} orders`)}
                          </span>
                        </div>
                      );
                    });
                  })()}
                </div>

                <p className="text-[11px] font-bold leading-relaxed text-[#4B5B52] dark:text-[#A3B5AA]">
                  {!analytics
                    ? tx(
                        isEn,
                        'الأرقام دي مؤقتة لحد ما التحميل يرجع.',
                        'These numbers are temporary until loading works.'
                      )
                    : analyticsView.viewsSince
                    ? tx(
                        isEn,
                        `عداد فتح المنيو بدأ يوم ${analyticsView.viewsSince.slice(8, 10)}/${analyticsView.viewsSince.slice(5, 7)}. الطلبات بتتحسب من طلبات المنيو بس، من غير طلبات الكاشير.`,
                        `Menu-open counting started on ${analyticsView.viewsSince.slice(8, 10)}/${analyticsView.viewsSince.slice(5, 7)}. Orders here are menu orders only, cashier sales are not counted.`
                      )
                    : tx(
                        isEn,
                        'لسه محدش فتح المنيو من ساعة ما العداد اشتغل. الأرقام بتظهر أول ما حد يفتح المنيو.',
                        'Nobody has opened the menu since counting started. Numbers appear as soon as someone opens it.'
                      )}
                </p>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                {analyticsBusy ? (
                  <Loader2 className="w-5 h-5 animate-spin text-[#15803D]" />
                ) : (
                  <BarChart3 className="w-6 h-6 text-[#4B5B52]" />
                )}
                <span className="text-sm font-bold text-[#4B5B52] dark:text-[#A3B5AA]">
                  {analyticsBusy
                    ? tx(isEn, 'بنحسب الأرقام…', 'Loading the numbers…')
                    : analyticsError || tx(isEn, 'مفيش أرقام للعرض', 'Nothing to show yet')}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subscription Modal (Strictly Admin-only activation via WhatsApp/Gmail) */}
      {subscriptionModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14201A]/50 backdrop-blur-xs">
          <div className="sf-card max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">
                {tx(isEn, 'الاشتراك والتفعيل — Ghazalo', 'Subscription & Activation — Ghazalo')}
              </h3>
              <button
                type="button"
                onClick={() => setSubscriptionModalOpen(false)}
                className="sf-btn min-h-[36px] w-9 px-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-[#DCFCE7] dark:bg-[#173323] border border-[#86EFAC] dark:border-[#2C3D32] rounded-2xl p-4 space-y-1 text-[#14532D] dark:text-[#BBF7D0]">
              <div className="font-extrabold text-sm">
                {tx(isEn, 'الحالة الحالية:', 'Current Status:')}{' '}
                {isPaidSubscription
                  ? tx(
                      isEn,
                      `مفعل حتى تاريخ ${shopAccess.expirationDateFormatted}`,
                      `Active until ${shopAccess.expirationDateFormatted}`
                    )
                  : tx(isEn, 'فترة تجريبية مجانية (48 ساعة)', '48-Hour Free Trial')}
              </div>
              <div className="text-xs font-bold tabular-nums">
                {isPaidSubscription || hoursRemaining > 48
                  ? tx(isEn, `الأيام المتبقية: ${daysRemaining} يوم`, `Days remaining: ${daysRemaining} days`)
                  : tx(isEn, `الساعات المتبقية: ${hoursRemaining} ساعة`, `Hours remaining: ${hoursRemaining} hours`)}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-center">
              <button
                type="button"
                onClick={() => setSelectedSubscriptionPlan('monthly')}
                aria-pressed={selectedSubscriptionPlan === 'monthly'}
                className={`relative rounded-2xl p-3 space-y-1 transition-all cursor-pointer text-center ${
                  selectedSubscriptionPlan === 'monthly'
                    ? 'border-2 border-[#15803D] bg-[#DCFCE7]/70 dark:bg-[#173323] shadow-sm'
                    : 'border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#FFFFFF] dark:bg-[#18231C]'
                }`}
              >
                <div className="flex items-center justify-center gap-1">
                  {selectedSubscriptionPlan === 'monthly' && (
                    <span className="w-4 h-4 rounded-full bg-[#15803D] text-white inline-flex items-center justify-center shrink-0">
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                  <span className="text-xs font-bold">
                    {tx(isEn, 'اشتراك شهري (30 يوم)', 'Monthly Plan (30 days)')}
                  </span>
                </div>
                <div className="text-base font-extrabold text-[#15803D] dark:text-[#4ADE80] tabular-nums">
                  {SUBSCRIPTION_PRICING.MONTHLY_EGP} {tx(isEn, 'جنيه / شهري', 'EGP / mo')}
                </div>
                <div className="inline-block px-2 py-0.5 rounded-full bg-[#F6FBF7] dark:bg-[#0F1712] text-[10px] font-extrabold">
                  {selectedSubscriptionPlan === 'monthly'
                    ? tx(isEn, 'الباقة المحددة', 'Selected')
                    : tx(isEn, 'تفعيل شهري', 'Select Monthly')}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSelectedSubscriptionPlan('yearly')}
                aria-pressed={selectedSubscriptionPlan === 'yearly'}
                className={`relative rounded-2xl p-3 space-y-1 transition-all cursor-pointer text-center ${
                  selectedSubscriptionPlan === 'yearly'
                    ? 'border-2 border-[#15803D] bg-[#14201A] text-white shadow-sm'
                    : 'border border-[#CFE3D5] dark:border-[#2C3D32] bg-[#FFFFFF] dark:bg-[#18231C]'
                }`}
              >
                <div className="flex items-center justify-center gap-1">
                  {selectedSubscriptionPlan === 'yearly' && (
                    <span className="w-4 h-4 rounded-full bg-[#15803D] text-white inline-flex items-center justify-center shrink-0">
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                  <span className="text-xs font-bold">
                    {tx(isEn, 'اشتراك سنوي (365 يوم)', 'Yearly Plan (365 days)')}
                  </span>
                </div>
                <div className="text-base font-extrabold text-[#4ADE80] tabular-nums">
                  <span className="block text-xs font-bold line-through opacity-50">{SUBSCRIPTION_PRICING.YEARLY_LIST_EGP}</span>
                  {SUBSCRIPTION_PRICING.YEARLY_EGP} {tx(isEn, 'جنيه / سنوي', 'EGP / yr')}
                </div>
                <div className="inline-block px-2 py-0.5 rounded-full bg-[#FACC15] text-[#14201A] text-[10px] font-extrabold">
                  {tx(
                    isEn,
                    `وفّر ${SUBSCRIPTION_PRICING.YEARLY_SAVINGS_EGP} جنيه`,
                    `Save ${SUBSCRIPTION_PRICING.YEARLY_SAVINGS_EGP} EGP`
                  )}
                </div>
              </button>
            </div>

            <p className="text-xs font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
              {tx(
                isEn,
                `التفعيل يتم عن طريق الإدارة فقط — لتفعيل ${selectedSubscriptionPlan === 'monthly' ? 'الاشتراك الشهري (600 جنيه / 30 يوم)' : 'الاشتراك السنوي (5000 جنيه / 365 يوم)'}، تواصل مباشرة عبر واتساب أو الجيميل:`,
                `Activation is handled by admin only — to activate (${selectedSubscriptionPlan === 'monthly' ? 'Monthly 600 EGP / 30d' : 'Yearly 5000 EGP / 365d'}), contact us via WhatsApp or Gmail:`
              )}
            </p>
            <div className="space-y-2">
              <a
                href={`https://wa.me/${SUPPORT_CONTACT.WHATSAPP_NUMBER}?text=${encodeURIComponent(
                  `مرحباً إدارة Ghazalo، أرغب في تفعيل ${
                    selectedSubscriptionPlan === 'monthly'
                      ? `الاشتراك الشهري (${SUBSCRIPTION_PRICING.MONTHLY_EGP} جنيه / 30 يوم)`
                      : `الاشتراك السنوي (${SUBSCRIPTION_PRICING.YEARLY_EGP} جنيه / 365 يوم)`
                  } لمطعم ${shop.nameAr} (${storeSlug})`
                )}`}
                target="_blank"
                rel="noreferrer"
                className="sf-btn-primary w-full text-sm"
              >
                <MessageCircle className="w-4 h-4" />
                <span>
                  {tx(isEn, 'تواصل للتفعيل واتساب:', 'Activate via WhatsApp:')}{' '}
                  {SUPPORT_CONTACT.PHONE_DISPLAY}
                </span>
              </a>
              <a
                href={`mailto:${SUPPORT_CONTACT.EMAIL}?subject=${encodeURIComponent(
                  `تفعيل ${selectedSubscriptionPlan === 'monthly' ? 'اشتراك شهري' : 'اشتراك سنوي'} لمتجر ${shop.nameAr}`
                )}`}
                className="sf-btn w-full text-xs text-[#15803D] dark:text-[#BBF7D0]"
              >
                <Mail className="w-4 h-4" />
                <span dir="ltr">{SUPPORT_CONTACT.EMAIL}</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Contact Us Modal */}
      {contactModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14201A]/50 backdrop-blur-xs">
          <div className="sf-card max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">
                {tx(isEn, 'تواصل معانا — خدمة العملاء', 'Contact Support Team')}
              </h3>
              <button
                type="button"
                onClick={() => setContactModalOpen(false)}
                className="sf-btn min-h-[36px] w-9 px-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs font-semibold text-[#4B5B52] dark:text-[#A3B5AA] leading-relaxed">
              {tx(
                isEn,
                'للدعم الفني أو لتفعيل اشتراك مطعمك تواصل مباشرة معنا عبر الواتساب أو الجيميل:',
                'For support or menu subscription activation, contact us directly via WhatsApp or Gmail:'
              )}
            </p>
            <div className="space-y-2.5 rounded-2xl bg-[#F6FBF7] dark:bg-[#0F1712] p-4 border border-[#CFE3D5] dark:border-[#2C3D32] text-xs font-extrabold">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#4B5B52] dark:text-[#A3B5AA]">
                  {tx(isEn, 'رقم الموبايل:', 'Mobile:')}
                </span>
                <span dir="ltr" className="tabular-nums">
                  {SUPPORT_CONTACT.PHONE_DISPLAY}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#4B5B52] dark:text-[#A3B5AA]">
                  {tx(isEn, 'الجيميل:', 'Gmail:')}
                </span>
                <span dir="ltr" className="text-[#15803D] dark:text-[#4ADE80] truncate">
                  {SUPPORT_CONTACT.EMAIL}
                </span>
              </div>
            </div>
            <div className="space-y-2">
              <a
                href={`https://wa.me/${SUPPORT_CONTACT.WHATSAPP_NUMBER}?text=${encodeURIComponent(
                  `مرحباً إدارة Ghazalo، أتواصل بخصوص مطعم ${shop.nameAr} (${storeSlug})`
                )}`}
                target="_blank"
                rel="noreferrer"
                className="sf-btn-primary w-full text-sm"
              >
                <MessageCircle className="w-4 h-4" />
                <span>
                  {tx(isEn, 'فتح واتساب', 'Open WhatsApp')} ({SUPPORT_CONTACT.PHONE_DISPLAY})
                </span>
              </a>
              <a
                href={`mailto:${SUPPORT_CONTACT.EMAIL}?subject=${encodeURIComponent(
                  `تواصل بخصوص متجر ${shop.nameAr}`
                )}`}
                className="sf-btn w-full text-xs text-[#15803D] dark:text-[#BBF7D0]"
              >
                <Mail className="w-4 h-4" />
                <span dir="ltr">{SUPPORT_CONTACT.EMAIL}</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Quick Rename Restaurant Modal */}
      {renameModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14201A]/55 backdrop-blur-xs"
          onClick={() => setRenameModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveQuickRename}
            className="sf-card max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Edit3 className="w-5 h-5 text-[#15803D]" />
                <h3 className="text-lg font-extrabold">
                  {tx(isEn, 'تغيير اسم المطعم', 'Rename Restaurant')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRenameModalOpen(false)}
                className="sf-btn min-h-[36px] w-9 px-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs font-semibold text-[#4B5B52] dark:text-[#A3B5AA]">
              {tx(
                isEn,
                'تقدر تغيّر اسم مطعمك في أي وقت وهيظهر فوراً في المنيو والفواتير ولوحة التحكم.',
                'Update your restaurant name anytime and it syncs immediately across your menu and receipts.'
              )}
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-extrabold mb-1">
                  {tx(isEn, 'اسم المطعم بالعربي', 'Restaurant Name (Arabic)')}
                </label>
                <input
                  type="text"
                  required
                  value={renameArInput}
                  onChange={(e) => setRenameArInput(e.target.value)}
                  placeholder={tx(isEn, 'مثال: مشويات الأصيل', 'Restaurant Arabic Name')}
                  className="sf-inp"
                />
              </div>
              <div>
                <label className="block text-xs font-extrabold mb-1">
                  {tx(isEn, 'اسم المطعم بالإنجليزي (اختياري)', 'Restaurant Name (English - optional)')}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={renameEnInput}
                  onChange={(e) => setRenameEnInput(e.target.value)}
                  placeholder="El Aseel Grill"
                  className="sf-inp text-left"
                />
              </div>
            </div>

            {renameSavedToast && (
              <div className="rounded-2xl bg-[#DCFCE7] dark:bg-[#173323] border border-[#86EFAC] dark:border-[#2C3D32] px-3 py-2 text-xs font-extrabold text-[#14532D] dark:text-[#BBF7D0] text-center">
                {renameSavedToast}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={savingRename || !renameArInput.trim()}
                className="sf-btn-primary flex-1 text-sm"
              >
                {savingRename ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>{tx(isEn, 'حفظ الاسم الجديد', 'Save New Name')}</span>
              </button>
              <button
                type="button"
                onClick={() => setRenameModalOpen(false)}
                className="sf-btn px-4 text-sm"
              >
                {tx(isEn, 'إلغاء', 'Cancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Interactive Map Location Picker Modal */}
      {locationModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14201A]/55 backdrop-blur-xs"
          onClick={() => setLocationModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveLocation}
            className="sf-card max-w-lg w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#CFE3D5] dark:border-[#2C3D32]">
              <div className="flex items-center gap-2">
                <MapPin className="w-5 h-5 text-[#15803D]" />
                <h3 className="text-lg font-extrabold">
                  {tx(isEn, 'تحديد موقع المطعم على الخريطة', 'Pin Restaurant on Google Maps')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLocationModalOpen(false)}
                className="sf-btn min-h-[36px] w-9 px-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-extrabold mb-1">
                  {tx(isEn, 'المدينة / المحافظة', 'City')}
                </label>
                <input
                  type="text"
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  placeholder={tx(isEn, 'مثال: القاهرة', 'e.g. Cairo')}
                  className="sf-inp min-h-[42px] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-extrabold mb-1">
                  {tx(isEn, 'العنوان التفصيلي', 'Street Address')}
                </label>
                <input
                  type="text"
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  placeholder={tx(isEn, 'الشارع والمنطقة وبجوار...', 'Street & landmark')}
                  className="sf-inp min-h-[42px] text-sm"
                />
              </div>
            </div>

            <StoreLocationPicker
              latitude={editLatitude}
              longitude={editLongitude}
              googleMapsUrl={editGoogleMapsUrl}
              shopName={displayShopName}
              city={editCity}
              address={editAddress}
              isEn={isEn}
              heightClass="h-64 sm:h-72"
              onChange={(next) => {
                setEditLatitude(next.latitude);
                setEditLongitude(next.longitude);
                setEditGoogleMapsUrl(next.googleMapsUrl);
              }}
            />

            {locationSavedToast && (
              <div className="rounded-2xl bg-[#DCFCE7] dark:bg-[#173323] border border-[#86EFAC] dark:border-[#2C3D32] px-3 py-2 text-xs font-extrabold text-[#14532D] dark:text-[#BBF7D0] text-center">
                {locationSavedToast}
              </div>
            )}

            <button
              type="submit"
              disabled={savingLocation}
              className="sf-btn-primary w-full text-sm"
            >
              {savingLocation ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>{tx(isEn, 'حفظ موقع المطعم على الخريطة', 'Save Map Location')}</span>
            </button>
          </form>
        </div>
      )}
      </div>

      {/* Printable Menu Table / Counter QR Poster */}
      <div className="hidden print-only bg-white text-[#14201A] p-8 text-center">
        <div className="max-w-md mx-auto border-[3px] border-[#15803D] rounded-[28px] p-8 space-y-5">
          {shop.logoUrl && (
            <img loading="lazy" decoding="async"
              src={shop.logoUrl}
              alt={displayShopName}
              className="w-20 h-20 rounded-full object-cover mx-auto border-2 border-[#15803D]"
            />
          )}
          <div className="space-y-1">
            <h2 className="text-2xl font-black text-[#14201A]">{displayShopName}</h2>
            <p className="text-sm font-bold text-[#15803D]">
              {tx(isEn, 'امسح الكود بكاميرا الموبايل لتصفح المنيو والطلب فوراً', 'Scan to view our digital menu & order')}
            </p>
          </div>
          <div className="inline-block p-3 bg-white border-2 border-[#CFE3D5] rounded-2xl">
            <QrCodeImage value={menuUrl} size={230} />
          </div>
          <div dir="ltr" className="text-xs font-bold text-[#4B5B52] break-all">
            {menuUrl}
          </div>
          <div className="text-[11px] font-extrabold text-[#15803D] border-t border-[#CFE3D5] pt-3">
            Powered by GHAZALO Digital Menu
          </div>
        </div>
      </div>
    </div>
  );
};
