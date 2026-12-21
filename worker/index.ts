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

const COOKIE_NAME = 'atelier_session';
const AUTH_KEY = 'sys:auth';
const CATALOG_KEY = 'data:catalog';
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 天
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 单图上限 5 MB（前端实际压缩至 ~100 KB）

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

      // 13. Google Gemini API 透明代理（用于 AI 真实试穿、棚拍洗图与识图；不存储、不记录用户 API Key）
      if (pathname === '/api/gemini/test' && request.method === 'POST') {
        const body = (await request.json().catch(() => null)) as {
          baseUrl?: string;
          apiKey?: string;
        } | null;
        const baseUrl = String(body?.baseUrl || 'https://generativelanguage.googleapis.com')
          .trim()
          .replace(/\/+$/, '');
        const apiKey = String(body?.apiKey ?? '').trim();
        if (!apiKey) {
          return json({ error: '请填写 Google Gemini API Key' }, 400);
        }
        const endpoint = `${baseUrl}/v1beta/models?pageSize=20`;
        if (!isAllowedPublicHttpsUrl(endpoint)) {
          return json({ error: '仅允许转发至公网 HTTPS Gemini 接口地址' }, 400);
        }
        const upstream = await fetch(endpoint, {
          method: 'GET',
          headers: { 'x-goog-api-key': apiKey },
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

      if (pathname === '/api/gemini/generate' && request.method === 'POST') {
        const body = (await request.json().catch(() => null)) as {
          baseUrl?: string;
          apiKey?: string;
          model?: string;
          payload?: Record<string, unknown>;
        } | null;
        const baseUrl = String(body?.baseUrl || 'https://generativelanguage.googleapis.com')
          .trim()
          .replace(/\/+$/, '');
        const apiKey = String(body?.apiKey ?? '').trim();
        const model = String(body?.model ?? '').trim();
        if (!apiKey || !model || !body?.payload || typeof body.payload !== 'object') {
          return json({ error: '缺少 Gemini 请求参数（apiKey / model / payload）' }, 400);
        }
        if (!/^[a-zA-Z0-9._-]{2,80}$/.test(model)) {
          return json({ error: 'Gemini 模型名称格式无效' }, 400);
        }
        const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        if (!isAllowedPublicHttpsUrl(endpoint)) {
          return json({ error: '仅允许转发至公网 HTTPS Gemini 接口地址' }, 400);
        }
        const upstream = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(body.payload),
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

      return json({ error: 'API 路由不存在' }, 404);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '服务器内部异常';
      return json({ error: msg }, 500);
    }
  },
};
