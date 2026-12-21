import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve('public/brands');
const MANIFEST_PATH = path.resolve('src/data/brandSvgManifest.json');
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const WIKI_UA = 'AtelierWardrobeLogoFetcher/1.2 (https://github.com/yue2719200/atelier-wardrobe)';

async function fetchText(url, useWikiUa = false) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': useWikiUa ? WIKI_UA : UA, Accept: '*/*' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function fetchJson(url) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': WIKI_UA },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function isValidSvg(text) {
  if (!text || text.length < 100 || text.length > 350_000) return false;
  const trimmed = text.trim();
  if (!/<svg[\s>]/i.test(trimmed) || !/<\/svg>/i.test(trimmed)) return false;
  if (/<image[\s>]/i.test(trimmed) && !/<(path|polygon|rect|circle|ellipse|polyline)/i.test(trimmed)) {
    return false;
  }
  return true;
}

function extractAspect(svg) {
  const vb = svg.match(/viewBox=["']\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)\s*["']/i);
  if (vb) {
    const w = parseFloat(vb[3]);
    const h = parseFloat(vb[4]);
    if (w > 0 && h > 0) return Number((w / h).toFixed(2));
  }
  const wm = svg.match(/\bwidth=["']([0-9.]+)/i);
  const hm = svg.match(/\bheight=["']([0-9.]+)/i);
  if (wm && hm) {
    const w = parseFloat(wm[1]);
    const h = parseFloat(hm[1]);
    if (w > 0 && h > 0) return Number((w / h).toFixed(2));
  }
  return 2.0;
}

function detectColorMode(svgText) {
  const colorMatches = [
    ...svgText.matchAll(/(?:fill|stroke)\s*[:=]\s*["']?(#[0-9a-fA-F]{3,8}|rgb\([^)]+\)|[a-zA-Z]+)["']?/gi),
  ].map((m) => m[1].toLowerCase());

  const meaningful = colorMatches.filter(
    (c) =>
      c !== 'none' &&
      c !== 'transparent' &&
      c !== 'inherit' &&
      c !== 'currentcolor' &&
      !c.startsWith('url(')
  );
  if (meaningful.length === 0) return 'mono-dark';

  const classify = (c) => {
    if (c === 'black' || c === '#000' || c === '#000000') return 'dark';
    if (c === 'white' || c === '#fff' || c === '#ffffff') return 'light';
    let r = -1, g = -1, b = -1;
    if (/^#[0-9a-f]{3}$/.test(c)) {
      r = parseInt(c[1] + c[1], 16);
      g = parseInt(c[2] + c[2], 16);
      b = parseInt(c[3] + c[3], 16);
    } else if (/^#[0-9a-f]{6}$/.test(c)) {
      r = parseInt(c.slice(1, 3), 16);
      g = parseInt(c.slice(3, 5), 16);
      b = parseInt(c.slice(5, 7), 16);
    }
    if (r >= 0) {
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      if (spread < 26 && Math.max(r, g, b) < 85) return 'dark';
      if (spread < 26 && Math.min(r, g, b) > 220) return 'light';
    }
    return 'color';
  };

  const kinds = new Set(meaningful.map(classify));
  if (kinds.size === 1 && kinds.has('dark')) return 'mono-dark';
  if (kinds.size === 1 && kinds.has('light')) return 'mono-light';
  return 'color';
}

function cleanSvg(rawSvg) {
  let svg = rawSvg.trim();
  const svgOpen = svg.match(/<svg[^>]*>/i);
  if (svgOpen && !/viewBox=/i.test(svgOpen[0])) {
    const wMatch = svgOpen[0].match(/\bwidth=["']([0-9.]+)/i);
    const hMatch = svgOpen[0].match(/\bheight=["']([0-9.]+)/i);
    if (wMatch && hMatch) {
      svg = svg.replace(
        svgOpen[0],
        svgOpen[0].replace(/<svg/i, `<svg viewBox="0 0 ${wMatch[1]} ${hMatch[1]}"`)
      );
    }
  }
  // 去掉明显的白色全画布背景矩形（但不伤 Tommy / Thom Browne 内部色块）
  svg = svg.replace(
    /<rect\b[^>]*?(?:width=["']100%["'][^>]*?height=["']100%["'])[^>]*?fill=["'](?:#fff|#ffffff|white)["'][^>]*?\/?>/gi,
    ''
  );
  return svg;
}

async function tryWikiFile(lang, fileName) {
  const host = lang === 'commons' ? 'commons.wikimedia.org' : `${lang}.wikipedia.org`;
  const url = `https://${host}/w/api.php?action=query&titles=${encodeURIComponent(
    `File:${fileName}`
  )}&prop=imageinfo&iiprop=url|mime&format=json`;
  const data = await fetchJson(url);
  const pages = data?.query?.pages || {};
  for (const p of Object.values(pages)) {
    const info = p?.imageinfo?.[0];
    if (info?.url && info?.mime === 'image/svg+xml') {
      const svg = await fetchText(info.url, true);
      if (isValidSvg(svg)) return { svg, source: `${lang}:${fileName}` };
    }
  }
  return null;
}

async function tryWvl(slugs) {
  for (const s of slugs) {
    const svg = await fetchText(`https://cdn.worldvectorlogo.com/logos/${s}.svg`);
    if (isValidSvg(svg)) return { svg, source: `worldvectorlogo:${s}` };
  }
  return null;
}

async function tryWikiSearch(lang, query) {
  const host = lang === 'commons' ? 'commons.wikimedia.org' : `${lang}.wikipedia.org`;
  const url = `https://${host}/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    query
  )}&gsrlimit=6&prop=imageinfo&iiprop=url|mime&format=json`;
  const data = await fetchJson(url);
  const pages = Object.values(data?.query?.pages || {})
    .filter((p) => p?.imageinfo?.[0]?.mime === 'image/svg+xml')
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
  for (const p of pages) {
    const svg = await fetchText(p.imageinfo[0].url, true);
    if (isValidSvg(svg)) return { svg, source: `${lang}-search:${p.title}` };
  }
  return null;
}

async function tryOfficialSiteLogo(urls) {
  for (const url of urls) {
    const html = await fetchText(url);
    if (!html) continue;
    const svgLinks = [...html.matchAll(/["']([^"']{4,240}\.svg(?:\?[^"']*)?)["']/gi)]
      .map((m) => m[1])
      .filter((u) => /logo|brand|header|nav/i.test(u));
    for (const rel of svgLinks.slice(0, 6)) {
      try {
        const abs = new URL(rel.replace(/\\u0026/g, '&'), url).toString();
        const svg = await fetchText(abs);
        if (isValidSvg(svg)) return { svg, source: `official:${abs}` };
      } catch {
        // ignore
      }
    }
  }
  return null;
}

const FIXES = [
  {
    id: 'bottega-veneta',
    run: async () =>
      (await tryWvl(['bottega-veneta', 'bottega-veneta-1'])) ||
      (await tryWikiSearch('commons', 'Bottega Veneta logo svg')),
  },
  {
    id: 'cos',
    run: async () =>
      (await tryWvl(['cos', 'cos-2', 'cos-1', 'cos-stores'])) ||
      (await tryWikiFile('en', 'COS (fashion brand) logo.svg')),
  },
  {
    id: 'canada-goose',
    run: async () =>
      (await tryWikiFile('commons', 'Canada Goose 2023 logo.svg')) ||
      (await tryWikiSearch('commons', 'Canada Goose logo')) ||
      (await tryWikiSearch('en', 'Canada Goose logo')),
  },
  {
    id: 'on-running',
    run: async () =>
      (await tryWvl(['on-cloud-shoes', 'on-running', 'on-cloud'])) ||
      (await tryWikiFile('commons', 'On (company) logo.svg')),
  },
  {
    id: 'kolon',
    run: async () =>
      (await tryWikiSearch('ko', '코오롱 logo')) ||
      (await tryWikiSearch('commons', 'Kolon logo')) ||
      (await tryOfficialSiteLogo(['https://www.kolonsport.com/', 'https://www.kolon.com/'])),
  },
  {
    id: 'bosideng',
    run: async () =>
      (await tryWikiSearch('commons', 'Bosideng')) ||
      (await tryWikiSearch('zh', '波司登 logo')) ||
      (await tryOfficialSiteLogo(['https://www.bosideng.com/', 'https://en.bosideng.com/'])),
  },
  {
    id: 'neiwai',
    run: async () =>
      await tryOfficialSiteLogo(['https://neiwai.life/', 'https://neiwai.us/']),
  },
  {
    id: 'bananain',
    run: async () =>
      await tryOfficialSiteLogo(['https://www.bananain.com/', 'https://www.bananain.cn/']),
  },
];

async function main() {
  for (const f of FIXES) {
    const res = await f.run();
    if (res) {
      const cleaned = cleanSvg(res.svg);
      fs.writeFileSync(path.join(OUT_DIR, `${f.id}.svg`), cleaned, 'utf8');
      manifest[f.id] = {
        file: `/brands/${f.id}.svg`,
        source: res.source,
      };
      console.log(`FIXED ${f.id.padEnd(16)} ${res.source}`);
    } else {
      console.log(`KEEP/MISS ${f.id}`);
    }
  }

  // 检查并特别清理 on-running 若仍是白底文件则剥离背景白 rect
  const onPath = path.join(OUT_DIR, 'on-running.svg');
  if (fs.existsSync(onPath)) {
    let onSvg = fs.readFileSync(onPath, 'utf8');
    onSvg = onSvg.replace(/<rect[^>]*fill=["'](?:#fff|#ffffff|white)["'][^>]*\/?>/gi, '');
    fs.writeFileSync(onPath, onSvg, 'utf8');
  }

  // 全量审计所有已下载 SVG 的 colorMode、aspect、bytes
  const auditLines = [];
  for (const [id, info] of Object.entries(manifest)) {
    const fp = path.join(OUT_DIR, `${id}.svg`);
    if (!fs.existsSync(fp)) {
      delete manifest[id];
      continue;
    }
    const svg = cleanSvg(fs.readFileSync(fp, 'utf8'));
    fs.writeFileSync(fp, svg, 'utf8');
    const colorMode = detectColorMode(svg);
    const aspect = extractAspect(svg);
    info.colorMode = colorMode;
    info.monoDark = colorMode === 'mono-dark';
    info.monoLight = colorMode === 'mono-light';
    info.aspect = aspect;
    info.bytes = Buffer.byteLength(svg, 'utf8');
    auditLines.push(
      `${id.padEnd(16)} mode=${colorMode.padEnd(10)} aspect=${String(aspect).padEnd(5)} bytes=${String(info.bytes).padEnd(6)} ${info.source}`
    );
  }

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
  console.log('\n=== AUDIT ===');
  console.log(auditLines.join('\n'));
  console.log(`\nTOTAL VERIFIED OFFICIAL SVGs: ${Object.keys(manifest).length}/52`);
}

main();
