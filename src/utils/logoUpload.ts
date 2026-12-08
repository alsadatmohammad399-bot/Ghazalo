import { FIELD_LIMITS } from '../types';

/**
 * Compresses an uploaded restaurant logo image into a clean square thumbnail data URL
 * strictly bounded under FIELD_LIMITS.LOGO_URL_MAX for safe Firestore storage.
 */
export async function compressLogoFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف اللوجو'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('ملف الصورة غير صالح'));
    el.src = dataUrl;
  });

  const size = 144;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl.slice(0, FIELD_LIMITS.LOGO_URL_MAX);

  // Fill soft white backing so transparent PNGs always stay sharp on any dark/photo surface
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);

  const scale = Math.min(size / img.width, size / img.height);
  const drawW = img.width * scale;
  const drawH = img.height * scale;
  const offsetX = (size - drawW) / 2;
  const offsetY = (size - drawH) / 2;
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

  // Try crisp WebP first, fall back to JPEG if oversized
  let result = canvas.toDataURL('image/webp', 0.82);
  if (result.length > 18000 || !result.startsWith('data:image/webp')) {
    result = canvas.toDataURL('image/jpeg', 0.8);
  }
  if (result.length > 20000) {
    result = canvas.toDataURL('image/jpeg', 0.62);
  }
  if (result.length > FIELD_LIMITS.LOGO_URL_MAX) {
    throw new Error('حجم اللوجو كبير جداً، يرجى اختيار صورة أصغر.');
  }
  return result;
}

/**
 * Compresses an uploaded restaurant cover/background photo into a crisp widescreen data URL
 * strictly bounded under FIELD_LIMITS.COVER_IMAGE_MAX for safe Firestore storage.
 */
export async function compressCoverFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الخلفية'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('ملف الصورة غير صالح'));
    el.src = dataUrl;
  });

  const attempts: Array<{ width: number; height: number; formats: Array<[string, number]> }> = [
    {
      width: 900,
      height: 360,
      formats: [
        ['image/webp', 0.8],
        ['image/webp', 0.64],
        ['image/jpeg', 0.74],
        ['image/jpeg', 0.56],
      ],
    },
    {
      width: 680,
      height: 272,
      formats: [
        ['image/webp', 0.72],
        ['image/jpeg', 0.6],
        ['image/jpeg', 0.45],
      ],
    },
  ];

  for (const attempt of attempts) {
    const canvas = document.createElement('canvas');
    canvas.width = attempt.width;
    canvas.height = attempt.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) break;

    const scale = Math.max(attempt.width / img.width, attempt.height / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    const offsetX = (attempt.width - drawW) / 2;
    const offsetY = (attempt.height - drawH) / 2;
    ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

    for (const [mime, quality] of attempt.formats) {
      const candidate = canvas.toDataURL(mime, quality);
      if (candidate.startsWith(`data:${mime}`) && candidate.length <= FIELD_LIMITS.COVER_IMAGE_MAX) {
        return candidate;
      }
    }
  }

  throw new Error('حجم صورة الخلفية كبير جداً، يرجى اختيار صورة أخرى.');
}


/**
 * Compresses a menu item photo into a small square JPEG data URL (under ~36KB)
 * so it fits in the product document and the rules limit for imageUrl (40000 chars).
 */
export async function compressProductPhotoFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('ملف الصورة غير صالح'));
    el.src = dataUrl;
  });
  for (const size of [360, 300, 240, 180]) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);
    // center-crop to square
    const side = Math.min(img.width, img.height);
    const sx = (img.width - side) / 2;
    const sy = (img.height - side) / 2;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    for (const q of [0.78, 0.65, 0.5]) {
      const out = canvas.toDataURL('image/jpeg', q);
      if (out.length <= 36000) return out;
    }
  }
  throw new Error('حجم الصورة كبير جداً، اختر صورة أخرى.');
}

/**
 * Upload one real dish photo at high quality: the server stores it in the permanent media
 * store (up to 1600px, JPEG q88) and returns its /api/media URL. Throws on failure so the
 * caller can fall back to the small Firestore data-URL path.
 */
export async function uploadDishPhotoHQ(file: File): Promise<string> {
  let blob: Blob = file;
  if (file.size > 5_500_000) {
    // Bound the upload: shrink very large originals to 2048px before sending.
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('ملف الصورة غير صالح'));
        el.src = url;
      });
      const k = Math.min(1, 2048 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('canvas');
      ctx.drawImage(img, 0, 0, c.width, c.height);
      blob = await new Promise<Blob>((resolve, reject) =>
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('blob'))), 'image/jpeg', 0.92)
      );
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
    reader.readAsDataURL(blob);
  });
  const r = await fetch('/api/dish-photo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: dataUrl.split(',')[1] || '' }),
  });
  const d = (await r.json().catch(() => null)) as { ok?: boolean; url?: string } | null;
  if (!r.ok || !d?.ok || !d.url) throw new Error('upload failed');
  return d.url;
}
