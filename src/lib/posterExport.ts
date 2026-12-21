/**
 * 高定杂志风 Lookbook 穿搭海报导出引擎（1080×1440 高清 PNG）
 * 将当前 3D 旋转台画面与单品清单、真实官方品牌 SVG、色标、日期天气合成为可分享的杂志卡片。
 */

import type { GarmentItem, WeatherInfo } from '../types';
import { findBrandMeta } from '../data/brands';
import { getBrandSvgInfo } from '../components/BrandLogo';

function loadImg(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function exportLookbookPoster(options: {
  sourceCanvas: HTMLCanvasElement;
  items: GarmentItem[];
  theme: 'light' | 'dark';
  weather: WeatherInfo | null;
  angleLabel: string;
}): Promise<void> {
  const { sourceCanvas, items, theme, weather, angleLabel } = options;
  const W = 1080;
  const H = 1440;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const isDark = theme === 'dark';
  const bg = isDark ? '#101013' : '#F6F3EC';
  const card = isDark ? '#1A1A20' : '#FFFFFF';
  const ink = isDark ? '#F5F2EB' : '#181715';
  const muted = isDark ? '#9C968D' : '#787166';
  const accent = '#C39F73';
  const border = isDark ? '#2D2D36' : '#E3DDD2';

  // 预加载当前穿搭用到的真实官方品牌 SVG
  const loadedLogos = new Map<string, { img: HTMLImageElement; colorMode: string }>();
  await Promise.all(
    items.slice(0, 8).map(async (item) => {
      const info = getBrandSvgInfo(item.brand);
      if (!info || loadedLogos.has(info.file)) return;
      const img = await loadImg(info.file);
      if (img) {
        loadedLogos.set(info.file, {
          img,
          colorMode: info.colorMode || (info.monoDark ? 'mono-dark' : 'color'),
        });
      }
    })
  );

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  const todayStr = new Date().toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  ctx.fillStyle = accent;
  ctx.font = '700 20px Georgia, serif';
  ctx.fillText('ATELIER · PERSONAL LOOKBOOK', 72, 92);

  ctx.fillStyle = muted;
  ctx.font = '600 20px -apple-system, PingFang SC, sans-serif';
  ctx.textAlign = 'right';
  const weatherTxt = weather
    ? `${weather.city} ${weather.temp}°C · ${weather.weatherLabel} · ${todayStr}`
    : `${todayStr} · ${angleLabel}`;
  ctx.fillText(weatherTxt, W - 72, 92);
  ctx.textAlign = 'left';

  const stageX = 72;
  const stageY = 122;
  const stageW = W - 144;
  const stageH = 920;

  const radGrad = ctx.createRadialGradient(
    stageX + stageW / 2,
    stageY + stageH * 0.42,
    40,
    stageX + stageW / 2,
    stageY + stageH * 0.5,
    stageW * 0.65
  );
  radGrad.addColorStop(0, isDark ? '#24242D' : '#FFFFFF');
  radGrad.addColorStop(1, isDark ? '#15151A' : '#ECE7DC');

  ctx.fillStyle = radGrad;
  ctx.beginPath();
  ctx.roundRect(stageX, stageY, stageW, stageH, 28);
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.stroke();

  const srcRatio = sourceCanvas.width / Math.max(1, sourceCanvas.height);
  const dstRatio = stageW / stageH;
  let drawW = stageW;
  let drawH = stageH;
  let dx = stageX;
  let dy = stageY;
  if (srcRatio > dstRatio) {
    drawH = stageW / srcRatio;
    dy = stageY + (stageH - drawH) / 2;
  } else {
    drawW = stageH * srcRatio;
    dx = stageX + (stageW - drawW) / 2;
  }
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(stageX, stageY, stageW, stageH, 28);
  ctx.clip();
  ctx.drawImage(sourceCanvas, dx, dy, drawW, drawH);
  ctx.restore();

  ctx.fillStyle = isDark ? 'rgba(20,20,24,0.72)' : 'rgba(255,255,255,0.82)';
  ctx.beginPath();
  ctx.roundRect(stageX + 24, stageY + 24, 180, 42, 21);
  ctx.fill();
  ctx.fillStyle = ink;
  ctx.font = '700 18px -apple-system, PingFang SC, sans-serif';
  ctx.fillText(`3D ${angleLabel}`, stageX + 46, stageY + 51);

  const footY = stageY + stageH + 34;
  ctx.fillStyle = ink;
  ctx.font = '800 26px -apple-system, PingFang SC, sans-serif';
  ctx.fillText(`OUTFIT BREAKDOWN (${items.length} 件单品)`, 72, footY + 22);

  const listY = footY + 46;
  const cols = 2;
  const colW = (stageW - 20) / cols;
  const rowH = 66;

  items.slice(0, 8).forEach((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const rx = stageX + col * (colW + 20);
    const ry = listY + row * (rowH + 12);

    ctx.fillStyle = card;
    ctx.beginPath();
    ctx.roundRect(rx, ry, colW, rowH, 14);
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.stroke();

    ctx.fillStyle = item.colorHex || '#333';
    ctx.beginPath();
    ctx.arc(rx + 26, ry + rowH / 2, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(128,128,128,0.4)';
    ctx.stroke();

    ctx.fillStyle = ink;
    ctx.font = '700 20px -apple-system, PingFang SC, sans-serif';
    const title = item.name.length > 13 ? `${item.name.slice(0, 12)}…` : item.name;
    ctx.fillText(title, rx + 50, ry + 29);

    ctx.fillStyle = muted;
    ctx.font = '500 16px -apple-system, PingFang SC, sans-serif';
    ctx.fillText(`${item.subCategory} · ${item.brand}`, rx + 50, ry + 53);

    // 绘制真实官方品牌 SVG（右侧精致展示）
    const svgInfo = getBrandSvgInfo(item.brand);
    const loaded = svgInfo ? loadedLogos.get(svgInfo.file) : undefined;
    if (loaded) {
      const natW = loaded.img.naturalWidth || 100;
      const natH = loaded.img.naturalHeight || 40;
      const maxLw = 88;
      const maxLh = 30;
      const scale = Math.min(maxLw / natW, maxLh / natH);
      const lw = natW * scale;
      const lh = natH * scale;
      const lx = rx + colW - lw - 16;
      const ly = ry + (rowH - lh) / 2;
      ctx.save();
      if (isDark && loaded.colorMode === 'mono-dark') {
        ctx.filter = 'brightness(0) invert(1)';
      } else if (!isDark && loaded.colorMode === 'mono-light') {
        ctx.filter = 'brightness(0)';
      }
      ctx.drawImage(loaded.img, lx, ly, lw, lh);
      ctx.restore();
    } else {
      const brandMeta = findBrandMeta(item.brand);
      if (brandMeta && brandMeta.id !== 'custom') {
        ctx.fillStyle = muted;
        ctx.font = '700 14px Georgia, serif';
        ctx.textAlign = 'right';
        ctx.fillText(brandMeta.shortName, rx + colW - 16, ry + 38);
        ctx.textAlign = 'left';
      }
    }
  });

  ctx.fillStyle = muted;
  ctx.font = '600 16px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('Curated by Atelier Digital Wardrobe', W / 2, H - 52);

  const link = document.createElement('a');
  link.download = `atelier-lookbook-${new Date().toISOString().slice(0, 10)}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
