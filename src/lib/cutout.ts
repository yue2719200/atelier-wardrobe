/**
 * 衣物抠图与轻量化处理引擎
 * - 极速离线智能抠图：边缘色彩聚类 + 连通域 Flood-Fill + 边缘柔化（电商官方图与纯色平铺毫秒级出图）
 * - 魔棒点选去背景：一键点除袖口/领口/衣架内部镂空背景
 * - AI 深度主体抠图：按需懒加载 @imgly/background-removal（先缩图防手机内存崩溃）
 * - 自动裁透明白边 + 主色提取 + 轻量透明 WebP 压缩（约 60–150 KB/件）
 */

import { matchNearestColor } from '../data/taxonomy';

export interface ProcessedCutoutResult {
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  dominantColorName: string;
  dominantColorHex: string;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = src;
  });
}

/** 将大尺寸手机原图安全缩放至 maxDim 以内，避免移动端内存溢出 */
export async function prepareSourceCanvas(
  file: Blob,
  maxDim = 1024
): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(url);
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const dst = document.createElement('canvas');
  dst.width = src.width;
  dst.height = src.height;
  dst.getContext('2d', { willReadFrequently: true })!.drawImage(src, 0, 0);
  return dst;
}

function colorDist(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11);
}

/**
 * 极速离线智能抠图：自动采样图像四边背景色，多点连通 Flood-Fill 去除背景，
 * 并对轮廓外缘做抗锯齿羽化。适合官方白底/灰底图与干净桌面/地板平铺拍照。
 */
export function smartAutoCutout(
  source: HTMLCanvasElement,
  tolerance = 34,
  feather = 1.6
): HTMLCanvasElement {
  const out = cloneCanvas(source);
  const w = out.width;
  const h = out.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // 若图片本身已包含显著透明背景（如官方透明 PNG），直接保留
  let transparentBorderCount = 0;
  let totalBorderSamples = 0;
  for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 40))) {
    totalBorderSamples += 2;
    if (d[x * 4 + 3] < 20) transparentBorderCount++;
    if (d[((h - 1) * w + x) * 4 + 3] < 20) transparentBorderCount++;
  }
  if (transparentBorderCount > totalBorderSamples * 0.65) {
    return out;
  }

  // 采样四边像素并聚类主背景色（最多取 3 组边缘主色，兼容渐变换灯棚拍）
  const borderSamples: [number, number, number][] = [];
  const stepX = Math.max(1, Math.floor(w / 36));
  const stepY = Math.max(1, Math.floor(h / 36));
  const pushPx = (px: number, py: number) => {
    const idx = (py * w + px) * 4;
    if (d[idx + 3] > 200) borderSamples.push([d[idx], d[idx + 1], d[idx + 2]]);
  };
  for (let x = 0; x < w; x += stepX) {
    pushPx(x, 0);
    pushPx(x, h - 1);
  }
  for (let y = 0; y < h; y += stepY) {
    pushPx(0, y);
    pushPx(w - 1, y);
  }

  const bgClusters: { r: number; g: number; b: number; count: number }[] = [];
  for (const [r, g, b] of borderSamples) {
    let matched = false;
    for (const c of bgClusters) {
      if (colorDist(r, g, b, c.r, c.g, c.b) < 28) {
        c.r = (c.r * c.count + r) / (c.count + 1);
        c.g = (c.g * c.count + g) / (c.count + 1);
        c.b = (c.b * c.count + b) / (c.count + 1);
        c.count++;
        matched = true;
        break;
      }
    }
    if (!matched) bgClusters.push({ r, g, b, count: 1 });
  }
  bgClusters.sort((a, b) => b.count - a.count);
  const topBgs = bgClusters.slice(0, 3);

  const visited = new Uint8Array(w * h);
  const bgMask = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let qHead = 0;
  let qTail = 0;

  const isBgLike = (idx: number, tol: number): boolean => {
    const p = idx * 4;
    if (d[p + 3] < 20) return true;
    const r = d[p];
    const g = d[p + 1];
    const b = d[p + 2];
    for (const bg of topBgs) {
      if (colorDist(r, g, b, bg.r, bg.g, bg.b) <= tol) return true;
    }
    return false;
  };

  const enqueueIfBg = (x: number, y: number) => {
    const idx = y * w + x;
    if (visited[idx]) return;
    if (isBgLike(idx, tolerance)) {
      visited[idx] = 1;
      bgMask[idx] = 1;
      queue[qTail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueueIfBg(x, 0);
    enqueueIfBg(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    enqueueIfBg(0, y);
    enqueueIfBg(w - 1, y);
  }

  // BFS 四邻域泛洪，同时兼顾局部相邻渐变平滑度
  const localTol = tolerance * 0.72;
  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % w;
    const cy = (cur - cx) / w;
    const cp = cur * 4;
    const cr = d[cp];
    const cg = d[cp + 1];
    const cb = d[cp + 2];

    const neighbors = [
      cx > 0 ? cur - 1 : -1,
      cx < w - 1 ? cur + 1 : -1,
      cy > 0 ? cur - w : -1,
      cy < h - 1 ? cur + w : -1,
    ];
    for (const ni of neighbors) {
      if (ni < 0 || visited[ni]) continue;
      const np = ni * 4;
      const matchGlobal = isBgLike(ni, tolerance);
      const matchLocal =
        colorDist(cr, cg, cb, d[np], d[np + 1], d[np + 2]) <= localTol &&
        isBgLike(ni, tolerance * 1.38);
      if (matchGlobal || matchLocal) {
        visited[ni] = 1;
        bgMask[ni] = 1;
        queue[qTail++] = ni;
      }
    }
  }

  // 应用背景剔除与边缘柔化（避免锯齿白边）
  for (let i = 0; i < w * h; i++) {
    if (bgMask[i]) {
      d[i * 4 + 3] = 0;
    }
  }

  if (feather > 0) {
    const softEdge = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (bgMask[idx]) continue;
        let bgNeighbors = 0;
        if (bgMask[idx - 1]) bgNeighbors++;
        if (bgMask[idx + 1]) bgNeighbors++;
        if (bgMask[idx - w]) bgNeighbors++;
        if (bgMask[idx + w]) bgNeighbors++;
        if (bgNeighbors > 0) {
          softEdge[idx] = bgNeighbors;
        }
      }
    }
    for (let i = 0; i < w * h; i++) {
      if (softEdge[i] > 0) {
        const p = i * 4;
        const nearBg = isBgLike(i, tolerance * 1.45);
        const factor = nearBg
          ? Math.max(0.15, 1 - softEdge[i] * 0.22 * feather)
          : Math.max(0.55, 1 - softEdge[i] * 0.1 * feather);
        d[p + 3] = Math.round(d[p + 3] * factor);
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

/** 魔棒点选去背景：点击任意封闭区域（如衣领镂空/袖下空隙）连通擦除 */
export function magicWandErase(
  canvas: HTMLCanvasElement,
  startX: number,
  startY: number,
  tolerance = 32
): void {
  const w = canvas.width;
  const h = canvas.height;
  const sx = Math.max(0, Math.min(w - 1, Math.round(startX)));
  const sy = Math.max(0, Math.min(h - 1, Math.round(startY)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  const startIdx = sy * w + sx;
  const sp = startIdx * 4;
  if (d[sp + 3] < 15) return;
  const sr = d[sp];
  const sg = d[sp + 1];
  const sb = d[sp + 2];

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let qHead = 0;
  let qTail = 0;
  visited[startIdx] = 1;
  queue[qTail++] = startIdx;

  while (qHead < qTail) {
    const cur = queue[qHead++];
    d[cur * 4 + 3] = 0;
    const cx = cur % w;
    const cy = (cur - cx) / w;
    const neighbors = [
      cx > 0 ? cur - 1 : -1,
      cx < w - 1 ? cur + 1 : -1,
      cy > 0 ? cur - w : -1,
      cy < h - 1 ? cur + w : -1,
    ];
    for (const ni of neighbors) {
      if (ni < 0 || visited[ni]) continue;
      const np = ni * 4;
      if (d[np + 3] < 15) continue;
      if (colorDist(sr, sg, sb, d[np], d[np + 1], d[np + 2]) <= tolerance) {
        visited[ni] = 1;
        queue[qTail++] = ni;
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

/** AI 深度主体抠图（懒加载浏览器离线 ONNX 模型，适合杂乱实景拍照） */
export async function aiDeepCutout(
  sourceCanvas: HTMLCanvasElement,
  onProgress?: (label: string, pct: number) => void
): Promise<HTMLCanvasElement> {
  onProgress?.('正在准备图片与本地 AI 模型…', 8);
  const inputBlob = await new Promise<Blob>((resolve, reject) => {
    sourceCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('无法编码源图'))),
      'image/png'
    );
  });

  const mod = await import('@imgly/background-removal');
  const removeBackground = mod.removeBackground;

  const resultBlob = await removeBackground(inputBlob, {
    model: 'isnet_quint8',
    output: { format: 'image/png', quality: 0.92 },
    progress: (key: string, current: number, total: number) => {
      const pct = total > 0 ? Math.min(96, Math.round((current / total) * 100)) : 50;
      const label = key.includes('fetch')
        ? `首次下载离线抠图模型 (${pct}%)…`
        : `AI 正在精细分离衣物轮廓 (${pct}%)…`;
      onProgress?.(label, pct);
    },
  });

  onProgress?.('AI 抠图完成，正在合成画布…', 99);
  return prepareSourceCanvas(resultBlob, Math.max(sourceCanvas.width, sourceCanvas.height));
}

/** 自动裁剪多余透明白边、提取衣物主色、压缩导出轻量化透明 WebP */
export async function finalizeGarmentCanvas(
  canvas: HTMLCanvasElement,
  maxOutputDim = 800
): Promise<ProcessedCutoutResult> {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let opaqueCount = 0;

  // 用于统计衣服中心区域主色
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let colorSamples = 0;
  const bins = new Map<string, { r: number; g: number; b: number; count: number }>();

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const a = d[idx + 3];
      if (a > 36) {
        opaqueCount++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;

        if (((x + y) & 3) === 0 && a > 180) {
          const r = d[idx];
          const g = d[idx + 1];
          const b = d[idx + 2];
          rSum += r;
          gSum += g;
          bSum += b;
          colorSamples++;
          const key = `${r >> 5},${g >> 5},${b >> 5}`;
          const bin = bins.get(key);
          if (bin) {
            bin.r += r;
            bin.g += g;
            bin.b += b;
            bin.count++;
          } else {
            bins.set(key, { r, g, b, count: 1 });
          }
        }
      }
    }
  }

  // 若全部被误擦空，保留原尺寸
  if (opaqueCount < 20 || maxX <= minX || maxY <= minY) {
    minX = 0;
    minY = 0;
    maxX = w - 1;
    maxY = h - 1;
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const pad = Math.round(Math.max(cropW, cropH) * 0.04);
  const targetW = cropW + pad * 2;
  const targetH = cropH + pad * 2;
  const scale = Math.min(1, maxOutputDim / Math.max(targetW, targetH));
  const outW = Math.max(1, Math.round(targetW * scale));
  const outH = Math.max(1, Math.round(targetH * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d')!;
  octx.clearRect(0, 0, outW, outH);
  octx.drawImage(
    canvas,
    minX,
    minY,
    cropW,
    cropH,
    Math.round(pad * scale),
    Math.round(pad * scale),
    Math.round(cropW * scale),
    Math.round(cropH * scale)
  );

  // 计算主色（优先最大色桶，更准确避免平均发灰）
  let domR = 40;
  let domG = 40;
  let domB = 42;
  let topBin: { r: number; g: number; b: number; count: number } | null = null;
  for (const b of bins.values()) {
    if (!topBin || b.count > topBin.count) topBin = b;
  }
  if (topBin && topBin.count > 0) {
    domR = Math.round(topBin.r / topBin.count);
    domG = Math.round(topBin.g / topBin.count);
    domB = Math.round(topBin.b / topBin.count);
  } else if (colorSamples > 0) {
    domR = Math.round(rSum / colorSamples);
    domG = Math.round(gSum / colorSamples);
    domB = Math.round(bSum / colorSamples);
  }
  const matched = matchNearestColor(domR, domG, domB);

  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (b) => {
        if (b && b.type === 'image/webp') {
          resolve(b);
        } else {
          outCanvas.toBlob(
            (png) => (png ? resolve(png) : reject(new Error('导出图片失败'))),
            'image/png'
          );
        }
      },
      'image/webp',
      0.86
    );
  });

  return {
    blob,
    previewUrl: URL.createObjectURL(blob),
    width: outW,
    height: outH,
    dominantColorName: matched.name,
    dominantColorHex: matched.hex,
  };
}
