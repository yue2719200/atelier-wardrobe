/**
 * 从 Wikimedia Commons 官方 API 与 Simple Icons 批量拉取真实品牌官方 SVG 矢量图
 * 并做有效性校验、去白底、单色/彩色检测，输出到 public/brands/<id>.svg 与 manifest.json
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve('public/brands');
fs.mkdirSync(OUT_DIR, { recursive: true });

// 每个品牌配置优先的 Wikimedia 精确文件名 / 搜索词 / Simple Icons slug
const BRAND_SOURCES = [
  { id: 'ralph-lauren', wikiFiles: ['Ralph Lauren Logo.svg', 'Polo Ralph Lauren.svg', 'Ralph Lauren Corporation logo.svg'], query: 'Ralph Lauren logo svg' },
  { id: 'descente', wikiFiles: ['Descente logo.svg', 'Descente-logo.svg'], query: 'Descente logo svg' },
  { id: 'loewe', wikiFiles: ['Loewe logo.svg', 'Loewe-logo.svg', 'Loewe Anagram.svg'], query: 'Loewe logo svg' },
  { id: 'dior', wikiFiles: ['Dior Logo.svg', 'Christian Dior logo.svg', 'Dior Logo 2022.svg'], query: 'Christian Dior logo svg' },
  { id: 'lacoste', wikiFiles: ['Lacoste logo.svg', 'Lacoste-Logo.svg', 'Lacoste crocodile.svg'], query: 'Lacoste logo svg' },
  { id: 'tommy-hilfiger', wikiFiles: ['Tommy Hilfiger Logo.svg', 'Tommy Hilfiger logo.svg', 'Tommy Hilfiger flag.svg'], query: 'Tommy Hilfiger logo svg' },
  { id: 'thom-browne', wikiFiles: ['Thom Browne logo.svg'], query: 'Thom Browne logo svg' },
  { id: 'lv', wikiFiles: ['Louis Vuitton logo and wordmark.svg', 'Louis Vuitton Logo.svg'], query: 'Louis Vuitton logo svg' },
  { id: 'gucci', wikiFiles: ['Gucci Logo.svg', 'Gucci logo.svg', 'Gucci_Logo.svg'], query: 'Gucci logo svg' },
  { id: 'prada', wikiFiles: ['Prada-Logo.svg', 'Prada logo.svg'], query: 'Prada logo svg' },
  { id: 'chanel', wikiFiles: ['Chanel logo interlocking cs.svg', 'Chanel logo-no tagline.svg', 'Chanel_logo_interlocking_cs.svg'], query: 'Chanel logo svg' },
  { id: 'hermes', wikiFiles: ['Hermes logo.svg', 'Hermès logo.svg', 'Hermes_logo.svg'], query: 'Hermes Paris logo svg' },
  { id: 'burberry', wikiFiles: ['Burberry logo.svg', 'Burberry_Logo.svg', 'Burberry_2023_logo.svg'], query: 'Burberry logo svg' },
  { id: 'balenciaga', wikiFiles: ['Balenciaga Logo.svg', 'Balenciaga logo.svg'], query: 'Balenciaga logo svg' },
  { id: 'bottega-veneta', wikiFiles: ['Bottega Veneta logo.svg', 'Bottega_Veneta_logo.svg'], query: 'Bottega Veneta logo svg' },
  { id: 'ysl', wikiFiles: ['Yves Saint Laurent Logo.svg', 'Saint Laurent logo.svg', 'YSL Logo.svg'], query: 'Yves Saint Laurent logo svg' },
  { id: 'margiela', wikiFiles: ['Maison Margiela logo.svg', 'Maison_Margiela_logo.svg'], query: 'Maison Margiela logo svg' },
  { id: 'moncler', wikiFiles: ['Moncler logo.svg', 'Moncler-Logo.svg'], query: 'Moncler logo svg' },
  { id: 'canada-goose', wikiFiles: ['Canada Goose logo.svg', 'Canada Goose Holdings logo.svg'], query: 'Canada Goose logo svg' },
  { id: 'ami', wikiFiles: ['AMI Paris logo.svg', 'Ami Paris logo.svg'], query: 'AMI Paris logo svg' },
  { id: 'acne', wikiFiles: ['Acne Studios logo.svg', 'Acne_Studios_logo.svg'], query: 'Acne Studios logo svg' },
  { id: 'stone-island', wikiFiles: ['Stone Island logo.svg', 'Stone_Island_logo.svg'], query: 'Stone Island logo svg' },
  { id: 'cos', wikiFiles: ['COS logo.svg', 'COS (fashion brand) logo.svg'], query: 'COS fashion logo svg' },
  { id: 'theory', wikiFiles: ['Theory (clothing retailer) logo.svg', 'Theory logo.svg'], query: 'Theory clothing logo svg' },
  { id: 'massimo-dutti', wikiFiles: ['Massimo Dutti logo.svg', 'Massimo_Dutti_logo.svg'], query: 'Massimo Dutti logo svg' },
  { id: 'calvin-klein', wikiFiles: ['Calvin klein logo.svg', 'Calvin Klein logo.svg', 'Calvin Klein 2017 logo.svg'], query: 'Calvin Klein logo svg' },
  { id: 'carhartt', wikiFiles: ['Carhartt logo.svg', 'Carhartt_logo.svg'], query: 'Carhartt logo svg' },
  { id: 'stussy', wikiFiles: ['Stussy Logo.svg', 'Stüssy logo.svg', 'Stussy_Logo.svg'], query: 'Stussy logo svg' },
  { id: 'supreme', wikiFiles: ['Supreme Logo.svg', 'Supreme_Logo.svg'], query: 'Supreme logo svg' },
  { id: 'brooks-brothers', wikiFiles: ['Brooks Brothers logo.svg', 'Brooks_Brothers_logo.svg'], query: 'Brooks Brothers logo svg' },
  { id: 'arcteryx', wikiFiles: ["Arc'teryx logo.svg", 'Arcteryx logo.svg', 'Arc’teryx logo.svg'], query: 'Arcteryx logo svg' },
  { id: 'tnf', wikiFiles: ['TheNorthFace logo.svg', 'The North Face logo.svg'], simpleIcon: 'thenorthface', query: 'The North Face logo svg' },
  { id: 'patagonia', wikiFiles: ['Patagonia (Unternehmen) logo.svg', 'Patagonia logo.svg'], query: 'Patagonia logo svg' },
  { id: 'salomon', wikiFiles: ['Salomon logo.svg', 'Salomon Group logo.svg'], query: 'Salomon logo svg' },
  { id: 'kolon', wikiFiles: ['Kolon Sport logo.svg', 'Kolon Group logo.svg'], query: 'Kolon Sport logo svg' },
  { id: 'kailas', wikiFiles: ['Kailas logo.svg'], query: 'Kailas logo svg' },
  { id: 'bosideng', wikiFiles: ['Bosideng logo.svg', 'Bosideng Logo.svg'], query: 'Bosideng logo svg' },
  { id: 'nike', wikiFiles: ['Logo NIKE.svg'], simpleIcon: 'nike', query: 'Nike logo svg' },
  { id: 'adidas', wikiFiles: ['Adidas Logo.svg', 'Adidas logo.svg'], simpleIcon: 'adidas', query: 'Adidas logo svg' },
  { id: 'lululemon', wikiFiles: ['Lululemon Athletica logo.svg'], query: 'Lululemon logo svg' },
  { id: 'new-balance', wikiFiles: ['New Balance logo.svg'], simpleIcon: 'newbalance', query: 'New Balance logo svg' },
  { id: 'on-running', wikiFiles: ['On (company) logo.svg', 'On Running logo.svg'], query: 'On Running logo svg' },
  { id: 'asics', wikiFiles: ['Asics Logo.svg', 'ASICS logo.svg'], query: 'ASICS logo svg' },
  { id: 'vans', wikiFiles: ['Vans-logo.svg', 'Vans logo.svg'], query: 'Vans logo svg' },
  { id: 'converse', wikiFiles: ['Converse logo.svg', 'Converse_logo.svg'], query: 'Converse logo svg' },
  { id: 'uniqlo', wikiFiles: ['UNIQLO logo.svg', 'Uniqlo logo.svg'], query: 'Uniqlo logo svg' },
  { id: 'muji', wikiFiles: ['Muji logo.svg', 'MUJI logo.svg'], query: 'MUJI logo svg' },
  { id: 'zara', wikiFiles: ['Zara Logo.svg', 'Zara_Logo.svg'], simpleIcon: 'zara', query: 'Zara logo svg' },
  { id: 'ur', wikiFiles: ['Urban Revivo logo.svg'], query: 'Urban Revivo logo svg' },
  { id: 'decathlon', wikiFiles: ['Decathlon Logo 24.svg', 'Decathlon Logo.svg'], query: 'Decathlon logo svg' },
  { id: 'bananain', wikiFiles: ['Bananain logo.svg'], query: 'Bananain logo svg' },
  { id: 'neiwai', wikiFiles: ['NEIWAI logo.svg'], query: 'NEIWAI logo svg' },
];

const UA = 'AtelierWardrobeLogoFetcher/1.0 (https://github.com/yue2719200/atelier-wardrobe)';

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return null;
  return res.text();
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return null;
  return res.json();
}

function isValidSvg(text) {
  if (!text || text.length < 100 || text.length > 300_000) return false;
  const trimmed = text.trim();
  if (!/<svg[\s>]/i.test(trimmed) || !/<\/svg>/i.test(trimmed)) return false;
  if (/<image[\s>]/i.test(trimmed) && !/<(path|polygon|rect|circle|ellipse|polyline)/i.test(trimmed)) {
    return false;
  }
  return true;
}

/** 检测 SVG 是否为纯黑/纯单色（暗色模式下自动反白，彩色官方标保留原色） */
function detectMonochromeDark(svgText) {
  const colorMatches = [
    ...svgText.matchAll(/(?:fill|stroke)\s*[:=]\s*["']?(#[0-9a-fA-F]{3,8}|rgb\([^)]+\)|[a-zA-Z]+)["']?/gi),
  ].map((m) => m[1].toLowerCase());

  const meaningful = colorMatches.filter(
    (c) => c !== 'none' && c !== 'transparent' && c !== 'inherit' && c !== 'currentcolor' && !c.startsWith('url(')
  );
  if (meaningful.length === 0) return true; // 默认黑色填充

  const isDarkNeutral = (c) => {
    if (c === 'black' || c === '#000' || c === '#000000') return true;
    if (/^#[0-9a-f]{3}$/.test(c)) {
      const r = parseInt(c[1] + c[1], 16);
      const g = parseInt(c[2] + c[2], 16);
      const b = parseInt(c[3] + c[3], 16);
      return Math.max(r, g, b) < 70 && Math.max(r, g, b) - Math.min(r, g, b) < 25;
    }
    if (/^#[0-9a-f]{6}$/.test(c)) {
      const r = parseInt(c.slice(1, 3), 16);
      const g = parseInt(c.slice(3, 5), 16);
      const b = parseInt(c.slice(5, 7), 16);
      return Math.max(r, g, b) < 75 && Math.max(r, g, b) - Math.min(r, g, b) < 28;
    }
    return false;
  };

  return meaningful.every(isDarkNeutral);
}

/** 从 Wikimedia 精确文件名获取 SVG 原文 */
async function tryWikiExactFiles(fileNames) {
  if (!fileNames?.length) return null;
  const titles = fileNames.map((f) => `File:${f}`).join('|');
  const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(
    titles
  )}&prop=imageinfo&iiprop=url|mime&format=json`;
  const data = await fetchJson(apiUrl);
  const pages = data?.query?.pages;
  if (!pages) return null;

  for (const page of Object.values(pages)) {
    const info = page?.imageinfo?.[0];
    if (info?.url && info?.mime === 'image/svg+xml') {
      const svg = await fetchText(info.url);
      if (isValidSvg(svg)) return { svg, source: `wikimedia:${page.title}` };
    }
  }
  return null;
}

/** 通过 Wikimedia Commons 搜索 API 查找最匹配的官方 SVG */
async function tryWikiSearch(query) {
  const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    `${query} filetype:drawing`
  )}&gsrlimit=6&prop=imageinfo&iiprop=url|mime&format=json`;
  const data = await fetchJson(apiUrl);
  const pages = data?.query?.pages;
  if (!pages) return null;

  const list = Object.values(pages)
    .filter((p) => p?.imageinfo?.[0]?.mime === 'image/svg+xml')
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99));

  for (const page of list) {
    const title = String(page.title || '').toLowerCase();
    // 避开无关旗帜/照片或过长杂项
    if (/flag_of|coat_of_arms|map_of|seal_of/.test(title)) continue;
    const svg = await fetchText(page.imageinfo[0].url);
    if (isValidSvg(svg)) return { svg, source: `wikimedia-search:${page.title}` };
  }
  return null;
}

/** 尝试 Simple Icons CDN */
async function trySimpleIcon(slug) {
  if (!slug) return null;
  const url = `https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/${slug}.svg`;
  const svg = await fetchText(url);
  if (isValidSvg(svg)) return { svg, source: `simple-icons:${slug}` };
  return null;
}

async function run() {
  const manifest = {};
  const missing = [];

  for (const b of BRAND_SOURCES) {
    let found = null;
    try {
      found = await tryWikiExactFiles(b.wikiFiles);
      if (!found && b.simpleIcon) found = await trySimpleIcon(b.simpleIcon);
      if (!found) found = await tryWikiSearch(b.query);
    } catch (e) {
      // continue
    }

    if (found) {
      const monoDark = detectMonochromeDark(found.svg);
      const outPath = path.join(OUT_DIR, `${b.id}.svg`);
      fs.writeFileSync(outPath, found.svg, 'utf8');
      manifest[b.id] = {
        file: `/brands/${b.id}.svg`,
        monoDark,
        bytes: Buffer.byteLength(found.svg, 'utf8'),
        source: found.source,
      };
      console.log(`OK   ${b.id.padEnd(16)} mono=${String(monoDark).padEnd(5)} ${found.source}`);
    } else {
      missing.push(b.id);
      console.log(`MISS ${b.id}`);
    }
  }

  fs.writeFileSync(
    path.resolve('src/data/brandSvgManifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8'
  );
  console.log(`\nDONE: ${Object.keys(manifest).length}/${BRAND_SOURCES.length} fetched. Missing (${missing.length}): ${missing.join(', ')}`);
}

run();
