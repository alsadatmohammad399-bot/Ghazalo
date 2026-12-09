export type AppView =
  | 'landing'
  | 'signup'
  | 'login'
  | 'onboarding'
  | 'dashboard'
  | 'storefront'
  | 'cashier'
  | 'orders'
  | 'share'
  | 'admin';

export type OrderType = 'delivery' | 'pickup' | 'dine_in' | 'table';
export type OrderSource = 'menu' | 'cashier';
export type OrderStatus = 'awaiting_payment' | 'awaiting_whatsapp' | 'new' | 'preparing' | 'ready' | 'held' | 'completed' | 'cancelled';
export type SubscriptionStatus =
  | 'trial'
  | 'monthly'
  | 'yearly'
  | 'active'
  | 'expired'
  | 'suspended';

export const BRAND_COLOR = '#15803D';
export const ADMIN_EMAIL = 'alsadatmohammad399@gmail.com';
export const ADMIN_PORTAL_KEY: string =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_ADMIN_PORTAL_KEY) ||
  'ghz-991-owner';

export type LayoutBaseId = 'classic' | 'modern' | 'minimal' | 'compact' | 'royal' | 'elegant' | 'swift';
export type MenuTemplateId = LayoutBaseId | 'midnight' | 'fresh' | 'street' | 'snow' | 'shabrawy' | 'akeel' | 'akeelcharcoal' | 'classic1' | 'saraya' | 'noir';
export type LegacyMenuTemplateId = 'luxury' | 'magazine';
export type ShopMenuTemplateId = MenuTemplateId | LegacyMenuTemplateId;

export type MenuTemplateLayoutMode = 'grid' | 'editorial' | 'minimal' | 'dense' | 'royal' | 'elegant';
export type MenuTemplateDensity = 'comfortable' | 'airy' | 'clean' | 'compact';

export interface MenuTemplateStyleTokens {
  pageBackgroundClass: string;
  contentContainerClass: string;
  heroShellClass: string;
  offersSectionClass: string;
  offersCardClass: string;
  categoryActiveClass: string;
  categoryIdleClass: string;
  gridContainerClass: string;
  listContainerClass: string;
  cardClass: string;
  cardImageBoxClass: string;
  priceTextClass: string;
  primaryButtonClass: string;
  badgeClass: string;
  cardPreviewClass: string;
}

export interface MenuTemplateConfig {
  id: MenuTemplateId;
  /** Which built-in page layout this template uses; colours and shapes come from styles. */
  layoutBase: LayoutBaseId;
  name: string;
  englishName: string;
  tagline: string;
  badge: string;
  layoutMode: MenuTemplateLayoutMode;
  cardDensity: MenuTemplateDensity;
  showCardImages: boolean;
  showDescription: boolean;
  showFavoritesButton: boolean;
  showCategoryKicker: boolean;
  hasAiChef?: boolean;
  styles: MenuTemplateStyleTokens;
}

const BASE_TEMPLATE_CONFIGS: Record<LayoutBaseId, Omit<MenuTemplateConfig, 'layoutBase'>> = {
  classic: {
    id: 'classic',
    name: 'كلاسيكي',
    englishName: 'Classic',
    tagline: 'شبكة متوازنة ببطاقات نعناع ناعمة وصور واضحة تناسب معظم المطاعم والكافيهات',
    badge: 'الافتراضي',
    layoutMode: 'grid',
    cardDensity: 'comfortable',
    showCardImages: true,
    showDescription: true,
    showFavoritesButton: true,
    showCategoryKicker: false,
    styles: {
      pageBackgroundClass: 'bg-[#F6FBF7] dark:bg-[#0F1712]',
      contentContainerClass: 'max-w-[560px] mx-auto px-4',
      heroShellClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] border-[#CFE3D5] dark:border-[#2C3D32] rounded-[24px]',
      offersSectionClass:
        'bg-[#DCFCE7]/60 dark:bg-[#173323]/60 border-[#86EFAC] dark:border-[#2C3D32] rounded-[24px]',
      offersCardClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] rounded-[22px] p-3 border border-[#CFE3D5] dark:border-[#2C3D32] shadow-xs hover:border-[#15803D]',
      categoryActiveClass: 'bg-[#15803D] text-white border-[1.5px] border-[#15803D]',
      categoryIdleClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] text-[#14201A] dark:text-[#E8F2EB] border-[1.5px] border-[#CFE3D5] dark:border-[#2C3D32]',
      gridContainerClass: 'grid grid-cols-2 gap-2.5',
      listContainerClass: 'space-y-3',
      cardClass:
        'bg-[#DCFCE7] dark:bg-[#173323] rounded-[22px] p-2.5 border border-[#CFE3D5]/60 dark:border-[#2C3D32]',
      cardImageBoxClass:
        'relative h-24 sm:h-28 rounded-[16px] bg-[#FFFFFF]/80 dark:bg-[#18231C]',
      priceTextClass: 'text-[#15803D] dark:text-[#BBF7D0]',
      primaryButtonClass: 'bg-[#15803D] hover:bg-[#166534] text-white',
      badgeClass: 'bg-[#DCFCE7] dark:bg-[#173323] text-[#14532D] dark:text-[#BBF7D0]',
      cardPreviewClass: 'bg-[#DCFCE7] border-[#CFE3D5] text-[#14201A]',
    },
  },
  modern: {
    id: 'modern',
    name: 'عصري',
    englishName: 'Modern',
    tagline: 'تصميم بصري جريء ببطاقات عريضة وصور كبيرة تُبرز أطباقك وعروضك',
    badge: 'الأكثر جذباً',
    layoutMode: 'editorial',
    cardDensity: 'airy',
    showCardImages: true,
    showDescription: true,
    showFavoritesButton: true,
    showCategoryKicker: true,
    styles: {
      pageBackgroundClass:
        'bg-[#F6FBF7] dark:bg-[#0F1712]',
      contentContainerClass: 'max-w-4xl mx-auto px-4',
      heroShellClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] border-[#CFE3D5] dark:border-[#2C3D32] rounded-[24px] shadow-sm',
      offersSectionClass:
        'bg-[#14201A] text-white border-[#2C3D32] rounded-[24px] shadow-md',
      offersCardClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] text-[#14201A] dark:text-[#E8F2EB] rounded-[22px] p-3.5 border border-[#CFE3D5] dark:border-[#2C3D32] shadow-sm hover:border-[#FACC15]',
      categoryActiveClass:
        'bg-[#14201A] dark:bg-[#15803D] text-white shadow-sm border border-[#14201A] dark:border-[#15803D]',
      categoryIdleClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] text-[#14201A] dark:text-[#E8F2EB] border border-[#CFE3D5] dark:border-[#2C3D32] hover:border-[#15803D]',
      gridContainerClass: 'grid grid-cols-1 md:grid-cols-2 gap-3.5',
      listContainerClass: 'space-y-3',
      cardClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] rounded-[24px] p-4 border border-[#CFE3D5] dark:border-[#2C3D32] shadow-sm hover:border-[#15803D]',
      cardImageBoxClass:
        'relative w-28 h-28 sm:w-32 sm:h-32 rounded-[18px] bg-[#DCFCE7] dark:bg-[#173323] shrink-0',
      priceTextClass: 'text-[#15803D] dark:text-[#BBF7D0]',
      primaryButtonClass:
        'bg-[#14201A] hover:bg-[#15803D] dark:bg-[#15803D] dark:hover:bg-[#166534] text-white',
      badgeClass: 'bg-[#FEF9C3] dark:bg-amber-950/70 text-[#14201A] dark:text-amber-200',
      cardPreviewClass: 'bg-[#14201A] border-[#2C3D32] text-white',
    },
  },
  minimal: {
    id: 'minimal',
    name: 'بسيط',
    englishName: 'Minimal',
    tagline: 'منيو هادئ ونظيف يركز على وضوح الاسم والوصف والسعر بأقل تشويش بصري',
    badge: 'أنيق وهادئ',
    layoutMode: 'minimal',
    cardDensity: 'clean',
    showCardImages: true,
    showDescription: true,
    showFavoritesButton: false,
    showCategoryKicker: false,
    styles: {
      pageBackgroundClass: 'bg-[#F6FBF7] dark:bg-[#0F1712]',
      contentContainerClass: 'max-w-[560px] mx-auto px-4',
      heroShellClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] border-[#CFE3D5] dark:border-[#2C3D32] rounded-[22px]',
      offersSectionClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] border-[#CFE3D5] dark:border-[#2C3D32] rounded-[22px]',
      offersCardClass:
        'bg-[#F6FBF7] dark:bg-[#173323] rounded-[18px] p-3 border border-[#CFE3D5] dark:border-[#2C3D32] hover:border-[#15803D]',
      categoryActiveClass:
        'bg-[#15803D] text-white border border-[#15803D]',
      categoryIdleClass:
        'bg-transparent text-[#4B5B52] dark:text-[#A3B5AA] border border-[#CFE3D5] dark:border-[#2C3D32] hover:bg-[#FFFFFF] dark:hover:bg-[#18231C]',
      gridContainerClass: 'grid grid-cols-1 sm:grid-cols-2 gap-3',
      listContainerClass:
        'divide-y divide-[#CFE3D5] dark:divide-[#2C3D32] bg-[#FFFFFF] dark:bg-[#18231C] rounded-[22px] border border-[#CFE3D5] dark:border-[#2C3D32] overflow-hidden',
      cardClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] rounded-[20px] p-3.5 border border-[#CFE3D5] dark:border-[#2C3D32] hover:border-[#15803D]',
      cardImageBoxClass:
        'relative w-16 h-16 sm:w-20 sm:h-20 rounded-[14px] bg-[#DCFCE7] dark:bg-[#173323] shrink-0',
      priceTextClass: 'text-[#14201A] dark:text-[#E8F2EB]',
      primaryButtonClass:
        'bg-[#15803D] hover:bg-[#166534] text-white',
      badgeClass: 'bg-[#DCFCE7] dark:bg-[#173323] text-[#14532D] dark:text-[#BBF7D0]',
      cardPreviewClass: 'bg-[#FFFFFF] border-[#CFE3D5] text-[#14201A]',
    },
  },
  compact: {
    id: 'compact',
    name: 'مكثف',
    englishName: 'Compact',
    tagline: 'صفوف سريعة ومكثفة لعرض أكبر عدد من الأصناف في الشاشة والطلب بضغطة زر',
    badge: 'للمنيو الكبير',
    layoutMode: 'dense',
    cardDensity: 'compact',
    showCardImages: true,
    showDescription: true,
    showFavoritesButton: false,
    showCategoryKicker: false,
    styles: {
      pageBackgroundClass: 'bg-[#F6FBF7] dark:bg-[#0F1712]',
      contentContainerClass: 'max-w-4xl mx-auto px-3 sm:px-4',
      heroShellClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] border-[#CFE3D5] dark:border-[#2C3D32] rounded-[20px]',
      offersSectionClass:
        'bg-[#DCFCE7]/70 dark:bg-[#173323]/60 border-[#86EFAC] dark:border-[#2C3D32] rounded-[20px]',
      offersCardClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] rounded-[18px] p-2.5 border border-[#CFE3D5] dark:border-[#2C3D32] hover:border-[#15803D]',
      categoryActiveClass: 'bg-[#15803D] text-white border border-[#15803D]',
      categoryIdleClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] text-[#14201A] dark:text-[#E8F2EB] border border-[#CFE3D5] dark:border-[#2C3D32]',
      gridContainerClass: 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5',
      listContainerClass: 'space-y-2',
      cardClass:
        'bg-[#FFFFFF] dark:bg-[#18231C] rounded-[18px] p-2.5 border border-[#CFE3D5] dark:border-[#2C3D32] hover:border-[#15803D]',
      cardImageBoxClass:
        'relative w-14 h-14 rounded-[12px] bg-[#DCFCE7] dark:bg-[#173323] shrink-0',
      priceTextClass: 'text-[#15803D] dark:text-[#BBF7D0]',
      primaryButtonClass: 'bg-[#15803D] hover:bg-[#166534] text-white',
      badgeClass: 'bg-[#DCFCE7] dark:bg-[#173323] text-[#14532D] dark:text-[#BBF7D0]',
      cardPreviewClass: 'bg-[#F6FBF7] border-[#CFE3D5] text-[#14201A]',
    },
  },
  royal: {
    id: 'royal',
    name: 'زين الشام (ملكي + شيف AI)',
    englishName: 'Royal Damascene + AI Chef',
    tagline: 'تصميم ملكي فاخر بالذهبي والكحلي/العاجي مع مساعد شيف الذكاء الاصطناعي لترشيح الوجبات والطلب السريع',
    badge: 'شيف ذكي AI',
    layoutMode: 'royal',
    cardDensity: 'airy',
    showCardImages: true,
    showDescription: true,
    showFavoritesButton: true,
    showCategoryKicker: true,
    hasAiChef: true,
    styles: {
      pageBackgroundClass: 'bg-[#F7F4ED] dark:bg-[#0E1526]',
      contentContainerClass: 'max-w-5xl mx-auto px-4',
      heroShellClass:
        'bg-[#FFFFFF] dark:bg-[#1B2540] border-[#E3DCCB] dark:border-[#2A3550] rounded-[18px]',
      offersSectionClass:
        'bg-[#EFE9DA]/80 dark:bg-[#0A1120] border-[#E3DCCB] dark:border-[#2A3550] rounded-[18px]',
      offersCardClass:
        'bg-[#FFFFFF] dark:bg-[#1B2540] rounded-[14px] p-3 border border-[#E3DCCB] dark:border-[#2A3550] hover:border-[#A9813F] dark:hover:border-[#C9A35B]',
      categoryActiveClass:
        'bg-[#A9813F] dark:bg-[#C9A35B] text-white dark:text-[#0E1526] border border-[#A9813F] dark:border-[#C9A35B]',
      categoryIdleClass:
        'bg-[#FFFFFF] dark:bg-[#1B2540] text-[#20263A] dark:text-[#F5F1E8] border border-[#E3DCCB] dark:border-[#2A3550] hover:border-[#A9813F] dark:hover:border-[#C9A35B]',
      gridContainerClass: 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5',
      listContainerClass: 'space-y-3',
      cardClass:
        'bg-[#FFFFFF] dark:bg-[#1B2540] rounded-[14px] p-3 border border-[#E3DCCB] dark:border-[#2A3550] hover:border-[#A9813F] dark:hover:border-[#C9A35B]',
      cardImageBoxClass:
        'relative h-40 rounded-[10px] bg-[#EFE9DA] dark:bg-[#0A1120]',
      priceTextClass: 'text-[#A9813F] dark:text-[#C9A35B]',
      primaryButtonClass:
        'bg-[#A9813F] hover:bg-[#8E6A31] dark:bg-[#C9A35B] dark:hover:bg-[#DCB877] text-white dark:text-[#0E1526]',
      badgeClass: 'bg-[#EFE9DA] dark:bg-[#2A3550] text-[#A9813F] dark:text-[#C9A35B]',
      cardPreviewClass: 'bg-[#0E1526] border-[#C9A35B]/40 text-[#F5F1E8]',
    },
  },
  elegant: {
    id: 'elegant',
    name: 'أنيق فاخر (بدون صور)',
    englishName: 'Elegant No-Photo',
    tagline: 'قالب راقٍ بالعاجي والذهبي بدون صور أطباق، الأصناف والفئات جنب بعض ٢ في ٢',
    badge: 'بدون صور',
    layoutMode: 'elegant',
    cardDensity: 'clean',
    showCardImages: false,
    showDescription: true,
    showFavoritesButton: false,
    showCategoryKicker: false,
    styles: {
      pageBackgroundClass: 'bg-[#F8F5EC] dark:bg-[#12100C]',
      contentContainerClass: 'max-w-3xl mx-auto px-4',
      heroShellClass:
        'bg-[#FFFDF6] dark:bg-[#1C1913] border-[#E6DDC3] dark:border-[#3A3222] rounded-[18px]',
      offersSectionClass:
        'bg-[#F3ECD8]/80 dark:bg-[#1C1913]/80 border-[#E6DDC3] dark:border-[#3A3222] rounded-[18px]',
      offersCardClass:
        'bg-[#FFFDF6] dark:bg-[#1C1913] rounded-[14px] p-3 border border-[#E6DDC3] dark:border-[#3A3222] hover:border-[#A9813F] dark:hover:border-[#C9A35B]',
      categoryActiveClass:
        'bg-[#A9813F] dark:bg-[#C9A35B] text-white dark:text-[#12100C] border border-[#A9813F] dark:border-[#C9A35B]',
      categoryIdleClass:
        'bg-[#FFFDF6] dark:bg-[#1C1913] text-[#3D3626] dark:text-[#EDE4CE] border border-[#E6DDC3] dark:border-[#3A3222] hover:border-[#A9813F] dark:hover:border-[#C9A35B]',
      gridContainerClass: 'grid grid-cols-2 gap-3',
      listContainerClass: 'space-y-3',
      cardClass:
        'bg-[#FFFDF6] dark:bg-[#1C1913] rounded-[14px] p-3.5 border border-[#E6DDC3] dark:border-[#3A3222] hover:border-[#A9813F] dark:hover:border-[#C9A35B]',
      cardImageBoxClass: 'hidden',
      priceTextClass: 'text-[#A9813F] dark:text-[#C9A35B]',
      primaryButtonClass:
        'bg-[#A9813F] hover:bg-[#8E6A31] dark:bg-[#C9A35B] dark:hover:bg-[#DCB877] text-white dark:text-[#12100C]',
      badgeClass: 'bg-[#F3ECD8] dark:bg-[#2E2718] text-[#A9813F] dark:text-[#C9A35B]',
      cardPreviewClass: 'bg-[#F8F5EC] border-[#E6DDC3] text-[#3D3626]',
    },
  },
  swift: {
    id: 'swift',
    name: 'سويفت (فاتح)',
    englishName: 'Swift Light',
    tagline: 'شكل تطبيق توصيل: هيدر رفيع، بانر ترحيبي فاتح، شرائح أقسام دائرية، وكروت صنفين في الصف',
    badge: 'جديد',
    layoutMode: 'grid',
    cardDensity: 'comfortable',
    showCardImages: true,
    showDescription: true,
    showFavoritesButton: true,
    showCategoryKicker: false,
    styles: {
      pageBackgroundClass: 'bg-[#FAF7F1]',
      contentContainerClass: 'max-w-[560px] mx-auto px-4',
      heroShellClass: 'bg-[#FFFFFF] border-[#EFE6D6] rounded-[22px]',
      offersSectionClass: 'bg-[#FBF3E3] border-[#EDDFC4] rounded-[22px]',
      offersCardClass: 'bg-[#FFFFFF] rounded-[16px] p-2.5 border border-[#EFE6D6] shadow-xs hover:border-[#A9813F]',
      categoryActiveClass: 'bg-[#A9813F] text-white border-[1.5px] border-[#A9813F]',
      categoryIdleClass: 'bg-[#FFFFFF] text-[#1F1B14] border-[1.5px] border-[#EFE6D6]',
      gridContainerClass: 'grid grid-cols-2 gap-2.5',
      listContainerClass: 'space-y-3',
      cardClass: 'bg-[#FFFFFF] rounded-[16px] p-2 border border-[#EFE6D6] shadow-xs',
      cardImageBoxClass: 'relative h-24 rounded-[12px] bg-[#F3EDE1]',
      priceTextClass: 'text-[#A9813F]',
      primaryButtonClass: 'bg-[#A9813F] hover:bg-[#8E6A31] text-white',
      badgeClass: 'bg-[#FBF3E3] text-[#8A6A1C]',
      cardPreviewClass: 'bg-[#FAF7F1] border-[#EFE6D6] text-[#1F1B14]',
    },
  },
};

function withBase(id: LayoutBaseId): MenuTemplateConfig {
  return { ...BASE_TEMPLATE_CONFIGS[id], layoutBase: id };
}

function variant(
  base: LayoutBaseId,
  meta: Pick<MenuTemplateConfig, 'id' | 'name' | 'englishName' | 'tagline' | 'badge'>,
  styles: Partial<MenuTemplateStyleTokens>
): MenuTemplateConfig {
  const b = withBase(base);
  return { ...b, ...meta, layoutBase: base, styles: { ...b.styles, ...styles } };
}

export const MENU_TEMPLATE_CONFIGS: Record<MenuTemplateId, MenuTemplateConfig> = {
  classic: withBase('classic'),
  modern: withBase('modern'),
  minimal: withBase('minimal'),
  compact: withBase('compact'),
  royal: withBase('royal'),
  elegant: withBase('elegant'),
  swift: withBase('swift'),
  midnight: variant(
    'modern',
    {
      id: 'midnight',
      name: 'منتصف الليل (فخم داكن)',
      englishName: 'Midnight Luxe',
      tagline: 'خلفية سوداء فاخرة بلمسات ذهبية وصور كبيرة، مثالي للمطاعم الراقية والستيك هاوس',
      badge: 'فخم',
    },
    {
      pageBackgroundClass: 'bg-[#0B0B10] dark:bg-[#0B0B10]',
      heroShellClass: 'bg-[#15151D] dark:bg-[#15151D] border-[#2B2B38] dark:border-[#2B2B38] rounded-[26px] shadow-lg',
      offersSectionClass: 'bg-[#1B1B26] dark:bg-[#1B1B26] border-[#3A3320] dark:border-[#3A3320] rounded-[26px]',
      offersCardClass: 'bg-[#15151D] dark:bg-[#15151D] rounded-[22px] p-3 border border-[#2B2B38] dark:border-[#2B2B38] hover:border-[#D4AF37]',
      categoryActiveClass: 'bg-[#D4AF37] dark:bg-[#D4AF37] text-[#0B0B10] dark:text-[#0B0B10] border-[1.5px] border-[#D4AF37]',
      categoryIdleClass: 'bg-[#15151D] dark:bg-[#15151D] text-[#EDE6D3] dark:text-[#EDE6D3] border-[1.5px] border-[#2B2B38] dark:border-[#2B2B38]',
      cardClass: 'bg-[#15151D] dark:bg-[#15151D] rounded-[22px] p-2.5 border border-[#2B2B38] dark:border-[#2B2B38] hover:border-[#D4AF37]',
      cardImageBoxClass: 'relative h-28 sm:h-32 rounded-[16px] bg-[#0B0B10] dark:bg-[#0B0B10]',
      priceTextClass: 'text-[#D4AF37] dark:text-[#D4AF37]',
      primaryButtonClass: 'bg-[#D4AF37] hover:bg-[#E5C255] text-[#0B0B10]',
      badgeClass: 'bg-[#2B2610] dark:bg-[#2B2610] text-[#D4AF37] dark:text-[#D4AF37]',
      cardPreviewClass: 'bg-[#0B0B10] border-[#D4AF37]/40 text-[#EDE6D3]',
    }
  ),
  fresh: variant(
    'classic',
    {
      id: 'fresh',
      name: 'كافيه فريش (فاتح)',
      englishName: 'Fresh Cafe',
      tagline: 'ألوان دافئة وخفيفة بلمسة برتقالية، مناسب للكافيهات والحلويات والمشروبات',
      badge: 'كافيه',
    },
    {
      pageBackgroundClass: 'bg-[#FFF8EE] dark:bg-[#1C1612]',
      heroShellClass: 'bg-[#FFFFFF] dark:bg-[#271E18] border-[#F3DFC6] dark:border-[#4A382A] rounded-[28px]',
      offersSectionClass: 'bg-[#FFEBD2]/70 dark:bg-[#33261C]/70 border-[#F6C998] dark:border-[#4A382A] rounded-[28px]',
      offersCardClass: 'bg-[#FFFFFF] dark:bg-[#271E18] rounded-[24px] p-3 border border-[#F3DFC6] dark:border-[#4A382A] shadow-xs hover:border-[#E8743B]',
      categoryActiveClass: 'bg-[#E8743B] text-white border-[1.5px] border-[#E8743B]',
      categoryIdleClass: 'bg-[#FFFFFF] dark:bg-[#271E18] text-[#3A2A1E] dark:text-[#F8EBDD] border-[1.5px] border-[#F3DFC6] dark:border-[#4A382A]',
      cardClass: 'bg-[#FFFFFF] dark:bg-[#271E18] rounded-[24px] p-2.5 border border-[#F3DFC6] dark:border-[#4A382A] shadow-xs',
      cardImageBoxClass: 'relative h-24 sm:h-28 rounded-[18px] bg-[#FFF1DF] dark:bg-[#33261C]',
      priceTextClass: 'text-[#D45A1F] dark:text-[#FFB27D]',
      primaryButtonClass: 'bg-[#E8743B] hover:bg-[#D45A1F] text-white',
      badgeClass: 'bg-[#FFEBD2] dark:bg-[#33261C] text-[#B2461A] dark:text-[#FFB27D]',
      cardPreviewClass: 'bg-[#FFF8EE] border-[#F3DFC6] text-[#3A2A1E]',
    }
  ),
  street: variant(
    'compact',
    {
      id: 'street',
      name: 'ستريت فود (جريء)',
      englishName: 'Street Bold',
      tagline: 'ألوان حادة وحدود سميكة وخطوط عريضة للمأكولات السريعة والبرجر والشاورما',
      badge: 'جريء',
    },
    {
      pageBackgroundClass: 'bg-[#FFE9A8] dark:bg-[#1A1A1A]',
      heroShellClass: 'bg-[#FFFFFF] dark:bg-[#242424] border-2 border-[#111111] dark:border-[#FFD23F] rounded-[14px] shadow-[4px_4px_0_#111111] dark:shadow-[4px_4px_0_#FFD23F]',
      offersSectionClass: 'bg-[#FF4B2B]/15 dark:bg-[#242424] border-2 border-[#111111] dark:border-[#FFD23F] rounded-[14px]',
      offersCardClass: 'bg-[#FFFFFF] dark:bg-[#242424] rounded-[12px] p-3 border-2 border-[#111111] dark:border-[#FFD23F]',
      categoryActiveClass: 'bg-[#FF4B2B] text-white border-2 border-[#111111] dark:border-[#FFD23F]',
      categoryIdleClass: 'bg-[#FFFFFF] dark:bg-[#242424] text-[#111111] dark:text-[#FFFFFF] border-2 border-[#111111] dark:border-[#FFD23F]',
      cardClass: 'bg-[#FFFFFF] dark:bg-[#242424] rounded-[12px] p-2.5 border-2 border-[#111111] dark:border-[#FFD23F] shadow-[3px_3px_0_#111111] dark:shadow-[3px_3px_0_#FFD23F]',
      cardImageBoxClass: 'relative w-14 h-14 rounded-[10px] bg-[#FFE9A8] dark:bg-[#1A1A1A] shrink-0',
      priceTextClass: 'text-[#E02E10] dark:text-[#FFD23F] font-black',
      primaryButtonClass: 'bg-[#FF4B2B] hover:bg-[#E02E10] text-white border-2 border-[#111111]',
      badgeClass: 'bg-[#FFD23F] text-[#111111] border border-[#111111]',
      cardPreviewClass: 'bg-[#FFE9A8] border-[#111111] text-[#111111]',
    }
  ),
  snow: variant(
    'minimal',
    {
      id: 'snow',
      name: 'ثلجي (أبيض بسيط)',
      englishName: 'Snow Minimal',
      tagline: 'أبيض نظيف وخطوط رفيعة وتركيز كامل على الأسماء والأسعار، أنيق وسريع التحميل',
      badge: 'بسيط',
    },
    {
      pageBackgroundClass: 'bg-[#FFFFFF] dark:bg-[#0A0A0A]',
      heroShellClass: 'bg-[#FFFFFF] dark:bg-[#111111] border-[#E7E7E7] dark:border-[#262626] rounded-[18px]',
      offersSectionClass: 'bg-[#F7F7F7] dark:bg-[#111111] border-[#E7E7E7] dark:border-[#262626] rounded-[18px]',
      offersCardClass: 'bg-[#FFFFFF] dark:bg-[#111111] rounded-[14px] p-3 border border-[#E7E7E7] dark:border-[#262626] hover:border-[#111111]',
      categoryActiveClass: 'bg-[#111111] dark:bg-[#FFFFFF] text-white dark:text-[#111111] border border-[#111111] dark:border-[#FFFFFF]',
      categoryIdleClass: 'bg-[#FFFFFF] dark:bg-[#111111] text-[#555555] dark:text-[#BBBBBB] border border-[#E7E7E7] dark:border-[#262626]',
      cardClass: 'bg-[#FFFFFF] dark:bg-[#111111] rounded-[14px] p-3 border border-[#EFEFEF] dark:border-[#262626]',
      cardImageBoxClass: 'relative w-14 h-14 rounded-[10px] bg-[#F4F4F4] dark:bg-[#1C1C1C] shrink-0',
      priceTextClass: 'text-[#111111] dark:text-[#FFFFFF] font-bold',
      primaryButtonClass: 'bg-[#111111] hover:bg-[#2A2A2A] text-white dark:bg-[#FFFFFF] dark:text-[#111111]',
      badgeClass: 'bg-[#F4F4F4] dark:bg-[#1C1C1C] text-[#333333] dark:text-[#DDDDDD]',
      cardPreviewClass: 'bg-[#FFFFFF] border-[#E7E7E7] text-[#111111]',
    }
  ),
  shabrawy: variant(
    'modern',
    {
      id: 'shabrawy',
      name: 'نار (أسود وبرتقالي)',
      englishName: 'Fire',
      tagline: 'أسود دافئ وبرتقالي ناري، شريط متحرك، عروض مرقمة بسعر مميز، تبويبات أقسام وصور كبيرة وشريط سفلي للسلة',
      badge: 'جديد',
    },
    {
      pageBackgroundClass: 'bg-[#14110E] dark:bg-[#14110E]',
      heroShellClass: 'bg-[#211C17] dark:bg-[#211C17] border-[#2B251F] dark:border-[#2B251F] rounded-[26px]',
      offersSectionClass: 'bg-[#211C17] dark:bg-[#211C17] border-[#2B251F] dark:border-[#2B251F] rounded-[26px]',
      offersCardClass: 'bg-[#211C17] dark:bg-[#211C17] rounded-[22px] p-3 border border-[#2B251F] dark:border-[#2B251F] hover:border-[#FA5723]',
      categoryActiveClass: 'bg-[#FA5723] dark:bg-[#FA5723] text-[#14110E] dark:text-[#14110E] border-[1.5px] border-[#FA5723]',
      categoryIdleClass: 'bg-[#211C17] dark:bg-[#211C17] text-[#F6F2EC] dark:text-[#F6F2EC] border-[1.5px] border-[#2B251F] dark:border-[#2B251F]',
      cardClass: 'bg-[#211C17] dark:bg-[#211C17] rounded-[22px] p-2.5 border border-[#2B251F] dark:border-[#2B251F] hover:border-[#FA5723]',
      cardImageBoxClass: 'relative h-28 sm:h-32 rounded-[16px] bg-[#14110E] dark:bg-[#14110E]',
      priceTextClass: 'text-[#FA5723] dark:text-[#FA5723]',
      primaryButtonClass: 'bg-[#FA5723] hover:bg-[#FF6A3A] text-[#14110E]',
      badgeClass: 'bg-[#2B251F] dark:bg-[#2B251F] text-[#FA5723] dark:text-[#FA5723]',
      cardPreviewClass: 'bg-[#14110E] border-[#FA5723]/40 text-[#F6F2EC]',
    }
  ),
  akeel: variant(
    'classic',
    {
      id: 'akeel',
      name: 'فاخر فاتح (سيد الأكيل)',
      englishName: 'Luxe Light',
      tagline: 'كريمي وذهبي وأحمر غامق، زرار فاتح/داكن، كروت صور مزدوجة، أحجام بسعر يتغير، شريط طلب ثابت وQR',
      badge: 'جديد',
    },
    {
      pageBackgroundClass: 'bg-[#F6EFE2] dark:bg-[#0D0D0D]',
      heroShellClass: 'bg-[#FFFAF0] dark:bg-[#151313] border-[#E3D2AD] dark:border-[#3A2F26] rounded-[26px]',
      offersSectionClass: 'bg-[#FFFAF0] dark:bg-[#151313] border-[#E3D2AD] dark:border-[#3A2F26] rounded-[26px]',
      offersCardClass: 'bg-[#FFFDF8] dark:bg-[#1A1616] rounded-[22px] p-3 border border-[#E3D2AD] dark:border-[#3A2F26]',
      categoryActiveClass: 'bg-[#A8791F] text-white border-[1.5px] border-[#A8791F]',
      categoryIdleClass: 'bg-[#FFFAF0] dark:bg-[#151313] text-[#2A1D10] dark:text-[#F7ECDC] border-[1.5px] border-[#E3D2AD] dark:border-[#3A2F26]',
      cardClass: 'bg-[#FFFDF8] dark:bg-[#1A1616] rounded-[16px] p-2.5 border border-[#E3D2AD] dark:border-[#3A2F26]',
      cardImageBoxClass: 'relative h-28 sm:h-32 rounded-[16px] bg-[#F6EFE2] dark:bg-[#241C1C]',
      priceTextClass: 'text-[#A8791F] dark:text-[#D9AC55]',
      primaryButtonClass: 'bg-[#8F1D1D] hover:bg-[#7D1616] text-white',
      badgeClass: 'bg-[#F1E4C6] dark:bg-[#241C1C] text-[#A8791F] dark:text-[#D9AC55]',
      cardPreviewClass: 'bg-[#F6EFE2] border-[#A8791F]/40 text-[#2A1D10]',
    }
  ),
  akeelcharcoal: variant(
    'classic',
    {
      id: 'akeelcharcoal',
      name: 'فاخر داكن (سيد الأكيل تشاركول)',
      englishName: 'Luxe Dark (Charcoal)',
      tagline: 'نفس منيو سيد الأكيل على خلفية فحمية داكنة بلمسة برتقالية، كروت صور مزدوجة وشريط طلب ثابت',
      badge: 'جديد',
    },
    {
      pageBackgroundClass: 'bg-[#121212] dark:bg-[#121212]',
      heroShellClass: 'bg-[#1B1B1B] dark:bg-[#1B1B1B] border-[#2F2A26] dark:border-[#2F2A26] rounded-[26px]',
      offersSectionClass: 'bg-[#1B1B1B] dark:bg-[#1B1B1B] border-[#2F2A26] dark:border-[#2F2A26] rounded-[26px]',
      offersCardClass: 'bg-[#1B1B1B] dark:bg-[#1B1B1B] rounded-[22px] p-3 border border-[#2F2A26] dark:border-[#2F2A26]',
      categoryActiveClass: 'bg-[#E06D2B] text-white border-[1.5px] border-[#E06D2B]',
      categoryIdleClass: 'bg-[#1B1B1B] dark:bg-[#1B1B1B] text-[#F6F3EE] dark:text-[#F6F3EE] border-[1.5px] border-[#2F2A26] dark:border-[#2F2A26]',
      cardClass: 'bg-[#1B1B1B] dark:bg-[#1B1B1B] rounded-[16px] p-2.5 border border-[#2F2A26] dark:border-[#2F2A26]',
      cardImageBoxClass: 'relative h-28 sm:h-32 rounded-[16px] bg-[#232323] dark:bg-[#232323]',
      priceTextClass: 'text-[#E06D2B] dark:text-[#E06D2B]',
      primaryButtonClass: 'bg-[#E06D2B] hover:bg-[#C95A1C] text-white',
      badgeClass: 'bg-[#2A2320] dark:bg-[#2A2320] text-[#E06D2B] dark:text-[#E06D2B]',
      cardPreviewClass: 'bg-[#121212] border-[#E06D2B]/40 text-[#F6F3EE]',
    }
  ),
  saraya: variant(
    'modern',
    {
      id: 'saraya',
      name: 'سرايا (أصفر وأحمر)',
      englishName: 'Saraya',
      tagline: 'هيدر أبيض وهيرو أسود بطبق دائري، شريط عروض أصفر، تبويبات أقسام وكروت صور بصندوق متداخل وشريط سلة ثابت',
      badge: 'جديد',
    },
    {
      pageBackgroundClass: 'bg-[#FFFFFF] dark:bg-[#FFFFFF]',
      heroShellClass: 'bg-[#111111] border-[#2A2A2A] rounded-[26px]',
      offersSectionClass: 'bg-[#FFB800] border-[#FFB800] rounded-[26px]',
      offersCardClass: 'bg-[#111111] rounded-[16px] p-3 border border-[#111111]',
      categoryActiveClass: 'bg-[#FFF3CD] text-[#111111] border-[1.5px] border-[#C8102E]',
      categoryIdleClass: 'bg-[#FFFFFF] text-[#8A7A65] border-[1.5px] border-[#F0E6D6]',
      cardClass: 'bg-[#FFFFFF] rounded-[18px] p-2.5 border border-[#F0E6D6]',
      cardImageBoxClass: 'relative h-28 sm:h-32 rounded-[16px] bg-[#F7F3EE]',
      priceTextClass: 'text-[#C8102E]',
      primaryButtonClass: 'bg-[#111111] hover:bg-[#2A2A2A] text-white',
      badgeClass: 'bg-[#FFF3CD] text-[#C8102E]',
      cardPreviewClass: 'bg-[#FFFFFF] border-[#FFB800]/60 text-[#111111]',
    }
  ),
  noir: variant(
    'modern',
    {
      id: 'noir',
      name: 'نوار ذهبي (أسود وذهبي)',
      englishName: 'Noir Gold',
      tagline: 'أسود فاخر بزجاج شفاف وذهبي، هيرو متحرك وكروت زجاجية وشريط سلة ذهبي',
      badge: 'جديد',
    },
    {
      pageBackgroundClass: 'bg-[#0A0A0D] dark:bg-[#0A0A0D]',
      heroShellClass: 'bg-[#0A0A0D] border-[#D4AF37]/30 rounded-[26px]',
      offersSectionClass: 'bg-[#15151A] border-[#D4AF37]/30 rounded-[26px]',
      offersCardClass: 'bg-[#15151A] rounded-[16px] p-3 border border-[#D4AF37]/30',
      categoryActiveClass: 'bg-[#D4AF37] text-[#1A1305] border-[1.5px] border-[#D4AF37]',
      categoryIdleClass: 'bg-[#15151A] text-[#A99F88] border-[1.5px] border-[#D4AF37]/20',
      cardClass: 'bg-[#15151A] rounded-[22px] p-2.5 border border-[#D4AF37]/20',
      cardImageBoxClass: 'relative h-28 sm:h-32 rounded-[16px] bg-[#15151A]',
      priceTextClass: 'text-[#F6DD8E]',
      primaryButtonClass: 'bg-[#D4AF37] hover:bg-[#F6DD8E] text-[#1A1305]',
      badgeClass: 'bg-[#D4AF37]/15 text-[#F6DD8E]',
      cardPreviewClass: 'bg-[#0A0A0D] border-[#D4AF37]/60 text-[#F5EFE0]',
    }
  ),
  classic1: variant(
    'classic',
    {
      id: 'classic1',
      name: 'كلاسيك (القديم)',
      englishName: 'Classic (original)',
      tagline: 'التصميم الكلاسيك الأصلي للمنصة',
      badge: '',
    },
    {}
  ),
};

export const MENU_TEMPLATES_LIST: MenuTemplateConfig[] = [
  MENU_TEMPLATE_CONFIGS.akeel,
  MENU_TEMPLATE_CONFIGS.akeelcharcoal,
  MENU_TEMPLATE_CONFIGS.modern,
  MENU_TEMPLATE_CONFIGS.minimal,
  MENU_TEMPLATE_CONFIGS.compact,
  MENU_TEMPLATE_CONFIGS.royal,
  MENU_TEMPLATE_CONFIGS.swift,
  MENU_TEMPLATE_CONFIGS.elegant,
  MENU_TEMPLATE_CONFIGS.midnight,
  MENU_TEMPLATE_CONFIGS.fresh,
  MENU_TEMPLATE_CONFIGS.street,
  MENU_TEMPLATE_CONFIGS.snow,
  MENU_TEMPLATE_CONFIGS.shabrawy,
  MENU_TEMPLATE_CONFIGS.saraya,
  MENU_TEMPLATE_CONFIGS.classic1,
];

export function normalizeMenuTemplateId(id?: string | null): MenuTemplateId {
  if (id === 'modern' || id === 'luxury' || id === 'magazine') return 'modern';
  if (id === 'charcoal' || id === 'akeel-dark' || id === 'akeeldark') return 'akeelcharcoal';
  if (id === 'midnight' || id === 'fresh' || id === 'street' || id === 'snow' || id === 'shabrawy' || id === 'akeel' || id === 'akeelcharcoal' || id === 'classic1' || id === 'saraya' || id === 'noir') return id;
  if (id === 'minimal') return 'minimal';
  if (id === 'compact') return 'compact';
  if (id === 'royal' || id === 'zain' || id === 'bistro') return 'royal';
  if (id === 'elegant') return 'elegant';
  if (id === 'swift') return 'swift';
  return 'classic';
}

/** Firestore security rules only know the original template ids, so persist the layout base there. */
export function toFirestoreTemplateId(id?: string | null): LayoutBaseId {
  const base = getMenuTemplateConfig(id).layoutBase;
  // Rules predate 'elegant'; persist the closest known base on the legacy Firestore path.
  return base === 'elegant' || base === 'swift' ? 'classic' : base;
}

export function getMenuTemplateConfig(id?: string | null): MenuTemplateConfig {
  return MENU_TEMPLATE_CONFIGS[normalizeMenuTemplateId(id)];
}

const ARABIC_TO_LATIN_MAP: Record<string, string> = {
  أ: 'a', إ: 'e', آ: 'a', ا: 'a', ى: 'a', ب: 'b', ت: 't', ة: 'a', ث: 'th',
  ج: 'g', ح: 'h', خ: 'kh', د: 'd', ذ: 'z', ر: 'r', ز: 'z', س: 's', ش: 'sh',
  ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: 'a', غ: 'gh', ف: 'f', ق: 'q', ك: 'k',
  ل: 'l', م: 'm', ن: 'n', ه: 'h', و: 'w', ؤ: 'o', ي: 'y', ئ: 'e', ء: '',
};

export function normalizeStoreSlug(raw: string): string {
  const withoutOrigin = (raw || '')
    .trim()
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/^\/?menu\//i, '')
    .replace(/^\/?dashboard\//i, '');

  const transliterated = Array.from(withoutOrigin.toLowerCase())
    .map((ch) => (ARABIC_TO_LATIN_MAP[ch] !== undefined ? ARABIC_TO_LATIN_MAP[ch] : ch))
    .join('');

  return transliterated
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export const SUBSCRIPTION_PRICING = {
  MONTHLY_EGP: 600,
  YEARLY_EGP: 5000,
  YEARLY_SAVINGS_EGP: 2200,
  YEARLY_LIST_EGP: 7200,
} as const;

export const SUPPORT_CONTACT = {
  PHONE_DISPLAY: '01092907531',
  WHATSAPP_NUMBER: '201092907531',
  TEL_LINK: '+201092907531',
  EMAIL: 'mohamed.ghazal.s203@gmail.com',
} as const;

export const FIELD_LIMITS = {
  NAME_AR_MAX: 120,
  NAME_EN_MAX: 120,
  SLUG_MAX: 64,
  COUNTRY_MAX: 60,
  CITY_MAX: 80,
  ADDRESS_MAX: 240,
  BIO_MAX: 500,
  PRODUCT_NAME_MAX: 160,
  CATEGORY_MAX: 80,
  DESCRIPTION_MAX: 400,
  CUSTOMER_NAME_MAX: 120,
  PHONE_MAX: 40,
  NOTES_MAX: 300,
  OFFER_LABEL_MAX: 60,
  PAYMENT_NOTE_MAX: 200,
  DELIVERY_TIME_MAX: 60,
  LOGO_URL_MAX: 24000,
  COVER_IMAGE_MAX: 90000,
  SOCIAL_URL_MAX: 300,
  MAPS_URL_MAX: 400,
  ADS_ID_MAX: 64,
} as const;

export interface UserProfile {
  uid: string;
  fullName: string;
  email?: string;
  phone?: string;
  country?: string;
  defaultShopId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShopBranch {
  name: string;
  /** Phone printed on the menu next to this branch (offered as branch phone only; never replaces the ordering number). */
  phone?: string;
  city?: string;
  address?: string;
  workFrom?: string;
  workTo?: string;
  workDays?: string[];
  googleMapsUrl?: string;
  latitude?: number;
  longitude?: number;
}

export interface Shop {
  id: string;
  ownerId: string;
  storeSlug?: string;
  nameAr: string;
  nameEn?: string;
  country: string;
  menuLanguage?: string;
  branchCount?: string;
  /** Per-branch address/hours when the restaurant has أكثر من فرع. Index 0 is the main branch. */
  branches?: ShopBranch[];
  city?: string;
  address?: string;
  workFrom?: string;
  workTo?: string;
  workDays?: string[];
  themeColor?: string;
  themeMode?: 'light' | 'dark';
  /** 'source' keeps the menu in the order the owner uploaded it (category and item order) instead of the culinary sort. */
  menuOrderMode?: 'source';
  menuTemplate?: ShopMenuTemplateId;
  logoUrl?: string;
  showLogoOnItems?: boolean;
  acceptOrders: boolean;
  paymentMethods?: string[];
  bio?: string;
  whatsapp?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  tiktokUrl?: string;
  googleMapsUrl?: string;
  latitude?: number;
  longitude?: number;
  googleAdsId?: string;
  googleAdsConversionLabel?: string;
  coverImage?: string;
  /** Header photo the owner picked by hand; wins over the automatic type header. */
  headerImage?: string;
  isOpen: boolean;
  subscriptionStatus: SubscriptionStatus;
  approvedByAdmin?: boolean;
  approvedAt?: number;
  plan?: string;
  requestedPlan?: '' | 'monthly_600' | 'yearly_3000' | 'yearly_5000' | 'yearly_6000';
  paymentNote?: string;
  trialEndsAt?: number;
  subscriptionExpiresAt?: number;
  // Delivery & Optional Fees Settings (All extra fees OFF by default)
  deliveryFee?: number;
  /** Per-area delivery pricing: restaurant picks a governorate and sets a fee for each area. */
  deliveryGovernorate?: string;
  deliveryAreas?: Array<{ name: string; fee: number }>;
  deliveryByArea?: boolean;
  /** Menu orders stay 'awaiting WhatsApp' until the customer taps send. Default on when a WhatsApp number exists. */
  requireWhatsappConfirm?: boolean;
  /** True only when the owner explicitly turned WhatsApp confirmation off. Default is on. */
  waConfirmOptOut?: boolean;
  /** Restaurant's Vodafone Cash number shown to customers who pick Vodafone Cash. */
  vodafoneCashNumber?: string;
  freeDelivery?: boolean;
  freeDeliveryMinOrder?: number;
  deliveryTime?: string;
  enableServiceFee?: boolean;
  serviceFeePct?: number;
  enableVat?: boolean;
  vatPct?: number;
  enablePackagingFee?: boolean;
  packagingFee?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreCredentialRecord {
  shopId: string;
  storeSlug: string;
  ownerId: string;
  nameAr: string;
  email?: string;
  phone?: string;
  resetCode?: string;
  resetCodeExpiresAt?: number;
  updatedAt?: unknown;
}

export interface PlatformSettings {
  forceZeroFeesGlobally: boolean;
  updatedAt?: unknown;
}

export interface Product {
  id: string;
  shopId: string;
  shopOwnerId: string;
  name: string;
  category: string;
  price: number;
  description?: string;
  imageUrl?: string;
  barcode?: string;
  available: boolean;
  variants?: string[];
  sortOrder?: number;
  isOffer?: boolean;
  /** Owner-verified menu: never fill this item with an automatic photo. */
  noAutoPhoto?: boolean;
  originalPrice?: number;
  offerLabel?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShopTable {
  id: string;
  shopId: string;
  shopOwnerId: string;
  label: string;
  createdAt?: unknown;
}

export interface OrderLine {
  productId?: string;
  name: string;
  qty: number;
}

export interface Order {
  id: string;
  deliveryArea?: string;
  orderNumber: string;
  shopId: string;
  shopOwnerId: string;
  source: OrderSource;
  orderType: OrderType;
  status: OrderStatus;
  /** Vodafone Cash: transfer reference typed by the customer and/or a screenshot of the transfer. */
  paymentRef?: string;
  paymentProofUrl?: string;
  paymentMethod: string;
  customerName?: string;
  customerPhone?: string;
  address?: string;
  floor?: string;
  apartment?: string;
  driverName?: string;
  tableLabel?: string;
  notes?: string;
  itemsCount: number;
  itemSummary?: string[];
  /** Structured cart lines (productId/name/qty) for inventory deduction. */
  items?: OrderLine[];
  subtotal: number;
  discount?: number;
  deliveryFee?: number;
  packagingFee?: number;
  serviceFee: number;
  vat: number;
  roundingDiff?: number;
  total: number;
  paidAmount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CartItem {
  product: Product;
  quantity: number;
  unitPrice: number;
  note?: string;
}

export interface ExtractedMenuItem {
  name: string;
  category: string;
  price: number;
  description?: string;
  variants?: string[];
  imageUrl?: string;
  sortOrder?: number;
  isOffer?: boolean;
  originalPrice?: number;
  offerLabel?: string;
}

export interface DemoProject {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  shop: Shop;
  products: Product[];
}

export interface DemoRestaurantRecord {
  id: string;
  shopId: string;
  storeSlug: string;
  nameAr: string;
  email: string;
  phone: string;
  /** Stored for demo / admin management parity with localStorage "restaurants" */
  password?: string;
  resetCode?: string;
  resetCodeExpiresAt?: number;
  status: SubscriptionStatus;
  trialEndDate: number;
  subscriptionEndDate: number;
  deliveryFee: number;
  freeDelivery: boolean;
  freeDeliveryMinOrder: number;
  deliveryTime: string;
  enableServiceFee: boolean;
  serviceFeePct: number;
  enableVat: boolean;
  vatPct: number;
  enablePackagingFee: boolean;
  packagingFee: number;
  createdAt: number;
  updatedAt?: number;
  shop: Shop;
  products?: Product[];
}
