export interface DetectedBranch {
  name: string;
  city?: string;
  address: string;
  phone?: string;
}

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const norm = (t: string) =>
  (t || '')
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const tokens = (t: string) => norm(t).split(' ').filter((x) => x.length > 1);

/** True when two address strings clearly describe the same place. */
export function sameAddress(a: string, b: string): boolean {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const ta = new Set(tokens(a));
  const tb = tokens(b);
  if (ta.size === 0 || tb.length === 0) return false;
  const common = tb.filter((x) => ta.has(x)).length;
  return common / Math.min(ta.size, tb.length) >= 0.7;
}

/** Cleans what the server returned; drops empty entries and duplicates. */
export function cleanDetectedBranches(raw: unknown): DetectedBranch[] {
  if (!Array.isArray(raw)) return [];
  const out: DetectedBranch[] = [];
  for (const r of raw.slice(0, 12)) {
    const o = (r || {}) as Record<string, unknown>;
    const address = String(o.address || '')
      .replace(/^\s*[(\[]?\s*الفرع\s+[^:)\]\-]{0,15}[)\]]?\s*[:\-]\s*/, '') // "الفرع الرئيسي:" label
      .replace(/(?:\+?[0-9٠-٩][0-9٠-٩\s-]{8,}[0-9٠-٩])(\s*\/\s*)?/g, '') // printed phone numbers
      .replace(/[\s/\-،,]+$/, '')
      .trim()
      .slice(0, 200);
    // Address only: the printed restaurant name and phone numbers are never used for a branch.
    if (address.length < 4) continue;
    if (out.some((x) => sameAddress(x.address, address))) continue;
    out.push({ name: '', city: '', address });
  }
  return out;
}

/** New branches from `found` that are not already in `existing`. */
export function newBranchesOnly(existing: Array<{ address?: string; name?: string }>, found: DetectedBranch[]): DetectedBranch[] {
  const out: DetectedBranch[] = [];
  for (const f of found) {
    const dup =
      [...existing, ...out].some((e) => (f.address && e.address ? sameAddress(e.address, f.address) : false)) ||
      (!f.address && [...existing, ...out].some((e) => norm(e.name || '') === norm(f.name)));
    if (!dup) out.push(f);
  }
  return out;
}

/**
 * Branches created automatically from a menu photo used to carry the printed name and phones.
 * A branch that still has a phone is one of those: show it with a neutral name and no phone.
 */
export function cleanAutoBranches<T extends { name?: string; phone?: string; city?: string }>(branches: T[] | undefined): T[] | undefined {
  if (!branches || !branches.some((b) => b && b.phone)) return branches;
  return branches.map((b, i) =>
    b && b.phone ? { ...b, phone: '', city: '', name: i === 0 ? 'الفرع الرئيسي' : `الفرع ${i + 1}` } : b
  );
}
