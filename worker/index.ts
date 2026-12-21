/**
 * Atelier 智能电子衣橱 · Cloudflare Workers + KV 后端
 * - 零信用卡免实名部署，独立 Worker + 独立 KV (1 GB 免费存储)
 * - 首次访问自助初始化私人访问口令（PBKDF2-SHA256 加盐哈希 + HttpOnly HMAC Cookie）
 * - 二进制透明 WebP 独立键存储 + 强缓存，单次拉取衣橱元数据仅消耗 1 次 KV 读
 */

interface KVBinding {
  get(key: string, type?: 'text' | 'json' | 'arrayBuffer' | 'stream'): Promise<any>;
  getWithMetadata<T = Record<string, unknown>>(
    key: string,
    type?: 'text' | 'json' | 'arrayBuffer' | 'stream'
  ): Promise<{ value: any; metadata: T | null }>;
  put(
    key: string,
    value: string | ArrayBuffer | ArrayBufferView | ReadableStream,
    options?: { metadata?: Record<string, unknown>; expirationTtl?: number }
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

interface Env {
  WARDROBE_KV: KVBinding;
  ASSETS: { fetch: (req: Request) => Promise<Response> };
}

interface AuthRecord {
  saltHex: string;
  hashHex: string;
  sessionSecretHex: string;
  createdAt: string;
  updatedAt: string;
}

interface BridgeRecord {
  tokenHashHex: string;
  createdAt: string;
  updatedAt: string;
}

interface BridgeSeenRecord {
  lastSeenAt: string;
  host?: string;
}

interface RenderJob {
  id: string;
  kind: 'outfit_tryon' | 'garment_wash' | 'stylist_advice';
  status: 'pending' | 'running' | 'done' | 'failed';
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  resultImageId?: string;
  outfitId?: string;
  outfitName?: string;
  slots?: Record<string, string | string[] | undefined>;
  viewMode?: 'front' | 'front_back' | 'three_view';
  scene?: 'studio_white' | 'editorial_warm' | 'street_natural' | 'business_window';
  customNote?: string;
  garmentId?: string;
  garmentName?: string;
  garmentSide?: 'front' | 'back';
  sourceImageId?: string;
  autoFillMeta?: boolean;
  stylistPrompt?: string;
  stylistOccasion?: string;
  stylistWeather?: string;
  stylistSummary?: string;
  stylistSuggestions?: Array<{
    id: string;
    title: string;
    reason: string;
    score: number;
    slots: Record<string, string | string[] | undefined>;
    tags: string[];
    source: 'ai';
  }>;
}

interface RenderQueueRecord {
  jobs: RenderJob[];
}

const COOKIE_NAME = 'atelier_session';
const AUTH_KEY = 'sys:auth';
const BRIDGE_KEY = 'sys:bridge';
const BRIDGE_SEEN_KEY = 'sys:bridge_seen';
const QUEUE_KEY = 'sys:tryon_queue';
const CATALOG_KEY = 'data:catalog';
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 天
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 单图上限 5 MB（前端实际压缩至 ~100 KB）
const MAX_QUEUE_JOBS = 30;
const RUNNING_STALE_MS = 12 * 60 * 1000; // 12 分钟未完成视为异常超时
const BRIDGE_SEEN_WRITE_INTERVAL_MS = 15 * 60 * 1000; // 最多每 15 分钟写一次心跳，保护 KV 1000 写/天额度

// 模块级内存心跳（热 Worker 实例精准秒判在线，0 KV 写入）
let memBridgeLastSeenMs = 0;
let memBridgeLastWrittenMs = 0;

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hashPasscode(passcode: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: fromHex(saltHex),
      iterations: 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return toHex(new Uint8Array(bits));
}

async function signSessionToken(secretHex: string, expUnixSec: number): Promise<string> {
  const payload = `v1.${expUnixSec}`;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    fromHex(secretHex),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return `${payload}.${toHex(new Uint8Array(sig))}`;
}

async function verifySessionToken(token: string | null, secretHex: string): Promise<boolean> {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = await signSessionToken(secretHex, exp);
  return timingSafeEqualHex(token, expected);
}

function parseCookie(req: Request, name: string): string | null {
  const raw = req.headers.get('Cookie');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

function buildSessionCookie(req: Request, token: string, maxAge = SESSION_MAX_AGE): string {
  const url = new URL(req.url);
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function defaultCatalog() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    items: [],
    outfits: [],
    customBrands: [],
    preferences: {
      city: '上海',
      lat: 31.2304,
      lon: 121.4737,
      theme: 'light',
      bodyShape: 'standard',
    },
  };
}

function isAllowedPublicHttpsUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return toHex(new Uint8Array(digest));
}

function base64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.includes(',') ? b64.slice(b64.indexOf(',') + 1) : b64;
  const bin = atob(cleaned.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function extractUpperLayers(slots?: Record<string, unknown>): string[] {
  if (!slots) return [];
  const raw = Array.isArray(slots.upperLayers)
    ? slots.upperLayers
    : [slots.top, slots.midlayer, slots.outerwear];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of raw) {
    if (typeof id === 'string' && id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function slotsSignature(slots?: Record<string, unknown>): string {
  const s = slots || {};
  const upper = extractUpperLayers(s).join(',');
  return [
    `upper:${upper}`,
    `bottom:${typeof s.bottom === 'string' ? s.bottom : ''}`,
    `socks:${typeof s.socks === 'string' ? s.socks : ''}`,
    `shoes:${typeof s.shoes === 'string' ? s.shoes : ''}`,
    `scarf_hat:${typeof s.scarf_hat === 'string' ? s.scarf_hat : ''}`,
    `bag_acc:${typeof s.bag_acc === 'string' ? s.bag_acc : ''}`,
  ].join('|');
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
}

async function getBridgeRecord(env: Env): Promise<BridgeRecord | null> {
  const data = await env.WARDROBE_KV.get(BRIDGE_KEY, 'json');
  return data ? (data as BridgeRecord) : null;
}

async function requireBridgeAuth(
  req: Request,
  env: Env
): Promise<{ ok: true } | { ok: false; resp: Response }> {
  const rawToken = String(req.headers.get('X-Bridge-Token') || '').trim();
  if (!rawToken) {
    return { ok: false, resp: json({ error: '缺少 X-Bridge-Token 桥接令牌' }, 401) };
  }
  const bridge = await getBridgeRecord(env);
  if (!bridge?.tokenHashHex) {
    return { ok: false, resp: json({ error: '尚未配置本机桥接令牌' }, 403) };
  }
  const candidateHash = await sha256Hex(rawToken);
  if (!timingSafeEqualHex(candidateHash, bridge.tokenHashHex)) {
    return { ok: false, resp: json({ error: '桥接令牌无效' }, 401) };
  }
  return { ok: true };
}

async function touchBridgeSeen(env: Env, host?: string | null): Promise<void> {
  const now = Date.now();
  memBridgeLastSeenMs = now;
  if (now - memBridgeLastWrittenMs >= BRIDGE_SEEN_WRITE_INTERVAL_MS) {
    memBridgeLastWrittenMs = now;
    const rec: BridgeSeenRecord = {
      lastSeenAt: new Date(now).toISOString(),
      host: host ? String(host).slice(0, 64) : undefined,
    };
    await env.WARDROBE_KV.put(BRIDGE_SEEN_KEY, JSON.stringify(rec)).catch(() => {});
  }
}

async function getBridgeStatus(
  env: Env
): Promise<{ bridgeConfigured: boolean; bridgeOnline: boolean; lastSeenAt: string | null }> {
  const bridge = await getBridgeRecord(env);
  const bridgeConfigured = Boolean(bridge?.tokenHashHex);
  if (!bridgeConfigured) {
    return { bridgeConfigured: false, bridgeOnline: false, lastSeenAt: null };
  }
  const now = Date.now();
  if (memBridgeLastSeenMs > 0) {
    return {
      bridgeConfigured: true,
      bridgeOnline: now - memBridgeLastSeenMs <= 60_000,
      lastSeenAt: new Date(memBridgeLastSeenMs).toISOString(),
    };
  }
  const seen = (await env.WARDROBE_KV.get(BRIDGE_SEEN_KEY, 'json')) as BridgeSeenRecord | null;
  if (!seen?.lastSeenAt) {
    return { bridgeConfigured: true, bridgeOnline: false, lastSeenAt: null };
  }
  const seenMs = Date.parse(seen.lastSeenAt);
  const online = Number.isFinite(seenMs) && now - seenMs <= BRIDGE_SEEN_WRITE_INTERVAL_MS + 90_000;
  return { bridgeConfigured: true, bridgeOnline: online, lastSeenAt: seen.lastSeenAt };
}

async function loadRenderQueue(env: Env): Promise<{ jobs: RenderJob[]; mutated: boolean }> {
  const raw = (await env.WARDROBE_KV.get(QUEUE_KEY, 'json')) as RenderQueueRecord | null;
  const list: RenderJob[] = Array.isArray(raw?.jobs) ? raw!.jobs : [];
  const now = Date.now();
  let mutated = false;
  const jobs = list.map((job) => {
    if (job.status === 'running') {
      const refMs = Date.parse(job.startedAt || job.updatedAt || job.createdAt);
      if (Number.isFinite(refMs) && now - refMs > RUNNING_STALE_MS) {
        mutated = true;
        return {
          ...job,
          status: 'failed' as const,
          error: '电脑端绘图超时（超过 12 分钟未回传），可重新派单',
          updatedAt: new Date(now).toISOString(),
        };
      }
    }
    return job;
  });
  return { jobs, mutated };
}

async function saveRenderQueue(env: Env, jobs: RenderJob[]): Promise<void> {
  await env.WARDROBE_KV.put(QUEUE_KEY, JSON.stringify({ jobs: jobs.slice(0, MAX_QUEUE_JOBS) }));
}

async function getAuthRecord(env: Env): Promise<AuthRecord | null> {
  const data = await env.WARDROBE_KV.get(AUTH_KEY, 'json');
  return data ? (data as AuthRecord) : null;
}

async function requireAuth(req: Request, env: Env): Promise<{ ok: true; auth: AuthRecord } | { ok: false; resp: Response }> {
  const auth = await getAuthRecord(env);
  if (!auth) {
    return { ok: false, resp: json({ error: '尚未初始化私人访问口令', code: 'NOT_INITIALIZED' }, 401) };
  }
  const token = parseCookie(req, COOKIE_NAME);
  const valid = await verifySessionToken(token, auth.sessionSecretHex);
  if (!valid) {
    return { ok: false, resp: json({ error: '登录状态已失效，请重新输入口令', code: 'UNAUTHORIZED' }, 401) };
  }
  return { ok: true, auth };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // 仅拦截 /api/*，其余静态资源交由 ASSETS 处理
    if (!pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    try {
      // 1. 健康检查
      if (pathname === '/api/health' && request.method === 'GET') {
        return json({
          ok: true,
          service: 'atelier-wardrobe',
          storage: 'cloudflare-kv',
          quotaMb: 1024,
          timestamp: new Date().toISOString(),
        });
      }

      // 2. 鉴权状态
      if (pathname === '/api/auth/status' && request.method === 'GET') {
        const auth = await getAuthRecord(env);
        if (!auth) {
          return json({ initialized: false, authenticated: false });
        }
        const token = parseCookie(request, COOKIE_NAME);
        const authenticated = await verifySessionToken(token, auth.sessionSecretHex);
        return json({ initialized: true, authenticated });
      }

      // 3. 首次初始化口令（只允许执行一次）
      if (pathname === '/api/auth/setup' && request.method === 'POST') {
        const existing = await getAuthRecord(env);
        if (existing) {
          return json({ error: '私人衣橱已设置过口令，请直接登录' }, 403);
        }
        const body = (await request.json().catch(() => null)) as { passcode?: string } | null;
        const passcode = String(body?.passcode ?? '').trim();
        if (passcode.length < 4 || passcode.length > 64) {
          return json({ error: '口令长度需在 4 到 64 个字符之间' }, 400);
        }
        const saltHex = toHex(crypto.getRandomValues(new Uint8Array(16)));
        const sessionSecretHex = toHex(crypto.getRandomValues(new Uint8Array(32)));
        const hashHex = await hashPasscode(passcode, saltHex);
        const now = new Date().toISOString();
        const record: AuthRecord = {
          saltHex,
          hashHex,
          sessionSecretHex,
          createdAt: now,
          updatedAt: now,
        };
        await env.WARDROBE_KV.put(AUTH_KEY, JSON.stringify(record));
        const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE;
        const token = await signSessionToken(sessionSecretHex, exp);
        return json({ ok: true, initialized: true, authenticated: true }, 200, {
          'Set-Cookie': buildSessionCookie(request, token),
        });
      }

      // 4. 口令登录
      if (pathname === '/api/auth/login' && request.method === 'POST') {
        const auth = await getAuthRecord(env);
        if (!auth) {
          return json({ error: '请先设置初始访问口令' }, 400);
        }
        const body = (await request.json().catch(() => null)) as { passcode?: string } | null;
        const passcode = String(body?.passcode ?? '').trim();
        const hashHex = await hashPasscode(passcode, auth.saltHex);
        if (!timingSafeEqualHex(hashHex, auth.hashHex)) {
          return json({ error: '口令不正确，请重试' }, 401);
        }
        const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE;
        const token = await signSessionToken(auth.sessionSecretHex, exp);
        return json({ ok: true, authenticated: true }, 200, {
          'Set-Cookie': buildSessionCookie(request, token),
        });
      }

      // 5. 退出登录
      if (pathname === '/api/auth/logout' && request.method === 'POST') {
        return json({ ok: true }, 200, {
          'Set-Cookie': buildSessionCookie(request, '', 0),
        });
      }

      // 6. 免费实时天气代理（免鉴权或已鉴权均可，用于穿搭建议）
      if (pathname === '/api/weather' && request.method === 'GET') {
        const lat = Number(url.searchParams.get('lat') ?? '31.2304');
        const lon = Number(url.searchParams.get('lon') ?? '121.4737');
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          return json({ error: '坐标参数无效' }, 400);
        }
        const meteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2`;
        const res = await fetch(meteoUrl, {
          cf: { cacheTtl: 1800, cacheEverything: true },
        } as RequestInit);
        if (!res.ok) {
          return json({ error: '天气服务暂时不可用' }, 502);
        }
        const weather = await res.json();
        return json({ ok: true, weather }, 200, {
          'Cache-Control': 'public, max-age=600',
        });
      }

      // ===== 本机 Antigravity 桥接守护进程专用接口（X-Bridge-Token 校验，独立于浏览器 Cookie） =====
      if (pathname.startsWith('/api/bridge/')) {
        const bGuard = await requireBridgeAuth(request, env);
        if (!bGuard.ok) return bGuard.resp;

        // B1. 轻量轮询待画任务（空闲期 0 KV 写；DryRun 自检不误刷在线心跳）
        if (pathname === '/api/bridge/poll' && request.method === 'GET') {
          if (request.headers.get('X-Bridge-DryRun') !== '1') {
            await touchBridgeSeen(env, request.headers.get('X-Bridge-Host'));
          }
          const { jobs, mutated } = await loadRenderQueue(env);
          if (mutated) {
            await saveRenderQueue(env, jobs);
          }
          const pending = jobs.filter((j) => j.status === 'pending');
          const running = jobs.filter((j) => j.status === 'running');
          // 先进先出：优先最早提交的任务
          const nextJob = pending.length > 0 ? pending[pending.length - 1] : null;
          return json({
            ok: true,
            pendingCount: pending.length,
            runningCount: running.length,
            nextJob,
          });
        }

        // B2. 读取私有图片（供本机 Antigravity 拉取衣服图与可选底照）
        const bImgMatch = pathname.match(/^\/api\/bridge\/images\/([a-zA-Z0-9_-]{8,64})$/);
        if (bImgMatch && request.method === 'GET') {
          const id = bImgMatch[1];
          const { value, metadata } = await env.WARDROBE_KV.getWithMetadata<{
            contentType?: string;
          }>(`img:${id}`, 'arrayBuffer');
          if (!value) return new Response('Image Not Found', { status: 404 });
          return new Response(value, {
            status: 200,
            headers: {
              'Content-Type': metadata?.contentType || 'image/webp',
              'Cache-Control': 'no-store',
            },
          });
        }

        // B3. 认领待画任务并返回完整衣物/穿搭/模特上下文
        const claimMatch = pathname.match(/^\/api\/bridge\/jobs\/([a-zA-Z0-9_-]{6,64})\/claim$/);
        if (claimMatch && request.method === 'POST') {
          await touchBridgeSeen(env, request.headers.get('X-Bridge-Host'));
          const jobId = claimMatch[1];
          const { jobs } = await loadRenderQueue(env);
          const idx = jobs.findIndex((j) => j.id === jobId);
          if (idx === -1) return json({ error: '任务不存在' }, 404);
          const target = jobs[idx];
          if (target.status !== 'pending' && target.status !== 'running') {
            return json({ error: `任务当前状态为 ${target.status}，无法认领` }, 409);
          }
          const nowIso = new Date().toISOString();
          const claimed: RenderJob = {
            ...target,
            status: 'running',
            startedAt: target.startedAt || nowIso,
            updatedAt: nowIso,
          };
          jobs[idx] = claimed;
          await saveRenderQueue(env, jobs);

          const catalog = ((await env.WARDROBE_KV.get(CATALOG_KEY, 'json')) || defaultCatalog()) as any;
          const allItems: any[] = Array.isArray(catalog.items) ? catalog.items : [];
          const allOutfits: any[] = Array.isArray(catalog.outfits) ? catalog.outfits : [];
          const prefs = catalog.preferences || {};

          if (claimed.kind === 'outfit_tryon') {
            const outfit =
              allOutfits.find((o) => o.id === claimed.outfitId) ||
              allOutfits.find((o) => slotsSignature(o.slots) === slotsSignature(claimed.slots)) ||
              null;
            const effectiveSlots = (claimed.slots || outfit?.slots || {}) as Record<string, unknown>;
            const upperIds = extractUpperLayers(effectiveSlots);
            const resolvedItems: {
              slot: string;
              layerIndex?: number;
              layerTotal?: number;
              item: any;
            }[] = [];

            // 先按由内到外的严格顺序解析全部上身叠穿单品（支持同品类强行叠加与任意多层）
            const validUpper = upperIds
              .map((gid) => allItems.find((it) => it.id === gid))
              .filter(Boolean);
            validUpper.forEach((found, idx) => {
              resolvedItems.push({
                slot: 'upper_layer',
                layerIndex: idx + 1,
                layerTotal: validUpper.length,
                item: found,
              });
            });

            // 再解析下装、袜子、鞋履、围巾帽饰、包袋配饰
            for (const slot of ['bottom', 'socks', 'shoes', 'scarf_hat', 'bag_acc']) {
              const gid = effectiveSlots[slot];
              const found = typeof gid === 'string' ? allItems.find((it) => it.id === gid) : null;
              if (found) resolvedItems.push({ slot, item: found });
            }
            return json({
              ok: true,
              job: claimed,
              outfit,
              items: resolvedItems,
              preferences: {
                bodyShape: prefs.bodyShape || 'standard',
                modelGender: prefs.modelGender || 'male',
                modelHeightCm: prefs.modelHeightCm || 175,
                modelWeightKg: prefs.modelWeightKg || 68,
                avatarImageId: prefs.avatarImageId || null,
              },
            });
          } else if (claimed.kind === 'stylist_advice') {
            const readyItems = allItems
              .filter(
                (it) =>
                  !it.isPrivate &&
                  it.category !== 'innerwear' &&
                  (it.status === 'in_closet' || !it.status)
              )
              .map((it) => ({
                id: it.id,
                name: it.name,
                category: it.category,
                subCategory: it.subCategory,
                brand: it.brand,
                colorName: it.colorName,
                seasons: it.seasons,
                tempRange: it.tempRange,
                thickness: it.thickness,
                material: it.material || '',
                styles: it.styles || [],
                wearCount: it.wearCount || 0,
                lastWornAt: it.lastWornAt || null,
                note: it.note || '',
              }));
            const recentWearLogs = (Array.isArray(catalog.wearLogs) ? catalog.wearLogs : [])
              .slice(0, 7)
              .map((w: any) => ({
                date: w.date,
                weatherSummary: w.weatherSummary || '',
                itemIds: Array.isArray(w.itemIds) ? w.itemIds : [],
                note: w.note || '',
              }));
            return json({
              ok: true,
              job: claimed,
              wardrobeItems: readyItems,
              recentWearLogs,
              preferences: {
                city: prefs.city || '上海',
                bodyShape: prefs.bodyShape || 'standard',
                modelGender: prefs.modelGender || 'male',
                modelHeightCm: prefs.modelHeightCm || 175,
                modelWeightKg: prefs.modelWeightKg || 68,
              },
            });
          } else {
            const foundGarment = allItems.find((it) => it.id === claimed.garmentId) || null;
            const fallbackGarment =
              !foundGarment && claimed.sourceImageId
                ? {
                    id: claimed.garmentId,
                    name: claimed.garmentName || '待修衣物',
                    frontImageId: claimed.garmentSide === 'back' ? '' : claimed.sourceImageId,
                    backImageId: claimed.garmentSide === 'back' ? claimed.sourceImageId : undefined,
                  }
                : null;
            const garment = foundGarment || fallbackGarment;
            const resolvedSourceImageId =
              claimed.sourceImageId ||
              (claimed.garmentSide === 'back' && garment?.backImageId
                ? garment.backImageId
                : garment?.frontImageId) ||
              null;
            return json({
              ok: true,
              job: claimed,
              garment,
              sourceImageId: resolvedSourceImageId,
              preferences: {
                bodyShape: prefs.bodyShape || 'standard',
              },
            });
          }
        }

        // B4. 完成任务：图像类写入高清 WebP 到 KV；造型师任务保存搭配方案 JSON
        const doneMatch = pathname.match(/^\/api\/bridge\/jobs\/([a-zA-Z0-9_-]{6,64})\/complete$/);
        if (doneMatch && request.method === 'POST') {
          await touchBridgeSeen(env, request.headers.get('X-Bridge-Host'));
          const jobId = doneMatch[1];
          const body = (await request.json().catch(() => null)) as {
            imageBase64?: string;
            contentType?: string;
            caption?: string;
            stylistSummary?: string;
            stylistSuggestions?: Array<{
              id?: string;
              title?: string;
              reason?: string;
              score?: number;
              slots?: Record<string, unknown>;
              tags?: string[];
            }>;
            autoMeta?: {
              name?: string;
              category?: string;
              subCategory?: string;
              brand?: string;
              colorName?: string;
              colorHex?: string;
              seasons?: string[];
              tempRange?: string[];
              thickness?: string;
              material?: string;
              styles?: string[];
            };
          } | null;

          const { jobs } = await loadRenderQueue(env);
          const idx = jobs.findIndex((j) => j.id === jobId);
          if (idx === -1) return json({ error: '任务不存在' }, 404);
          const target = jobs[idx];
          const nowIso = new Date().toISOString();

          // 分支 1：Antigravity 私人造型师纯文本/JSON 方案回传
          if (target.kind === 'stylist_advice') {
            const rawList = Array.isArray(body?.stylistSuggestions) ? body!.stylistSuggestions : [];
            if (rawList.length === 0) {
              return json({ error: '缺少 stylistSuggestions 搭配方案列表' }, 400);
            }
            const catalog = ((await env.WARDROBE_KV.get(CATALOG_KEY, 'json')) || defaultCatalog()) as any;
            const validIdSet = new Set<string>(
              (Array.isArray(catalog.items) ? catalog.items : []).map((it: any) => String(it.id))
            );
            const allowedSlotKeys = ['outerwear', 'midlayer', 'top', 'bottom', 'socks', 'shoes', 'scarf_hat', 'bag_acc'];
            const cleaned = rawList
              .slice(0, 4)
              .map((s, sIdx) => {
                const rawSlots = (s?.slots && typeof s.slots === 'object' ? s.slots : {}) as Record<string, unknown>;
                const cleanSlots: Record<string, string | string[] | undefined> = {};
                if (Array.isArray(rawSlots.upperLayers)) {
                  const arr = Array.from(
                    new Set(
                      rawSlots.upperLayers
                        .filter((x): x is string => typeof x === 'string' && validIdSet.has(x))
                        .slice(0, 6)
                    )
                  );
                  if (arr.length > 0) cleanSlots.upperLayers = arr;
                }
                for (const k of allowedSlotKeys) {
                  const v = rawSlots[k];
                  if (typeof v === 'string' && validIdSet.has(v)) {
                    cleanSlots[k] = v;
                  }
                }
                const upper = extractUpperLayers(cleanSlots);
                if (upper.length > 0 && !cleanSlots.upperLayers) {
                  cleanSlots.upperLayers = upper;
                }
                const pickedCount = upper.length + ['bottom', 'socks', 'shoes', 'scarf_hat', 'bag_acc'].filter((k) => Boolean(cleanSlots[k])).length;
                if (pickedCount === 0) return null;
                return {
                  id: `agy_sug_${jobId}_${sIdx + 1}`,
                  title: String(s?.title || `Antigravity 造型方案 ${sIdx + 1}`).trim().slice(0, 48),
                  reason: String(s?.reason || '根据你当前衣橱版型、材质与气温为你定制的层次搭配。').trim().slice(0, 360),
                  score: Math.min(99, Math.max(70, Math.round(Number(s?.score) || 92))),
                  slots: cleanSlots,
                  tags: Array.isArray(s?.tags)
                    ? s.tags.filter((t): t is string => typeof t === 'string' && Boolean(t.trim())).slice(0, 4)
                    : ['Antigravity 定制'],
                  source: 'ai' as const,
                };
              })
              .filter((x): x is NonNullable<typeof x> => Boolean(x));

            if (cleaned.length === 0) {
              return json({ error: '回传的方案未匹配到你衣橱中的有效衣物 ID' }, 400);
            }
            jobs[idx] = {
              ...target,
              status: 'done',
              stylistSummary: body?.stylistSummary
                ? String(body.stylistSummary).trim().slice(0, 260)
                : body?.caption
                  ? String(body.caption).trim().slice(0, 260)
                  : undefined,
              stylistSuggestions: cleaned,
              completedAt: nowIso,
              updatedAt: nowIso,
              error: undefined,
            };
            await saveRenderQueue(env, jobs);
            return json({
              ok: true,
              jobId,
              kind: 'stylist_advice',
              suggestionCount: cleaned.length,
            });
          }

          // 分支 2：整套试穿 / 单件棚拍洗图（图像回传）
          if (!body?.imageBase64) {
            return json({ error: '缺少 imageBase64 图像数据' }, 400);
          }
          const contentType = body.contentType || 'image/webp';
          if (!/^image\/(webp|png|jpeg|avif)/i.test(contentType)) {
            return json({ error: '仅支持 webp / png / jpeg 格式' }, 400);
          }
          const bytes = base64ToBytes(body.imageBase64);
          if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
            return json({ error: '回传图片体积超出 5MB 限制' }, 413);
          }

          const newImgId = crypto.randomUUID().replace(/-/g, '');
          await env.WARDROBE_KV.put(`img:${newImgId}`, bytes, {
            metadata: {
              contentType,
              size: bytes.byteLength,
              createdAt: nowIso,
              source: 'antigravity-bridge',
            },
          });

          const catalog = ((await env.WARDROBE_KV.get(CATALOG_KEY, 'json')) || defaultCatalog()) as any;
          let replacedOldId: string | undefined;

          if (target.kind === 'outfit_tryon') {
            const outfits: any[] = Array.isArray(catalog.outfits) ? catalog.outfits : [];
            const targetSig = slotsSignature(target.slots);
            let outfitIdx = target.outfitId
              ? outfits.findIndex((o) => o.id === target.outfitId)
              : -1;
            if (outfitIdx === -1 && target.slots) {
              outfitIdx = outfits.findIndex((o) => slotsSignature(o.slots) === targetSig);
            }
            if (outfitIdx >= 0) {
              replacedOldId = outfits[outfitIdx].tryOnImageId;
              outfits[outfitIdx] = {
                ...outfits[outfitIdx],
                tryOnImageId: newImgId,
                tryOnImageSize: bytes.byteLength,
                tryOnCaption: body.caption || outfits[outfitIdx].tryOnCaption || 'Antigravity 真实试穿大片',
              };
            } else {
              outfits.unshift({
                id: target.outfitId || `look_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
                name: target.outfitName || `AI 试穿穿搭 ${nowIso.slice(0, 10)}`,
                occasion: '日常通勤',
                seasons: ['spring', 'autumn'],
                slots: target.slots || {},
                tryOnImageId: newImgId,
                tryOnImageSize: bytes.byteLength,
                tryOnCaption: body.caption || 'Antigravity 真实试穿大片',
                createdAt: nowIso,
              });
            }
            catalog.outfits = outfits;
          } else if (target.kind === 'garment_wash' && target.garmentId) {
            const items: any[] = Array.isArray(catalog.items) ? catalog.items : [];
            const itemIdx = items.findIndex((it) => it.id === target.garmentId);
            if (itemIdx >= 0) {
              const side = target.garmentSide === 'back' ? 'back' : 'front';
              const cur = items[itemIdx];
              const nextItem: Record<string, unknown> = {
                ...cur,
                updatedAt: nowIso,
              };
              if (side === 'back') {
                replacedOldId = cur.backImageId;
                nextItem.backImageId = newImgId;
                nextItem.backSize = bytes.byteLength;
              } else {
                replacedOldId = cur.frontImageId;
                nextItem.frontImageId = newImgId;
                nextItem.frontSize = bytes.byteLength;
              }

              // 若开启自动识图填充且电脑端回传了 autoMeta，智能补全品牌/品类/颜色/季节/适温/材质/风格/名称
              // 绝不覆盖用户手填的收纳位置、尺码、单价、数量、购入日期、穿次与个人备注
              if (target.autoFillMeta !== false && body.autoMeta && typeof body.autoMeta === 'object') {
                const m = body.autoMeta;
                const validCats = new Set([
                  'outerwear',
                  'top',
                  'bottom',
                  'socks',
                  'shoes',
                  'scarf_hat',
                  'bag_acc',
                  'innerwear',
                ]);
                const validSeasons = new Set(['spring', 'summer', 'autumn', 'winter']);
                const validTemps = new Set(['freezing', 'cool', 'mild', 'hot']);
                const validThick = new Set(['thin', 'medium', 'thick']);
                const validStyles = new Set([
                  'minimal',
                  'commute',
                  'casual',
                  'sport',
                  'street',
                  'vintage',
                  'outdoor',
                ]);

                if (typeof m.category === 'string' && validCats.has(m.category)) {
                  nextItem.category = m.category;
                }
                if (typeof m.subCategory === 'string' && m.subCategory.trim()) {
                  nextItem.subCategory = m.subCategory.trim().slice(0, 32);
                }
                if (
                  typeof m.brand === 'string' &&
                  m.brand.trim() &&
                  m.brand.trim() !== '未填品牌'
                ) {
                  nextItem.brand = m.brand.trim().slice(0, 48);
                }
                if (typeof m.colorName === 'string' && m.colorName.trim()) {
                  nextItem.colorName = m.colorName.trim().slice(0, 20);
                }
                if (typeof m.colorHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(m.colorHex.trim())) {
                  nextItem.colorHex = m.colorHex.trim();
                }
                if (Array.isArray(m.seasons)) {
                  const s = m.seasons.filter((x) => typeof x === 'string' && validSeasons.has(x));
                  if (s.length > 0) nextItem.seasons = Array.from(new Set(s));
                }
                if (Array.isArray(m.tempRange)) {
                  const t = m.tempRange.filter((x) => typeof x === 'string' && validTemps.has(x));
                  if (t.length > 0) nextItem.tempRange = Array.from(new Set(t));
                }
                if (typeof m.thickness === 'string' && validThick.has(m.thickness)) {
                  nextItem.thickness = m.thickness;
                }
                if (typeof m.material === 'string' && m.material.trim()) {
                  nextItem.material = m.material.trim().slice(0, 40);
                }
                if (Array.isArray(m.styles)) {
                  const st = m.styles.filter((x) => typeof x === 'string' && validStyles.has(x));
                  if (st.length > 0) nextItem.styles = Array.from(new Set(st));
                }
                if (typeof m.name === 'string' && m.name.trim()) {
                  nextItem.name = m.name.trim().slice(0, 64);
                }
              }

              items[itemIdx] = nextItem;
              catalog.items = items;
            }
          }

          catalog.updatedAt = nowIso;
          await env.WARDROBE_KV.put(CATALOG_KEY, JSON.stringify(catalog));

          if (replacedOldId && replacedOldId !== newImgId) {
            await env.WARDROBE_KV.delete(`img:${replacedOldId}`).catch(() => {});
          }

          jobs[idx] = {
            ...target,
            status: 'done',
            resultImageId: newImgId,
            completedAt: nowIso,
            updatedAt: nowIso,
            error: undefined,
          };
          await saveRenderQueue(env, jobs);

          return json({
            ok: true,
            jobId,
            resultImageId: newImgId,
            size: bytes.byteLength,
          });
        }

        // B5. 任务失败回传
        const failMatch = pathname.match(/^\/api\/bridge\/jobs\/([a-zA-Z0-9_-]{6,64})\/fail$/);
        if (failMatch && request.method === 'POST') {
          await touchBridgeSeen(env, request.headers.get('X-Bridge-Host'));
          const jobId = failMatch[1];
          const body = (await request.json().catch(() => null)) as { error?: string } | null;
          const { jobs } = await loadRenderQueue(env);
          const idx = jobs.findIndex((j) => j.id === jobId);
          if (idx === -1) return json({ error: '任务不存在' }, 404);
          jobs[idx] = {
            ...jobs[idx],
            status: 'failed',
            error: String(body?.error || '电脑端生图执行失败').slice(0, 240),
            updatedAt: new Date().toISOString(),
          };
          await saveRenderQueue(env, jobs);
          return json({ ok: true, jobId });
        }

        return json({ error: 'Bridge API 路由不存在' }, 404);
      }

      // ===== 以下所有接口均需通过私人访问口令校验 =====
      const guard = await requireAuth(request, env);
      if (!guard.ok) return guard.resp;

      // 7. 修改私人访问口令
      if (pathname === '/api/auth/change-passcode' && request.method === 'POST') {
        const body = (await request.json().catch(() => null)) as {
          oldPasscode?: string;
          newPasscode?: string;
        } | null;
        const oldPasscode = String(body?.oldPasscode ?? '').trim();
        const newPasscode = String(body?.newPasscode ?? '').trim();
        if (newPasscode.length < 4 || newPasscode.length > 64) {
          return json({ error: '新口令长度需在 4 到 64 个字符之间' }, 400);
        }
        const oldHash = await hashPasscode(oldPasscode, guard.auth.saltHex);
        if (!timingSafeEqualHex(oldHash, guard.auth.hashHex)) {
          return json({ error: '原口令不正确' }, 401);
        }
        const saltHex = toHex(crypto.getRandomValues(new Uint8Array(16)));
        const sessionSecretHex = toHex(crypto.getRandomValues(new Uint8Array(32)));
        const hashHex = await hashPasscode(newPasscode, saltHex);
        const updated: AuthRecord = {
          saltHex,
          hashHex,
          sessionSecretHex,
          createdAt: guard.auth.createdAt,
          updatedAt: new Date().toISOString(),
        };
        await env.WARDROBE_KV.put(AUTH_KEY, JSON.stringify(updated));
        const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE;
        const token = await signSessionToken(sessionSecretHex, exp);
        return json({ ok: true }, 200, {
          'Set-Cookie': buildSessionCookie(request, token),
        });
      }

      // 8. 读取完整衣橱目录（单次 KV 读）
      if (pathname === '/api/catalog' && request.method === 'GET') {
        const data = await env.WARDROBE_KV.get(CATALOG_KEY, 'json');
        return json(data ?? defaultCatalog());
      }

      // 9. 保存完整衣橱目录（单次 KV 写）
      if (pathname === '/api/catalog' && request.method === 'PUT') {
        const raw = await request.text();
        if (raw.length > 10 * 1024 * 1024) {
          return json({ error: '目录数据超出单次写入上限' }, 413);
        }
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return json({ error: 'JSON 格式非法' }, 400);
        }
        parsed.updatedAt = new Date().toISOString();
        await env.WARDROBE_KV.put(CATALOG_KEY, JSON.stringify(parsed));
        return json({ ok: true, updatedAt: parsed.updatedAt });
      }

      // 10. 上传衣物抠图图片（透明 WebP / PNG）
      if (pathname === '/api/images' && request.method === 'POST') {
        const contentType = request.headers.get('Content-Type') || 'image/webp';
        if (!/^image\/(webp|png|jpeg|avif)/i.test(contentType)) {
          return json({ error: '仅支持 webp / png / jpeg 图片格式' }, 400);
        }
        const buf = await request.arrayBuffer();
        if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_BYTES) {
          return json({ error: '图片体积需在 1B 到 5MB 之间' }, 413);
        }
        const id = crypto.randomUUID().replace(/-/g, '');
        await env.WARDROBE_KV.put(`img:${id}`, buf, {
          metadata: {
            contentType,
            size: buf.byteLength,
            createdAt: new Date().toISOString(),
          },
        });
        return json({
          ok: true,
          id,
          size: buf.byteLength,
          contentType,
          url: `/api/images/${id}`,
        });
      }

      // 11. 获取/删除衣物图片
      const imgMatch = pathname.match(/^\/api\/images\/([a-zA-Z0-9_-]{8,64})$/);
      if (imgMatch) {
        const id = imgMatch[1];
        if (request.method === 'GET') {
          const { value, metadata } = await env.WARDROBE_KV.getWithMetadata<{
            contentType?: string;
          }>(`img:${id}`, 'arrayBuffer');
          if (!value) {
            return new Response('Image Not Found', { status: 404 });
          }
          return new Response(value, {
            status: 200,
            headers: {
              'Content-Type': metadata?.contentType || 'image/webp',
              'Cache-Control': 'private, max-age=31536000, immutable',
            },
          });
        }
        if (request.method === 'DELETE') {
          await env.WARDROBE_KV.delete(`img:${id}`);
          return json({ ok: true, deleted: id });
        }
      }

      // 12. 可选外部 AI 造型师/识图 CORS 代理（不记录、不存储用户 API Key）
      if (pathname === '/api/ai/chat' && request.method === 'POST') {
        const body = (await request.json().catch(() => null)) as {
          baseUrl?: string;
          apiKey?: string;
          model?: string;
          messages?: unknown[];
          temperature?: number;
          max_tokens?: number;
        } | null;

        const baseUrl = String(body?.baseUrl ?? '').trim().replace(/\/+$/, '');
        const apiKey = String(body?.apiKey ?? '').trim();
        const model = String(body?.model ?? '').trim();
        if (!baseUrl || !apiKey || !model || !Array.isArray(body?.messages)) {
          return json({ error: '缺少 AI 接口配置参数' }, 400);
        }
        const endpoint = baseUrl.endsWith('/chat/completions')
          ? baseUrl
          : `${baseUrl}/chat/completions`;
        if (!isAllowedPublicHttpsUrl(endpoint)) {
          return json({ error: '仅允许转发至公网 HTTPS AI 接口地址' }, 400);
        }

        const upstream = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: body.messages,
            temperature: body.temperature ?? 0.5,
            max_tokens: body.max_tokens ?? 1200,
          }),
        });

        const text = await upstream.text();
        return new Response(text, {
          status: upstream.status,
          headers: {
            'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }

      // 13. 云端 Antigravity 自动画图任务队列（用户浏览器 Cookie 鉴权）
      if (pathname === '/api/tryon/jobs' && request.method === 'GET') {
        const [{ jobs, mutated }, status] = await Promise.all([
          loadRenderQueue(env),
          getBridgeStatus(env),
        ]);
        if (mutated) {
          await saveRenderQueue(env, jobs);
        }
        return json({
          ok: true,
          jobs,
          ...status,
        });
      }

      if (pathname === '/api/tryon/jobs' && request.method === 'POST') {
        const body = (await request.json().catch(() => null)) as {
          kind?: 'outfit_tryon' | 'garment_wash' | 'stylist_advice';
          outfitId?: string;
          outfitName?: string;
          slots?: Record<string, string | string[] | undefined>;
          viewMode?: 'front' | 'front_back' | 'three_view';
          scene?: 'studio_white' | 'editorial_warm' | 'street_natural' | 'business_window';
          customNote?: string;
          garmentId?: string;
          garmentName?: string;
          garmentSide?: 'front' | 'back';
          sourceImageId?: string;
          autoFillMeta?: boolean;
          stylistPrompt?: string;
          stylistOccasion?: string;
          stylistWeather?: string;
        } | null;

        const kind =
          body?.kind === 'garment_wash'
            ? 'garment_wash'
            : body?.kind === 'stylist_advice'
              ? 'stylist_advice'
              : 'outfit_tryon';
        if (kind === 'outfit_tryon' && !body?.outfitId && !body?.slots) {
          return json({ error: '缺少穿搭信息，无法派单' }, 400);
        }
        if (kind === 'garment_wash' && !body?.garmentId) {
          return json({ error: '缺少衣物 ID，无法派单洗图' }, 400);
        }

        const { jobs } = await loadRenderQueue(env);
        const existing = jobs.find((j) => {
          if (j.status !== 'pending' && j.status !== 'running') return false;
          if (kind === 'outfit_tryon') {
            if (j.kind !== 'outfit_tryon') return false;
            if (body?.outfitId && j.outfitId === body.outfitId) return true;
            if (body?.slots && j.slots && slotsSignature(j.slots) === slotsSignature(body.slots)) {
              return true;
            }
            return false;
          }
          if (kind === 'stylist_advice') {
            return j.kind === 'stylist_advice';
          }
          return (
            j.kind === 'garment_wash' &&
            j.garmentId === body?.garmentId &&
            (j.garmentSide || 'front') === (body?.garmentSide || 'front')
          );
        });

        if (existing) {
          return json({ ok: true, job: existing, deduplicated: true });
        }

        const nowIso = new Date().toISOString();
        const newJob: RenderJob = {
          id: `job_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
          kind,
          status: 'pending',
          createdAt: nowIso,
          updatedAt: nowIso,
          outfitId: body?.outfitId,
          outfitName: body?.outfitName ? String(body.outfitName).slice(0, 80) : undefined,
          slots: body?.slots,
          viewMode: kind === 'outfit_tryon' ? body?.viewMode || 'front' : undefined,
          scene: kind === 'outfit_tryon' ? body?.scene || 'editorial_warm' : undefined,
          customNote: body?.customNote ? String(body.customNote).slice(0, 200) : undefined,
          garmentId: body?.garmentId,
          garmentName: body?.garmentName ? String(body.garmentName).slice(0, 80) : undefined,
          garmentSide: kind === 'garment_wash' ? (body?.garmentSide === 'back' ? 'back' : 'front') : undefined,
          sourceImageId:
            typeof body?.sourceImageId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(body.sourceImageId)
              ? body.sourceImageId
              : undefined,
          autoFillMeta: kind === 'garment_wash' ? body?.autoFillMeta !== false : undefined,
          stylistPrompt:
            kind === 'stylist_advice'
              ? String(body?.stylistPrompt || '结合当前天气与衣橱，帮我推荐 3 套最出彩的穿搭方案').trim().slice(0, 260)
              : undefined,
          stylistOccasion:
            kind === 'stylist_advice' && body?.stylistOccasion
              ? String(body.stylistOccasion).trim().slice(0, 32)
              : undefined,
          stylistWeather:
            kind === 'stylist_advice' && body?.stylistWeather
              ? String(body.stylistWeather).trim().slice(0, 80)
              : undefined,
        };
        await saveRenderQueue(env, [newJob, ...jobs]);
        return json({ ok: true, job: newJob });
      }

      const jobDelMatch = pathname.match(/^\/api\/tryon\/jobs\/([a-zA-Z0-9_-]{6,64})$/);
      if (jobDelMatch && request.method === 'DELETE') {
        const jobId = jobDelMatch[1];
        const { jobs } = await loadRenderQueue(env);
        const next = jobs.filter((j) => j.id !== jobId);
        await saveRenderQueue(env, next);
        return json({ ok: true, deleted: jobId });
      }

      // 14. 生成/重置本机 Antigravity 桥接令牌（仅存 SHA-256 哈希于 KV，明文仅返回一次）
      if (pathname === '/api/tryon/bridge-token' && request.method === 'POST') {
        const token = `atb_${toHex(crypto.getRandomValues(new Uint8Array(24)))}`;
        const tokenHashHex = await sha256Hex(token);
        const nowIso = new Date().toISOString();
        const rec: BridgeRecord = {
          tokenHashHex,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await env.WARDROBE_KV.put(BRIDGE_KEY, JSON.stringify(rec));
        return json({ ok: true, token, createdAt: nowIso });
      }

      // 15. 站内免 Key 搜衣服官方商品图（支持白底官图 / 平铺 / 背面 / 原词）
      if (pathname === '/api/image-search' && request.method === 'GET') {
        const rawQ = String(url.searchParams.get('q') || '').trim().slice(0, 100);
        const searchMode = String(url.searchParams.get('mode') || 'studio');
        if (!rawQ) {
          return json({ ok: true, items: [] });
        }
        let suffix = '';
        if (searchMode === 'studio' && !/白底|官图|official|white/i.test(rawQ)) {
          suffix = ' 官方 白底';
        } else if (searchMode === 'flatlay' && !/平铺|flatlay/i.test(rawQ)) {
          suffix = ' 平铺 官图';
        } else if (searchMode === 'back' && !/背面|后背|back/i.test(rawQ)) {
          suffix = ' 背面 后背 官图';
        }
        const effectiveQ = `${rawQ}${suffix}`;
        const searchUrl = `https://www.bing.com/images/async?q=${encodeURIComponent(effectiveQ)}&first=0&count=20&mmasync=1&adlt=moderate`;
        const upRes = await fetch(searchUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          },
          cf: { cacheTtl: 600, cacheEverything: true },
        } as RequestInit);

        if (!upRes.ok) {
          return json({ error: `搜图服务暂时不可用 (${upRes.status})` }, 502);
        }
        const html = await upRes.text();
        const matches = html.matchAll(/m="(\{[^"]*?&quot;murl&quot;:[^"]*?\})"/g);
        const seen = new Set<string>();
        const items: {
          title: string;
          imageUrl: string;
          thumbUrl: string;
          sourceHost: string;
          width?: number;
          height?: number;
        }[] = [];

        for (const m of matches) {
          try {
            const obj = JSON.parse(decodeHtmlEntities(m[1])) as {
              murl?: string;
              turl?: string;
              t?: string;
              mw?: number;
              mh?: number;
            };
            const murl = String(obj.murl || '').trim();
            const turl = String(obj.turl || '').trim();
            if (!isAllowedPublicHttpsUrl(murl) || seen.has(murl)) continue;
            seen.add(murl);
            const host = new URL(murl).hostname.replace(/^www\./, '');
            items.push({
              title: String(obj.t || rawQ).replace(/\s+/g, ' ').slice(0, 80),
              imageUrl: murl,
              thumbUrl: isAllowedPublicHttpsUrl(turl) ? turl : murl,
              sourceHost: host,
              width: typeof obj.mw === 'number' ? obj.mw : undefined,
              height: typeof obj.mh === 'number' ? obj.mh : undefined,
            });
            if (items.length >= 18) break;
          } catch {
            // ignore malformed card
          }
        }
        return json({ ok: true, query: effectiveQ, items });
      }

      // 16. 安全同源图片代理（将选中的商品官图拉回前端画布自动抠图，严格防 SSRF 且仅限 image/*）
      if (pathname === '/api/image-proxy' && request.method === 'GET') {
        const primaryUrl = String(url.searchParams.get('url') || '').trim();
        const fallbackUrl = String(url.searchParams.get('fallback') || '').trim();
        const candidates = [primaryUrl, fallbackUrl].filter((u) => u && isAllowedPublicHttpsUrl(u));
        if (candidates.length === 0) {
          return json({ error: '仅支持拉取公网 HTTPS 图片链接' }, 400);
        }

        const MAX_PROXY_BYTES = 8 * 1024 * 1024;
        for (const target of candidates) {
          try {
            const origin = new URL(target).origin;
            const r = await fetch(target, {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
                Referer: `${origin}/`,
              },
              redirect: 'follow',
            });
            if (!r.ok) continue;
            const ct = (r.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
            if (!/^image\/(webp|png|jpeg|jpg|gif|avif)$/i.test(ct)) continue;
            const buf = await r.arrayBuffer();
            if (buf.byteLength < 200 || buf.byteLength > MAX_PROXY_BYTES) continue;
            return new Response(buf, {
              status: 200,
              headers: {
                'Content-Type': ct === 'image/jpg' ? 'image/jpeg' : ct,
                'Cache-Control': 'private, max-age=3600',
              },
            });
          } catch {
            // 尝试 fallback
          }
        }
        return json({ error: '目标图床拒绝访问，请换一张图或粘贴其他图片链接' }, 502);
      }

      return json({ error: 'API 路由不存在' }, 404);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '服务器内部异常';
      return json({ error: msg }, 500);
    }
  },
};
