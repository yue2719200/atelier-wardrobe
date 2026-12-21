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
  outerwear?: string;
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

export interface OutfitSuggestion {
  id: string;
  title: string;
  reason: string;
  score: number;
  slots: OutfitSlots;
  tags: string[];
  source: 'rule' | 'ai';
}
