import React, { useRef, useState } from 'react';
import {
  Check,
  Images,
  Loader2,
  Sparkles,
  Trash2,
  UploadCloud,
  Wand2,
  X,
} from 'lucide-react';
import type { CategoryKey, GarmentItem, SeasonKey, StorageMode } from '../types';
import {
  CATEGORIES,
  CATEGORY_MAP,
  SEASONS,
  STORAGE_LOCATIONS,
} from '../data/taxonomy';
import {
  finalizeGarmentCanvas,
  prepareSourceCanvas,
  smartAutoCutout,
} from '../lib/cutout';
import { uploadGarmentImage } from '../lib/storage';
import { BRAND_CATALOG } from '../data/brands';
import { BrandLogo } from './BrandLogo';
import { MotionModal } from './MotionPrimitives';

interface BatchQueueItem {
  localId: string;
  fileName: string;
  rawCanvas: HTMLCanvasElement;
  cutoutEnabled: boolean;
  blob: Blob;
  previewUrl: string;
  colorName: string;
  colorHex: string;
  category: CategoryKey;
  subCategory: string;
  brand: string;
  seasons: SeasonKey[];
  storageLocation: string;
  quantity: number;
  name: string;
}

interface BatchImportModalProps {
  mode: StorageMode;
  customBrands: string[];
  hiddenBrandIds: string[];
  knownLocations: string[];
  onClose: () => void;
  onSaveBatch: (items: GarmentItem[], opts?: { autoWash?: boolean }) => Promise<void>;
}

/** 根据文件名关键字做轻智能品类猜测（如“羽绒服.jpg”、“中筒袜.png”） */
function guessCategoryFromFileName(fileName: string): {
  category: CategoryKey;
  subCategory: string;
} {
  const n = fileName.toLowerCase();
  if (/羽绒|大衣|风衣|冲锋衣|夹克|外套|棉服|西装|开衫/.test(n)) {
    const sub =
      /羽绒/.test(n)
        ? '羽绒服'
        : /大衣/.test(n)
          ? '大衣/呢子外套'
          : /冲锋衣/.test(n)
            ? '冲锋衣/机能外套'
            : '夹克/棒球服';
    return { category: 'outerwear', subCategory: sub };
  }
  if (/袜|sock/.test(n)) return { category: 'socks', subCategory: '中筒袜' };
  if (/围巾|帽|手套|领带|scarf|hat|cap/.test(n)) {
    return { category: 'scarf_hat', subCategory: /帽|hat|cap/.test(n) ? '棒球帽/鸭舌帽' : '羊绒/羊毛围巾' };
  }
  if (/鞋|靴|shoe|sneaker|boot/.test(n)) return { category: 'shoes', subCategory: '运动鞋/跑鞋' };
  if (/裤|裙|jean|pant|short/.test(n)) {
    return { category: 'bottom', subCategory: /牛仔|jean/.test(n) ? '牛仔裤' : /短裤|short/.test(n) ? '短裤' : '休闲裤/直筒裤' };
  }
  if (/包|腰带|墨镜|眼镜|bag|tote/.test(n)) return { category: 'bag_acc', subCategory: '双肩包/托特包' };
  if (/内衣|内裤|睡衣|家居|保暖/.test(n)) return { category: 'innerwear', subCategory: '内衣/贴身打底' };
  if (/卫衣|毛衣|针织|衬衫|短袖|t恤|tee|shirt/.test(n)) {
    const sub = /卫衣/.test(n) ? '卫衣/连帽衫' : /毛衣|针织/.test(n) ? '毛衣/针织衫' : /衬衫/.test(n) ? '衬衫' : '短袖/T恤';
    return { category: 'top', subCategory: sub };
  }
  return { category: 'top', subCategory: '短袖/T恤' };
}

function guessBrandFromFileName(fileName: string): string {
  const n = fileName.toLowerCase();
  for (const b of BRAND_CATALOG) {
    if (b.id === 'custom') continue;
    if (b.aliases.some((a) => a.length >= 2 && n.includes(a.toLowerCase()))) {
      return b.name;
    }
  }
  return '';
}

export const BatchImportModal: React.FC<BatchImportModalProps> = ({
  mode,
  customBrands,
  hiddenBrandIds,
  knownLocations,
  onClose,
  onSaveBatch,
}) => {
  const [queue, setQueue] = useState<BatchQueueItem[]>([]);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [dragActive, setDragActive] = useState(false);

  // 一键统一填充工具栏
  const [bulkBrand, setBulkBrand] = useState('');
  const [bulkSeason, setBulkSeason] = useState<SeasonKey | ''>('');
  const [bulkLocation, setBulkLocation] = useState('');
  const [autoWashAfterImport, setAutoWashAfterImport] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);

  const ingestFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList)
      .filter((f) => f.type.startsWith('image/'))
      .slice(0, 20);
    if (!files.length) return;

    setProcessing(true);
    const added: BatchQueueItem[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setProgressText(`正在极速抠图与提取主色 (${i + 1}/${files.length})…`);
      try {
        const rawCanvas = await prepareSourceCanvas(f, 960);
        const cut = smartAutoCutout(rawCanvas, 34, 1.5);
        const fin = await finalizeGarmentCanvas(cut, 800);
        const guessed = guessCategoryFromFileName(f.name);
        const catMeta = CATEGORY_MAP[guessed.category];
        const subPreset =
          catMeta.subCategories.find((s) => s.name === guessed.subCategory) ??
          catMeta.subCategories[0];

        added.push({
          localId: crypto.randomUUID(),
          fileName: f.name,
          rawCanvas,
          cutoutEnabled: true,
          blob: fin.blob,
          previewUrl: fin.previewUrl,
          colorName: fin.dominantColorName,
          colorHex: fin.dominantColorHex,
          category: guessed.category,
          subCategory: subPreset.name,
          brand: bulkBrand || guessBrandFromFileName(f.name),
          seasons: bulkSeason ? [bulkSeason] : subPreset.defaultSeasons,
          storageLocation: bulkLocation || catMeta.defaultLocation,
          quantity: 1,
          name: `${fin.dominantColorName} ${subPreset.name}`,
        });
      } catch {
        // 跳过坏图
      }
    }
    setQueue((prev) => [...prev, ...added]);
    setProcessing(false);
    setProgressText('');
  };

  const updateItem = (localId: string, patch: Partial<BatchQueueItem>) => {
    setQueue((prev) => prev.map((q) => (q.localId === localId ? { ...q, ...patch } : q)));
  };

  const toggleCutout = async (item: BatchQueueItem) => {
    const nextEnabled = !item.cutoutEnabled;
    const canvas = nextEnabled ? smartAutoCutout(item.rawCanvas, 34, 1.5) : item.rawCanvas;
    const fin = await finalizeGarmentCanvas(canvas, 800);
    URL.revokeObjectURL(item.previewUrl);
    updateItem(item.localId, {
      cutoutEnabled: nextEnabled,
      blob: fin.blob,
      previewUrl: fin.previewUrl,
    });
  };

  const removeItem = (localId: string) => {
    setQueue((prev) => {
      const target = prev.find((q) => q.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((q) => q.localId !== localId);
    });
  };

  const applyBulkToAll = () => {
    setQueue((prev) =>
      prev.map((q) => ({
        ...q,
        brand: bulkBrand.trim() ? bulkBrand.trim() : q.brand,
        seasons: bulkSeason ? [bulkSeason] : q.seasons,
        storageLocation: bulkLocation.trim() ? bulkLocation.trim() : q.storageLocation,
      }))
    );
  };

  const handleSaveAll = async () => {
    if (queue.length === 0) return;
    setSaving(true);
    try {
      const created: GarmentItem[] = [];
      const now = new Date().toISOString();
      for (let i = 0; i < queue.length; i++) {
        const q = queue[i];
        setProgressText(`正在压缩上传至云端 (${i + 1}/${queue.length})…`);
        const up = await uploadGarmentImage(mode, q.blob);
        const catMeta = CATEGORY_MAP[q.category];
        const subPreset =
          catMeta.subCategories.find((s) => s.name === q.subCategory) ?? catMeta.subCategories[0];
        created.push({
          id: `g_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
          name:
            q.name.trim() ||
            `${q.colorName}${q.brand ? ` ${q.brand}` : ''} ${q.subCategory}`,
          category: q.category,
          subCategory: q.subCategory,
          brand: q.brand.trim() || '未填品牌',
          seasons: q.seasons,
          tempRange: subPreset.defaultTemps,
          thickness: subPreset.defaultThickness,
          colorName: q.colorName,
          colorHex: q.colorHex,
          styles: ['casual'],
          frontImageId: up.id,
          frontSize: up.size,
          isPrivate: q.category === 'innerwear',
          status: 'in_closet',
          quantity: Math.max(1, q.quantity),
          storageLocation: q.storageLocation || catMeta.defaultLocation,
          wearCount: 0,
          createdAt: now,
          updatedAt: now,
        });
        URL.revokeObjectURL(q.previewUrl);
      }
      await onSaveBatch(created, { autoWash: mode === 'cloud' && autoWashAfterImport });
      onClose();
    } finally {
      setSaving(false);
      setProgressText('');
    }
  };

  const hiddenSet = new Set(hiddenBrandIds);
  const activePresetNames = BRAND_CATALOG.filter(
    (b) => b.id === 'custom' || !hiddenSet.has(b.id)
  ).map((b) => b.name);
  const mergedBrands = Array.from(new Set([...customBrands, ...activePresetNames]));
  const mergedLocations = Array.from(new Set([...knownLocations, ...STORAGE_LOCATIONS]));

  return (
    <MotionModal size="xl" onClose={onClose}>
        <div className="modal-header">
          <div>
            <h2>批量极速导入（最多 20 张）</h2>
            <p className="muted-sm hide-xs">
              全自动并发去背景、裁白边、识别主色，支持一键统一填充品牌/季节/收纳位置
            </p>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {/* 拖拽多图区 */}
          <div
            className={`dropzone-hero ${dragActive ? 'drag-over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer.files?.length) ingestFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
          >
            <UploadCloud size={28} />
            <div>
              <strong>拖入多张淘宝/品牌官方图，或点此多选相册照片</strong>
              <p className="muted-xs">自动毫秒级去纯色底并压缩为 ~100 KB 透明 WebP；文件含关键字还能自动猜品类</p>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) ingestFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {progressText && (
            <div className="batch-progress-banner">
              <Loader2 size={15} className="spin" />
              <span>{progressText}</span>
            </div>
          )}

          {/* 一键统一填充栏 */}
          {queue.length > 0 && (
            <div className="bulk-fill-bar">
              <span className="muted-xs" style={{ fontWeight: 700 }}>
                <Sparkles size={13} style={{ display: 'inline', marginRight: 3 }} />
                一键统一填充：
              </span>
              <input
                type="text"
                list="batch-brands"
                className="select-sm"
                placeholder="统一品牌（如 优衣库）"
                value={bulkBrand}
                onChange={(e) => setBulkBrand(e.target.value)}
              />
              <datalist id="batch-brands">
                {mergedBrands.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>

              <select
                className="select-sm"
                value={bulkSeason}
                onChange={(e) => setBulkSeason(e.target.value as SeasonKey | '')}
              >
                <option value="">不改季节</option>
                {SEASONS.map((s) => (
                  <option key={s.key} value={s.key}>
                    统一为 {s.label}
                  </option>
                ))}
              </select>

              <input
                type="text"
                list="batch-locs"
                className="select-sm"
                placeholder="统一收纳位置"
                value={bulkLocation}
                onChange={(e) => setBulkLocation(e.target.value)}
              />
              <datalist id="batch-locs">
                {mergedLocations.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>

              <button type="button" className="btn btn-sm btn-accent" onClick={applyBulkToAll}>
                应用到这 {queue.length} 件
              </button>
            </div>
          )}

          {/* 批量预览队列卡片 */}
          {queue.length > 0 && (
            <div className="batch-grid">
              {queue.map((q) => {
                const catMeta = CATEGORY_MAP[q.category];
                return (
                  <div key={q.localId} className="batch-card">
                    <div className="batch-card-thumb">
                      <img src={q.previewUrl} alt={q.name} />
                      <button
                        type="button"
                        className="batch-rm-btn"
                        onClick={() => removeItem(q.localId)}
                        title="移出队列"
                      >
                        <Trash2 size={13} />
                      </button>
                      <button
                        type="button"
                        className={`batch-cut-btn ${q.cutoutEnabled ? 'active' : ''}`}
                        onClick={() => toggleCutout(q)}
                        title="切换是否自动去底"
                      >
                        <Wand2 size={11} /> {q.cutoutEnabled ? '已去底' : '原图'}
                      </button>
                    </div>

                    <div className="batch-card-fields">
                      <input
                        type="text"
                        className="input-field"
                        value={q.name}
                        onChange={(e) => updateItem(q.localId, { name: e.target.value })}
                        placeholder="衣物名称"
                      />
                      <div className="batch-row-2">
                        <select
                          className="select-xs"
                          value={q.category}
                          onChange={(e) => {
                            const nextCat = e.target.value as CategoryKey;
                            const nextMeta = CATEGORY_MAP[nextCat];
                            updateItem(q.localId, {
                              category: nextCat,
                              subCategory: nextMeta.subCategories[0].name,
                              storageLocation: nextMeta.defaultLocation,
                              seasons: nextMeta.subCategories[0].defaultSeasons,
                            });
                          }}
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c.key} value={c.key}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <select
                          className="select-xs"
                          value={q.subCategory}
                          onChange={(e) => updateItem(q.localId, { subCategory: e.target.value })}
                        >
                          {catMeta.subCategories.map((s) => (
                            <option key={s.name} value={s.name}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="batch-row-2">
                        <div className="batch-brand-cell">
                          <BrandLogo brand={q.brand || '无品牌/定制'} size={16} />
                          <input
                            type="text"
                            list="batch-brands"
                            className="select-xs"
                            style={{ width: '100%' }}
                            placeholder="品牌"
                            value={q.brand}
                            onChange={(e) => updateItem(q.localId, { brand: e.target.value })}
                          />
                        </div>
                        <input
                          type="text"
                          list="batch-locs"
                          className="select-xs"
                          placeholder="位置"
                          value={q.storageLocation}
                          onChange={(e) =>
                            updateItem(q.localId, { storageLocation: e.target.value })
                          }
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ marginRight: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
            <span className="muted-xs">
              <Images size={13} style={{ display: 'inline', marginRight: 4 }} />
              已准备 {queue.length} 件衣物（入库后随时可补充背面图）
            </span>
            {mode === 'cloud' && queue.length > 0 && (
              <label className="wash-meta-check">
                <input
                  type="checkbox"
                  checked={autoWashAfterImport}
                  onChange={(e) => setAutoWashAfterImport(e.target.checked)}
                />
                <span>
                  入库后自动排队派电脑 <strong>洗棚拍白底图（去吊牌）& 识图填品牌/颜色</strong>
                </span>
              </label>
            )}
          </div>
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary btn-shimmer"
            disabled={saving || processing || queue.length === 0}
            onClick={handleSaveAll}
          >
            {saving ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
            {saving ? '批量入库中…' : `全部收入衣橱 (${queue.length})`}
          </button>
        </div>
    </MotionModal>
  );
};
