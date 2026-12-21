import type {
  AiSettings,
  CategoryKey,
  GarmentItem,
  OutfitSlots,
  OutfitSuggestion,
  SeasonKey,
  TempKey,
  WeatherInfo,
} from '../types';
import { COLOR_PALETTE, getCurrentSeasonByMonth, tempToTempKey } from '../data/taxonomy';

function getColorInfo(colorName: string) {
  return COLOR_PALETTE.find((c) => c.name === colorName) ?? COLOR_PALETTE[0];
}

function isReadyToWear(item: GarmentItem): boolean {
  if (item.isPrivate || item.category === 'innerwear') return false;
  return item.status === 'in_closet';
}

/** 计算一套穿搭的色彩和谐分（0–100） */
function scoreColorHarmony(items: GarmentItem[]): { score: number; desc: string } {
  if (items.length <= 1) return { score: 85, desc: '单品极简' };
  const infos = items.map((i) => getColorInfo(i.colorName));
  const nonNeutral = infos.filter((c) => !c.neutral);
  if (nonNeutral.length === 0) {
    return { score: 96, desc: '高级中性色调统一' };
  }
  if (nonNeutral.length === 1) {
    return { score: 94, desc: `${nonNeutral[0].name}点缀中性基底，干净出彩` };
  }
  const uniqueGroups = new Set(nonNeutral.map((c) => c.hueGroup));
  if (uniqueGroups.size === 1) {
    return { score: 90, desc: '同色系层次过渡自然' };
  }
  if (uniqueGroups.size === 2 && !uniqueGroups.has('warm')) {
    return { score: 84, desc: '冷暖平衡，清爽耐看' };
  }
  return { score: 74, desc: '撞色个性混搭' };
}

function scoreFreshness(item: GarmentItem): number {
  if (!item.lastWornAt) return 12;
  const days = (Date.now() - new Date(item.lastWornAt).getTime()) / (1000 * 3600 * 24);
  return Math.min(12, Math.max(0, days));
}

function filterWearable(
  items: GarmentItem[],
  season?: SeasonKey | 'all',
  temp?: TempKey | 'all'
): GarmentItem[] {
  return items.filter((item) => {
    if (!isReadyToWear(item)) return false;
    if (season && season !== 'all' && !item.seasons.includes(season)) return false;
    if (temp && temp !== 'all' && !item.tempRange.includes(temp)) return false;
    return true;
  });
}

function pickRandom<T>(arr: T[]): T | undefined {
  if (!arr.length) return undefined;
  return arr[Math.floor(Math.random() * arr.length)];
}

/** 随意穿搭（随机盲盒）：全 7 槽位支持锁定、自动跳过待洗/封存单品，融入袜子与围巾帽饰 */
export function generateRandomOutfit(
  allItems: GarmentItem[],
  lockedSlots: Partial<Record<keyof OutfitSlots, boolean>>,
  currentSlots: OutfitSlots,
  options: { season?: SeasonKey | 'all'; temp?: TempKey | 'all'; includeOuterwear?: boolean } = {}
): OutfitSlots {
  const pool = filterWearable(allItems, options.season, options.temp);
  const fallbackPool = allItems.filter(isReadyToWear);
  const byCat = (cat: CategoryKey) => {
    const matched = pool.filter((i) => i.category === cat);
    return matched.length > 0 ? matched : fallbackPool.filter((i) => i.category === cat);
  };

  const next: OutfitSlots = { ...currentSlots };
  const isHot = options.temp === 'hot' || options.season === 'summer';
  const isCold =
    options.temp === 'freezing' || options.temp === 'cool' || options.season === 'winter';
  const needOuter = options.includeOuterwear ?? !isHot;

  if (!lockedSlots.top) {
    next.top = pickRandom(byCat('top'))?.id;
  }
  if (!lockedSlots.midlayer) {
    const midPool = byCat('top').filter((i) => i.id !== next.top);
    next.midlayer = isCold && midPool.length > 0 && Math.random() > 0.35 ? pickRandom(midPool)?.id : undefined;
  }
  if (!lockedSlots.bottom) {
    next.bottom = pickRandom(byCat('bottom'))?.id;
  }
  if (!lockedSlots.outerwear) {
    const outerPool = byCat('outerwear');
    next.outerwear = needOuter && outerPool.length > 0 ? pickRandom(outerPool)?.id : undefined;
  }
  if (!lockedSlots.socks) {
    next.socks = pickRandom(byCat('socks'))?.id;
  }
  if (!lockedSlots.shoes) {
    next.shoes = pickRandom(byCat('shoes'))?.id;
  }
  if (!lockedSlots.scarf_hat) {
    const shPool = byCat('scarf_hat');
    next.scarf_hat =
      shPool.length > 0 && (isCold || Math.random() > 0.45) ? pickRandom(shPool)?.id : undefined;
  }
  if (!lockedSlots.bag_acc) {
    const bagPool = byCat('bag_acc');
    next.bag_acc = bagPool.length > 0 && Math.random() > 0.35 ? pickRandom(bagPool)?.id : undefined;
  }
  const mergedUpper = [next.top, next.midlayer, next.outerwear].filter(
    (x, idx, arr): x is string => Boolean(x) && arr.indexOf(x) === idx
  );
  next.upperLayers = mergedUpper.length > 0 ? mergedUpper : undefined;
  return next;
}

/** 免 API Key 内置智能穿搭建议（含袜子、围巾帽饰、排除待洗/干洗/封存单品） */
export function generateSmartSuggestions(
  allItems: GarmentItem[],
  weather: WeatherInfo | null,
  occasion = '日常通勤'
): OutfitSuggestion[] {
  const wearable = allItems.filter(isReadyToWear);
  if (wearable.length < 2) return [];

  const targetTemp: TempKey = weather ? tempToTempKey(weather.apparentTemp) : tempToTempKey(16);
  const currentSeason = getCurrentSeasonByMonth();
  const needOuter = targetTemp === 'freezing' || targetTemp === 'cool';
  const needScarf = targetTemp === 'freezing' || (targetTemp === 'cool' && (weather?.windSpeed ?? 0) >= 12);
  const isRainy = (weather?.precipProb ?? 0) >= 45 || (weather?.weatherCode ?? 0) >= 51;

  const getPool = (cat: CategoryKey) => {
    const strict = wearable.filter(
      (i) => i.category === cat && i.tempRange.includes(targetTemp)
    );
    if (strict.length > 0) return strict;
    const seasonal = wearable.filter(
      (i) => i.category === cat && i.seasons.includes(currentSeason)
    );
    if (seasonal.length > 0) return seasonal;
    return wearable.filter((i) => i.category === cat);
  };

  const tops = getPool('top');
  const bottoms = getPool('bottom');
  const outers = getPool('outerwear');
  const socksList = getPool('socks');
  const shoes = getPool('shoes');
  const scarfHats = getPool('scarf_hat');
  const bagAccs = getPool('bag_acc');

  if (!tops.length && !outers.length) return [];

  const candidates: OutfitSuggestion[] = [];
  const usedSignatures = new Set<string>();

  const topList = tops.length ? tops : [undefined];
  const botList = bottoms.length ? bottoms : [undefined];
  const outList =
    needOuter && outers.length
      ? outers
      : outers.length && targetTemp === 'mild'
        ? [undefined, ...outers.slice(0, 3)]
        : [undefined];

  for (const top of topList.slice(0, 8)) {
    for (const bottom of botList.slice(0, 8)) {
      for (const outer of outList.slice(0, 5)) {
        const chosen: GarmentItem[] = [outer, top, bottom].filter(Boolean) as GarmentItem[];
        if (chosen.length === 0) continue;

        const sock = socksList.length
          ? socksList[candidates.length % socksList.length]
          : undefined;
        if (sock) chosen.push(sock);

        const shoe = shoes.length
          ? [...shoes].sort((a, b) => scoreFreshness(b) - scoreFreshness(a))[
              candidates.length % Math.min(3, shoes.length)
            ]
          : undefined;
        if (shoe) chosen.push(shoe);

        const scarfHat =
          scarfHats.length && (needScarf || occasion === '休闲出街' || occasion === '差旅出行')
            ? scarfHats[candidates.length % scarfHats.length]
            : undefined;
        if (scarfHat) chosen.push(scarfHat);

        const bag =
          bagAccs.length && occasion !== '运动健身'
            ? bagAccs[candidates.length % bagAccs.length]
            : undefined;
        if (bag) chosen.push(bag);

        const sig = [outer?.id, top?.id, bottom?.id, shoe?.id, sock?.id].join('|');
        if (usedSignatures.has(sig)) continue;
        usedSignatures.add(sig);

        const harmony = scoreColorHarmony(chosen);
        let styleBonus = 0;
        if (occasion.includes('商务') || occasion.includes('通勤')) {
          styleBonus += chosen.filter((c) => c.styles.includes('commute') || c.styles.includes('minimal')).length * 4;
        } else if (occasion.includes('运动')) {
          styleBonus += chosen.filter((c) => c.styles.includes('sport') || c.styles.includes('casual')).length * 5;
        }
        const rainBonus =
          isRainy && outer && /冲锋衣|风衣|夹克/.test(outer.subCategory) ? 6 : 0;
        const freshBonus =
          chosen.reduce((accSum, item) => accSum + scoreFreshness(item), 0) / chosen.length;

        const totalScore = Math.min(
          99,
          Math.round(harmony.score * 0.72 + styleBonus + rainBonus + freshBonus * 1.4)
        );
        const piecesText = [outer?.subCategory, top?.subCategory, bottom?.subCategory, scarfHat?.subCategory]
          .filter(Boolean)
          .slice(0, 3)
          .join(' + ');

        const tempHint = weather
          ? `${weather.city}体感 ${weather.apparentTemp}°C（${weather.weatherLabel}）`
          : '结合当前季节温度';

        const extraTip = [
          isRainy ? '含降水优先防风防雨' : '',
          needScarf && scarfHat ? `配${scarfHat.subCategory}护颈保暖` : '',
          sock ? `细节搭配${sock.subCategory}` : '',
        ]
          .filter(Boolean)
          .join('，');

        candidates.push({
          id: `sug_${candidates.length}_${Date.now()}`,
          title: `${piecesText} · ${occasion}`,
          reason: `${tempHint}${extraTip ? `，${extraTip}` : ''}；${harmony.desc}。`,
          score: totalScore,
          slots: {
            outerwear: outer?.id,
            top: top?.id,
            bottom: bottom?.id,
            socks: sock?.id,
            shoes: shoe?.id,
            scarf_hat: scarfHat?.id,
            bag_acc: bag?.id,
          },
          tags: [
            harmony.desc.slice(0, 8),
            weather ? `${weather.apparentTemp}°C适配` : '季节适配',
            ...(scarfHat ? [scarfHat.subCategory.slice(0, 6)] : []),
            ...(isRainy ? ['防雨优先'] : []),
          ],
          source: 'rule',
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const diverse: OutfitSuggestion[] = [];
  const seenPrimary = new Set<string>();
  for (const c of candidates) {
    const key = c.slots.outerwear || c.slots.top || c.id;
    if (!seenPrimary.has(key) || diverse.length < 3) {
      if (!seenPrimary.has(key)) {
        seenPrimary.add(key);
        diverse.push(c);
      }
    }
    if (diverse.length >= 4) break;
  }
  return diverse.length ? diverse : candidates.slice(0, 4);
}

/** 调用用户自配的 OpenAI 兼容大模型生成个性化穿搭建议 */
export async function generateAiStylistSuggestions(
  ai: AiSettings,
  items: GarmentItem[],
  weather: WeatherInfo | null,
  promptText: string
): Promise<OutfitSuggestion[]> {
  if (!ai.enabled || !ai.apiKey || !ai.baseUrl || !ai.model) {
    throw new Error('请先在设置中配置大模型 Base URL、Model 与 API Key');
  }

  const wearable = items.filter(isReadyToWear);
  if (wearable.length === 0) throw new Error('当前没有“在柜可穿”状态的衣物（待洗/封存衣物已自动排除）');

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

  const systemPrompt = `你是资深私人时尚造型师。请严格从用户提供的真实衣橱 JSON 中挑选单品 ID，搭配 3 套可直接落地的穿搭方案（包含袜子与围巾/帽饰细节）。
必须仅返回合法 JSON 数组，不要输出 markdown 代码块，结构为：
[{"title":"简短风格名","reason":"50字以内专业搭配与温感理由","tags":["标签1","标签2"],"slots":{"outerwear":"id或空","midlayer":"中层叠穿id或空","top":"内搭id或空","bottom":"id或空","socks":"id或空","shoes":"id或空","scarf_hat":"id或空","bag_acc":"id或空"}}]
严禁编造衣橱中不存在的 id。`;

  const userPrompt = `${weatherLine}\n用户本次诉求：${promptText || '日常好看、舒适得体'}\n衣橱清单：${JSON.stringify(compactCloset)}`;

  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      baseUrl: ai.baseUrl,
      apiKey: ai.apiKey,
      model: ai.model,
      temperature: 0.6,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error?.message || data.error || `AI 接口请求失败 (${res.status})`);
  }

  const content = String(data.choices?.[0]?.message?.content ?? '').trim();
  const jsonMatch = content.match(/\[[\s\S]*\]/);
  if (!jsonMatch) throw new Error('AI 未返回有效 JSON 搭配方案');

  const parsed = JSON.parse(jsonMatch[0]) as any[];
  const validIds = new Set(wearable.map((i) => i.id));
  const cleanId = (v: unknown) => (typeof v === 'string' && validIds.has(v) ? v : undefined);

  return parsed.slice(0, 4).map((entry, idx) => ({
    id: `ai_sug_${idx}_${Date.now()}`,
    title: String(entry.title || `AI 造型方案 ${idx + 1}`),
    reason: String(entry.reason || 'AI 根据衣橱单品与气象定制'),
    score: 96 - idx * 2,
    tags: Array.isArray(entry.tags) ? entry.tags.slice(0, 3).map(String) : ['AI造型师'],
    slots: {
      outerwear: cleanId(entry.slots?.outerwear),
      midlayer: cleanId(entry.slots?.midlayer),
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

/** 可选：调用视觉大模型自动识别衣物类别、季节、品牌与名称 */
export async function aiAutoTagGarmentImage(
  ai: AiSettings,
  imageDataUrl: string
): Promise<{
  name?: string;
  category?: CategoryKey;
  subCategory?: string;
  brand?: string;
  seasons?: SeasonKey[];
  tempRange?: TempKey[];
}> {
  const model = ai.visionModel?.trim() || ai.model;
  if (!ai.enabled || !ai.apiKey || !ai.baseUrl || !model) {
    throw new Error('请先在设置中开启并填写支持视觉识图的模型 API');
  }

  const prompt = `识别这张单件衣物/配饰照片，仅返回严格 JSON（不要 markdown）：
{"name":"简短中文品名如黑色连帽羽绒服","category":"outerwear|top|bottom|socks|shoes|scarf_hat|bag_acc|innerwear","subCategory":"如羽绒服/短袖/T恤/牛仔裤/中筒袜/运动鞋/羊绒围巾/托特包/内衣","brand":"若可见明确Logo则填品牌名否则空字符串","seasons":["spring","summer","autumn","winter"],"tempRange":["freezing","cool","mild","hot"]}`;

  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      baseUrl: ai.baseUrl,
      apiKey: ai.apiKey,
      model,
      temperature: 0.2,
      max_tokens: 400,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        },
      ],
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message || data.error || 'AI 识图失败');
  const content = String(data.choices?.[0]?.message?.content ?? '').trim();
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('AI 识图返回格式异常');
  return JSON.parse(match[0]);
}
