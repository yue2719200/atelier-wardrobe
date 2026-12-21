import type {
  CategoryKey,
  GarmentStatus,
  SeasonKey,
  StyleKey,
  TempKey,
  ThicknessKey,
} from '../types';
import { getBrandDisplayNames } from './brands';

export interface CategoryMeta {
  key: CategoryKey;
  label: string;
  shortLabel: string;
  unitLabel: string;
  defaultLocation: string;
  defaultPrivate?: boolean;
  subCategories: {
    name: string;
    defaultSeasons: SeasonKey[];
    defaultTemps: TempKey[];
    defaultThickness: ThicknessKey;
  }[];
}

export const CATEGORIES: CategoryMeta[] = [
  {
    key: 'outerwear',
    label: '外套大衣',
    shortLabel: '外套',
    unitLabel: '件',
    defaultLocation: '当季衣柜挂架',
    subCategories: [
      { name: '羽绒服', defaultSeasons: ['winter'], defaultTemps: ['freezing'], defaultThickness: 'thick' },
      { name: '棉服/派克服', defaultSeasons: ['winter'], defaultTemps: ['freezing', 'cool'], defaultThickness: 'thick' },
      { name: '大衣/呢子外套', defaultSeasons: ['autumn', 'winter'], defaultTemps: ['freezing', 'cool'], defaultThickness: 'thick' },
      { name: '冲锋衣/机能外套', defaultSeasons: ['spring', 'autumn', 'winter'], defaultTemps: ['cool', 'mild'], defaultThickness: 'medium' },
      { name: '风衣', defaultSeasons: ['spring', 'autumn'], defaultTemps: ['cool', 'mild'], defaultThickness: 'medium' },
      { name: '夹克/棒球服', defaultSeasons: ['spring', 'autumn'], defaultTemps: ['cool', 'mild'], defaultThickness: 'medium' },
      { name: '西装外套', defaultSeasons: ['spring', 'autumn'], defaultTemps: ['cool', 'mild'], defaultThickness: 'medium' },
      { name: '牛仔外套', defaultSeasons: ['spring', 'autumn'], defaultTemps: ['cool', 'mild'], defaultThickness: 'medium' },
      { name: '开衫/针织外套', defaultSeasons: ['spring', 'autumn'], defaultTemps: ['mild', 'cool'], defaultThickness: 'medium' },
      { name: '防晒衣/薄外套', defaultSeasons: ['spring', 'summer'], defaultTemps: ['mild', 'hot'], defaultThickness: 'thin' },
    ],
  },
  {
    key: 'top',
    label: '上装内搭',
    shortLabel: '上装',
    unitLabel: '件',
    defaultLocation: '当季衣柜挂架',
    subCategories: [
      { name: '短袖/T恤', defaultSeasons: ['summer', 'spring'], defaultTemps: ['hot', 'mild'], defaultThickness: 'thin' },
      { name: '长袖T恤', defaultSeasons: ['spring', 'autumn'], defaultTemps: ['mild', 'cool'], defaultThickness: 'thin' },
      { name: '衬衫', defaultSeasons: ['spring', 'autumn', 'summer'], defaultTemps: ['mild', 'cool'], defaultThickness: 'thin' },
      { name: '卫衣/连帽衫', defaultSeasons: ['spring', 'autumn', 'winter'], defaultTemps: ['cool', 'mild'], defaultThickness: 'medium' },
      { name: '毛衣/针织衫', defaultSeasons: ['autumn', 'winter'], defaultTemps: ['freezing', 'cool'], defaultThickness: 'thick' },
      { name: 'POLO衫', defaultSeasons: ['spring', 'summer'], defaultTemps: ['hot', 'mild'], defaultThickness: 'thin' },
      { name: '打底衫/高领', defaultSeasons: ['autumn', 'winter'], defaultTemps: ['freezing', 'cool'], defaultThickness: 'medium' },
      { name: '背心/马甲', defaultSeasons: ['summer', 'spring', 'autumn'], defaultTemps: ['hot', 'mild'], defaultThickness: 'thin' },
    ],
  },
  {
    key: 'bottom',
    label: '下装裤裙',
    shortLabel: '下装',
    unitLabel: '条',
    defaultLocation: '折叠抽屉',
    subCategories: [
      { name: '牛仔裤', defaultSeasons: ['spring', 'autumn', 'winter'], defaultTemps: ['cool', 'mild', 'freezing'], defaultThickness: 'medium' },
      { name: '休闲裤/直筒裤', defaultSeasons: ['spring', 'autumn', 'winter'], defaultTemps: ['cool', 'mild'], defaultThickness: 'medium' },
      { name: '西装裤', defaultSeasons: ['spring', 'autumn', 'summer'], defaultTemps: ['mild', 'cool'], defaultThickness: 'medium' },
      { name: '运动裤/卫裤', defaultSeasons: ['spring', 'autumn', 'winter'], defaultTemps: ['cool', 'mild', 'freezing'], defaultThickness: 'medium' },
      { name: '工装裤', defaultSeasons: ['spring', 'autumn'], defaultTemps: ['cool', 'mild'], defaultThickness: 'medium' },
      { name: '短裤', defaultSeasons: ['summer'], defaultTemps: ['hot'], defaultThickness: 'thin' },
      { name: '加绒冬裤', defaultSeasons: ['winter'], defaultTemps: ['freezing'], defaultThickness: 'thick' },
      { name: '半身裙/连衣裙', defaultSeasons: ['spring', 'summer', 'autumn'], defaultTemps: ['mild', 'hot'], defaultThickness: 'thin' },
    ],
  },
  {
    key: 'socks',
    label: '袜子',
    shortLabel: '袜子',
    unitLabel: '双',
    defaultLocation: '袜子内衣格',
    subCategories: [
      { name: '中筒袜', defaultSeasons: ['spring', 'autumn', 'winter'], defaultTemps: ['cool', 'mild', 'freezing'], defaultThickness: 'medium' },
      { name: '船袜/隐形袜', defaultSeasons: ['spring', 'summer', 'autumn'], defaultTemps: ['hot', 'mild'], defaultThickness: 'thin' },
      { name: '运动毛巾袜', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['cool', 'mild', 'hot'], defaultThickness: 'medium' },
      { name: '羊毛保暖袜', defaultSeasons: ['winter', 'autumn'], defaultTemps: ['freezing', 'cool'], defaultThickness: 'thick' },
      { name: '商务正装长袜', defaultSeasons: ['spring', 'autumn', 'winter'], defaultTemps: ['cool', 'mild', 'freezing'], defaultThickness: 'thin' },
      { name: '堆堆袜/潮流印花袜', defaultSeasons: ['spring', 'autumn', 'winter'], defaultTemps: ['cool', 'mild'], defaultThickness: 'medium' },
      { name: '滑雪袜/压缩袜', defaultSeasons: ['winter', 'autumn'], defaultTemps: ['freezing', 'cool'], defaultThickness: 'thick' },
    ],
  },
  {
    key: 'shoes',
    label: '鞋履',
    shortLabel: '鞋履',
    unitLabel: '双',
    defaultLocation: '玄关鞋柜',
    subCategories: [
      { name: '运动鞋/跑鞋', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['cool', 'mild', 'hot'], defaultThickness: 'medium' },
      { name: '板鞋/帆布鞋', defaultSeasons: ['spring', 'summer', 'autumn'], defaultTemps: ['mild', 'hot', 'cool'], defaultThickness: 'thin' },
      { name: '德训鞋/休闲鞋', defaultSeasons: ['spring', 'autumn', 'winter'], defaultTemps: ['cool', 'mild'], defaultThickness: 'medium' },
      { name: '皮鞋/乐福鞋', defaultSeasons: ['spring', 'autumn', 'winter'], defaultTemps: ['cool', 'mild'], defaultThickness: 'medium' },
      { name: '靴子/马丁靴', defaultSeasons: ['autumn', 'winter'], defaultTemps: ['freezing', 'cool'], defaultThickness: 'thick' },
      { name: '凉鞋/洞洞鞋/拖鞋', defaultSeasons: ['summer'], defaultTemps: ['hot'], defaultThickness: 'thin' },
    ],
  },
  {
    key: 'scarf_hat',
    label: '围巾帽饰',
    shortLabel: '围巾帽',
    unitLabel: '件',
    defaultLocation: '玄关衣帽架',
    subCategories: [
      { name: '羊绒/羊毛围巾', defaultSeasons: ['winter', 'autumn'], defaultTemps: ['freezing', 'cool'], defaultThickness: 'thick' },
      { name: '围脖/丝巾/披肩', defaultSeasons: ['spring', 'autumn', 'winter'], defaultTemps: ['cool', 'mild'], defaultThickness: 'medium' },
      { name: '棒球帽/鸭舌帽', defaultSeasons: ['spring', 'summer', 'autumn'], defaultTemps: ['mild', 'hot', 'cool'], defaultThickness: 'thin' },
      { name: '冷帽/针织帽', defaultSeasons: ['winter', 'autumn'], defaultTemps: ['freezing', 'cool'], defaultThickness: 'thick' },
      { name: '渔夫帽/防晒帽', defaultSeasons: ['spring', 'summer', 'autumn'], defaultTemps: ['mild', 'hot'], defaultThickness: 'thin' },
      { name: '保暖手套/耳罩', defaultSeasons: ['winter'], defaultTemps: ['freezing'], defaultThickness: 'thick' },
      { name: '领带/领结', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['cool', 'mild', 'freezing', 'hot'], defaultThickness: 'thin' },
    ],
  },
  {
    key: 'bag_acc',
    label: '包袋配饰',
    shortLabel: '包配',
    unitLabel: '件',
    defaultLocation: '玄关衣帽架',
    subCategories: [
      { name: '双肩包/托特包', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['freezing', 'cool', 'mild', 'hot'], defaultThickness: 'medium' },
      { name: '斜挎包/胸包/邮差包', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['freezing', 'cool', 'mild', 'hot'], defaultThickness: 'medium' },
      { name: '腰带/皮带', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['freezing', 'cool', 'mild', 'hot'], defaultThickness: 'thin' },
      { name: '墨镜/框架眼镜', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['mild', 'hot', 'cool'], defaultThickness: 'thin' },
      { name: '手表/首饰配饰', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['freezing', 'cool', 'mild', 'hot'], defaultThickness: 'thin' },
      { name: '行李箱/差旅袋', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['freezing', 'cool', 'mild', 'hot'], defaultThickness: 'thick' },
    ],
  },
  {
    key: 'innerwear',
    label: '内衣家居',
    shortLabel: '内衣',
    unitLabel: '件',
    defaultLocation: '袜子内衣格',
    defaultPrivate: true,
    subCategories: [
      { name: '内衣/贴身打底', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['freezing', 'cool', 'mild', 'hot'], defaultThickness: 'thin' },
      { name: '内裤', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['freezing', 'cool', 'mild', 'hot'], defaultThickness: 'thin' },
      { name: '保暖内衣/秋衣秋裤', defaultSeasons: ['winter', 'autumn'], defaultTemps: ['freezing', 'cool'], defaultThickness: 'medium' },
      { name: '家居服/睡衣', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['mild', 'cool'], defaultThickness: 'medium' },
      { name: '泳衣/运动内衣/浴袍', defaultSeasons: ['spring', 'summer', 'autumn', 'winter'], defaultTemps: ['hot', 'mild'], defaultThickness: 'thin' },
    ],
  },
];

export const CATEGORY_MAP: Record<CategoryKey, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map((c) => [c.key, c])
) as Record<CategoryKey, CategoryMeta>;

export const GARMENT_STATUSES: {
  key: GarmentStatus;
  label: string;
  short: string;
  wearable: boolean;
}[] = [
  { key: 'in_closet', label: '在柜可穿', short: '在柜', wearable: true },
  { key: 'laundry', label: '待洗/洗衣中', short: '待洗', wearable: false },
  { key: 'dry_clean', label: '干洗店护理', short: '干洗', wearable: false },
  { key: 'stored', label: '换季封存', short: '封存', wearable: false },
  { key: 'retired', label: '闲置/断舍离', short: '闲置', wearable: false },
];

export const STATUS_MAP: Record<GarmentStatus, (typeof GARMENT_STATUSES)[number]> =
  Object.fromEntries(GARMENT_STATUSES.map((s) => [s.key, s])) as Record<
    GarmentStatus,
    (typeof GARMENT_STATUSES)[number]
  >;

export const STORAGE_LOCATIONS = [
  '当季衣柜挂架',
  '折叠抽屉',
  '袜子内衣格',
  '玄关鞋柜',
  '玄关衣帽架',
  '床底换季收纳箱',
  '衣柜顶层收纳袋',
  '阳台/洗衣区',
  '公司/出差常备',
  '外地/暂存处',
];

export const SIZE_PRESETS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '均码', '38', '40', '41', '42', '43', '44'];

export const MATERIAL_PRESETS = [
  '纯棉',
  '鹅绒/鸭绒',
  '羊绒/羊毛',
  '针织/莫代尔',
  '牛仔丹宁',
  '亚麻/天丝',
  'Gore-Tex/防风',
  '速干聚酯纤维',
  '真皮/翻毛皮',
];

export const SEASONS: { key: SeasonKey; label: string; short: string }[] = [
  { key: 'spring', label: '春季', short: '春' },
  { key: 'summer', label: '夏季', short: '夏' },
  { key: 'autumn', label: '秋季', short: '秋' },
  { key: 'winter', label: '冬季', short: '冬' },
];

export const TEMP_RANGES: { key: TempKey; label: string; rangeText: string }[] = [
  { key: 'freezing', label: '严寒', rangeText: '< 5°C' },
  { key: 'cool', label: '偏冷', rangeText: '5–15°C' },
  { key: 'mild', label: '舒适', rangeText: '15–24°C' },
  { key: 'hot', label: '炎热', rangeText: '> 24°C' },
];

export const THICKNESS_OPTIONS: { key: ThicknessKey; label: string }[] = [
  { key: 'thin', label: '轻薄' },
  { key: 'medium', label: '适中' },
  { key: 'thick', label: '加厚保暖' },
];

export const STYLE_OPTIONS: { key: StyleKey; label: string }[] = [
  { key: 'minimal', label: '极简' },
  { key: 'commute', label: '通勤商务' },
  { key: 'casual', label: '日常休闲' },
  { key: 'sport', label: '运动健身' },
  { key: 'street', label: '潮流街头' },
  { key: 'outdoor', label: '山系户外' },
  { key: 'vintage', label: '复古学院' },
];

export const OCCASION_OPTIONS = [
  '日常通勤',
  '休闲出街',
  '客户拜访/商务',
  '运动健身',
  '周末约会',
  '差旅出行',
];

export const PRESET_BRANDS = getBrandDisplayNames();

export interface NamedColor {
  name: string;
  hex: string;
  rgb: [number, number, number];
  neutral?: boolean;
  hueGroup: 'neutral' | 'warm' | 'cool' | 'earth';
}

export const COLOR_PALETTE: NamedColor[] = [
  { name: '曜石黑', hex: '#1C1C1E', rgb: [28, 28, 30], neutral: true, hueGroup: 'neutral' },
  { name: '炭灰', hex: '#4B5056', rgb: [75, 80, 86], neutral: true, hueGroup: 'neutral' },
  { name: '浅灰', hex: '#A5AAB0', rgb: [165, 170, 176], neutral: true, hueGroup: 'neutral' },
  { name: '纯净白', hex: '#F4F4F2', rgb: [244, 244, 242], neutral: true, hueGroup: 'neutral' },
  { name: '奶油米白', hex: '#EAE2D3', rgb: [234, 226, 211], neutral: true, hueGroup: 'earth' },
  { name: '卡其燕麦', hex: '#C6B092', rgb: [198, 176, 146], neutral: true, hueGroup: 'earth' },
  { name: '焦糖棕', hex: '#7B4F35', rgb: [123, 79, 53], hueGroup: 'earth' },
  { name: '海军蓝', hex: '#22334C', rgb: [34, 51, 76], neutral: true, hueGroup: 'cool' },
  { name: '牛仔蓝', hex: '#4A6FA5', rgb: [74, 111, 165], hueGroup: 'cool' },
  { name: '雾霾浅蓝', hex: '#8FAEC7', rgb: [143, 174, 199], hueGroup: 'cool' },
  { name: '军绿/橄榄', hex: '#4F5D46', rgb: [79, 93, 70], hueGroup: 'earth' },
  { name: '松石绿', hex: '#2D6A5B', rgb: [45, 106, 91], hueGroup: 'cool' },
  { name: '酒红', hex: '#7C2634', rgb: [124, 38, 52], hueGroup: 'warm' },
  { name: '正红/橘红', hex: '#C84337', rgb: [200, 67, 55], hueGroup: 'warm' },
  { name: '柔雾粉', hex: '#DBA6AE', rgb: [219, 166, 174], hueGroup: 'warm' },
  { name: '姜黄', hex: '#D4A13B', rgb: [212, 161, 59], hueGroup: 'warm' },
  { name: '薰衣草紫', hex: '#7A6B9C', rgb: [122, 107, 156], hueGroup: 'cool' },
];

export function matchNearestColor(r: number, g: number, b: number): NamedColor {
  let best = COLOR_PALETTE[0];
  let bestDist = Infinity;
  for (const c of COLOR_PALETTE) {
    const dr = r - c.rgb[0];
    const dg = g - c.rgb[1];
    const db = b - c.rgb[2];
    const dist = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }
  return best;
}

export const PRESET_CITIES = [
  { city: '上海', lat: 31.2304, lon: 121.4737 },
  { city: '北京', lat: 39.9042, lon: 116.4074 },
  { city: '深圳', lat: 22.5431, lon: 114.0579 },
  { city: '广州', lat: 23.1291, lon: 113.2644 },
  { city: '成都', lat: 30.5728, lon: 104.0668 },
  { city: '杭州', lat: 30.2741, lon: 120.1551 },
  { city: '南京', lat: 32.0603, lon: 118.7969 },
  { city: '武汉', lat: 30.5928, lon: 114.3055 },
  { city: '重庆', lat: 29.563, lon: 106.5516 },
  { city: '东京', lat: 35.6762, lon: 139.6503 },
];

export function weatherCodeToLabel(code: number): string {
  if (code === 0) return '晴朗';
  if (code <= 3) return '多云';
  if (code <= 48) return '雾霾/起雾';
  if (code <= 57) return '毛毛雨';
  if (code <= 67) return '降雨';
  if (code <= 77) return '降雪';
  if (code <= 82) return '阵雨';
  if (code <= 86) return '阵雪';
  if (code >= 95) return '雷雨';
  return '多云';
}

export function getSubCategoryPreset(category: CategoryKey, subName: string) {
  const cat = CATEGORY_MAP[category];
  return cat.subCategories.find((s) => s.name === subName) ?? cat.subCategories[0];
}

export function getCurrentSeasonByMonth(date = new Date()): SeasonKey {
  const m = date.getMonth() + 1;
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

export function tempToTempKey(tempC: number): TempKey {
  if (tempC < 5) return 'freezing';
  if (tempC < 15) return 'cool';
  if (tempC <= 24) return 'mild';
  return 'hot';
}
