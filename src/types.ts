export type CategoryKey =
  | 'outerwear'
  | 'top'
  | 'bottom'
  | 'socks'
  | 'shoes'
  | 'scarf_hat'
  | 'bag_acc'
  | 'innerwear';

export type SeasonKey = 'spring' | 'summer' | 'autumn' | 'winter';

export type TempKey = 'freezing' | 'cool' | 'mild' | 'hot';

export type ThicknessKey = 'thin' | 'medium' | 'thick';

export type GarmentStatus =
  | 'in_closet'
  | 'laundry'
  | 'dry_clean'
  | 'stored'
  | 'retired';

export type StyleKey =
  | 'minimal'
  | 'commute'
  | 'casual'
  | 'sport'
  | 'street'
  | 'vintage'
  | 'outdoor';

export type BodyShapeKey = 'slim' | 'standard' | 'athletic';

export type StorageMode = 'cloud' | 'local';

export interface GarmentItem {
  id: string;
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
  frontImageId: string;
  frontSize: number;
  backImageId?: string;
  backSize?: number;
  isPrivate: boolean;
  /** 衣物资产管理字段 */
  status: GarmentStatus;
  quantity: number;
  storageLocation: string;
  size?: string;
  material?: string;
  purchasedAt?: string;
  price?: number;
  wearCount: number;
  lastWornAt?: string;
  note?: string;
  /** 3D 展示台上的个性化微调（可选） */
  fitAdjust?: {
    yOffset?: number;
    scale?: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface CanvasPlacement {
  itemId: string;
  side: 'front' | 'back';
  x: number; // 0-100 百分比
  y: number; // 0-100 百分比
  scale: number; // 0.35 - 2.2
  rotation: number; // -45 ~ 45 deg
  zIndex: number;
}

export interface OutfitSlots {
  /** V1.9 自由强行叠穿有序序列（索引 0 为最里层，依次向外叠加，不限同品类） */
  upperLayers?: string[];
  outerwear?: string;
  /** V1.8 中层叠穿槽位（衬衫 / 针织 / 卫衣 / 马甲 / 轻薄开衫） */
  midlayer?: string;
  top?: string;
  bottom?: string;
  socks?: string;
  shoes?: string;
  scarf_hat?: string;
  bag_acc?: string;
  innerwear?: string;
}

export interface OutfitRecord {
  id: string;
  name: string;
  occasion: string;
  seasons: SeasonKey[];
  slots: OutfitSlots;
  placements?: CanvasPlacement[];
  /** 云端存储的 AI 真实试穿成品图（存入 KV img:<id>，一次生成永久跨端复用） */
  tryOnImageId?: string;
  tryOnImageSize?: number;
  tryOnCaption?: string;
  note?: string;
  createdAt: string;
}

export interface WearLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  slots: OutfitSlots;
  itemIds: string[];
  weatherSummary?: string;
  note?: string;
  createdAt: string;
}

export interface PackingListEntry {
  itemId: string;
  packed: boolean;
  qty: number;
}

export interface PackingList {
  id: string;
  title: string;
  destination: string;
  days: number;
  occasion: string;
  entries: PackingListEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface UserPreferences {
  city: string;
  lat: number;
  lon: number;
  theme: 'light' | 'dark';
  bodyShape: BodyShapeKey;
  /** 可选云端存储的本人全身参考照（供电脑 Antigravity 试穿换衣参考） */
  avatarImageId?: string;
  avatarSize?: number;
  /** 未传本人参考照时的默认模特体型参数 */
  modelGender?: 'male' | 'female' | 'neutral';
  modelHeightCm?: number;
  modelWeightKg?: number;
}

export interface WardrobeCatalog {
  version: number;
  updatedAt: string;
  items: GarmentItem[];
  outfits: OutfitRecord[];
  wearLogs: WearLogEntry[];
  packingLists: PackingList[];
  customBrands: string[];
  hiddenBrandIds?: string[];
  customLocations?: string[];
  preferences: UserPreferences;
}

export interface WeatherInfo {
  city: string;
  temp: number;
  apparentTemp: number;
  tempMax: number;
  tempMin: number;
  weatherCode: number;
  weatherLabel: string;
  windSpeed: number;
  humidity: number;
  precipProb: number;
  fetchedAt: string;
}

export interface AiSettings {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  visionModel?: string;
}

export type TryOnViewMode = 'front' | 'front_back' | 'three_view';
export type TryOnSceneMode = 'studio_white' | 'editorial_warm' | 'street_natural' | 'business_window';

export type RenderJobKind = 'outfit_tryon' | 'garment_wash' | 'stylist_advice';
export type RenderJobStatus = 'pending' | 'running' | 'done' | 'failed';

/** 云端 Antigravity 自动画图 / 私人造型任务（存入 KV sys:tryon_queue） */
export interface CloudRenderJob {
  id: string;
  kind: RenderJobKind;
  status: RenderJobStatus;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  resultImageId?: string;
  /** 整套试穿任务参数 */
  outfitId?: string;
  outfitName?: string;
  slots?: OutfitSlots;
  viewMode?: TryOnViewMode;
  scene?: TryOnSceneMode;
  customNote?: string;
  /** 单件棚拍洗图任务参数 */
  garmentId?: string;
  garmentName?: string;
  garmentSide?: 'front' | 'back';
  /** 随单直传原图 ID，彻底规避新建衣物瞬间点洗图撞 Cloudflare KV 最终一致性延迟 */
  sourceImageId?: string;
  /** 洗图时是否顺手由 Antigravity 自动识别并填充品牌/颜色/品类/季节/材质 */
  autoFillMeta?: boolean;
  /** V2.1 Antigravity 私人造型师任务参数与回传结果 */
  stylistPrompt?: string;
  stylistOccasion?: string;
  stylistWeather?: string;
  stylistSummary?: string;
  stylistSuggestions?: OutfitSuggestion[];
}

export interface RenderJobsResponse {
  ok: boolean;
  jobs: CloudRenderJob[];
  bridgeConfigured: boolean;
  bridgeOnline: boolean;
  lastSeenAt: string | null;
}

export type GarmentSearchMode = 'studio' | 'flatlay' | 'back' | 'all';

export interface GarmentSearchCandidate {
  title: string;
  imageUrl: string;
  thumbUrl: string;
  sourceHost: string;
  width?: number;
  height?: number;
}

export interface OutfitSuggestion {
  id: string;
  title: string;
  reason: string;
  score: number;
  slots: OutfitSlots;
  tags: string[];
  source: 'rule' | 'ai';
}
