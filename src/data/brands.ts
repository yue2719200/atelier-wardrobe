export type BrandTierKey = 'luxury' | 'preppy' | 'outdoor' | 'sport' | 'daily';

export interface BrandMeta {
  id: string;
  name: string;
  shortName: string;
  tier: BrandTierKey;
  accent?: string;
  aliases: string[];
}

export const BRAND_TIERS: { key: BrandTierKey; label: string }[] = [
  { key: 'luxury', label: '高奢 & 设计师' },
  { key: 'preppy', label: '轻奢 & 学院风' },
  { key: 'outdoor', label: '户外 & 滑雪机能' },
  { key: 'sport', label: '运动 & 潮流鞋履' },
  { key: 'daily', label: '日常 & 贴身基础' },
];

export const BRAND_CATALOG: BrandMeta[] = [
  // ===== 高奢 & 设计师 =====
  {
    id: 'loewe',
    name: 'LOEWE 罗意威',
    shortName: 'LOEWE',
    tier: 'luxury',
    accent: '#9C6B3B',
    aliases: ['loewe', '罗意威'],
  },
  {
    id: 'dior',
    name: 'Dior 迪奥',
    shortName: 'Dior',
    tier: 'luxury',
    aliases: ['dior', 'christian dior', '迪奥', 'cd'],
  },
  {
    id: 'thom-browne',
    name: 'Thom Browne',
    shortName: 'TB',
    tier: 'luxury',
    accent: '#1B2A4A',
    aliases: ['thom browne', 'tb', '汤姆布朗', '汤姆·布朗'],
  },
  {
    id: 'lv',
    name: 'Louis Vuitton 路易威登',
    shortName: 'LV',
    tier: 'luxury',
    accent: '#8D6748',
    aliases: ['louis vuitton', 'lv', '路易威登', '驴牌'],
  },
  {
    id: 'gucci',
    name: 'GUCCI 古驰',
    shortName: 'GUCCI',
    tier: 'luxury',
    accent: '#0B614B',
    aliases: ['gucci', '古驰', 'gg'],
  },
  {
    id: 'prada',
    name: 'PRADA 普拉达',
    shortName: 'PRADA',
    tier: 'luxury',
    aliases: ['prada', '普拉达'],
  },
  {
    id: 'chanel',
    name: 'CHANEL 香奈儿',
    shortName: 'CHANEL',
    tier: 'luxury',
    aliases: ['chanel', '香奈儿'],
  },
  {
    id: 'hermes',
    name: 'Hermès 爱马仕',
    shortName: 'Hermès',
    tier: 'luxury',
    accent: '#E86C25',
    aliases: ['hermes', 'hermès', '爱马仕'],
  },
  {
    id: 'burberry',
    name: 'Burberry 博柏利',
    shortName: 'Burberry',
    tier: 'luxury',
    accent: '#B38B59',
    aliases: ['burberry', '博柏利', '巴宝莉'],
  },
  {
    id: 'balenciaga',
    name: 'Balenciaga 巴黎世家',
    shortName: 'BLCG',
    tier: 'luxury',
    aliases: ['balenciaga', '巴黎世家', 'blcg'],
  },
  {
    id: 'bottega-veneta',
    name: 'Bottega Veneta 葆蝶家',
    shortName: 'BV',
    tier: 'luxury',
    accent: '#236B3F',
    aliases: ['bottega veneta', 'bv', '葆蝶家'],
  },
  {
    id: 'ysl',
    name: 'Saint Laurent YSL',
    shortName: 'YSL',
    tier: 'luxury',
    aliases: ['saint laurent', 'ysl', '圣罗兰'],
  },
  {
    id: 'margiela',
    name: 'Maison Margiela 马吉拉',
    shortName: 'MM',
    tier: 'luxury',
    aliases: ['maison margiela', 'margiela', '马吉拉', 'mm6'],
  },
  {
    id: 'moncler',
    name: 'Moncler 盟可睐',
    shortName: 'Moncler',
    tier: 'luxury',
    accent: '#1E355E',
    aliases: ['moncler', '盟可睐', '蒙口'],
  },
  {
    id: 'canada-goose',
    name: 'Canada Goose 加拿大鹅',
    shortName: 'CG',
    tier: 'luxury',
    accent: '#C81E2B',
    aliases: ['canada goose', '加拿大鹅', '大鹅'],
  },
  {
    id: 'ami',
    name: 'AMI Paris',
    shortName: 'AMI',
    tier: 'luxury',
    accent: '#C92434',
    aliases: ['ami', 'ami paris', '爱心a'],
  },
  {
    id: 'acne',
    name: 'Acne Studios',
    shortName: 'Acne',
    tier: 'luxury',
    accent: '#D88EA2',
    aliases: ['acne', 'acne studios', '笑脸'],
  },
  {
    id: 'stone-island',
    name: 'Stone Island 石头岛',
    shortName: 'SI',
    tier: 'luxury',
    accent: '#C9A227',
    aliases: ['stone island', '石头岛'],
  },

  // ===== 轻奢 & 学院风 =====
  {
    id: 'ralph-lauren',
    name: 'Ralph Lauren 拉夫劳伦',
    shortName: 'RL',
    tier: 'preppy',
    accent: '#162844',
    aliases: ['ralph lauren', '拉夫劳伦', 'polo', 'rl', 'polo ralph lauren'],
  },
  {
    id: 'lacoste',
    name: 'Lacoste 鳄鱼',
    shortName: 'Lacoste',
    tier: 'preppy',
    accent: '#006B3C',
    aliases: ['lacoste', '鳄鱼', '法国鳄鱼', '拉科斯特'],
  },
  {
    id: 'tommy-hilfiger',
    name: 'Tommy Hilfiger',
    shortName: 'Tommy',
    tier: 'preppy',
    accent: '#0B2241',
    aliases: ['tommy hilfiger', 'tommy', '汤米', '汤米希尔费格', 'th'],
  },
  {
    id: 'cos',
    name: 'COS',
    shortName: 'COS',
    tier: 'preppy',
    aliases: ['cos'],
  },
  {
    id: 'theory',
    name: 'Theory',
    shortName: 'Theory',
    tier: 'preppy',
    aliases: ['theory', '希瑞'],
  },
  {
    id: 'massimo-dutti',
    name: 'Massimo Dutti',
    shortName: 'MD',
    tier: 'preppy',
    accent: '#6E553D',
    aliases: ['massimo dutti', 'md'],
  },
  {
    id: 'calvin-klein',
    name: 'Calvin Klein',
    shortName: 'CK',
    tier: 'preppy',
    aliases: ['calvin klein', 'ck'],
  },
  {
    id: 'carhartt',
    name: 'Carhartt WIP',
    shortName: 'Carhartt',
    tier: 'preppy',
    accent: '#D48A1F',
    aliases: ['carhartt', 'carhartt wip', '卡哈特'],
  },
  {
    id: 'stussy',
    name: 'Stüssy',
    shortName: 'Stüssy',
    tier: 'preppy',
    aliases: ['stussy', 'stüssy', '斯图西'],
  },
  {
    id: 'supreme',
    name: 'Supreme',
    shortName: 'Supreme',
    tier: 'preppy',
    accent: '#DA291C',
    aliases: ['supreme'],
  },
  {
    id: 'brooks-brothers',
    name: 'Brooks Brothers 布克兄弟',
    shortName: 'BB',
    tier: 'preppy',
    accent: '#1D3557',
    aliases: ['brooks brothers', '布克兄弟'],
  },

  // ===== 户外 & 滑雪机能 =====
  {
    id: 'descente',
    name: 'DESCENTE 迪桑特',
    shortName: '迪桑特',
    tier: 'outdoor',
    accent: '#1F242B',
    aliases: ['descente', '迪桑特'],
  },
  {
    id: 'arcteryx',
    name: '始祖鸟 Arc’teryx',
    shortName: '始祖鸟',
    tier: 'outdoor',
    aliases: ['arcteryx', "arc'teryx", 'arc’teryx', '始祖鸟'],
  },
  {
    id: 'tnf',
    name: '北面 The North Face',
    shortName: 'TNF',
    tier: 'outdoor',
    accent: '#CC2229',
    aliases: ['the north face', 'tnf', '北面'],
  },
  {
    id: 'patagonia',
    name: 'Patagonia 巴塔哥尼亚',
    shortName: 'Patagonia',
    tier: 'outdoor',
    accent: '#2A4D7C',
    aliases: ['patagonia', '巴塔', '巴塔哥尼亚'],
  },
  {
    id: 'salomon',
    name: 'Salomon 萨洛蒙',
    shortName: 'Salomon',
    tier: 'outdoor',
    aliases: ['salomon', '萨洛蒙'],
  },
  {
    id: 'kolon',
    name: 'KOLON SPORT 可隆',
    shortName: '可隆',
    tier: 'outdoor',
    accent: '#2D6A4F',
    aliases: ['kolon', 'kolon sport', '可隆'],
  },
  {
    id: 'kailas',
    name: 'KAILAS 凯乐石',
    shortName: '凯乐石',
    tier: 'outdoor',
    accent: '#D9532F',
    aliases: ['kailas', '凯乐石'],
  },
  {
    id: 'bosideng',
    name: '波司登 Bosideng',
    shortName: '波司登',
    tier: 'outdoor',
    accent: '#B91C1C',
    aliases: ['波司登', 'bosideng'],
  },

  // ===== 运动 & 潮流鞋履 =====
  {
    id: 'nike',
    name: 'Nike',
    shortName: 'Nike',
    tier: 'sport',
    aliases: ['nike', '耐克', 'jordan', 'aj'],
  },
  {
    id: 'adidas',
    name: 'Adidas',
    shortName: 'Adidas',
    tier: 'sport',
    aliases: ['adidas', '阿迪', '阿迪达斯', '三叶草'],
  },
  {
    id: 'lululemon',
    name: 'Lululemon',
    shortName: 'Lulu',
    tier: 'sport',
    accent: '#C8102E',
    aliases: ['lululemon', '露露乐蒙', 'lulu'],
  },
  {
    id: 'new-balance',
    name: 'New Balance',
    shortName: 'NB',
    tier: 'sport',
    accent: '#CF0A2C',
    aliases: ['new balance', 'nb', '新百伦'],
  },
  {
    id: 'on-running',
    name: 'On 昂跑',
    shortName: 'On',
    tier: 'sport',
    aliases: ['on', 'on running', '昂跑'],
  },
  {
    id: 'asics',
    name: 'ASICS 亚瑟士',
    shortName: 'ASICS',
    tier: 'sport',
    accent: '#002D72',
    aliases: ['asics', '亚瑟士'],
  },
  {
    id: 'vans',
    name: 'Vans',
    shortName: 'Vans',
    tier: 'sport',
    accent: '#C8102E',
    aliases: ['vans', '范斯', '万斯'],
  },
  {
    id: 'converse',
    name: 'Converse 匡威',
    shortName: 'Converse',
    tier: 'sport',
    aliases: ['converse', '匡威'],
  },

  // ===== 日常 & 贴身基础 =====
  {
    id: 'uniqlo',
    name: '优衣库 Uniqlo',
    shortName: 'UNIQLO',
    tier: 'daily',
    accent: '#DA291C',
    aliases: ['uniqlo', '优衣库'],
  },
  {
    id: 'muji',
    name: 'MUJI 无印良品',
    shortName: 'MUJI',
    tier: 'daily',
    accent: '#7F1D1D',
    aliases: ['muji', '无印良品'],
  },
  {
    id: 'zara',
    name: 'ZARA',
    shortName: 'ZARA',
    tier: 'daily',
    aliases: ['zara'],
  },
  {
    id: 'ur',
    name: 'UR',
    shortName: 'UR',
    tier: 'daily',
    aliases: ['ur', 'urban revivo'],
  },
  {
    id: 'decathlon',
    name: '迪卡侬 Decathlon',
    shortName: '迪卡侬',
    tier: 'daily',
    accent: '#0073C6',
    aliases: ['decathlon', '迪卡侬'],
  },
  {
    id: 'bananain',
    name: '蕉内 Bananain',
    shortName: '蕉内',
    tier: 'daily',
    accent: '#E07A22',
    aliases: ['bananain', '蕉内'],
  },
  {
    id: 'neiwai',
    name: 'NEIWAI 内外',
    shortName: '内外',
    tier: 'daily',
    accent: '#B8936A',
    aliases: ['neiwai', '内外'],
  },
  {
    id: 'custom',
    name: '无品牌/定制',
    shortName: '定制',
    tier: 'daily',
    aliases: ['无品牌', '定制', '无品牌/定制', '未填品牌'],
  },
];

export const BRAND_BY_ID: Record<string, BrandMeta> = Object.fromEntries(
  BRAND_CATALOG.map((b) => [b.id, b])
);

/** 模糊匹配中英文品牌名与简称，自动命中对应的矢量徽标 */
export function findBrandMeta(brandText?: string): BrandMeta | null {
  if (!brandText) return null;
  const norm = brandText.trim().toLowerCase();
  if (!norm) return null;

  // 1. 精确命中名称或别名
  for (const b of BRAND_CATALOG) {
    if (b.name.toLowerCase() === norm || b.shortName.toLowerCase() === norm) return b;
    if (b.aliases.some((a) => a.toLowerCase() === norm)) return b;
  }
  // 2. 包含命中（长词优先，避免短词误匹配如 "on" 命中 "bosideng"）
  for (const b of BRAND_CATALOG) {
    if (b.name.toLowerCase().includes(norm) && norm.length >= 2) return b;
    if (
      b.aliases.some(
        (a) => a.length >= 2 && (norm.includes(a.toLowerCase()) || a.toLowerCase().includes(norm))
      )
    ) {
      return b;
    }
  }
  return null;
}

export function getBrandDisplayNames(): string[] {
  return BRAND_CATALOG.map((b) => b.name);
}
