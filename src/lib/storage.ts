import type {
  AiSettings,
  CategoryKey,
  CloudRenderJob,
  GarmentItem,
  GarmentSearchCandidate,
  GarmentSearchMode,
  OutfitRecord,
  OutfitSlots,
  RenderJobKind,
  RenderJobsResponse,
  StorageMode,
  TryOnSceneMode,
  TryOnViewMode,
  WardrobeCatalog,
  WeatherInfo,
} from '../types';
import { CATEGORY_MAP, weatherCodeToLabel } from '../data/taxonomy';

const IDB_NAME = 'atelier_wardrobe_local_v1';
const IDB_STORE_IMAGES = 'images';
const LOCAL_CATALOG_KEY = 'atelier_local_catalog_v1';
const AI_SETTINGS_KEY = 'atelier_ai_settings_v1';

const blobUrlCache = new Map<string, string>();

export function createEmptyCatalog(): WardrobeCatalog {
  return {
    version: 3,
    updatedAt: new Date().toISOString(),
    items: [],
    outfits: [],
    wearLogs: [],
    packingLists: [],
    customBrands: [],
    hiddenBrandIds: [],
    customLocations: [],
    preferences: {
      city: '上海',
      lat: 31.2304,
      lon: 121.4737,
      theme: 'light',
      bodyShape: 'standard',
      modelGender: 'male',
      modelHeightCm: 175,
      modelWeightKg: 68,
    },
  };
}

/** 兼容旧版数据：无缝把旧 accessory / innerwear-袜子 迁移到新版全品类 + 资产管理字段 */
export function normalizeCatalog(raw: any): WardrobeCatalog {
  const base = createEmptyCatalog();
  if (!raw || typeof raw !== 'object') return base;

  const items: GarmentItem[] = Array.isArray(raw.items)
    ? raw.items.map((it: any) => {
        let cat: CategoryKey = it.category;
        const sub = String(it.subCategory ?? '');
        if ((it.category as string) === 'accessory') {
          cat = /帽|围巾|围脖|手套|披肩|领带/.test(sub) ? 'scarf_hat' : 'bag_acc';
        } else if (it.category === 'innerwear' && /袜/.test(sub)) {
          cat = 'socks';
        }
        if (!CATEGORY_MAP[cat]) cat = 'top';
        const catMeta = CATEGORY_MAP[cat];
        return {
          ...it,
          category: cat,
          status: it.status || 'in_closet',
          quantity: Number.isFinite(Number(it.quantity)) && Number(it.quantity) >= 1 ? Math.round(Number(it.quantity)) : 1,
          storageLocation: it.storageLocation || catMeta.defaultLocation,
          isPrivate: cat === 'socks' && it.category === 'innerwear' ? false : Boolean(it.isPrivate),
        } as GarmentItem;
      })
    : [];

  const outfits: OutfitRecord[] = Array.isArray(raw.outfits)
    ? raw.outfits.map((o: any) => {
        const s = { ...(o.slots || {}) };
        if (s.accessory && !s.bag_acc) {
          s.bag_acc = s.accessory;
          delete s.accessory;
        }
        return { ...o, slots: s };
      })
    : [];

  return {
    ...base,
    ...raw,
    version: 3,
    items,
    outfits,
    wearLogs: Array.isArray(raw.wearLogs) ? raw.wearLogs : [],
    packingLists: Array.isArray(raw.packingLists) ? raw.packingLists : [],
    customBrands: Array.isArray(raw.customBrands) ? raw.customBrands : [],
    hiddenBrandIds: Array.isArray(raw.hiddenBrandIds)
      ? Array.from(new Set(raw.hiddenBrandIds.filter((x: unknown): x is string => typeof x === 'string')))
      : [],
    customLocations: Array.isArray(raw.customLocations) ? raw.customLocations : [],
    preferences: { ...base.preferences, ...(raw.preferences || {}) },
  };
}

function openLocalDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_IMAGES)) {
        db.createObjectStore(IDB_STORE_IMAGES);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPutBlob(id: string, blob: Blob): Promise<void> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_IMAGES, 'readwrite');
    tx.objectStore(IDB_STORE_IMAGES).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGetBlob(id: string): Promise<Blob | null> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_IMAGES, 'readonly');
    const req = tx.objectStore(IDB_STORE_IMAGES).get(id);
    req.onsuccess = () => resolve((req.result as Blob) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbDeleteBlob(id: string): Promise<void> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_IMAGES, 'readwrite');
    tx.objectStore(IDB_STORE_IMAGES).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function checkAuthStatus(): Promise<{
  available: boolean;
  initialized: boolean;
  authenticated: boolean;
}> {
  try {
    const res = await fetch('/api/auth/status', { credentials: 'include' });
    if (!res.ok) return { available: false, initialized: false, authenticated: false };
    const data = await res.json();
    return {
      available: true,
      initialized: Boolean(data.initialized),
      authenticated: Boolean(data.authenticated),
    };
  } catch {
    return { available: false, initialized: false, authenticated: false };
  }
}

export async function setupPasscode(passcode: string): Promise<void> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ passcode }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '初始化口令失败');
}

export async function loginPasscode(passcode: string): Promise<void> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ passcode }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '口令验证失败');
}

export async function logoutCloud(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
}

export async function changeCloudPasscode(oldPasscode: string, newPasscode: string): Promise<void> {
  const res = await fetch('/api/auth/change-passcode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ oldPasscode, newPasscode }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '修改口令失败');
}

export async function loadCatalog(mode: StorageMode): Promise<WardrobeCatalog> {
  if (mode === 'local') {
    const raw = localStorage.getItem(LOCAL_CATALOG_KEY);
    if (!raw) return createEmptyCatalog();
    try {
      return normalizeCatalog(JSON.parse(raw));
    } catch {
      return createEmptyCatalog();
    }
  }
  const res = await fetch('/api/catalog', { credentials: 'include' });
  if (!res.ok) throw new Error('拉取云端衣橱数据失败');
  const data = await res.json();
  return normalizeCatalog(data);
}

export async function saveCatalog(mode: StorageMode, catalog: WardrobeCatalog): Promise<WardrobeCatalog> {
  const next: WardrobeCatalog = {
    ...catalog,
    version: 3,
    updatedAt: new Date().toISOString(),
  };
  if (mode === 'local') {
    localStorage.setItem(LOCAL_CATALOG_KEY, JSON.stringify(next));
    return next;
  }
  const res = await fetch('/api/catalog', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(next),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '保存云端衣橱失败');
  return { ...next, updatedAt: data.updatedAt || next.updatedAt };
}

export async function uploadGarmentImage(
  mode: StorageMode,
  blob: Blob
): Promise<{ id: string; size: number }> {
  if (mode === 'local') {
    const id = `loc_${crypto.randomUUID().replace(/-/g, '')}`;
    await idbPutBlob(id, blob);
    const url = URL.createObjectURL(blob);
    blobUrlCache.set(id, url);
    return { id, size: blob.size };
  }
  const res = await fetch('/api/images', {
    method: 'POST',
    headers: { 'Content-Type': blob.type || 'image/webp' },
    credentials: 'include',
    body: blob,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '上传衣物图片失败');
  const url = URL.createObjectURL(blob);
  blobUrlCache.set(data.id, url);
  return { id: data.id, size: data.size ?? blob.size };
}

export async function deleteGarmentImage(mode: StorageMode, imageId?: string): Promise<void> {
  if (!imageId) return;
  const cached = blobUrlCache.get(imageId);
  if (cached && cached.startsWith('blob:')) {
    URL.revokeObjectURL(cached);
    blobUrlCache.delete(imageId);
  }
  if (mode === 'local' || imageId.startsWith('loc_')) {
    await idbDeleteBlob(imageId).catch(() => {});
    return;
  }
  await fetch(`/api/images/${encodeURIComponent(imageId)}`, {
    method: 'DELETE',
    credentials: 'include',
  }).catch(() => {});
}

export async function resolveImageUrl(mode: StorageMode, imageId?: string): Promise<string | null> {
  if (!imageId) return null;
  const cached = blobUrlCache.get(imageId);
  if (cached) return cached;
  if (mode === 'local' || imageId.startsWith('loc_')) {
    const blob = await idbGetBlob(imageId);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    blobUrlCache.set(imageId, url);
    return url;
  }
  return `/api/images/${encodeURIComponent(imageId)}`;
}

export function getSyncImageSrc(mode: StorageMode, imageId?: string): string | null {
  if (!imageId) return null;
  const cached = blobUrlCache.get(imageId);
  if (cached) return cached;
  if (mode === 'cloud' && !imageId.startsWith('loc_')) {
    return `/api/images/${encodeURIComponent(imageId)}`;
  }
  return null;
}

export async function fetchImageAsBlob(mode: StorageMode, imageId: string): Promise<Blob | null> {
  if (mode === 'local' || imageId.startsWith('loc_')) {
    return idbGetBlob(imageId);
  }
  const res = await fetch(`/api/images/${encodeURIComponent(imageId)}`, { credentials: 'include' });
  if (!res.ok) return null;
  return res.blob();
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

export async function exportFullBackup(
  mode: StorageMode,
  catalog: WardrobeCatalog
): Promise<string> {
  const images: Record<string, string> = {};
  for (const item of catalog.items) {
    for (const imgId of [item.frontImageId, item.backImageId]) {
      if (!imgId || images[imgId]) continue;
      const blob = await fetchImageAsBlob(mode, imgId);
      if (blob) {
        images[imgId] = await blobToDataUrl(blob);
      }
    }
  }
  for (const outfit of catalog.outfits) {
    const imgId = outfit.tryOnImageId;
    if (!imgId || images[imgId]) continue;
    const blob = await fetchImageAsBlob(mode, imgId);
    if (blob) {
      images[imgId] = await blobToDataUrl(blob);
    }
  }
  const avatarId = catalog.preferences.avatarImageId;
  if (avatarId && !images[avatarId]) {
    const blob = await fetchImageAsBlob(mode, avatarId);
    if (blob) {
      images[avatarId] = await blobToDataUrl(blob);
    }
  }
  return JSON.stringify(
    {
      format: 'atelier-wardrobe-backup-v2',
      exportedAt: new Date().toISOString(),
      catalog,
      images,
    },
    null,
    2
  );
}

export async function importFullBackup(
  mode: StorageMode,
  rawJson: string
): Promise<WardrobeCatalog> {
  const parsed = JSON.parse(rawJson);
  if (!parsed?.catalog || !Array.isArray(parsed.catalog.items)) {
    throw new Error('备份文件格式无效');
  }
  const idMap = new Map<string, string>();
  const images: Record<string, string> = parsed.images || {};
  for (const [oldId, dataUrl] of Object.entries(images)) {
    const blob = await dataUrlToBlob(dataUrl);
    const uploaded = await uploadGarmentImage(mode, blob);
    idMap.set(oldId, uploaded.id);
  }
  const migratedCatalog = normalizeCatalog({
    ...parsed.catalog,
    items: parsed.catalog.items.map((item: any) => ({
      ...item,
      frontImageId: idMap.get(item.frontImageId) || item.frontImageId,
      backImageId: item.backImageId ? idMap.get(item.backImageId) || item.backImageId : undefined,
    })),
    outfits: Array.isArray(parsed.catalog.outfits)
      ? parsed.catalog.outfits.map((o: any) => ({
          ...o,
          tryOnImageId: o.tryOnImageId ? idMap.get(o.tryOnImageId) || o.tryOnImageId : undefined,
        }))
      : [],
    preferences: {
      ...(parsed.catalog.preferences || {}),
      avatarImageId: parsed.catalog.preferences?.avatarImageId
        ? idMap.get(parsed.catalog.preferences.avatarImageId) ||
          parsed.catalog.preferences.avatarImageId
        : undefined,
    },
  });
  return saveCatalog(mode, migratedCatalog);
}

export async function fetchWeather(
  city: string,
  lat: number,
  lon: number
): Promise<WeatherInfo | null> {
  try {
    let data: any = null;
    const proxyRes = await fetch(`/api/weather?lat=${lat}&lon=${lon}`).catch(() => null);
    if (proxyRes && proxyRes.ok) {
      const wrapped = await proxyRes.json();
      data = wrapped.weather;
    } else {
      const directRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2`
      );
      if (directRes.ok) data = await directRes.json();
    }
    if (!data?.current) return null;
    const c = data.current;
    const d = data.daily || {};
    return {
      city,
      temp: Math.round(Number(c.temperature_2m ?? 18)),
      apparentTemp: Math.round(Number(c.apparent_temperature ?? c.temperature_2m ?? 18)),
      tempMax: Math.round(Number(d.temperature_2m_max?.[0] ?? c.temperature_2m ?? 22)),
      tempMin: Math.round(Number(d.temperature_2m_min?.[0] ?? c.temperature_2m ?? 12)),
      weatherCode: Number(c.weather_code ?? 0),
      weatherLabel: weatherCodeToLabel(Number(c.weather_code ?? 0)),
      windSpeed: Math.round(Number(c.wind_speed_10m ?? 0)),
      humidity: Math.round(Number(c.relative_humidity_2m ?? 50)),
      precipProb: Math.round(Number(d.precipitation_probability_max?.[0] ?? 0)),
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function loadAiSettings(): AiSettings {
  try {
    const raw = localStorage.getItem(AI_SETTINGS_KEY);
    if (raw) {
      return {
        enabled: false,
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: '',
        model: 'deepseek-chat',
        visionModel: '',
        ...JSON.parse(raw),
      };
    }
  } catch {
    // ignore
  }
  return {
    enabled: false,
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
    visionModel: '',
  };
}

export function saveAiSettings(settings: AiSettings): void {
  localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify(settings));
}

export async function fetchRenderJobs(): Promise<RenderJobsResponse> {
  const res = await fetch('/api/tryon/jobs', { credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '拉取云端画图队列失败');
  return {
    ok: true,
    jobs: Array.isArray(data.jobs) ? data.jobs : [],
    bridgeConfigured: Boolean(data.bridgeConfigured),
    bridgeOnline: Boolean(data.bridgeOnline),
    lastSeenAt: typeof data.lastSeenAt === 'string' ? data.lastSeenAt : null,
  };
}

export interface EnqueueRenderJobInput {
  kind: RenderJobKind;
  outfitId?: string;
  outfitName?: string;
  slots?: OutfitSlots;
  viewMode?: TryOnViewMode;
  scene?: TryOnSceneMode;
  customNote?: string;
  garmentId?: string;
  garmentName?: string;
  garmentSide?: 'front' | 'back';
  sourceImageId?: string;
  autoFillMeta?: boolean;
  stylistPrompt?: string;
  stylistOccasion?: string;
  stylistWeather?: string;
}

export async function enqueueRenderJob(
  input: EnqueueRenderJobInput
): Promise<{ job: CloudRenderJob; deduplicated?: boolean }> {
  const res = await fetch('/api/tryon/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '派发画图任务失败');
  return { job: data.job, deduplicated: Boolean(data.deduplicated) };
}

export async function cancelRenderJob(jobId: string): Promise<void> {
  const res = await fetch(`/api/tryon/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '取消任务失败');
}

export async function generateBridgeToken(): Promise<{ token: string; createdAt: string }> {
  const res = await fetch('/api/tryon/bridge-token', {
    method: 'POST',
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '生成桥接令牌失败');
  return { token: data.token, createdAt: data.createdAt };
}

/** 站内免 Key 搜衣服官方高清商品图（由 Cloudflare Worker 边缘代理聚合） */
export async function searchGarmentImages(
  query: string,
  searchMode: GarmentSearchMode = 'studio'
): Promise<GarmentSearchCandidate[]> {
  const q = query.trim();
  if (!q) return [];
  const res = await fetch(
    `/api/image-search?q=${encodeURIComponent(q)}&mode=${encodeURIComponent(searchMode)}`,
    { credentials: 'include' }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '搜图失败，请稍后重试');
  return Array.isArray(data.items) ? data.items : [];
}

/** 通过 Worker 同源安全代理拉取商品原图转为本地 File，零 CORS 报错直接进抠图画布 */
export async function fetchProxiedImageFile(
  imageUrl: string,
  fallbackUrl?: string,
  nameHint = 'garment'
): Promise<File> {
  const params = new URLSearchParams({ url: imageUrl });
  if (fallbackUrl) params.set('fallback', fallbackUrl);
  const res = await fetch(`/api/image-proxy?${params.toString()}`, {
    credentials: 'include',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `拉取图片失败 (${res.status})`);
  }
  const blob = await res.blob();
  const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
  const safeName = nameHint.replace(/[^\w\u4e00-\u9fa5-]+/g, '_').slice(0, 32) || 'garment';
  return new File([blob], `${safeName}.${ext}`, { type: blob.type || 'image/jpeg' });
}

export function calcStorageBytes(catalog: WardrobeCatalog): number {
  let total = new Blob([JSON.stringify(catalog)]).size;
  for (const item of catalog.items) {
    total += (item.frontSize || 0) + (item.backSize || 0);
  }
  for (const outfit of catalog.outfits) {
    total += outfit.tryOnImageSize || 0;
  }
  total += catalog.preferences.avatarSize || 0;
  return total;
}
