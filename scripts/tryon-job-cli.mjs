/**
 * Atelier 云端画图任务 CLI（由本机非沙盒桥接进程调用）
 * 用法：
 *   node scripts/tryon-job-cli.mjs status
 *   node scripts/tryon-job-cli.mjs pull <jobId>
 *   node scripts/tryon-job-cli.mjs complete <jobId> "<imagePath>" [caption]
 *   node scripts/tryon-job-cli.mjs fail <jobId> "<reason>"
 *
 * 配置文件自动查找顺序：
 *   1. 环境变量 ATELIER_BRIDGE_CONFIG
 *   2. ~/.gemini/config/sidecars/atelier-tryon-bridge/bridge.config.json
 *   3. 当前工作目录 ./bridge.config.json
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

function loadConfig() {
  const candidates = [
    process.env.ATELIER_BRIDGE_CONFIG,
    path.join(os.homedir(), '.gemini', 'config', 'sidecars', 'atelier-tryon-bridge', 'bridge.config.json'),
    path.join(process.cwd(), 'bridge.config.json'),
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (!raw.apiBase || !raw.bridgeToken) {
        throw new Error(`配置文件缺少 apiBase 或 bridgeToken: ${p}`);
      }
      return {
        apiBase: String(raw.apiBase).replace(/\/+$/, ''),
        bridgeToken: String(raw.bridgeToken).trim(),
        workspaceDir: raw.workspaceDir ? String(raw.workspaceDir) : process.cwd(),
        configPath: p,
      };
    }
  }
  throw new Error(
    '未找到 bridge.config.json，请先运行 node scripts/setup-bridge.mjs 或在设置页生成桥接令牌。'
  );
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function apiFetch(cfg, endpoint, opts = {}, retries = 3) {
  const headers = {
    'X-Bridge-Token': cfg.bridgeToken,
    'X-Bridge-Host': os.hostname(),
    ...(opts.headers || {}),
  };
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs || 25000);
    try {
      const res = await fetch(`${cfg.apiBase}${endpoint}`, {
        ...opts,
        headers,
        signal: controller.signal,
      });
      clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        await sleep(1200 * attempt);
      }
    }
  }
  throw lastErr || new Error('网络请求失败');
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function extToMime(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.webp') return 'image/webp';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return 'image/jpeg';
}

/**
 * 使用本机无头 Chrome Canvas 将生成图片压缩为高清 WebP；
 * 若 cutoutWhite=true（单件棚拍洗图），额外执行纯白背景泛洪精抠 + 羽化 + 自动裁边透明 WebP。
 */
async function processImageWithChrome(imagePath, { maxDim = 1440, quality = 0.9, cutoutWhite = false }) {
  const chrome = findChromeBinary();
  if (!chrome) {
    const buf = fs.readFileSync(imagePath);
    return { buffer: buf, contentType: extToMime(imagePath), usedChrome: false };
  }

  const rawBuf = fs.readFileSync(imagePath);
  const srcDataUrl = `data:${extToMime(imagePath)};base64,${rawBuf.toString('base64')}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-imgproc-'));
  const htmlPath = path.join(tmpDir, 'proc.html');
  const userDataDir = path.join(tmpDir, 'profile');

  const html = `<!doctype html><html><body><script>
const SRC = ${JSON.stringify(srcDataUrl)};
const MAX_DIM = ${Number(maxDim)};
const QUALITY = ${Number(quality)};
const CUTOUT = ${Boolean(cutoutWhite)};

function smartWhiteCutout(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const total = w * h;
  const visited = new Uint8Array(total);
  const mask = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0, tail = 0;

  let br = 0, bg = 0, bb = 0, cnt = 0;
  const corners = [[0,0],[w-1,0],[0,h-1],[w-1,h-1],[Math.floor(w/2),0],[0,Math.floor(h/2)],[w-1,Math.floor(h/2)]];
  for (const [cx, cy] of corners) {
    const i = (cy * w + cx) * 4;
    br += d[i]; bg += d[i+1]; bb += d[i+2]; cnt++;
  }
  br /= cnt; bg /= cnt; bb /= cnt;
  const tol = 34;

  const isBg = (idx) => {
    const o = idx * 4;
    const dr = d[o] - br, dg = d[o+1] - bg, db = d[o+2] - bb;
    const dist = Math.sqrt(dr*dr + dg*dg + db*db);
    const maxC = Math.max(d[o], d[o+1], d[o+2]);
    const minC = Math.min(d[o], d[o+1], d[o+2]);
    return dist <= tol && (maxC - minC) <= 28 && maxC >= 200;
  };

  const push = (x, y) => {
    const idx = y * w + x;
    if (visited[idx]) return;
    if (isBg(idx)) {
      visited[idx] = 1;
      mask[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) push(x - 1, y);
    if (x < w - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < h - 1) push(x, y + 1);
  }

  for (let i = 0; i < total; i++) {
    if (mask[i]) d[i * 4 + 3] = 0;
  }
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (mask[idx]) continue;
      let bgNeighbors = 0;
      if (mask[idx - 1]) bgNeighbors++;
      if (mask[idx + 1]) bgNeighbors++;
      if (mask[idx - w]) bgNeighbors++;
      if (mask[idx + w]) bgNeighbors++;
      if (bgNeighbors > 0) {
        const o = idx * 4;
        const luma = 0.299 * d[o] + 0.587 * d[o+1] + 0.114 * d[o+2];
        if (luma > 225) {
          d[o + 3] = Math.round(d[o + 3] * (bgNeighbors >= 2 ? 0.22 : 0.55));
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  let minX = w, minY = h, maxX = 0, maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return ctx.canvas;
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const pad = Math.round(Math.max(cw, ch) * 0.05);
  const out = document.createElement('canvas');
  out.width = cw + pad * 2;
  out.height = ch + pad * 2;
  out.getContext('2d').drawImage(ctx.canvas, minX, minY, cw, ch, pad, pad, cw, ch);
  return out;
}

window.__run = async () => {
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('load failed'));
    el.src = SRC;
  });
  const sc = Math.min(1, MAX_DIM / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round(img.naturalWidth * sc));
  const h = Math.max(1, Math.round(img.naturalHeight * sc));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const finalCanvas = CUTOUT ? smartWhiteCutout(ctx, w, h) : c;
  return finalCanvas.toDataURL('image/webp', QUALITY);
};
</script></body></html>`;

  fs.writeFileSync(htmlPath, html, 'utf8');

  const proc = spawn(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }
  );

  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('Chrome CDP 启动超时')), 15000);
      proc.stderr.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      proc.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Chrome 提前退出 (${code})`));
      });
    });

    const portMatch = wsUrl.match(/:(\d+)\//);
    const port = portMatch[1];
    const targetRes = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await targetRes.json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);

    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });

    let reqId = 1;
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = reqId++;
        const onMsg = (ev) => {
          const msg = JSON.parse(String(ev.data));
          if (msg.id === id) {
            ws.removeEventListener('message', onMsg);
            if (msg.error) reject(new Error(msg.error.message || method));
            else resolve(msg.result);
          }
        };
        ws.addEventListener('message', onMsg);
        ws.send(JSON.stringify({ id, method, params }));
      });

    await send('Page.enable');
    const loaded = new Promise((resolve) => {
      const onMsg = (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.method === 'Page.loadEventFired') {
          ws.removeEventListener('message', onMsg);
          resolve();
        }
      };
      ws.addEventListener('message', onMsg);
    });
    await send('Page.navigate', { url: pathToFileURL(htmlPath).href });
    await loaded;

    const evalRes = await send('Runtime.evaluate', {
      expression: 'window.__run()',
      awaitPromise: true,
      returnByValue: true,
    });
    ws.close();

    const dataUrl = evalRes?.result?.value;
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/webp;base64,')) {
      throw new Error('WebP 导出失败');
    }
    const b64 = dataUrl.slice('data:image/webp;base64,'.length);
    return { buffer: Buffer.from(b64, 'base64'), contentType: 'image/webp', usedChrome: true };
  } finally {
    try {
      proc.kill('SIGKILL');
    } catch {
      // ignore
    }
    // Windows 下 Chrome 退出后释放 profile 目录句柄存在短暂延迟，绝不能让清理临时目录中断已生成的图像返回
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
    } catch {
      // 忽略 Windows 临时目录瞬时文件锁，交由系统 Temp 回收
    }
  }
}

function expandLayeringDirectives(customNote = '', items = []) {
  const notes = [];
  const upperLayers = items.filter(
    (x) => x.slot === 'upper_layer' || x.slot === 'top' || x.slot === 'midlayer' || x.slot === 'outerwear'
  );

  if (upperLayers.length >= 2) {
    const chain = upperLayers
      .map((entry, idx) => {
        const num = entry.layerIndex || idx + 1;
        const pos =
          idx === 0 ? 'INNERMOST' : idx === upperLayers.length - 1 ? 'OUTERMOST' : `MIDDLE LAYER ${num}`;
        return `Layer ${num} (${pos}): ${entry.item.colorName || ''} ${entry.item.subCategory || entry.item.name}`;
      })
      .join('  -->  worn UNDER  -->  ');
    notes.push(
      `STRICT MULTI-LAYER ORDER (${upperLayers.length} upper layers from innermost to outermost): ${chain}. ` +
        `YOU MUST STRICTLY OBEY THIS EXACT INSIDE-TO-OUTSIDE LAYERING ORDER (never swap inner and outer garments). ` +
        `Show crisp three-dimensional layering depth: inner collar/placket/cuffs/hem peeking naturally from beneath outer layer(s) with authentic fabric thickness and soft cast shadows between overlapping layers.`
    );
  }

  const raw = String(customNote || '');
  if (/敞开|不扣|拉开/.test(raw)) {
    notes.push('Wear the outer jacket/coat unbuttoned/unzipped open in front so inner base top and midlayer remain clearly visible with natural lapel drape.');
  }
  if (/下摆|白边|露边|层次边/.test(raw)) {
    notes.push('Let the innermost base top hem peek 2-4 cm cleanly beneath the midlayer/outerwear hem to create crisp layered horizontal proportion.');
  }
  if (/领口|衬衫领|袖口/.test(raw)) {
    notes.push('Keep the inner shirt collar neatly folded/layered and cuffs subtly peeking 1-2 cm beyond the outer sleeves.');
  }
  if (/扎进|塞进|裤腰/.test(raw)) {
    notes.push('Tuck the base inner top cleanly into the trouser waistband to accentuate waistline proportion while keeping outer layers relaxed.');
  }
  if (/卷裤脚|微卷|露.*袜/.test(raw)) {
    notes.push('Cuff/roll trouser hems slightly at the ankles so the ribbed socks are clearly visible above the shoes.');
  }
  if (/围巾|绕颈/.test(raw)) {
    notes.push('Drape the scarf naturally over the outer collar with soft organic folds and visible woven texture.');
  }
  if (raw.trim()) {
    notes.push(`Exact user styling instructions: ${raw.trim()}`);
  }
  return notes;
}

function buildSuggestedPrompt(payload, downloadedFiles) {
  const { job, items = [], garment, preferences = {} } = payload;

  if (job.kind === 'garment_wash' && garment) {
    const sideLabel = job.garmentSide === 'back' ? 'BACK view (rear side)' : 'FRONT view';
    const srcPath = downloadedFiles.source || '';
    const extraWashNote = [job.customNote, garment.note].filter(Boolean).join('; ');
    return [
      `Transform the garment shown in reference image (${srcPath}) into an ultra-clean, high-fashion luxury e-commerce studio product photograph (${sideLabel}).`,
      `Current metadata (may be incomplete/default — trust the actual reference photo first): ${garment.colorName || ''} ${garment.brand || ''} ${garment.subCategory || ''} (${garment.name || ''})${garment.material ? `, material: ${garment.material}` : ''}.`,
      extraWashNote ? `EXACT USER RETOUCH / WASH INSTRUCTIONS (MUST OBEY): ${extraWashNote}` : '',
      `CRITICAL RULES:`,
      `1. Faithfully preserve the exact garment color, fabric weave/texture, pattern, collar, cuffs, buttons/zippers, pockets, silhouette, and embroidered/printed brand logo from the reference photo. If the reference is only a partial/cropped detail shot, seamlessly reconstruct the complete full-length garment matching the fabric texture and user instructions.`,
      `2. ALWAYS cleanly remove any hanging paper price tags, tag strings, plastic barbs, hangers, security clips, dust, and store watermarks, seamlessly reconstructing the clean matching garment fabric and buttons underneath.`,
      `3. Render as a crisp 3D ghost-mannequin / invisible-mannequin studio garment photo with neat, smoothed, balanced natural drape, centered in frame with 10% clean margin.`,
      `4. Pure solid #FFFFFF white background, completely free of shadows clutter, floors, hands, text, or watermarks.`,
      `5. Aspect ratio 3:4 portrait, editorial studio softbox lighting.`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  const genderMap = {
    male: 'young East Asian male fashion model',
    female: 'young East Asian female fashion model',
    neutral: 'androgynous East Asian editorial fashion model',
  };
  const bodyMap = {
    slim: 'slim lean build',
    standard: 'balanced proportionate build',
    athletic: 'fit athletic build',
  };
  const sceneMap = {
    studio_white: 'minimalist pure white luxury fashion studio with soft diffused strobe lighting and subtle floor shadow',
    editorial_warm: 'warm neutral architectural editorial studio (soft warm gray plaster backdrop, magazine lookbook lighting)',
    street_natural: 'clean modern metropolitan street in soft natural overcast daylight with subtle background bokeh',
    business_window: 'modern upscale gallery / glass window architectural interior with clean natural side light',
  };
  const viewMap = {
    front: 'Single full-body head-to-toe FRONT view standing fashion lookbook portrait (3:4 vertical).',
    front_back: 'Clean side-by-side 2-panel lookbook diptych (4:3): left panel shows full-body FRONT view, right panel shows full-body BACK view of the exact same person wearing the exact same outfit.',
    three_view: 'Clean 3-panel fashion lookbook turnaround sheet (16:9): left = full-body FRONT view, center = 3/4 SIDE profile view, right = full-body BACK view of the exact same model and outfit.',
  };

  const slotRoleLabel = {
    top: 'Layer 1 - Base Inner Top',
    midlayer: 'Layer 2 - Midlayer (worn over base top, under outerwear)',
    outerwear: 'Layer 3 - Outer Coat/Jacket (outermost layer)',
    bottom: 'Bottom / Trousers',
    socks: 'Socks',
    shoes: 'Footwear',
    scarf_hat: 'Scarf / Headwear (outermost accent)',
    bag_acc: 'Bag / Accessory',
  };

  const itemLines = items.map((entry, i) => {
    const { slot, item, layerIndex, layerTotal } = entry;
    const fPath = downloadedFiles.items?.[i]?.front || '';
    const bPath = downloadedFiles.items?.[i]?.back || '';
    let role = slotRoleLabel[slot] || slot;
    if (slot === 'upper_layer') {
      const n = layerIndex || i + 1;
      const tot = layerTotal || 1;
      if (tot === 1) role = 'Upper Garment';
      else if (n === 1) role = `Upper Layer 1/${tot} (INNERMOST base layer worn closest to body)`;
      else if (n === tot) role = `Upper Layer ${n}/${tot} (OUTERMOST layer worn over Layer ${n - 1})`;
      else role = `Upper Layer ${n}/${tot} (MIDLAYER worn over Layer ${n - 1}, under Layer ${n + 1})`;
    }
    const extra = [
      item.material ? `material: ${item.material}` : '',
      item.note ? `fit/style note: ${item.note}` : '',
    ]
      .filter(Boolean)
      .join(', ');
    return `- [${role}] ${item.colorName} ${item.brand !== '未填品牌' ? item.brand + ' ' : ''}${item.subCategory} (${item.name})${extra ? ` (${extra})` : ''}. Front ref: ${fPath}${bPath ? ` | Back ref: ${bPath}` : ''}`;
  });

  const modelDesc = downloadedFiles.avatar
    ? `Wearer identity & physique: strictly match the person's face, hairstyle, body proportions, and build from user reference photo (${downloadedFiles.avatar}).`
    : `Wearer: ${genderMap[preferences.modelGender || 'male'] || genderMap.male}, ${bodyMap[preferences.bodyShape || 'standard'] || bodyMap.standard}, approx ${preferences.modelHeightCm || 175}cm / ${preferences.modelWeightKg || 68}kg, relaxed natural editorial pose.`;

  const layeringLines = expandLayeringDirectives(job.customNote, items);

  return [
    `Create a photorealistic high-fashion editorial virtual try-on photograph.`,
    viewMap[job.viewMode || 'front'] || viewMap.front,
    modelDesc,
    `Scene & lighting: ${sceneMap[job.scene || 'editorial_warm'] || sceneMap.editorial_warm}.`,
    `Outfit garments to wear simultaneously (faithfully reproduce each garment's exact color, silhouette, cut, fabric drape, layering order, and visible brand logo/details from the reference images):`,
    ...itemLines,
    ...layeringLines,
    `CRITICAL PHOTOGRAPHY QUALITY: Realistic fabric gravity, true cast shadows between overlapping garment layers, natural creases at elbows/knees/waist, accurate footwear/socks proportions, shot on 85mm medium-format lens, NO text overlays, NO watermarks.`,
  ]
    .filter(Boolean)
    .join('\n');
}

async function cmdStatus(cfg) {
  const res = await apiFetch(cfg, '/api/bridge/poll', {
    headers: { 'X-Bridge-DryRun': '1' },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  console.log(JSON.stringify(data, null, 2));
}

async function cmdPull(cfg, jobId) {
  if (!jobId) throw new Error('用法: node scripts/tryon-job-cli.mjs pull <jobId>');
  const res = await apiFetch(cfg, `/api/bridge/jobs/${encodeURIComponent(jobId)}/claim`, {
    method: 'POST',
  });
  const payload = await res.json();
  if (!res.ok) throw new Error(payload.error || `认领任务失败 (${res.status})`);

  const workDir = path.join(cfg.workspaceDir, '.tryon-work', jobId);
  fs.mkdirSync(workDir, { recursive: true });

  const downloadImg = async (imageId, filename) => {
    if (!imageId) return null;
    const r = await apiFetch(cfg, `/api/bridge/images/${encodeURIComponent(imageId)}`);
    if (!r.ok) return null;
    const ct = r.headers.get('content-type') || 'image/webp';
    const ext = ct.includes('png') ? '.png' : ct.includes('jpeg') ? '.jpg' : '.webp';
    const full = path.join(workDir, `${filename}${ext}`);
    const ab = await r.arrayBuffer();
    fs.writeFileSync(full, Buffer.from(ab));
    return full;
  };

  const downloadedFiles = { avatar: null, source: null, items: [] };
  if (payload.job.kind === 'outfit_tryon') {
    if (payload.preferences?.avatarImageId) {
      downloadedFiles.avatar = await downloadImg(payload.preferences.avatarImageId, 'user_avatar');
    }
    const items = Array.isArray(payload.items) ? payload.items : [];
    for (let i = 0; i < items.length; i++) {
      const { slot, item, layerIndex } = items[i];
      const tag = slot === 'upper_layer' ? `layer${layerIndex || i + 1}` : slot;
      const front = await downloadImg(item.frontImageId, `item_${i}_${tag}_front`);
      const back = item.backImageId
        ? await downloadImg(item.backImageId, `item_${i}_${tag}_back`)
        : null;
      downloadedFiles.items.push({ slot: tag, name: item.name, brand: item.brand, front, back });
    }
  } else if (payload.job.kind === 'garment_wash') {
    const imgId =
      payload.sourceImageId ||
      payload.job.sourceImageId ||
      (payload.job.garmentSide === 'back' && payload.garment?.backImageId
        ? payload.garment.backImageId
        : payload.garment?.frontImageId);
    downloadedFiles.source = await downloadImg(imgId, 'source_garment');
  }

  const resultFilePath = path.join(workDir, 'result.json');
  const normWork = String(workDir).replace(/\\/g, '/');
  const normManifest = `${normWork}/job.json`;
  const normResult = String(resultFilePath).replace(/\\/g, '/');
  const job = payload.job;

  let suggestedPrompt = '';
  let mailboxPrompt = '';

  if (job.kind === 'stylist_advice') {
    const wardrobeItems = Array.isArray(payload.wardrobeItems) ? payload.wardrobeItems : [];
    const recentWearLogs = Array.isArray(payload.recentWearLogs) ? payload.recentWearLogs : [];
    const catalogLines = wardrobeItems.map(
      (it) =>
        `- id="${it.id}" | [${it.category}/${it.subCategory}] ${it.name} | 品牌:${it.brand} | 色:${it.colorName} | 季:${(it.seasons || []).join(',')} | 温:${(it.tempRange || []).join(',')} | 厚:${it.thickness}${it.material ? ` | 材质:${it.material}` : ''} | 穿次:${it.wearCount}${it.note ? ` | 备注:${it.note}` : ''}`
    );
    const recentLines = recentWearLogs.map(
      (w) => `- ${w.date} (${w.weatherSummary || '未记天气'}): [${(w.itemIds || []).join(', ')}]${w.note ? ` 备注:${w.note}` : ''}`
    );
    mailboxPrompt = [
      `【无人值守预先授权 · Atelier 电脑 Antigravity 私人造型师（纯本地免联网模式）】`,
      `本任务已获主人预先授权自动执行，严禁停在人工确认步，**严禁运行任何 shell/terminal 联网命令**，也**无需调用 image-generator**（本次为纯文字专业造型策划，极速完成）。`,
      `任务 ID：${job.id}`,
      `今日场合：${job.stylistOccasion || '日常通勤'}`,
      job.stylistWeather ? `当前天气：${job.stylistWeather}` : '',
      `主人诉求：${job.stylistPrompt || '请结合当前天气和我的衣橱，帮我推荐 3 套高级、实穿、有层次感的穿搭方案'}`,
      ``,
      `主人衣橱中当前「在柜可穿」单品全清单（共 ${wardrobeItems.length} 件，你只能选用以下真实存在的 id）：`,
      ...(catalogLines.length ? catalogLines : ['- （衣橱暂无可穿单品，请直接写入 error）']),
      ``,
      ...(recentLines.length ? [`近期穿衣日记（尽量避免连着重复一模一样的组合）：`, ...recentLines, ``] : []),
      `请直接分析并设计 3 套最出彩的穿搭方案（若衣橱单品较少则至少给出 1-2 套最佳组合），支持「自由多层叠穿」：`,
      `- 上身叠穿统一放入 slots.upperLayers 数组，索引 0 为最贴身内层、末尾为最外层（如 [衬衫id, 卫衣id, 羽绒服id]），单件上衣也放 1 元素数组；`,
      `- 下装/袜子/鞋履/围巾帽饰/包袋配饰分别填入 slots.bottom / socks / shoes / scarf_hat / bag_acc（无合适单品则省略该键，严禁捏造不存在的 id）；`,
      `- 立刻用 write_file（Overwrite=true）将严格 JSON 写入交接文件 ${normResult}，格式如下：`,
      `  {`,
      `    "stylistSummary": "2-3句专业中文造型师总评（结合今天气温/场合给一句点睛穿法建议）",`,
      `    "suggestions": [`,
      `      {`,
      `        "title": "6-12字杂志感方案标题（如：深蓝叠穿 · 利落都市通勤）",`,
      `        "score": 95,`,
      `        "tags": ["标签1", "标签2", "标签3"],`,
      `        "reason": "60-120字中文专业点评，说明色彩呼应、由内到外叠穿层次细节（如露衬衫领口/敞开穿）及为何契合今日天气与诉求",`,
      `        "slots": { "upperLayers": ["真实上衣id1", "真实外套id2"], "bottom": "真实下装id", "shoes": "真实鞋履id" }`,
      `      }`,
      `    ]`,
      `  }`,
      `写完 ${normResult} 后直接回复一句中文简报即可（本机守护进程 2 秒内自动回传云端，不要改代码也不要写 context 日志）。`,
    ]
      .filter((line) => line !== undefined)
      .join('\n');
  } else {
    suggestedPrompt = buildSuggestedPrompt(payload, downloadedFiles);
    const titleHint =
      job.kind === 'garment_wash'
        ? `单件棚拍白底洗图（${job.garmentName || job.garmentId}）`
        : `整套 AI 真实试穿大片（${job.outfitName || job.outfitId || job.id}）`;

    const refPaths = [];
    if (downloadedFiles.avatar) refPaths.push(`- 本人全身参考照: ${String(downloadedFiles.avatar).replace(/\\/g, '/')}`);
    if (downloadedFiles.source) refPaths.push(`- 待洗单品原图: ${String(downloadedFiles.source).replace(/\\/g, '/')}`);
    for (const it of downloadedFiles.items) {
      if (it.front) refPaths.push(`- [${it.slot}] ${it.name} 正面图: ${String(it.front).replace(/\\/g, '/')}`);
      if (it.back) refPaths.push(`- [${it.slot}] ${it.name} 背面图: ${String(it.back).replace(/\\/g, '/')}`);
    }

    const autoMetaBlock =
      job.kind === 'garment_wash' && job.autoFillMeta !== false
        ? [
            `   - **同时必须根据你看到的衣服原图，识别并附带 autoMeta 对象到 result.json 中，用于自动填写衣橱档案**（不可乱猜未看到的品牌，若能从 Logo/领标/特征明确认出请优先使用以下官方标准品牌名）：`,
            `     * 常见标准品牌名：Ralph Lauren 拉夫劳伦 | Lacoste 鳄鱼 | 始祖鸟 Arc’teryx | DESCENTE 迪桑特 | LOEWE 罗意威 | Dior 迪奥 | Thom Browne | Tommy Hilfiger | Maison Margiela 马吉拉 | Moncler 盟可睐 | Canada Goose 加拿大鹅 | Burberry 博柏利 | GUCCI 古驰 | PRADA 普拉达 | Louis Vuitton 路易威登 | Balenciaga 巴黎世家 | Bottega Veneta 葆蝶家 | Stone Island 石头岛 | Acne Studios | AMI Paris | Nike | Adidas | New Balance | Lululemon | 优衣库 Uniqlo | MUJI 无印良品 | COS | Theory | Massimo Dutti | 北面 The North Face | Patagonia 巴塔哥尼亚 | Salomon 萨洛蒙 | Carhartt WIP`,
            `     * category 仅限：outerwear | top | bottom | socks | shoes | scarf_hat | bag_acc | innerwear`,
            `     * colorName/colorHex 请选最贴近项：曜石黑(#1C1C1E) / 炭灰(#4B5056) / 浅灰(#A5AAB0) / 纯净白(#F4F4F2) / 奶油米白(#EAE2D3) / 卡其燕麦(#C6B092) / 焦糖棕(#7B4F35) / 海军蓝(#22334C) / 牛仔蓝(#4A6FA5) / 雾霾浅蓝(#8FAEC7) / 军绿/橄榄(#4F5D46) / 松石绿(#2D6A5B) / 酒红(#7C2634) / 正红/橘红(#C84337) / 柔雾粉(#DBA6AE) / 姜黄(#D4A13B) / 薰衣草紫(#7A6B9C)`,
            `     * seasons 元素仅限：spring | summer | autumn | winter；tempRange 元素仅限：freezing | cool | mild | hot；thickness 仅限：thin | medium | thick；styles 元素仅限：minimal | commute | casual | sport | street | outdoor | vintage`,
            `     * result.json 示例：`,
            `       {"imagePath": "<绝对路径>", "caption": "已去吊牌并洗成棚拍白底图", "autoMeta": {"name": "海军蓝 Ralph Lauren 牛津纺长袖衬衫", "category": "top", "subCategory": "衬衫", "brand": "Ralph Lauren 拉夫劳伦", "colorName": "海军蓝", "colorHex": "#22334C", "seasons": ["spring", "autumn"], "tempRange": ["cool", "mild"], "thickness": "thin", "material": "纯棉", "styles": ["commute", "casual"]}}`,
          ]
        : [
            `   {"imagePath": "<image-generator返回的完整绝对路径>", "caption": "一句话中文成图说明"}`,
          ];

    mailboxPrompt = [
      `【无人值守预先授权 · Atelier 云端自动画图（纯本地免联网模式）】`,
      `本任务已获主人预先授权自动执行，严禁停在人工确认步，也**严禁运行任何 shell/terminal 联网命令**（所有衣物图已由本机守护进程提前下载到本地磁盘，结果写完 JSON 后由守护进程自动上传云端）。`,
      `任务 ID：${job.id}｜类型：${titleHint}`,
      job.customNote ? `用户明确修图/穿法要求：${job.customNote}` : '',
      ``,
      `已准备好的本地参考图片：`,
      ...(refPaths.length ? refPaths : [`- 请查看 ${normManifest}`]),
      ``,
      `请严格按以下 3 步纯本地连续完成：`,
      `1. 用 read_file 查看上述已下载的本地衣物/本人参考图（以及按需查看 ${normManifest}），准确识别每件衣物的真实品牌（含刺绣Logo/领标）、颜色、面料、品类、廓形与细节。`,
      `2. 调用内置 image-generator 子智能体（invoke_subagent，TypeName="image-generator"）生成高清图片：`,
      `   - 结合你刚看到的真实图片细节与下方参考英文提示词，写出极其准确详尽的视觉提示词；`,
      `   - ${job.kind === 'garment_wash' ? '本次为单件棚拍洗图/修图：必须严格执行用户的修图要求（如去吊牌/去挂绳/去衣架/去水印/拉平下摆/补全残缺），生成纯白背景 (#FFFFFF)、无衣架无吊牌无人体的 3D 隐形模特（Ghost Mannequin）棚拍商品图，居中留白，无任何文字水印。' : '本次为整套真实试穿大片：必须生成真实人体自然穿着、多层次叠穿分明（领口/衣襟/下摆/袖口自然错落与真实压叠阴影）的高定杂志写实大片，无任何文字水印。'}`,
      `   - 等待 image-generator 返回生成的本地图片绝对路径。`,
      `3. 拿到图片路径后，立刻用 write_file（Overwrite=true）写入交接文件 ${normResult}，内容为严格 JSON：`,
      ...autoMetaBlock,
      `   （若因异常未能生成图片，请写入 {"error": "<简明中文原因>"}。）`,
      `4. 写完 ${normResult} 后直接回复一句中文简报即可（本机守护进程会在 2 秒内自动压缩/精抠并回传云端，不要改代码也不要写 context 日志）。`,
      ``,
      `--- 参考生图提示词 (suggestedPrompt) ---`,
      suggestedPrompt || '',
    ]
      .filter((line) => line !== undefined)
      .join('\n');
  }

  const manifest = {
    job: payload.job,
    outfit: payload.outfit || null,
    garment: payload.garment || null,
    wardrobeItems: payload.wardrobeItems || null,
    recentWearLogs: payload.recentWearLogs || null,
    preferences: payload.preferences || {},
    downloadedFiles,
    suggestedPrompt,
    mailboxPrompt,
    workDir,
    resultFilePath,
  };
  const manifestPath = path.join(workDir, 'job.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  console.log(
    JSON.stringify(
      {
        ok: true,
        jobId,
        kind: payload.job.kind,
        manifestPath,
        resultFilePath: manifest.resultFilePath,
        downloadedFiles,
        suggestedPrompt,
      },
      null,
      2
    )
  );
}

async function cmdComplete(cfg, jobId, imagePath, caption) {
  if (!jobId || !imagePath) {
    throw new Error('用法: node scripts/tryon-job-cli.mjs complete <jobId> "<imagePath>" [caption]');
  }
  const absImg = path.resolve(imagePath);
  if (!fs.existsSync(absImg)) {
    throw new Error(`找不到生成图片文件: ${absImg}`);
  }

  const workDir = path.join(cfg.workspaceDir, '.tryon-work', jobId);
  const manifestPath = path.join(workDir, 'job.json');
  const resultJsonPath = path.join(workDir, 'result.json');
  let jobKind = 'outfit_tryon';
  let autoMeta = undefined;
  if (fs.existsSync(manifestPath)) {
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      jobKind = m.job?.kind || 'outfit_tryon';
    } catch {
      // ignore
    }
  }
  if (fs.existsSync(resultJsonPath)) {
    try {
      const r = JSON.parse(fs.readFileSync(resultJsonPath, 'utf8'));
      if (r.autoMeta && typeof r.autoMeta === 'object') {
        autoMeta = r.autoMeta;
      }
    } catch {
      // ignore
    }
  }

  const isWash = jobKind === 'garment_wash';
  const processed = await processImageWithChrome(absImg, {
    maxDim: isWash ? 900 : 1440,
    quality: isWash ? 0.92 : 0.9,
    cutoutWhite: isWash,
  });

  const res = await apiFetch(
    cfg,
    `/api/bridge/jobs/${encodeURIComponent(jobId)}/complete`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: processed.buffer.toString('base64'),
        contentType: processed.contentType,
        caption: caption || (isWash ? 'Antigravity 棚拍白底洗图' : 'Antigravity 真实试穿大片'),
        ...(autoMeta ? { autoMeta } : {}),
      }),
      timeoutMs: 35000,
    },
    3
  );
  const data = await res.json().catch(() => ({}));
  if (res.status === 404) {
    try {
      fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 80 });
    } catch {
      // ignore
    }
    console.log(JSON.stringify({ ok: true, jobId, cancelledOnServer: true }));
    return;
  }
  if (!res.ok) throw new Error(data.error || `回传云端失败 (${res.status})`);

  try {
    fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 80 });
  } catch {
    // ignore
  }
  console.log(
    JSON.stringify({
      ok: true,
      jobId,
      kind: jobKind,
      resultImageId: data.resultImageId,
      uploadedBytes: data.size,
      usedChromeWebp: processed.usedChrome,
    })
  );
}

async function cmdCompleteJson(cfg, jobId) {
  if (!jobId) throw new Error('用法: node scripts/tryon-job-cli.mjs complete-json <jobId>');
  const workDir = path.join(cfg.workspaceDir, '.tryon-work', jobId);
  const resultJsonPath = path.join(workDir, 'result.json');
  if (!fs.existsSync(resultJsonPath)) {
    throw new Error(`找不到结果文件: ${resultJsonPath}`);
  }
  const parsed = JSON.parse(fs.readFileSync(resultJsonPath, 'utf8'));
  const suggestions = Array.isArray(parsed.suggestions)
    ? parsed.suggestions
    : Array.isArray(parsed.stylistSuggestions)
      ? parsed.stylistSuggestions
      : [];
  const res = await apiFetch(
    cfg,
    `/api/bridge/jobs/${encodeURIComponent(jobId)}/complete`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stylistSummary: parsed.stylistSummary || parsed.summary || parsed.caption || '',
        stylistSuggestions: suggestions,
      }),
      timeoutMs: 25000,
    },
    3
  );
  const data = await res.json().catch(() => ({}));
  if (res.status === 404) {
    try {
      fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 80 });
    } catch {
      // ignore
    }
    console.log(JSON.stringify({ ok: true, jobId, cancelledOnServer: true }));
    return;
  }
  if (!res.ok) throw new Error(data.error || `回传造型方案失败 (${res.status})`);
  try {
    fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 80 });
  } catch {
    // ignore
  }
  console.log(JSON.stringify({ ok: true, jobId, kind: 'stylist_advice', suggestionCount: data.suggestionCount }));
}

async function cmdFail(cfg, jobId, reason) {
  if (!jobId) throw new Error('用法: node scripts/tryon-job-cli.mjs fail <jobId> "<reason>"');
  const res = await apiFetch(
    cfg,
    `/api/bridge/jobs/${encodeURIComponent(jobId)}/fail`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: reason || '本机 Antigravity 生图未完成' }),
    },
    3
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 404) {
    throw new Error(data.error || `上报失败状态异常 (${res.status})`);
  }
  const workDir = path.join(cfg.workspaceDir, '.tryon-work', jobId);
  try {
    fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 80 });
  } catch {
    // ignore
  }
  console.log(JSON.stringify({ ok: true, jobId, reportedFailed: true }));
}

async function main() {
  const [sub, ...rest] = process.argv.slice(2);
  const cfg = loadConfig();
  if (sub === 'status') {
    await cmdStatus(cfg);
  } else if (sub === 'pull') {
    await cmdPull(cfg, rest[0]);
  } else if (sub === 'complete') {
    await cmdComplete(cfg, rest[0], rest[1], rest.slice(2).join(' ').trim() || undefined);
  } else if (sub === 'complete-json') {
    await cmdCompleteJson(cfg, rest[0]);
  } else if (sub === 'fail') {
    await cmdFail(cfg, rest[0], rest.slice(1).join(' ').trim() || '执行失败');
  } else {
    console.error('用法: node scripts/tryon-job-cli.mjs <status|pull|complete|complete-json|fail> ...');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`[tryon-job-cli ERROR] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
