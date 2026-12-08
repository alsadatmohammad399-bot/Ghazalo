import { ownerFetch } from './storeRegistry';

/** One Cairo day of menu traffic for one shop. */
export interface AnalyticsDay {
  /** YYYY-MM-DD in Cairo time. */
  d: string;
  views: number;
  intents: number;
  orders: number;
}

export interface AnalyticsPeriod {
  views: number;
  intents: number;
  orders: number;
}

export interface MenuAnalytics {
  today: string;
  days: AnalyticsDay[];
  sums: { today: AnalyticsPeriod; d7: AnalyticsPeriod; d30: AnalyticsPeriod };
  /** First day a menu open was counted (empty when nobody has opened the menu yet). */
  viewsSince: string;
}

/** What a failed analytics read tells the owner: the session was refused (needs a sign-in),
 *  or something else went wrong (a retry is enough). */
export interface MenuAnalyticsFetch {
  data: MenuAnalytics | null;
  /** True when every name was refused for auth, so only signing in again can fix it. */
  authFailed: boolean;
}

/** Owner side: read this shop's menu analytics, keeping the reason a read failed.
 *  A shop answers to more than one name (registry id, store slug, menu slug), so when the first
 *  name is refused the second one is tried before giving up. */
export async function fetchMenuAnalyticsResult(shopId: string, altName = ''): Promise<MenuAnalyticsFetch> {
  const names: string[] = [];
  for (const name of [shopId, altName]) {
    const clean = String(name || '').trim();
    if (clean && names.indexOf(clean) === -1) names.push(clean);
  }
  let authFailed = false;
  for (const name of names) {
    const res = await ownerFetch(`/api/analytics/${encodeURIComponent(name)}`);
    if (!res.ok) {
      if (res.reason === 'auth') authFailed = true;
      continue;
    }
    try {
      const data = (await res.response.json()) as MenuAnalytics & { ok?: boolean };
      if (!data || data.ok === false || !Array.isArray(data.days)) continue;
      return { data, authFailed: false };
    } catch {
      continue;
    }
  }
  return { data: null, authFailed };
}

/** Owner side: read this shop's menu analytics. Returns null when the owner credential fails. */
export async function fetchMenuAnalytics(shopId: string, altName = ''): Promise<MenuAnalytics | null> {
  return (await fetchMenuAnalyticsResult(shopId, altName)).data;
}

const SEEN_PREFIX = 'ghazalo_an_v1_';

/** True when this tab already reported this event for this shop (a reload must not count again). */
function alreadyReported(kind: 'view' | 'intent', shopId: string): boolean {
  try {
    const key = `${SEEN_PREFIX}${kind}_${shopId}`;
    if (window.sessionStorage.getItem(key)) return true;
    window.sessionStorage.setItem(key, '1');
    return false;
  } catch {
    return false;
  }
}

/**
 * Customer side: tell the server that somebody opened this menu (kind "view") or opened the
 * order form (kind "intent"). Fire and forget: it never throws, never blocks the menu, and it is
 * skipped for placeholder / demo shops and for a second report from the same tab session.
 */
export function trackMenuEvent(shopId: string, kind: 'view' | 'intent'): void {
  if (!shopId || shopId.startsWith('demo')) return;
  if (alreadyReported(kind, shopId)) return;
  try {
    void fetch(`/api/analytics/${encodeURIComponent(shopId)}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // analytics never breaks the customer's menu
  }
}
