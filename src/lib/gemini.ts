/**
 * Google Gemini API 原生多模态客户端适配层
 * - 支持：AI 真实贴合虚拟试穿（单品多图 + 可选本人全身参考照）、单件实拍图一键棚拍洗图、视觉自动识图、造型师推荐与零费率连通性测试
 * - 路由策略：云端模式经 Cloudflare Worker (/api/gemini/*) 透明转发（免梯直连、不落盘 Key）；本机离线模式回退直连用户配置的 Base URL
 */
import type {
  BodyShapeKey,
  CategoryKey,
  GarmentItem,
  GeminiSettings,
  OutfitSuggestion,
  SeasonKey,
  StorageMode,
  TempKey,
  TryOnSceneMode,
  TryOnViewMode,
  WeatherInfo,
} from '../types';
import { fetchImageAsBlob } from './storage';

export const GEMINI_IMAGE_MODEL_PRESETS = [
  { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image（推荐 · 速度快效果稳）' },
  { id: 'gemini-3.1-flash-image-preview', label: 'Gemini 3.1 Flash Image Preview（新一代多图一致性）' },
  { id: 'gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image Preview（最高棚拍细节）' },
  { id: 'gemini-2.0-flash-exp-image-generation', label: 'Gemini 2.0 Flash Image Exp（兼容备选）' },
];

export const GEMINI_TEXT_MODEL_PRESETS = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash（推荐 · 识图/推荐均衡）' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro（复杂造型推理）' },
];

interface GeminiInlinePart {
  inlineData: {
    mimeType: string;
    data: string;
  };
}

type GeminiPart = { text: string } | GeminiInlinePart;

/** 把任意图片 Blob 缩放到 <= maxDim 的白底 JPEG，再编码为纯 Base64（减小上传体积并避免透明通道黑边） */
export async function blobToCleanJpegBase64(
  blob: Blob,
  maxDim = 960,
  bgColor = '#FFFFFF'
): Promise<{ mimeType: string; data: string }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('读取参考图片失败'));
      el.src = url;
    });
    const sc = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 512) * sc));
    const h = Math.max(1, Math.round((img.naturalHeight || 512) * sc));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    return {
      mimeType: 'image/jpeg',
      data: dataUrl.split(',')[1] || '',
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function canvasToCleanJpegBase64(
  srcCanvas: HTMLCanvasElement,
  maxDim = 1024
): { mimeType: string; data: string } {
  const sc = Math.min(1, maxDim / Math.max(srcCanvas.width || 1, srcCanvas.height || 1));
  const w = Math.max(1, Math.round(srcCanvas.width * sc));
  const h = Math.max(1, Math.round(srcCanvas.height * sc));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(srcCanvas, 0, 0, w, h);
  const dataUrl = c.toDataURL('image/jpeg', 0.92);
  return { mimeType: 'image/jpeg', data: dataUrl.split(',')[1] || '' };
}

function normalizeBaseUrl(raw?: string): string {
  return (raw || 'https://generativelanguage.googleapis.com').trim().replace(/\/+$/, '');
}

/** 统一执行 Gemini generateContent：优先 Cloudflare Worker 代理，本地无 Worker 时自动回退直连 */
async function callGeminiGenerate(
  mode: StorageMode,
  settings: GeminiSettings,
  model: string,
  payload: Record<string, unknown>
): Promise<any> {
  const apiKey = settings.apiKey.trim();
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  if (!settings.enabled || !apiKey) {
    throw new Error('请先在设置中启用并填入你的 Google Gemini API Key');
  }

  let res: Response | null = null;
  if (mode === 'cloud') {
    res = await fetch('/api/gemini/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ baseUrl, apiKey, model, payload }),
    }).catch(() => null);
  }

  // 本机离线模式或本地 dev 未启动 Worker 时，尝试浏览器直连
  if (!res || res.status === 404) {
    const directUrl = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    res = await fetch(directUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
    });
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || data?.error || `Gemini 请求失败 (HTTP ${res.status})`;
    throw new Error(msg);
  }
  return data;
}

/** 从 Gemini 响应中提取生成的图像（兼容 inlineData / inline_data）和文本 */
function extractGeminiResponse(data: any): { imageDataUrl: string | null; text: string } {
  const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
  let imageDataUrl: string | null = null;
  const texts: string[] = [];

  for (const p of parts) {
    if (typeof p?.text === 'string' && p.text.trim()) {
      texts.push(p.text.trim());
    }
    const inline = p?.inlineData || p?.inline_data;
    if (inline?.data && !imageDataUrl) {
      const mime = inline.mimeType || inline.mime_type || 'image/png';
      imageDataUrl = `data:${mime};base64,${inline.data}`;
    }
  }
  return { imageDataUrl, text: texts.join('\n') };
}

/** 把生成的过大 PNG 转成轻量高质量 WebP/JPEG 以便本地缓存与秒开预览 */
async function compressGeneratedImage(dataUrl: string, maxDim = 1440): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('解析 Gemini 生成图像失败'));
    el.src = dataUrl;
  });
  const sc = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round(img.naturalWidth * sc));
  const h = Math.max(1, Math.round(img.naturalHeight * sc));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.9);
}

/** 1. 零成本一键检测 Google Gemini API Key 与代理连通性 */
export async function testGeminiConnection(
  mode: StorageMode,
  settings: GeminiSettings
): Promise<{ ok: boolean; modelCount: number; imageModels: string[] }> {
  const apiKey = settings.apiKey.trim();
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  if (!apiKey) throw new Error('请先输入 Google Gemini API Key');

  let res: Response | null = null;
  if (mode === 'cloud') {
    res = await fetch('/api/gemini/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ baseUrl, apiKey }),
    }).catch(() => null);
  }
  if (!res || res.status === 404) {
    res = await fetch(`${baseUrl}/v1beta/models?pageSize=20`, {
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey },
    });
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || data?.error || `连通测试失败 (HTTP ${res.status})`);
  }
  const models: any[] = Array.isArray(data?.models) ? data.models : [];
  const imageModels = models
    .map((m) => String(m.name || '').replace(/^models\//, ''))
    .filter((name) => /image/i.test(name));

  return { ok: true, modelCount: models.length, imageModels };
}

/** 2. 核心：Google Gemini AI 真实贴合全身虚拟试穿 */
export async function generateGeminiVirtualTryOn(params: {
  mode: StorageMode;
  settings: GeminiSettings;
  items: { slot: string; item: GarmentItem }[];
  bodyShape: BodyShapeKey;
  viewMode: TryOnViewMode;
  scene: TryOnSceneMode;
  selfAvatarBlob?: Blob | null;
  customNote?: string;
}): Promise<{ imageDataUrl: string; caption: string; modelUsed: string }> {
  const { mode, settings, items, bodyShape, viewMode, scene, selfAvatarBlob, customNote } = params;
  if (items.length === 0) {
    throw new Error('请先至少挑选 1 件衣物再生成 AI 试穿效果');
  }

  const parts: GeminiPart[] = [];
  const garmentDescriptions: string[] = [];

  if (selfAvatarBlob) {
    const avatarJpeg = await blobToCleanJpegBase64(selfAvatarBlob, 1024);
    parts.push({ text: '[Reference Person Photo] Preserve this person’s face, hairstyle, skin tone, and body proportions faithfully:' });
    parts.push({ inlineData: avatarJpeg });
  }

  const includeBack = viewMode !== 'front';
  for (let i = 0; i < items.length; i++) {
    const { slot, item } = items[i];
    const frontBlob = await fetchImageAsBlob(mode, item.frontImageId);
    if (!frontBlob) continue;
    const frontJpeg = await blobToCleanJpegBase64(frontBlob, 768);
    parts.push({
      text: `[Garment ${i + 1} - ${slot} FRONT] ${item.brand} ${item.name} (${item.subCategory}, color: ${item.colorName}${item.material ? `, fabric: ${item.material}` : ''}):`,
    });
    parts.push({ inlineData: frontJpeg });

    if (includeBack && item.backImageId) {
      const backBlob = await fetchImageAsBlob(mode, item.backImageId);
      if (backBlob) {
        const backJpeg = await blobToCleanJpegBase64(backBlob, 768);
        parts.push({ text: `[Garment ${i + 1} - ${slot} BACK]:` });
        parts.push({ inlineData: backJpeg });
      }
    }

    garmentDescriptions.push(
      `- ${slot}: ${item.name} (${item.subCategory}, ${item.colorName}${item.material ? `, ${item.material}` : ''})`
    );
  }

  const genderDesc =
    settings.gender === 'female'
      ? 'East Asian female fashion model'
      : settings.gender === 'neutral'
        ? 'East Asian androgynous editorial fashion model'
        : 'East Asian male fashion model';
  const buildDesc =
    bodyShape === 'slim'
      ? 'slim lean build'
      : bodyShape === 'athletic'
        ? 'athletic broad-shouldered build'
        : 'balanced standard build';
  const bodyMetric =
    settings.heightCm && settings.weightKg
      ? `${settings.heightCm}cm tall, ${settings.weightKg}kg`
      : '';

  const scenePromptMap: Record<TryOnSceneMode, string> = {
    studio_white: 'clean minimalist luxury fashion studio with soft seamless off-white cyclorama backdrop and natural softbox studio lighting',
    editorial_warm: 'high-fashion magazine editorial studio with warm stone-grey plaster backdrop, dramatic rim light and subtle floor shadow',
    street_natural: 'modern minimalist urban architectural street in daylight, natural overcast sunlight, shallow depth of field',
    business_window: 'minimalist luxury showroom with floor-to-ceiling windows and soft architectural daylight',
  };

  const viewPromptMap: Record<TryOnViewMode, { text: string; aspect: string }> = {
    front: {
      text: 'Single full-body head-to-toe standing fashion lookbook photograph, straight front 3/4 natural editorial pose.',
      aspect: '3:4',
    },
    front_back: {
      text: 'Clean side-by-side split diptych (2 full-body views of the exact same person wearing the exact same outfit): LEFT half shows straight front view, RIGHT half shows 180-degree back view accurately reflecting the back garment images.',
      aspect: '4:3',
    },
    three_view: {
      text: 'Clean studio turnaround sheet showing 3 full-body views of the exact same person in the exact same outfit side by side: front view, 45-degree side profile view, and 180-degree back view.',
      aspect: '16:9',
    },
  };

  const viewSpec = viewPromptMap[viewMode];
  const prompt = [
    `Create an ultra-photorealistic luxury e-commerce virtual try-on photograph.`,
    selfAvatarBlob
      ? `Subject: The exact person from [Reference Person Photo], preserving identity, facial features, hair, and natural proportions.`
      : `Subject: A natural, stylish ${genderDesc} with ${buildDesc}${bodyMetric ? ` (${bodyMetric})` : ''}, confident relaxed posture.`,
    `Outfit to dress the subject in (MUST faithfully preserve every garment's exact color, cut, silhouette, fabric texture, pattern, and details from the reference garment images—do NOT invent random clothes):`,
    ...garmentDescriptions,
    `Fit & Realism requirements: Clothes must drape and wrap physically around the shoulders, torso, arms, legs, ankles, and feet with realistic fabric gravity, natural creases, accurate layering (outerwear layered cleanly over top, scarf draped naturally around neck, socks visible above shoe collar if worn, bag held naturally in hand or worn on shoulder).`,
    `Composition: ${viewSpec.text}`,
    `Setting & Lighting: ${scenePromptMap[scene]}. Shot on 85mm prime lens, crisp editorial sharpness, zero text, zero watermark, zero collage stickers.`,
    customNote?.trim() ? `Additional user styling instruction: ${customNote.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  parts.push({ text: prompt });

  const model = settings.imageModel.trim() || 'gemini-2.5-flash-image';
  const data = await callGeminiGenerate(mode, settings, model, {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: { aspectRatio: viewSpec.aspect },
    },
  });

  const parsed = extractGeminiResponse(data);
  if (!parsed.imageDataUrl) {
    throw new Error(
      parsed.text
        ? `Gemini 未返回图像：${parsed.text.slice(0, 140)}`
        : 'Gemini 未返回试穿图像，请检查所选模型是否支持图像生成（推荐 gemini-2.5-flash-image）'
    );
  }

  const compactUrl = await compressGeneratedImage(parsed.imageDataUrl, 1440);
  return {
    imageDataUrl: compactUrl,
    caption: parsed.text,
    modelUsed: model,
  };
}

/** 3. 单件实拍图一键「Gemini 棚拍洗图」：将手机杂乱实拍重绘为标准纯白底隐形人台高清官图 */
export async function generateGeminiStudioCutout(params: {
  mode: StorageMode;
  settings: GeminiSettings;
  sourceCanvas: HTMLCanvasElement;
  side: 'front' | 'back';
  categoryHint?: string;
}): Promise<HTMLImageElement> {
  const { mode, settings, sourceCanvas, side, categoryHint } = params;
  const srcJpeg = canvasToCleanJpegBase64(sourceCanvas, 1024);

  const prompt = `Redraw the exact garment shown in this photo as an ultra-clean luxury fashion e-commerce studio product photograph (ghost mannequin flat-facing style, ${side === 'back' ? 'BACK view' : 'FRONT view'}).
Requirements:
- Faithfully preserve the exact garment's color, pattern, logo/details, fabric texture, buttons/zippers, and cut (${categoryHint || 'apparel item'}).
- Remove any hanger, human body/hands, messy background, bedsheets, or harsh distortion; make the garment neatly straightened, centered, and symmetrical.
- Isolated on a pure solid #FFFFFF white background with ZERO floor shadow, zero text, zero watermarks, crisp sharp silhouette ready for instant background removal.`;

  const model = settings.imageModel.trim() || 'gemini-2.5-flash-image';
  const data = await callGeminiGenerate(mode, settings, model, {
    contents: [
      {
        role: 'user',
        parts: [{ inlineData: srcJpeg }, { text: prompt }],
      },
    ],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: { aspectRatio: '3:4' },
    },
  });

  const parsed = extractGeminiResponse(data);
  if (!parsed.imageDataUrl) {
    throw new Error(parsed.text || 'Gemini 未返回棚拍重构图，请确认图像模型配置正确');
  }

  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('加载 Gemini 生成图失败'));
    img.src = parsed.imageDataUrl!;
  });
}

/** 4. 用 Gemini 视觉模型自动识别衣物分类/品牌/季节/适温 */
export async function geminiAutoTagGarment(
  mode: StorageMode,
  settings: GeminiSettings,
  imageDataUrl: string
): Promise<{
  name?: string;
  category?: CategoryKey;
  subCategory?: string;
  brand?: string;
  seasons?: SeasonKey[];
  tempRange?: TempKey[];
}> {
  const mimeMatch = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!mimeMatch) throw new Error('图片数据格式异常');

  const prompt = `识别这张单件衣物/配饰照片，仅返回严格 JSON（不要 markdown 代码块）：
{"name":"简短中文品名如黑色立领羽绒服","category":"outerwear|top|bottom|socks|shoes|scarf_hat|bag_acc|innerwear","subCategory":"如羽绒服/短袖/T恤/牛仔裤/中筒袜/运动鞋/羊绒围巾/托特包/内衣","brand":"若可见明确Logo或品牌特征则填品牌名否则空字符串","seasons":["spring","summer","autumn","winter"],"tempRange":["freezing","cool","mild","hot"]}`;

  const model = settings.textModel.trim() || 'gemini-2.5-flash';
  const data = await callGeminiGenerate(mode, settings, model, {
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: mimeMatch[1], data: mimeMatch[2] } },
          { text: prompt },
        ],
      },
    ],
    generationConfig: { temperature: 0.2 },
  });

  const { text } = extractGeminiResponse(data);
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Gemini 识图未返回标准 JSON');
  return JSON.parse(match[0]);
}

/** 5. 用 Gemini 文本模型做私人穿搭造型师推荐 */
export async function geminiStylistSuggestions(
  mode: StorageMode,
  settings: GeminiSettings,
  items: GarmentItem[],
  weather: WeatherInfo | null,
  promptText: string
): Promise<OutfitSuggestion[]> {
  const wearable = items.filter(
    (i) => !i.isPrivate && i.category !== 'innerwear' && i.status === 'in_closet'
  );
  if (wearable.length === 0) {
    throw new Error('当前没有“在柜可穿”状态的衣物');
  }

  const compactCloset = wearable.map((i) => ({
    id: i.id,
    name: i.name,
    category: i.category,
    subCategory: i.subCategory,
    brand: i.brand,
    color: i.colorName,
    seasons: i.seasons,
    tempRange: i.tempRange,
    styles: i.styles,
  }));

  const weatherLine = weather
    ? `当前城市 ${weather.city}，气温 ${weather.temp}°C（体感 ${weather.apparentTemp}°C，最高 ${weather.tempMax}°C / 最低 ${weather.tempMin}°C，${weather.weatherLabel}，降水概率 ${weather.precipProb}%）。`
    : '未获取实时天气。';

  const fullPrompt = `你是资深私人时尚造型师。请严格从以下衣橱 JSON 中挑选真实存在的 id，搭配 3 套落地穿搭方案（可含袜子与围巾/帽饰细节）。
必须仅返回合法 JSON 数组，不要输出 markdown 代码块，结构为：
[{"title":"简短风格名","reason":"50字以内专业搭配与温感理由","tags":["标签1","标签2"],"slots":{"outerwear":"id或空","top":"id或空","bottom":"id或空","socks":"id或空","shoes":"id或空","scarf_hat":"id或空","bag_acc":"id或空"}}]
严禁编造衣橱中不存在的 id。
${weatherLine}
用户诉求：${promptText || '日常好看、舒适得体'}
衣橱清单：${JSON.stringify(compactCloset)}`;

  const model = settings.textModel.trim() || 'gemini-2.5-flash';
  const data = await callGeminiGenerate(mode, settings, model, {
    contents: [{ role: 'user', parts: [{ text: fullPrompt }] }],
    generationConfig: { temperature: 0.6 },
  });

  const { text } = extractGeminiResponse(data);
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) throw new Error('Gemini 未返回有效 JSON 搭配方案');

  const parsed = JSON.parse(match[0]) as any[];
  const validIds = new Set(wearable.map((i) => i.id));
  const cleanId = (v: unknown) => (typeof v === 'string' && validIds.has(v) ? v : undefined);

  return parsed.slice(0, 4).map((entry, idx) => ({
    id: `gemini_sug_${idx}_${Date.now()}`,
    title: String(entry.title || `Gemini 造型方案 ${idx + 1}`),
    reason: String(entry.reason || 'Gemini 根据衣橱与天气定制'),
    score: 97 - idx * 2,
    tags: Array.isArray(entry.tags) ? entry.tags.slice(0, 3).map(String) : ['Gemini造型'],
    slots: {
      outerwear: cleanId(entry.slots?.outerwear),
      top: cleanId(entry.slots?.top),
      bottom: cleanId(entry.slots?.bottom),
      socks: cleanId(entry.slots?.socks),
      shoes: cleanId(entry.slots?.shoes),
      scarf_hat: cleanId(entry.slots?.scarf_hat),
      bag_acc: cleanId(entry.slots?.bag_acc),
    },
    source: 'ai',
  }));
}
