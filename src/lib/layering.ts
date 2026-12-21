import type { GarmentItem, OutfitSlots } from '../types';

/** 提取由内到外排序的上身叠穿单品 ID 列表（无损兼容旧版 top/midlayer/outerwear） */
export function getUpperLayers(slots?: OutfitSlots | null): string[] {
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

/** 写入新的上身叠穿序列，同时向下兼容同步 top / midlayer / outerwear 槽位 */
export function withUpperLayers(
  slots: OutfitSlots,
  layers: string[],
  itemsById?: Map<string, GarmentItem>
): OutfitSlots {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const id of layers) {
    if (id && !seen.has(id)) {
      seen.add(id);
      clean.push(id);
      if (clean.length >= 6) break;
    }
  }

  let top: string | undefined;
  let midlayer: string | undefined;
  let outerwear: string | undefined;

  if (clean.length === 1) {
    const only = clean[0];
    const cat = itemsById?.get(only)?.category;
    if (cat === 'outerwear') outerwear = only;
    else top = only;
  } else if (clean.length === 2) {
    top = clean[0];
    const secondCat = itemsById?.get(clean[1])?.category;
    if (secondCat === 'outerwear') {
      outerwear = clean[1];
    } else {
      midlayer = clean[1];
    }
  } else if (clean.length >= 3) {
    top = clean[0];
    midlayer = clean[1];
    outerwear = clean[clean.length - 1];
  }

  return {
    ...slots,
    upperLayers: clean.length > 0 ? clean : undefined,
    top,
    midlayer,
    outerwear,
  };
}

/** 提取整套穿搭所有选中的单品 ID（按由内到外上身层 + 下装/袜/鞋/围巾/包顺序，不重不漏） */
export function getAllSelectedItemIds(slots?: OutfitSlots | null): string[] {
  if (!slots) return [];
  const ordered = [
    ...getUpperLayers(slots),
    slots.bottom,
    slots.socks,
    slots.shoes,
    slots.scarf_hat,
    slots.bag_acc,
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ordered) {
    if (typeof id === 'string' && id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** 生成用于匹配云端试穿大片与队列去重的稳定穿搭签名（与 Worker 完全一致） */
export function computeSlotsSignature(slots?: OutfitSlots | null): string {
  const s = slots || {};
  const upper = getUpperLayers(s).join(',');
  return [
    `upper:${upper}`,
    `bottom:${s.bottom || ''}`,
    `socks:${s.socks || ''}`,
    `shoes:${s.shoes || ''}`,
    `scarf_hat:${s.scarf_hat || ''}`,
    `bag_acc:${s.bag_acc || ''}`,
  ].join('|');
}

export function isUpperSlotKey(key: keyof OutfitSlots): boolean {
  return key === 'top' || key === 'midlayer' || key === 'outerwear';
}
