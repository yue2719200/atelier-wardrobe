/**
 * 棚拍实拍级示范样衣加载器（7 件全品类透明 WebP，核心单品含真实正反双面）
 * 覆盖：哑光羽绒服 / 重磅纯棉短袖 / 原牛直筒牛仔裤 / 罗纹中筒袜 / 麂皮德训鞋 / 羊绒围巾 / 粒面牛皮托特包
 * 供首次体验时一键试玩 3D 旋转正反面叠穿、随意穿搭与收纳管理，随时可删除或替换为你自己的衣物。
 */

import type {
  CategoryKey,
  GarmentItem,
  SeasonKey,
  StorageMode,
  StyleKey,
  TempKey,
  ThicknessKey,
} from '../types';
import { uploadGarmentImage } from './storage';

interface SampleSpec {
  name: string;
  category: CategoryKey;
  subCategory: string;
  brand: string;
  seasons: SeasonKey[];
  tempRange: TempKey[];
  thickness: ThicknessKey;
  colorName: string;
  colorHex: string;
  styles: StyleKey[];
  storageLocation: string;
  quantity: number;
  size: string;
  material: string;
  price: number;
  frontAsset: string;
  backAsset?: string;
}

const SAMPLE_SPECS: SampleSpec[] = [
  {
    name: '曜石黑哑光立领羽绒服',
    category: 'outerwear',
    subCategory: '羽绒服',
    brand: 'Moncler 盟可睐',
    seasons: ['winter'],
    tempRange: ['freezing', 'cool'],
    thickness: 'thick',
    colorName: '曜石黑',
    colorHex: '#1C1C1E',
    styles: ['minimal', 'casual'],
    storageLocation: '当季衣柜挂架',
    quantity: 1,
    size: 'L',
    material: '鹅绒/鸭绒',
    price: 9800,
    frontAsset: '/samples/puffer-front.webp',
    backAsset: '/samples/puffer-back.webp',
  },
  {
    name: '象牙白重磅精梳棉短袖',
    category: 'top',
    subCategory: '短袖/T恤',
    brand: 'Ralph Lauren 拉夫劳伦',
    seasons: ['spring', 'summer', 'autumn'],
    tempRange: ['mild', 'hot', 'cool'],
    thickness: 'thin',
    colorName: '奶油米白',
    colorHex: '#F4F1E8',
    styles: ['minimal', 'casual'],
    storageLocation: '折叠抽屉',
    quantity: 2,
    size: 'L',
    material: '纯棉',
    price: 790,
    frontAsset: '/samples/tee-front.webp',
    backAsset: '/samples/tee-back.webp',
  },
  {
    name: '复古深靛蓝赤耳直筒牛仔裤',
    category: 'bottom',
    subCategory: '牛仔裤',
    brand: 'Acne Studios',
    seasons: ['spring', 'autumn', 'winter'],
    tempRange: ['freezing', 'cool', 'mild'],
    thickness: 'medium',
    colorName: '牛仔蓝',
    colorHex: '#2C3D55',
    styles: ['casual', 'commute'],
    storageLocation: '折叠抽屉',
    quantity: 1,
    size: 'L',
    material: '牛仔丹宁',
    price: 2600,
    frontAsset: '/samples/jeans-front.webp',
    backAsset: '/samples/jeans-back.webp',
  },
  {
    name: '学院双杠粗针罗纹中筒袜',
    category: 'socks',
    subCategory: '中筒袜',
    brand: 'Thom Browne',
    seasons: ['spring', 'autumn', 'winter'],
    tempRange: ['freezing', 'cool', 'mild'],
    thickness: 'medium',
    colorName: '奶油米白',
    colorHex: '#EAE2D3',
    styles: ['casual', 'vintage'],
    storageLocation: '袜子内衣格',
    quantity: 4,
    size: '均码',
    material: '纯棉',
    price: 680,
    frontAsset: '/samples/socks-front.webp',
  },
  {
    name: '米白翻毛皮生胶底德训鞋',
    category: 'shoes',
    subCategory: '德训鞋/休闲鞋',
    brand: 'Maison Margiela 马吉拉',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    tempRange: ['freezing', 'cool', 'mild', 'hot'],
    thickness: 'medium',
    colorName: '奶油米白',
    colorHex: '#E8E3D9',
    styles: ['minimal', 'casual'],
    storageLocation: '玄关鞋柜',
    quantity: 1,
    size: '42',
    material: '真皮/翻毛皮',
    price: 4200,
    frontAsset: '/samples/shoes-front.webp',
  },
  {
    name: '燕麦驼色纯羊绒流苏围巾',
    category: 'scarf_hat',
    subCategory: '羊绒/羊毛围巾',
    brand: 'LOEWE 罗意威',
    seasons: ['autumn', 'winter'],
    tempRange: ['freezing', 'cool'],
    thickness: 'thick',
    colorName: '卡其燕麦',
    colorHex: '#C6A888',
    styles: ['minimal', 'commute'],
    storageLocation: '玄关衣帽架',
    quantity: 1,
    size: '均码',
    material: '羊绒/羊毛',
    price: 3600,
    frontAsset: '/samples/scarf-front.webp',
  },
  {
    name: '炭灰粒面头层牛皮托特包',
    category: 'bag_acc',
    subCategory: '双肩包/托特包',
    brand: 'Bottega Veneta 葆蝶家',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    tempRange: ['freezing', 'cool', 'mild', 'hot'],
    thickness: 'medium',
    colorName: '炭灰',
    colorHex: '#4A4642',
    styles: ['minimal', 'commute'],
    storageLocation: '玄关衣帽架',
    quantity: 1,
    size: '均码',
    material: '真皮/翻毛皮',
    price: 12800,
    frontAsset: '/samples/bag-front.webp',
  },
];

async function fetchAssetBlob(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`加载样衣贴图失败: ${url}`);
  return res.blob();
}

export async function createDemoGarmentItems(mode: StorageMode): Promise<GarmentItem[]> {
  const results: GarmentItem[] = [];
  const now = new Date().toISOString();
  for (const spec of SAMPLE_SPECS) {
    const frontBlob = await fetchAssetBlob(spec.frontAsset);
    const frontUp = await uploadGarmentImage(mode, frontBlob);
    let backUp: { id: string; size: number } | undefined;
    if (spec.backAsset) {
      const backBlob = await fetchAssetBlob(spec.backAsset);
      backUp = await uploadGarmentImage(mode, backBlob);
    }
    results.push({
      id: `demo_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      name: spec.name,
      category: spec.category,
      subCategory: spec.subCategory,
      brand: spec.brand,
      seasons: spec.seasons,
      tempRange: spec.tempRange,
      thickness: spec.thickness,
      colorName: spec.colorName,
      colorHex: spec.colorHex,
      styles: spec.styles,
      frontImageId: frontUp.id,
      frontSize: frontUp.size,
      backImageId: backUp?.id,
      backSize: backUp?.size,
      isPrivate: false,
      status: 'in_closet',
      quantity: spec.quantity,
      storageLocation: spec.storageLocation,
      size: spec.size,
      material: spec.material,
      price: spec.price,
      wearCount: 0,
      note: '棚拍示范样衣，可随时删除或替换为你的实拍衣物',
      createdAt: now,
      updatedAt: now,
    });
  }
  return results;
}
