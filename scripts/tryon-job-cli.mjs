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
  } else if (payload.job.kind === 'garment_wash' && payload.garment) {
    const imgId =
      payload.job.garmentSide === 'back' && payload.garment.backImageId
        ? payload.garment.backImageId
        : payload.garment.frontImageId;
    downloadedFiles.source = await downloadImg(imgId, 'source_garment');
  }

  const suggestedPrompt = buildSuggestedPrompt(payload, downloadedFiles);
  const manifest = {
    job: payload.job,
    outfit: payload.outfit || null,
    garment: payload.garment || null,
    preferences: payload.preferences || {},
    downloadedFiles,
    suggestedPrompt,
    workDir,
    resultFilePath: path.join(workDir, 'result.json'),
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
  } else if (sub === 'fail') {
    await cmdFail(cfg, rest[0], rest.slice(1).join(' ').trim() || '执行失败');
  } else {
    console.error('用法: node scripts/tryon-job-cli.mjs <status|pull|complete|fail> ...');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`[tryon-job-cli ERROR] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
