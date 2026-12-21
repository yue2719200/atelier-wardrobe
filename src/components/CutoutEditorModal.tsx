import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Eraser,
  FlipHorizontal2,
  Loader2,
  Lock,
  MapPin,
  Paintbrush,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AiSettings,
  CategoryKey,
  GarmentItem,
  GarmentStatus,
  GeminiSettings,
  SeasonKey,
  StorageMode,
  StyleKey,
  TempKey,
  ThicknessKey,
} from '../types';
import {
  CATEGORIES,
  CATEGORY_MAP,
  COLOR_PALETTE,
  GARMENT_STATUSES,
  getSubCategoryPreset,
  MATERIAL_PRESETS,
  SEASONS,
  SIZE_PRESETS,
  STORAGE_LOCATIONS,
  STYLE_OPTIONS,
  TEMP_RANGES,
  THICKNESS_OPTIONS,
} from '../data/taxonomy';
import {
  aiDeepCutout,
  cloneCanvas,
  finalizeGarmentCanvas,
  magicWandErase,
  prepareSourceCanvas,
  smartAutoCutout,
} from '../lib/cutout';
import { blobToDataUrl, fetchImageAsBlob, uploadGarmentImage } from '../lib/storage';
import { aiAutoTagGarmentImage } from '../lib/recommender';
import { geminiAutoTagGarment, generateGeminiStudioCutout } from '../lib/gemini';
import { BrandPicker } from './BrandPicker';
import { MotionModal } from './MotionPrimitives';

type SideKey = 'front' | 'back';
type ToolMode = 'wand' | 'erase' | 'restore';

interface SideWorkspace {
  originalCanvas: HTMLCanvasElement | null;
  workCanvas: HTMLCanvasElement | null;
  history: ImageData[];
  existingImageId?: string;
  existingSize?: number;
  dirty: boolean;
  tolerance: number;
}

interface CutoutEditorModalProps {
  mode: StorageMode;
  aiSettings: AiSettings;
  geminiSettings: GeminiSettings;
  existingItem?: GarmentItem | null;
  customBrands: string[];
  hiddenBrandIds: string[];
  knownLocations: string[];
  initialSide?: SideKey;
  onClose: () => void;
  onSave: (item: GarmentItem, removedImageIds: string[]) => Promise<void>;
  onHidePresetBrand: (brandId: string, brandName: string) => void;
  onRestorePresetBrand: (brandId: string) => void;
  onRestoreAllBrands: () => void;
  onDeleteCustomBrand: (brandName: string) => void;
}

function emptySide(existingImageId?: string, existingSize?: number): SideWorkspace {
  return {
    originalCanvas: null,
    workCanvas: null,
    history: [],
    existingImageId,
    existingSize,
    dirty: false,
    tolerance: 34,
  };
}

export const CutoutEditorModal: React.FC<CutoutEditorModalProps> = ({
  mode,
  aiSettings,
  geminiSettings,
  existingItem,
  customBrands,
  hiddenBrandIds,
  knownLocations,
  initialSide = 'front',
  onClose,
  onSave,
  onHidePresetBrand,
  onRestorePresetBrand,
  onRestoreAllBrands,
  onDeleteCustomBrand,
}) => {
  const [activeSide, setActiveSide] = useState<SideKey>(initialSide);
  const [sides, setSides] = useState<Record<SideKey, SideWorkspace>>(() => ({
    front: emptySide(existingItem?.frontImageId, existingItem?.frontSize),
    back: emptySide(existingItem?.backImageId, existingItem?.backSize),
  }));

  const [tool, setTool] = useState<ToolMode>('wand');
  const [mobileStep, setMobileStep] = useState<'photo' | 'info'>('photo');
  const [brushSize, setBrushSize] = useState(26);
  const [aiStatus, setAiStatus] = useState<string | null>(null);
  const [aiPct, setAiPct] = useState(0);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 衣物基础分类与管理字段
  const [category, setCategory] = useState<CategoryKey>(existingItem?.category ?? 'top');
  const [subCategory, setSubCategory] = useState<string>(
    existingItem?.subCategory ?? CATEGORY_MAP.top.subCategories[0].name
  );
  const [customSub, setCustomSub] = useState('');
  const [name, setName] = useState(existingItem?.name ?? '');
  const [brand, setBrand] = useState(existingItem?.brand ?? '');
  const [seasons, setSeasons] = useState<SeasonKey[]>(
    existingItem?.seasons ?? ['spring', 'summer']
  );
  const [tempRange, setTempRange] = useState<TempKey[]>(
    existingItem?.tempRange ?? ['mild', 'hot']
  );
  const [thickness, setThickness] = useState<ThicknessKey>(existingItem?.thickness ?? 'thin');
  const [colorName, setColorName] = useState(existingItem?.colorName ?? '曜石黑');
  const [colorHex, setColorHex] = useState(existingItem?.colorHex ?? '#1C1C1E');
  const [styles, setStyles] = useState<StyleKey[]>(existingItem?.styles ?? ['casual']);
  const [isPrivate, setIsPrivate] = useState(existingItem?.isPrivate ?? false);

  // 全衣物管理专属字段
  const [status, setStatus] = useState<GarmentStatus>(existingItem?.status ?? 'in_closet');
  const [quantity, setQuantity] = useState<number>(existingItem?.quantity ?? 1);
  const [storageLocation, setStorageLocation] = useState<string>(
    existingItem?.storageLocation ?? CATEGORY_MAP[existingItem?.category ?? 'top'].defaultLocation
  );
  const [locationTouched, setLocationTouched] = useState<boolean>(Boolean(existingItem));
  const [size, setSize] = useState<string>(existingItem?.size ?? '');
  const [material, setMaterial] = useState<string>(existingItem?.material ?? '');
  const [purchasedAt, setPurchasedAt] = useState<string>(existingItem?.purchasedAt ?? '');
  const [price, setPrice] = useState(existingItem?.price ? String(existingItem.price) : '');
  const [note, setNote] = useState(existingItem?.note ?? '');

  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const removedImagesRef = useRef<string[]>([]);

  const curSide = sides[activeSide];
  const catMeta = CATEGORY_MAP[category];

  useEffect(() => {
    let alive = true;
    const loadSideIfNeeded = async (sideKey: SideKey, imageId?: string) => {
      if (!imageId) return;
      const blob = await fetchImageAsBlob(mode, imageId);
      if (!blob || !alive) return;
      const c = await prepareSourceCanvas(blob, 1024);
      if (!alive) return;
      setSides((prev) => {
        if (prev[sideKey].workCanvas) return prev;
        return {
          ...prev,
          [sideKey]: {
            ...prev[sideKey],
            originalCanvas: cloneCanvas(c),
            workCanvas: cloneCanvas(c),
          },
        };
      });
    };
    loadSideIfNeeded('front', existingItem?.frontImageId);
    loadSideIfNeeded('back', existingItem?.backImageId);
    return () => {
      alive = false;
    };
  }, [existingItem, mode]);

  const renderDisplayCanvas = useCallback(() => {
    const view = displayCanvasRef.current;
    const work = curSide.workCanvas;
    if (!view || !work) return;
    if (view.width !== work.width || view.height !== work.height) {
      view.width = work.width;
      view.height = work.height;
    }
    const ctx = view.getContext('2d')!;
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.drawImage(work, 0, 0);
  }, [curSide.workCanvas]);

  useEffect(() => {
    renderDisplayCanvas();
  }, [renderDisplayCanvas, activeSide, sides]);

  const handleSelectCategory = (cat: CategoryKey) => {
    setCategory(cat);
    const meta = CATEGORY_MAP[cat];
    const first = meta.subCategories[0];
    setSubCategory(first.name);
    setCustomSub('');
    setSeasons(first.defaultSeasons);
    setTempRange(first.defaultTemps);
    setThickness(first.defaultThickness);
    if (!locationTouched) {
      setStorageLocation(meta.defaultLocation);
    }
    if (cat === 'innerwear') setIsPrivate(true);
    else if (!existingItem) setIsPrivate(false);
  };

  const handleSelectSub = (subName: string) => {
    setSubCategory(subName);
    setCustomSub('');
    const preset = getSubCategoryPreset(category, subName);
    if (preset) {
      setSeasons(preset.defaultSeasons);
      setTempRange(preset.defaultTemps);
      setThickness(preset.defaultThickness);
    }
  };

  const handleFileSelected = useCallback(
    async (file: File, targetSide: SideKey = activeSide) => {
      setErrorMsg(null);
      try {
        const srcCanvas = await prepareSourceCanvas(file, 1024);
        const autoCanvas = smartAutoCutout(srcCanvas, 34, 1.6);

        if (targetSide === 'front') {
          const preview = await finalizeGarmentCanvas(autoCanvas, 400);
          URL.revokeObjectURL(preview.previewUrl);
          setColorName(preview.dominantColorName);
          setColorHex(preview.dominantColorHex);
        }

        setSides((prev) => ({
          ...prev,
          [targetSide]: {
            ...prev[targetSide],
            originalCanvas: srcCanvas,
            workCanvas: autoCanvas,
            history: [],
            dirty: true,
            tolerance: 34,
          },
        }));
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : '读取图片失败');
      }
    },
    [activeSide]
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            handleFileSelected(file, activeSide);
          }
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [activeSide, handleFileSelected]);

  const pushHistory = (sideKey: SideKey) => {
    const work = sides[sideKey].workCanvas;
    if (!work) return;
    const snap = work
      .getContext('2d', { willReadFrequently: true })!
      .getImageData(0, 0, work.width, work.height);
    setSides((prev) => ({
      ...prev,
      [sideKey]: {
        ...prev[sideKey],
        history: [...prev[sideKey].history.slice(-11), snap],
        dirty: true,
      },
    }));
  };

  const handleUndo = () => {
    if (!curSide.workCanvas || curSide.history.length === 0) return;
    const last = curSide.history[curSide.history.length - 1];
    curSide.workCanvas.getContext('2d')!.putImageData(last, 0, 0);
    setSides((prev) => ({
      ...prev,
      [activeSide]: {
        ...prev[activeSide],
        history: prev[activeSide].history.slice(0, -1),
      },
    }));
    renderDisplayCanvas();
  };

  const handleResetOriginal = () => {
    if (!curSide.originalCanvas) return;
    pushHistory(activeSide);
    const restored = cloneCanvas(curSide.originalCanvas);
    setSides((prev) => ({
      ...prev,
      [activeSide]: {
        ...prev[activeSide],
        workCanvas: restored,
        dirty: true,
      },
    }));
  };

  const handleRunSmartCutout = (tol = curSide.tolerance) => {
    if (!curSide.originalCanvas) return;
    pushHistory(activeSide);
    const nextCanvas = smartAutoCutout(curSide.originalCanvas, tol, 1.6);
    setSides((prev) => ({
      ...prev,
      [activeSide]: {
        ...prev[activeSide],
        workCanvas: nextCanvas,
        tolerance: tol,
        dirty: true,
      },
    }));
  };

  const handleRunAiCutout = async () => {
    if (!curSide.originalCanvas) return;
    setErrorMsg(null);
    setAiStatus('准备启动离线 AI 主体抠图…');
    setAiPct(6);
    try {
      pushHistory(activeSide);
      const nextCanvas = await aiDeepCutout(curSide.originalCanvas, (label, pct) => {
        setAiStatus(label);
        setAiPct(pct);
      });
      if (activeSide === 'front') {
        const preview = await finalizeGarmentCanvas(nextCanvas, 400);
        URL.revokeObjectURL(preview.previewUrl);
        setColorName(preview.dominantColorName);
        setColorHex(preview.dominantColorHex);
      }
      setSides((prev) => ({
        ...prev,
        [activeSide]: {
          ...prev[activeSide],
          workCanvas: nextCanvas,
          dirty: true,
        },
      }));
    } catch (e) {
      setErrorMsg(
        `AI 深度模型加载受限（${e instanceof Error ? e.message : '网络超时'}），已保留极速抠图 + 魔棒/擦除画笔供离线精修。`
      );
    } finally {
      setAiStatus(null);
      setAiPct(0);
    }
  };

  const hasGemini = Boolean(geminiSettings.enabled && geminiSettings.apiKey.trim());
  const hasVisionAi = hasGemini || Boolean(aiSettings.enabled && aiSettings.apiKey.trim());

  const handleGeminiStudioWash = async () => {
    if (!curSide.originalCanvas) return;
    if (!hasGemini) {
      setErrorMsg('请先在顶部「设置 → Google Gemini API」开启并填入你的 Gemini API Key，即可一键将杂乱实拍洗成高定白底官图。');
      return;
    }
    setErrorMsg(null);
    setAiStatus('Gemini 正在将实拍图重绘为纯白底棚拍官图…');
    setAiPct(48);
    try {
      pushHistory(activeSide);
      const studioImg = await generateGeminiStudioCutout({
        mode,
        settings: geminiSettings,
        sourceCanvas: curSide.originalCanvas,
        side: activeSide,
        categoryHint: `${catMeta.label} ${subCategory}`,
      });
      const c = document.createElement('canvas');
      c.width = studioImg.naturalWidth || 768;
      c.height = studioImg.naturalHeight || 1024;
      c.getContext('2d')!.drawImage(studioImg, 0, 0, c.width, c.height);
      const cutCanvas = smartAutoCutout(c, 26, 1.4);
      if (activeSide === 'front') {
        const preview = await finalizeGarmentCanvas(cutCanvas, 400);
        URL.revokeObjectURL(preview.previewUrl);
        setColorName(preview.dominantColorName);
        setColorHex(preview.dominantColorHex);
      }
      setSides((prev) => ({
        ...prev,
        [activeSide]: {
          ...prev[activeSide],
          originalCanvas: c,
          workCanvas: cutCanvas,
          dirty: true,
        },
      }));
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Gemini 棚拍洗图失败');
    } finally {
      setAiStatus(null);
      setAiPct(0);
    }
  };

  const handleAiAutoTag = async () => {
    if (!sides.front.workCanvas) {
      setErrorMsg('请先上传衣物正面图');
      return;
    }
    setErrorMsg(null);
    setAiStatus(hasGemini ? 'Gemini 正在识别品类、品牌与季节…' : 'AI 正在识别品类、品牌与季节…');
    setAiPct(55);
    try {
      const preview = await finalizeGarmentCanvas(sides.front.workCanvas, 512);
      URL.revokeObjectURL(preview.previewUrl);
      const dataUrl = await blobToDataUrl(preview.blob);
      const res = hasGemini
        ? await geminiAutoTagGarment(mode, geminiSettings, dataUrl)
        : await aiAutoTagGarmentImage(aiSettings, dataUrl);
      if (res.category && CATEGORY_MAP[res.category]) {
        setCategory(res.category);
        if (!locationTouched) setStorageLocation(CATEGORY_MAP[res.category].defaultLocation);
      }
      if (res.subCategory) setSubCategory(res.subCategory);
      if (res.name) setName(res.name);
      if (res.brand) setBrand(res.brand);
      if (Array.isArray(res.seasons) && res.seasons.length) setSeasons(res.seasons);
      if (Array.isArray(res.tempRange) && res.tempRange.length) setTempRange(res.tempRange);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'AI 识图失败');
    } finally {
      setAiStatus(null);
      setAiPct(0);
    }
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const view = displayCanvasRef.current!;
    const rect = view.getBoundingClientRect();
    const scaleX = view.width / rect.width;
    const scaleY = view.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const applyBrushStroke = (x0: number, y0: number, x1: number, y1: number) => {
    const work = curSide.workCanvas;
    const orig = curSide.originalCanvas;
    if (!work || !orig) return;
    const ctx = work.getContext('2d')!;
    const scaledRadius = Math.max(4, brushSize * (work.width / 520));
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / (scaledRadius * 0.35)));

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      if (tool === 'erase') {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        ctx.arc(cx, cy, scaledRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (tool === 'restore') {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, scaledRadius, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(orig, 0, 0);
        ctx.restore();
      }
    }
    renderDisplayCanvas();
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!curSide.workCanvas) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    pushHistory(activeSide);
    if (tool === 'wand') {
      magicWandErase(curSide.workCanvas, pt.x, pt.y, curSide.tolerance);
      renderDisplayCanvas();
      return;
    }
    isDrawingRef.current = true;
    lastPtRef.current = pt;
    applyBrushStroke(pt.x, pt.y, pt.x, pt.y);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !lastPtRef.current) return;
    const pt = getCanvasPoint(e);
    applyBrushStroke(lastPtRef.current.x, lastPtRef.current.y, pt.x, pt.y);
    lastPtRef.current = pt;
  };

  const handleCanvasPointerUp = () => {
    isDrawingRef.current = false;
    lastPtRef.current = null;
  };

  const handleRemoveBackImage = () => {
    if (sides.back.existingImageId) {
      removedImagesRef.current.push(sides.back.existingImageId);
    }
    setSides((prev) => ({ ...prev, back: emptySide() }));
  };

  const toggleArr = <T,>(arr: T[], val: T, setter: (v: T[]) => void) => {
    if (arr.includes(val)) {
      if (arr.length > 1) setter(arr.filter((x) => x !== val));
    } else {
      setter([...arr, val]);
    }
  };

  const handleSubmit = async () => {
    if (!sides.front.workCanvas && !sides.front.existingImageId) {
      setErrorMsg('请先上传或拍摄衣物「正面」图片');
      setActiveSide('front');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      let frontImageId = sides.front.existingImageId || '';
      let frontSize = sides.front.existingSize || 0;
      if (sides.front.dirty && sides.front.workCanvas) {
        const res = await finalizeGarmentCanvas(sides.front.workCanvas, 800);
        URL.revokeObjectURL(res.previewUrl);
        const uploaded = await uploadGarmentImage(mode, res.blob);
        if (sides.front.existingImageId) removedImagesRef.current.push(sides.front.existingImageId);
        frontImageId = uploaded.id;
        frontSize = uploaded.size;
      }

      let backImageId = sides.back.existingImageId;
      let backSize = sides.back.existingSize;
      if (sides.back.dirty && sides.back.workCanvas) {
        const res = await finalizeGarmentCanvas(sides.back.workCanvas, 800);
        URL.revokeObjectURL(res.previewUrl);
        const uploaded = await uploadGarmentImage(mode, res.blob);
        if (sides.back.existingImageId) removedImagesRef.current.push(sides.back.existingImageId);
        backImageId = uploaded.id;
        backSize = uploaded.size;
      }

      const finalSub = customSub.trim() || subCategory;
      const finalName = name.trim() || `${colorName}${brand ? ` ${brand}` : ''} ${finalSub}`;
      const now = new Date().toISOString();

      const item: GarmentItem = {
        id: existingItem?.id ?? `g_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
        name: finalName,
        category,
        subCategory: finalSub,
        brand: brand.trim() || '未填品牌',
        seasons,
        tempRange,
        thickness,
        colorName,
        colorHex,
        styles,
        frontImageId,
        frontSize,
        backImageId,
        backSize,
        isPrivate,
        status,
        quantity: Math.max(1, Math.round(quantity || 1)),
        storageLocation: storageLocation.trim() || catMeta.defaultLocation,
        size: size.trim() || undefined,
        material: material.trim() || undefined,
        purchasedAt: purchasedAt || undefined,
        price: price ? Number(price) : undefined,
        wearCount: existingItem?.wearCount ?? 0,
        lastWornAt: existingItem?.lastWornAt,
        note: note.trim() || undefined,
        fitAdjust: existingItem?.fitAdjust,
        createdAt: existingItem?.createdAt ?? now,
        updatedAt: now,
      };

      await onSave(item, removedImagesRef.current);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '保存衣物失败');
    } finally {
      setSaving(false);
    }
  };

  const mergedLocations = Array.from(new Set([...knownLocations, ...STORAGE_LOCATIONS]));

  return (
    <MotionModal size="xl" onClose={onClose} className="editor-sheet">
      <div className="modal-header">
        <div>
          <h2>{existingItem ? '编辑衣物与管理信息' : '新衣物入库 · 正反面抠图与归档'}</h2>
          <p className="muted-sm hide-xs">
            支持外套/上装/下装/袜子/鞋履/围巾帽饰/包袋/内衣全品类；电脑可 Ctrl+V 直接粘贴官图
          </p>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="关闭">
          <X size={20} />
        </button>
      </div>

      {/* 手机端分步切换条：避免画布手势与长表单滚动打架 */}
      <div className="editor-mobile-tabs mobile-only-grid">
        <button
          type="button"
          className={`editor-mob-tab ${mobileStep === 'photo' ? 'active' : ''}`}
          onClick={() => setMobileStep('photo')}
        >
          <span>1. 拍照与抠图</span>
          <em className={`dot-pill ${sides.front.workCanvas ? 'ok' : ''}`}>
            {sides.front.workCanvas ? '已就绪' : '待传图'}
          </em>
        </button>
        <button
          type="button"
          className={`editor-mob-tab ${mobileStep === 'info' ? 'active' : ''}`}
          onClick={() => setMobileStep('info')}
        >
          <span>2. 分类 · 品牌 · 收纳</span>
        </button>
      </div>

      <div className={`editor-grid mobile-step-${mobileStep}`}>
          {/* 左栏：正反面切换 + 抠图画布 */}
          <div className="editor-left">
            <div className="side-switcher">
              <button
                className={`side-tab ${activeSide === 'front' ? 'active' : ''}`}
                onClick={() => setActiveSide('front')}
              >
                <span>正面图</span>
                <span className={`dot-pill ${sides.front.workCanvas ? 'ok' : ''}`}>
                  {sides.front.workCanvas ? '已就绪' : '必填'}
                </span>
              </button>
              <button
                className={`side-tab ${activeSide === 'back' ? 'active' : ''}`}
                onClick={() => setActiveSide('back')}
              >
                <FlipHorizontal2 size={14} />
                <span>背面图</span>
                <span className={`dot-pill ${sides.back.workCanvas ? 'ok' : ''}`}>
                  {sides.back.workCanvas ? '3D双面可用' : '选填'}
                </span>
              </button>
            </div>

            <div
              className="cutout-stage"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = Array.from(e.dataTransfer.files || []).find((x) =>
                  x.type.startsWith('image/')
                );
                if (f) handleFileSelected(f, activeSide);
              }}
            >
              {curSide.workCanvas ? (
                <canvas
                  ref={displayCanvasRef}
                  className="cutout-canvas"
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerCancel={handleCanvasPointerUp}
                />
              ) : (
                <div className="cutout-empty">
                  <div className="cutout-empty-icon">
                    <Upload size={28} />
                  </div>
                  <p className="cutout-empty-title">
                    {activeSide === 'front'
                      ? '上传或拍摄衣物正面照片 / 电商官方图'
                      : '上传衣物背面图（可选，3D 旋转 180° 时自动展示）'}
                  </p>
                  <p className="muted-sm">电脑可直接按 Ctrl+V 粘贴截图 · 自动压缩去背景</p>
                  <div className="cutout-upload-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => cameraInputRef.current?.click()}
                    >
                      <Camera size={16} /> 拍照录入
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={16} /> 选择图片 / 官方图
                    </button>
                  </div>
                </div>
              )}

              {aiStatus && (
                <div className="cutout-overlay-progress">
                  <Loader2 size={24} className="spin" />
                  <span>{aiStatus}</span>
                  <div className="mini-bar">
                    <i style={{ width: `${aiPct}%` }} />
                  </div>
                </div>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileSelected(f, activeSide);
                e.target.value = '';
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileSelected(f, activeSide);
                e.target.value = '';
              }}
            />

            {curSide.workCanvas && (
              <div className="cutout-toolbar">
                <div className="toolbar-row">
                  <button
                    type="button"
                    className="btn btn-sm btn-accent"
                    onClick={() => handleRunSmartCutout(curSide.tolerance)}
                  >
                    <Wand2 size={14} /> 极速去底
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={Boolean(aiStatus)}
                    onClick={handleRunAiCutout}
                  >
                    <Sparkles size={14} /> AI 深度抠图
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${hasGemini ? 'btn-accent' : ''}`}
                    disabled={Boolean(aiStatus)}
                    onClick={handleGeminiStudioWash}
                    title="调用 Google Gemini 把杂乱实拍重绘为高定纯白底棚拍图并自动抠图"
                  >
                    <Sparkles size={14} /> Gemini 棚拍洗图
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={14} /> 换图
                  </button>
                  {activeSide === 'back' && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-ghost"
                      onClick={handleRemoveBackImage}
                    >
                      <Trash2 size={14} /> 移除背面
                    </button>
                  )}
                </div>

                <div className="toolbar-row">
                  <div className="seg-group">
                    <button
                      type="button"
                      className={`seg-btn ${tool === 'wand' ? 'active' : ''}`}
                      onClick={() => setTool('wand')}
                    >
                      <Wand2 size={13} /> 魔棒点除
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${tool === 'erase' ? 'active' : ''}`}
                      onClick={() => setTool('erase')}
                    >
                      <Eraser size={13} /> 擦除
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${tool === 'restore' ? 'active' : ''}`}
                      onClick={() => setTool('restore')}
                    >
                      <Paintbrush size={13} /> 恢复
                    </button>
                  </div>
                  <button
                    type="button"
                    className="icon-btn-sm"
                    disabled={curSide.history.length === 0}
                    onClick={handleUndo}
                    title="撤销上一步"
                  >
                    <Undo2 size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn-sm"
                    onClick={handleResetOriginal}
                    title="恢复未抠原图"
                  >
                    <RotateCcw size={15} />
                  </button>
                </div>

                <div className="slider-row">
                  {tool === 'wand' ? (
                    <label>
                      <span>去底容差 ({curSide.tolerance})</span>
                      <input
                        type="range"
                        min={10}
                        max={75}
                        value={curSide.tolerance}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setSides((prev) => ({
                            ...prev,
                            [activeSide]: { ...prev[activeSide], tolerance: v },
                          }));
                        }}
                        onMouseUp={() => handleRunSmartCutout(curSide.tolerance)}
                        onTouchEnd={() => handleRunSmartCutout(curSide.tolerance)}
                      />
                    </label>
                  ) : (
                    <label>
                      <span>画笔粗细 ({brushSize}px)</span>
                      <input
                        type="range"
                        min={8}
                        max={64}
                        value={brushSize}
                        onChange={(e) => setBrushSize(Number(e.target.value))}
                      />
                    </label>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 右栏：精细分类 + 收纳管理属性 */}
          <div className="editor-right">
            {hasVisionAi && sides.front.workCanvas && (
              <button
                type="button"
                className="btn btn-ai-banner"
                disabled={Boolean(aiStatus)}
                onClick={handleAiAutoTag}
              >
                <Sparkles size={15} />{' '}
                {hasGemini
                  ? '调用 Google Gemini 自动识别分类、品牌与季节'
                  : '调用已配置视觉大模型自动识别分类与品牌'}
              </button>
            )}

            <div className="form-section">
              <label className="field-label">一级大类（全衣物覆盖）</label>
              <div className="cat-pills-grid cat-pills-grid-4">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    className={`cat-chip ${category === c.key ? 'active' : ''}`}
                    onClick={() => handleSelectCategory(c.key)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-section">
              <label className="field-label">具体种类（点选或自定义）</label>
              <div className="tag-wrap">
                {catMeta.subCategories.map((sub) => (
                  <button
                    key={sub.name}
                    type="button"
                    className={`mini-pill ${!customSub && subCategory === sub.name ? 'active' : ''}`}
                    onClick={() => handleSelectSub(sub.name)}
                  >
                    {sub.name}
                  </button>
                ))}
              </div>
              <input
                type="text"
                className="input-field mt-6"
                placeholder="或输入自定义种类（如：羊绒围巾、美利奴羊毛袜、摇粒绒…）"
                value={customSub}
                onChange={(e) => setCustomSub(e.target.value)}
              />
            </div>

            <div className="form-section">
              <label className="field-label">衣物名称（留空自动生成）</label>
              <input
                type="text"
                className="input-field"
                placeholder={`如：${colorName}${brand ? ` ${brand}` : ''} ${customSub || subCategory}`}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="form-section">
              <label className="field-label">品牌（内置官方矢量徽标，可搜索或点「精简」删除不买的品牌）</label>
              <BrandPicker
                value={brand}
                onChange={setBrand}
                customBrands={customBrands}
                hiddenBrandIds={hiddenBrandIds}
                onHidePresetBrand={onHidePresetBrand}
                onRestorePresetBrand={onRestorePresetBrand}
                onRestoreAllBrands={onRestoreAllBrands}
                onDeleteCustomBrand={onDeleteCustomBrand}
              />
            </div>

            {/* 衣物管家专属：状态 + 收纳位置 + 数量 */}
            <div className="manager-box-in-form">
              <div className="form-row-2">
                <div className="form-section">
                  <label className="field-label">当前状态</label>
                  <select
                    className="input-field"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as GarmentStatus)}
                  >
                    {GARMENT_STATUSES.map((st) => (
                      <option key={st.key} value={st.key}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-section">
                  <label className="field-label">拥有数量（{catMeta.unitLabel}，适合同款袜子/内裤）</label>
                  <div className="qty-stepper">
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={quantity}
                      onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                    />
                    <button type="button" onClick={() => setQuantity((q) => Math.min(99, q + 1))}>
                      +
                    </button>
                    <span className="muted-xs">{catMeta.unitLabel}</span>
                  </div>
                </div>
              </div>

              <div className="form-section mt-6">
                <label className="field-label">
                  <MapPin size={11} style={{ display: 'inline', marginRight: 3 }} />
                  收纳存放位置（换季/找围巾袜子不再翻箱倒柜）
                </label>
                <input
                  type="text"
                  className="input-field"
                  list="location-suggestions"
                  placeholder="输入或快选存放位置"
                  value={storageLocation}
                  onChange={(e) => {
                    setStorageLocation(e.target.value);
                    setLocationTouched(true);
                  }}
                />
                <datalist id="location-suggestions">
                  {mergedLocations.map((loc) => (
                    <option key={loc} value={loc} />
                  ))}
                </datalist>
                <div className="brand-quick-row mt-4">
                  {mergedLocations.slice(0, 6).map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      className={`tiny-chip ${storageLocation === loc ? 'active' : ''}`}
                      onClick={() => {
                        setStorageLocation(loc);
                        setLocationTouched(true);
                      }}
                    >
                      {loc}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="form-row-2">
              <div className="form-section">
                <label className="field-label">适用季节（多选）</label>
                <div className="tag-wrap">
                  {SEASONS.map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      className={`mini-pill ${seasons.includes(s.key) ? 'active' : ''}`}
                      onClick={() => toggleArr(seasons, s.key, setSeasons)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="form-section">
                <label className="field-label">厚薄程度</label>
                <div className="tag-wrap">
                  {THICKNESS_OPTIONS.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      className={`mini-pill ${thickness === t.key ? 'active' : ''}`}
                      onClick={() => setThickness(t.key)}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="form-section">
              <label className="field-label">适温区间（用于天气穿搭建议）</label>
              <div className="tag-wrap">
                {TEMP_RANGES.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    className={`mini-pill ${tempRange.includes(t.key) ? 'active' : ''}`}
                    onClick={() => toggleArr(tempRange, t.key, setTempRange)}
                  >
                    {t.label} · {t.rangeText}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-section">
              <label className="field-label">主色系（抠图已自动提取：{colorName}）</label>
              <div className="color-swatches">
                {COLOR_PALETTE.map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    className={`swatch-btn ${colorName === c.name ? 'active' : ''}`}
                    title={c.name}
                    style={{ backgroundColor: c.hex }}
                    onClick={() => {
                      setColorName(c.name);
                      setColorHex(c.hex);
                    }}
                  />
                ))}
              </div>
            </div>

            <div className="form-section">
              <label className="field-label">风格标签</label>
              <div className="tag-wrap">
                {STYLE_OPTIONS.map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    className={`mini-pill ${styles.includes(st.key) ? 'active' : ''}`}
                    onClick={() => toggleArr(styles, st.key, setStyles)}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-row-3">
              <div className="form-section">
                <label className="field-label">尺码</label>
                <input
                  type="text"
                  list="size-suggestions"
                  className="input-field"
                  placeholder="L / 42 / 均码"
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                />
                <datalist id="size-suggestions">
                  {SIZE_PRESETS.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              <div className="form-section">
                <label className="field-label">材质/面料</label>
                <input
                  type="text"
                  list="mat-suggestions"
                  className="input-field"
                  placeholder="纯棉 / 羊绒"
                  value={material}
                  onChange={(e) => setMaterial(e.target.value)}
                />
                <datalist id="mat-suggestions">
                  {MATERIAL_PRESETS.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
              <div className="form-section">
                <label className="field-label">单价 ¥（算穿次成本）</label>
                <input
                  type="number"
                  min={0}
                  className="input-field"
                  placeholder="如 399"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </div>
            </div>

            <div className="form-row-2">
              <div className="form-section">
                <label className="field-label">购入日期（选填）</label>
                <input
                  type="date"
                  className="input-field"
                  value={purchasedAt}
                  onChange={(e) => setPurchasedAt(e.target.value)}
                />
              </div>
              <div className="form-section">
                <label className="field-label">洗护/版型备注</label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="如：羊绒仅手洗、宽松落肩"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            </div>

            <label className="privacy-toggle">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
              />
              <Lock size={15} />
              <span>
                <strong>私密衣物保护</strong>（如内衣/内裤默认隐藏且不进穿搭，仍在「管家」可统一盘点管理）
              </span>
            </label>

            {errorMsg && <div className="alert-error">{errorMsg}</div>}
          </div>
        </div>

        <div className="modal-footer">
          {mobileStep === 'photo' && (
            <button
              type="button"
              className="btn btn-accent mobile-only-flex"
              style={{ marginRight: 'auto' }}
              onClick={() => setMobileStep('info')}
            >
              下一步：填分类品牌 →
            </button>
          )}
          {mobileStep === 'info' && (
            <button
              type="button"
              className="btn mobile-only-flex"
              style={{ marginRight: 'auto' }}
              onClick={() => setMobileStep('photo')}
            >
              ← 返回调抠图
            </button>
          )}
          <button type="button" className="btn hide-xs" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary btn-shimmer"
            onClick={handleSubmit}
            disabled={saving || Boolean(aiStatus)}
          >
            {saving ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
            {saving ? '正在压缩并保存…' : existingItem ? '保存修改' : '收入衣橱'}
          </button>
        </div>
    </MotionModal>
  );
};
