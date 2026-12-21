/**
 * 本地矢量样衣生成器（7 件全品类正反面双面透明 WebP）
 * 覆盖：羽绒服 / 短袖 / 牛仔裤 / 中筒袜 / 德训鞋 / 羊绒围巾 / 托特包
 * 供首次体验时一键试玩 3D 旋转正反面叠穿、随意穿搭与收纳管理，随时可删除或替换真实衣物。
 */

import type { CategoryKey, GarmentItem, SeasonKey, StorageMode, StyleKey, TempKey, ThicknessKey } from '../types';
import { uploadGarmentImage } from './storage';

interface SampleSpec {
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
  storageLocation: string;
  quantity: number;
  size: string;
  material: string;
  price: number;
  draw: (ctx: CanvasRenderingContext2D, side: 'front' | 'back') => void;
}

function renderSampleToBlob(drawFn: (ctx: CanvasRenderingContext2D) => void): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = 560;
  c.height = 680;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  drawFn(ctx);
  return new Promise((resolve, reject) => {
    c.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('生成样衣失败'));
      },
      'image/webp',
      0.9
    );
  });
}

function drawPuffer(ctx: CanvasRenderingContext2D, side: 'front' | 'back') {
  ctx.save();
  const grad = ctx.createLinearGradient(80, 70, 480, 580);
  grad.addColorStop(0, '#2c2f36');
  grad.addColorStop(0.5, '#1d1f24');
  grad.addColorStop(1, '#141519');
  ctx.fillStyle = grad;
  ctx.strokeStyle = '#3d414b';
  ctx.lineWidth = 4;

  ctx.beginPath();
  ctx.moveTo(205, 86);
  ctx.quadraticCurveTo(280, 62, 355, 86);
  ctx.lineTo(448, 145);
  ctx.lineTo(506, 468);
  ctx.lineTo(426, 486);
  ctx.lineTo(395, 275);
  ctx.lineTo(404, 578);
  ctx.quadraticCurveTo(280, 602, 156, 578);
  ctx.lineTo(165, 275);
  ctx.lineTo(134, 486);
  ctx.lineTo(54, 468);
  ctx.lineTo(112, 145);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 3;
  [185, 270, 355, 440, 520].forEach((y) => {
    ctx.beginPath();
    ctx.moveTo(162, y);
    ctx.quadraticCurveTo(280, y + 12, 398, y);
    ctx.stroke();
  });

  if (side === 'front') {
    ctx.strokeStyle = '#c8a97e';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(280, 96);
    ctx.lineTo(280, 585);
    ctx.stroke();
    ctx.fillStyle = '#c8a97e';
    ctx.fillRect(274, 118, 12, 20);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(192, 420);
    ctx.lineTo(212, 500);
    ctx.moveTo(368, 420);
    ctx.lineTo(348, 500);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#252830';
    ctx.beginPath();
    ctx.moveTo(195, 92);
    ctx.quadraticCurveTo(280, 215, 365, 92);
    ctx.quadraticCurveTo(280, 56, 195, 92);
    ctx.fill();
    ctx.strokeStyle = 'rgba(200,169,126,0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = 'rgba(232,216,192,0.85)';
    ctx.font = '600 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ATELIER · WINTER 01', 280, 252);
  }
  ctx.restore();
}

function drawTee(ctx: CanvasRenderingContext2D, side: 'front' | 'back') {
  ctx.save();
  const grad = ctx.createLinearGradient(120, 80, 440, 580);
  grad.addColorStop(0, '#fbfaf6');
  grad.addColorStop(1, '#ebe6dc');
  ctx.fillStyle = grad;
  ctx.strokeStyle = '#d3ccc0';
  ctx.lineWidth = 3.5;

  ctx.beginPath();
  ctx.moveTo(215, 92);
  ctx.quadraticCurveTo(280, side === 'front' ? 148 : 112, 345, 92);
  ctx.lineTo(445, 136);
  ctx.lineTo(498, 282);
  ctx.lineTo(412, 316);
  ctx.lineTo(392, 232);
  ctx.lineTo(398, 584);
  ctx.lineTo(162, 584);
  ctx.lineTo(168, 232);
  ctx.lineTo(148, 316);
  ctx.lineTo(62, 282);
  ctx.lineTo(115, 136);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (side === 'front') {
    ctx.strokeStyle = '#c5bdb0';
    ctx.lineWidth = 2;
    ctx.strokeRect(306, 224, 52, 58);
    ctx.fillStyle = '#1f1e1b';
    ctx.font = '700 13px sans-serif';
    ctx.fillText('ATL', 318, 258);
  } else {
    ctx.strokeStyle = '#1f1e1b';
    ctx.lineWidth = 3;
    ctx.strokeRect(206, 198, 148, 178);
    ctx.fillStyle = '#c8a97e';
    ctx.beginPath();
    ctx.arc(280, 274, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1f1e1b';
    ctx.font = '700 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BACK STUDIO', 280, 355);
  }
  ctx.restore();
}

function drawJeans(ctx: CanvasRenderingContext2D, side: 'front' | 'back') {
  ctx.save();
  const grad = ctx.createLinearGradient(140, 40, 420, 640);
  grad.addColorStop(0, '#44628d');
  grad.addColorStop(0.55, '#354f74');
  grad.addColorStop(1, '#293e5d');
  ctx.fillStyle = grad;
  ctx.strokeStyle = '#243550';
  ctx.lineWidth = 3.5;

  ctx.beginPath();
  ctx.moveTo(162, 62);
  ctx.lineTo(398, 62);
  ctx.lineTo(422, 622);
  ctx.lineTo(306, 622);
  ctx.lineTo(280, 265);
  ctx.lineTo(254, 622);
  ctx.lineTo(138, 622);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#d4a66a';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(164, 98);
  ctx.lineTo(396, 98);
  ctx.stroke();

  if (side === 'front') {
    ctx.beginPath();
    ctx.moveTo(280, 66);
    ctx.lineTo(280, 215);
    ctx.stroke();
    ctx.fillStyle = '#d4a66a';
    ctx.beginPath();
    ctx.arc(280, 80, 7, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#9a6842';
    ctx.fillRect(326, 68, 52, 24);
    ctx.strokeStyle = '#d4a66a';
    ctx.lineWidth = 2.5;
    [184, 304].forEach((x) => {
      ctx.beginPath();
      ctx.moveTo(x, 140);
      ctx.lineTo(x + 74, 140);
      ctx.lineTo(x + 70, 218);
      ctx.lineTo(x + 37, 238);
      ctx.lineTo(x + 4, 218);
      ctx.closePath();
      ctx.stroke();
    });
  }
  ctx.restore();
}

function drawSocks(ctx: CanvasRenderingContext2D, side: 'front' | 'back') {
  ctx.save();
  const drawOne = (cx: number) => {
    ctx.save();
    ctx.translate(cx, 350);
    ctx.fillStyle = '#f5f2ea';
    ctx.strokeStyle = '#ccc5b7';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(-52, -165, 104, 290, 28);
    ctx.fill();
    ctx.stroke();
    // 复古双杠学院条纹
    ctx.fillStyle = '#22334c';
    ctx.fillRect(-50, -118, 100, 14);
    ctx.fillStyle = '#b8936a';
    ctx.fillRect(-50, -96, 100, 10);
    // 脚跟加固拼接
    if (side === 'back') {
      ctx.fillStyle = '#dfd8ca';
      ctx.beginPath();
      ctx.arc(0, 74, 42, Math.PI, 0);
      ctx.fill();
    } else {
      ctx.fillStyle = '#22334c';
      ctx.font = '700 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ATL', 0, -48);
    }
    ctx.restore();
  };
  drawOne(190);
  drawOne(370);
  ctx.restore();
}

function drawScarf(ctx: CanvasRenderingContext2D, side: 'front' | 'back') {
  ctx.save();
  const grad = ctx.createLinearGradient(120, 80, 440, 560);
  grad.addColorStop(0, '#cfa97c');
  grad.addColorStop(1, '#a98156');
  ctx.fillStyle = grad;
  ctx.strokeStyle = '#8b663f';
  ctx.lineWidth = 3.5;

  // 颈部环绕圈
  ctx.beginPath();
  ctx.roundRect(140, 118, 280, 118, 56);
  ctx.fill();
  ctx.stroke();

  if (side === 'front') {
    // 正面垂坠双巾摆
    ctx.beginPath();
    ctx.roundRect(184, 212, 92, 290, 18);
    ctx.roundRect(290, 212, 86, 228, 18);
    ctx.fill();
    ctx.stroke();
    // 暗格纹与流苏
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2.5;
    [260, 320, 380, 440].forEach((y) => {
      ctx.beginPath();
      ctx.moveTo(188, y);
      ctx.lineTo(272, y);
      ctx.stroke();
    });
    ctx.strokeStyle = '#8b663f';
    ctx.lineWidth = 3;
    for (let x = 194; x <= 268; x += 12) {
      ctx.beginPath();
      ctx.moveTo(x, 502);
      ctx.lineTo(x, 538);
      ctx.stroke();
    }
  } else {
    // 背面环绕搭肩折层
    ctx.beginPath();
    ctx.roundRect(172, 165, 216, 154, 34);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(192, 240);
    ctx.lineTo(368, 240);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSneakers(ctx: CanvasRenderingContext2D, side: 'front' | 'back') {
  ctx.save();
  const drawOne = (cx: number, flip: number) => {
    ctx.save();
    ctx.translate(cx, 380);
    ctx.scale(flip, 1);
    ctx.fillStyle = '#f2eee6';
    ctx.strokeStyle = '#c8bfb0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-84, -60, 168, 128, 42);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#b98b5b';
    ctx.beginPath();
    ctx.roundRect(-86, 42, 172, 34, 16);
    ctx.fill();
    if (side === 'front') {
      ctx.strokeStyle = '#33312e';
      ctx.lineWidth = 4;
      [-28, -8, 12].forEach((y) => {
        ctx.beginPath();
        ctx.moveTo(-36, y);
        ctx.lineTo(36, y);
        ctx.stroke();
      });
    } else {
      ctx.fillStyle = '#2b2926';
      ctx.beginPath();
      ctx.roundRect(-42, -46, 84, 52, 16);
      ctx.fill();
    }
    ctx.restore();
  };
  drawOne(182, 1);
  drawOne(378, -1);
  ctx.restore();
}

function drawTote(ctx: CanvasRenderingContext2D, side: 'front' | 'back') {
  ctx.save();
  ctx.strokeStyle = '#b79e7c';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.moveTo(204, 240);
  ctx.quadraticCurveTo(204, 82, 280, 82);
  ctx.quadraticCurveTo(356, 82, 356, 240);
  ctx.stroke();
  ctx.fillStyle = '#e7dcc8';
  ctx.strokeStyle = '#bfa888';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(128, 224, 304, 346, 22);
  ctx.fill();
  ctx.stroke();
  if (side === 'front') {
    ctx.fillStyle = '#2b2824';
    ctx.font = '700 26px serif';
    ctx.textAlign = 'center';
    ctx.fillText('ATELIER', 280, 392);
  } else {
    ctx.strokeStyle = '#bfa888';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(195, 290, 170, 118);
  }
  ctx.restore();
}

const SAMPLE_SPECS: SampleSpec[] = [
  {
    name: '曜石黑连帽羽绒服（样衣）',
    category: 'outerwear',
    subCategory: '羽绒服',
    brand: '波司登',
    seasons: ['winter'],
    tempRange: ['freezing', 'cool'],
    thickness: 'thick',
    colorName: '曜石黑',
    colorHex: '#1C1C1E',
    styles: ['minimal', 'casual'],
    storageLocation: '当季衣柜挂架',
    quantity: 1,
    size: 'L',
    material: '鹅绒/鸭绒',
    price: 1299,
    draw: drawPuffer,
  },
  {
    name: '纯净白重磅短袖（样衣）',
    category: 'top',
    subCategory: '短袖/T恤',
    brand: '优衣库 Uniqlo',
    seasons: ['spring', 'summer', 'autumn'],
    tempRange: ['mild', 'hot', 'cool'],
    thickness: 'thin',
    colorName: '纯净白',
    colorHex: '#F4F4F2',
    styles: ['minimal', 'casual'],
    storageLocation: '折叠抽屉',
    quantity: 2,
    size: 'L',
    material: '纯棉',
    price: 99,
    draw: drawTee,
  },
  {
    name: '牛仔蓝直筒长裤（样衣）',
    category: 'bottom',
    subCategory: '牛仔裤',
    brand: 'COS',
    seasons: ['spring', 'autumn', 'winter'],
    tempRange: ['freezing', 'cool', 'mild'],
    thickness: 'medium',
    colorName: '牛仔蓝',
    colorHex: '#4A6FA5',
    styles: ['casual', 'commute'],
    storageLocation: '折叠抽屉',
    quantity: 1,
    size: 'L',
    material: '牛仔丹宁',
    price: 690,
    draw: drawJeans,
  },
  {
    name: '学院双杠中筒袜（样衣）',
    category: 'socks',
    subCategory: '中筒袜',
    brand: '蕉内 Bananain',
    seasons: ['spring', 'autumn', 'winter'],
    tempRange: ['freezing', 'cool', 'mild'],
    thickness: 'medium',
    colorName: '奶油米白',
    colorHex: '#EAE2D3',
    styles: ['casual', 'vintage'],
    storageLocation: '袜子内衣格',
    quantity: 4,
    size: '均码',
    material: '纯棉',
    price: 79,
    draw: drawSocks,
  },
  {
    name: '复古燕麦德训鞋（样衣）',
    category: 'shoes',
    subCategory: '德训鞋/休闲鞋',
    brand: 'Adidas',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    tempRange: ['freezing', 'cool', 'mild', 'hot'],
    thickness: 'medium',
    colorName: '奶油米白',
    colorHex: '#EAE2D3',
    styles: ['minimal', 'casual'],
    storageLocation: '玄关鞋柜',
    quantity: 1,
    size: '42',
    material: '真皮/翻毛皮',
    price: 799,
    draw: drawSneakers,
  },
  {
    name: '燕麦驼色羊绒围巾（样衣）',
    category: 'scarf_hat',
    subCategory: '羊绒/羊毛围巾',
    brand: 'MUJI 无印良品',
    seasons: ['autumn', 'winter'],
    tempRange: ['freezing', 'cool'],
    thickness: 'thick',
    colorName: '卡其燕麦',
    colorHex: '#C6B092',
    styles: ['minimal', 'commute'],
    storageLocation: '玄关衣帽架',
    quantity: 1,
    size: '均码',
    material: '羊绒/羊毛',
    price: 298,
    draw: drawScarf,
  },
  {
    name: '卡其帆布托特包（样衣）',
    category: 'bag_acc',
    subCategory: '双肩包/托特包',
    brand: 'MUJI 无印良品',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    tempRange: ['freezing', 'cool', 'mild', 'hot'],
    thickness: 'medium',
    colorName: '卡其燕麦',
    colorHex: '#C6B092',
    styles: ['minimal', 'commute'],
    storageLocation: '玄关衣帽架',
    quantity: 1,
    size: '均码',
    material: '纯棉',
    price: 168,
    draw: drawTote,
  },
];

export async function createDemoGarmentItems(mode: StorageMode): Promise<GarmentItem[]> {
  const results: GarmentItem[] = [];
  const now = new Date().toISOString();
  for (const spec of SAMPLE_SPECS) {
    const frontBlob = await renderSampleToBlob((ctx) => spec.draw(ctx, 'front'));
    const backBlob = await renderSampleToBlob((ctx) => spec.draw(ctx, 'back'));
    const frontUp = await uploadGarmentImage(mode, frontBlob);
    const backUp = await uploadGarmentImage(mode, backBlob);
    results.push({
      id: `demo_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      name: spec.name,
      category: spec.category,
      subCategory: spec.subCategory,
      brand: spec.brand,
      seasons: spec.seasons,
      tempRange: spec.tempRange,
      thickness: spec.thickness,
      colorName: spec.colorName,
      colorHex: spec.colorHex,
      styles: spec.styles,
      frontImageId: frontUp.id,
      frontSize: frontUp.size,
      backImageId: backUp.id,
      backSize: backUp.size,
      isPrivate: false,
      status: 'in_closet',
      quantity: spec.quantity,
      storageLocation: spec.storageLocation,
      size: spec.size,
      material: spec.material,
      price: spec.price,
      wearCount: 0,
      note: '双面示范样衣，可随时删除或替换为你的实拍衣物',
      createdAt: now,
      updatedAt: now,
    });
  }
  return results;
}
