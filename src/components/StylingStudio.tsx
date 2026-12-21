import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Box,
  CheckCircle2,
  Dices,
  Laptop,
  Layers,
  Lock,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  BodyShapeKey,
  CanvasPlacement,
  CategoryKey,
  CloudRenderJob,
  GarmentItem,
  OutfitRecord,
  OutfitSlots,
  SeasonKey,
  StorageMode,
  TempKey,
  TryOnSceneMode,
  TryOnViewMode,
  UserPreferences,
  WeatherInfo,
} from '../types';
import { OCCASION_OPTIONS, SEASONS, TEMP_RANGES } from '../data/taxonomy';
import { generateRandomOutfit } from '../lib/recommender';
import {
  getAllSelectedItemIds,
  getUpperLayers,
  isUpperSlotKey,
  withUpperLayers,
} from '../lib/layering';
import { ThreeMannequinStage } from './ThreeMannequinStage';
import { CanvasCollageStage } from './CanvasCollageStage';
import { AiTryOnStage } from './AiTryOnStage';
import { GarmentImage } from './GarmentImage';
import { BrandLogo } from './BrandLogo';
import { MotionModal, SPRING_SNAPPY } from './MotionPrimitives';

interface StylingStudioProps {
  mode: StorageMode;
  theme: 'light' | 'dark';
  bodyShape: BodyShapeKey;
  preferences: UserPreferences;
  items: GarmentItem[];
  outfits: OutfitRecord[];
  slots: OutfitSlots;
  placements: CanvasPlacement[];
  weather: WeatherInfo | null;
  renderJobs: CloudRenderJob[];
  bridgeConfigured: boolean;
  bridgeOnline: boolean;
  onChangeSlots: (slots: OutfitSlots, autoRebuildPlacements?: boolean) => void;
  onChangePlacements: (placements: CanvasPlacement[]) => void;
  onChangeBodyShape: (shape: BodyShapeKey) => void;
  onSaveOutfit: (record: OutfitRecord) => Promise<void>;
  onDispatchOutfitTryOn: (opts: {
    slots: OutfitSlots;
    outfit?: OutfitRecord;
    viewMode?: TryOnViewMode;
    scene?: TryOnSceneMode;
    customNote?: string;
  }) => Promise<void>;
  onCancelRenderJob: (jobId: string) => Promise<void>;
  onSaveTryOnToCloud: (blob: Blob, slots: OutfitSlots, caption?: string) => Promise<void>;
  onUploadCloudAvatar: (blob: Blob) => Promise<void>;
  onClearCloudAvatar: () => Promise<void>;
  onMarkWornToday: (itemIds: string[], currentSlots: OutfitSlots) => Promise<void>;
  onEditItemBack: (item: GarmentItem) => void;
  onSaveFitAdjust: (itemId: string, fitAdjust: { yOffset: number; scale: number }) => Promise<void>;
  onOpenSettings: () => void;
}

const SLOT_DEFS: { key: keyof OutfitSlots; cat: CategoryKey; label: string; isMidlayer?: boolean }[] = [
  { key: 'outerwear', cat: 'outerwear', label: '外层外套' },
  { key: 'midlayer', cat: 'top', label: '中层叠穿', isMidlayer: true },
  { key: 'top', cat: 'top', label: '内搭上装' },
  { key: 'bottom', cat: 'bottom', label: '下装' },
  { key: 'socks', cat: 'socks', label: '袜子' },
  { key: 'shoes', cat: 'shoes', label: '鞋履' },
  { key: 'scarf_hat', cat: 'scarf_hat', label: '围巾帽' },
  { key: 'bag_acc', cat: 'bag_acc', label: '包配' },
];

export function buildDefaultPlacements(slots: OutfitSlots): CanvasPlacement[] {
  const list: CanvasPlacement[] = [];
  const upperIds = getUpperLayers(slots);
  upperIds.forEach((id, idx) => {
    const count = upperIds.length;
    const x =
      count === 1
        ? 45
        : Math.round(28 + (idx / Math.max(1, count - 1)) * 38);
    list.push({
      itemId: id,
      side: 'front',
      x,
      y: 31 + idx,
      scale: Number((0.93 + idx * 0.05).toFixed(2)),
      rotation: idx === 0 ? -2 : idx === count - 1 ? 3 : 0,
      zIndex: 2 + idx,
    });
  });
  if (slots.scarf_hat) {
    list.push({ itemId: slots.scarf_hat, side: 'front', x: 82, y: 20, scale: 0.66, rotation: 6, zIndex: 9 });
  }
  if (slots.bottom) {
    list.push({ itemId: slots.bottom, side: 'front', x: 47, y: 68, scale: 1.0, rotation: 0, zIndex: 3 });
  }
  if (slots.socks) {
    list.push({ itemId: slots.socks, side: 'front', x: 74, y: 63, scale: 0.56, rotation: 5, zIndex: 7 });
  }
  if (slots.shoes) {
    list.push({ itemId: slots.shoes, side: 'front', x: 78, y: 82, scale: 0.74, rotation: -5, zIndex: 8 });
  }
  if (slots.bag_acc) {
    list.push({ itemId: slots.bag_acc, side: 'front', x: 20, y: 69, scale: 0.72, rotation: -4, zIndex: 8 });
  }
  return list;
}

export const StylingStudio: React.FC<StylingStudioProps> = ({
  mode,
  theme,
  bodyShape,
  preferences,
  items,
  outfits,
  slots,
  placements,
  weather,
  renderJobs,
  bridgeConfigured,
  bridgeOnline,
  onChangeSlots,
  onChangePlacements,
  onChangeBodyShape,
  onSaveOutfit,
  onDispatchOutfitTryOn,
  onCancelRenderJob,
  onSaveTryOnToCloud,
  onUploadCloudAvatar,
  onClearCloudAvatar,
  onMarkWornToday,
  onEditItemBack,
  onSaveFitAdjust,
  onOpenSettings,
}) => {
  const [stageMode, setStageMode] = useState<'3d' | '2d' | 'ai'>('3d');
  const [activeSlot, setActiveSlot] = useState<keyof OutfitSlots>('top');
  const [lockedSlots, setLockedSlots] = useState<Partial<Record<keyof OutfitSlots, boolean>>>({});
  const [randSeason, setRandSeason] = useState<SeasonKey | 'all'>('all');
  const [randTemp, setRandTemp] = useState<TempKey | 'all'>('all');
  const [showUnavailable, setShowUnavailable] = useState(false);
  const [freeStackMode, setFreeStackMode] = useState(true);
  const [showAllUpper, setShowAllUpper] = useState(false);
  const [shuffling, setShuffling] = useState(false);
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [lookName, setLookName] = useState('');
  const [lookOccasion, setLookOccasion] = useState(OCCASION_OPTIONS[0]);
  const [lookNote, setLookNote] = useState('');
  const [saving, setSaving] = useState(false);

  const shuffleTimersRef = useRef<number[]>([]);

  const itemsById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const readyItems = useMemo(
    () => items.filter((i) => !i.isPrivate && i.category !== 'innerwear' && i.status === 'in_closet'),
    [items]
  );

  const activeSlotDef = SLOT_DEFS.find((s) => s.key === activeSlot) ?? SLOT_DEFS[2];
  const activeSlotCat = activeSlotDef.cat;
  const activeIsUpper = isUpperSlotKey(activeSlot);
  const upperLayers = useMemo(() => getUpperLayers(slots), [slots]);
  const upperLayerItems = useMemo(
    () =>
      upperLayers
        .map((id) => itemsById.get(id))
        .filter((x): x is GarmentItem => Boolean(x)),
    [upperLayers, itemsById]
  );

  const matchesActiveSlot = (i: GarmentItem) => {
    if (i.isPrivate) return false;
    if (activeIsUpper && (showAllUpper || activeSlotDef.isMidlayer)) {
      return i.category === 'top' || i.category === 'outerwear';
    }
    return i.category === activeSlotCat;
  };
  const unavailableCountInSlot = useMemo(
    () => items.filter((i) => matchesActiveSlot(i) && i.status !== 'in_closet').length,
    [items, activeSlotDef, showAllUpper, activeIsUpper]
  );

  const pickerItems = useMemo(
    () =>
      items.filter(
        (i) => matchesActiveSlot(i) && (showUnavailable || i.status === 'in_closet')
      ),
    [items, activeSlotDef, showUnavailable, showAllUpper, activeIsUpper]
  );

  const selectedIds = useMemo(() => getAllSelectedItemIds(slots), [slots]);

  /** 老虎机滚动盲盒洗牌动效：未锁定槽位快速连跳 4 帧后定格 */
  const handleRandomShuffle = () => {
    shuffleTimersRef.current.forEach((id) => window.clearTimeout(id));
    shuffleTimersRef.current = [];

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const opts = { season: randSeason, temp: randTemp };
    if (reduceMotion) {
      onChangeSlots(generateRandomOutfit(items, lockedSlots, slots, opts), true);
      return;
    }

    setShuffling(true);
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const tid = window.setTimeout(() => {
        const next = generateRandomOutfit(items, lockedSlots, slots, opts);
        onChangeSlots(next, true);
        if (i === steps - 1) {
          setShuffling(false);
        }
      }, i * 85);
      shuffleTimersRef.current.push(tid);
    }
  };

  const handleToggleLock = (key: keyof OutfitSlots) => {
    setLockedSlots((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSelectItemForSlot = (item: GarmentItem) => {
    if (activeIsUpper) {
      const current = getUpperLayers(slots);
      const existsIdx = current.indexOf(item.id);
      if (freeStackMode) {
        // 自由强行叠加模式：点击未穿单品自动叠到最外层，点击已穿单品则脱下
        const nextLayers =
          existsIdx >= 0
            ? current.filter((id) => id !== item.id)
            : [...current, item.id];
        onChangeSlots(withUpperLayers(slots, nextLayers, itemsById), true);
        return;
      }
      // 单槽替换模式：仅替换对应槽位并重建 upperLayers
      const draft: OutfitSlots = { ...slots, [activeSlot]: item.id };
      const rebuilt = [draft.top, draft.midlayer, draft.outerwear].filter(
        (x, idx, arr): x is string => Boolean(x) && arr.indexOf(x) === idx
      );
      onChangeSlots(withUpperLayers(draft, rebuilt, itemsById), true);
      return;
    }
    const next: OutfitSlots = { ...slots, [activeSlot]: item.id };
    onChangeSlots(next, true);
  };

  const handleMoveUpperLayer = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= upperLayers.length) return;
    const next = [...upperLayers];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    onChangeSlots(withUpperLayers(slots, next, itemsById), true);
  };

  const handleRemoveUpperLayer = (itemId: string) => {
    const next = upperLayers.filter((id) => id !== itemId);
    onChangeSlots(withUpperLayers(slots, next, itemsById), true);
  };

  const handleClearSlot = (key: keyof OutfitSlots) => {
    if (isUpperSlotKey(key)) {
      const targetId = slots[key];
      if (typeof targetId === 'string') {
        handleRemoveUpperLayer(targetId);
        return;
      }
    }
    const next: OutfitSlots = { ...slots };
    delete next[key];
    onChangeSlots(next, true);
  };

  const handleSaveSubmit = async (alsoDispatchTryOn = false) => {
    if (selectedIds.length === 0) return;
    setSaving(true);
    try {
      const seasonSet = new Set<SeasonKey>();
      selectedIds.forEach((id) => {
        itemsById.get(id)?.seasons.forEach((s) => seasonSet.add(s));
      });
      const record: OutfitRecord = {
        id: `look_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
        name: lookName.trim() || `${lookOccasion}穿搭 ${new Date().toLocaleDateString('zh-CN')}`,
        occasion: lookOccasion,
        seasons: seasonSet.size ? Array.from(seasonSet) : ['spring', 'autumn'],
        slots: { ...slots },
        placements: placements.length ? placements : buildDefaultPlacements(slots),
        note: lookNote.trim() || undefined,
        createdAt: new Date().toISOString(),
      };
      await onSaveOutfit(record);
      setShowSaveDialog(false);
      setLookName('');
      setLookNote('');
      if (alsoDispatchTryOn && mode === 'cloud') {
        setStageMode('ai');
        await onDispatchOutfitTryOn({
          slots: record.slots,
          outfit: record,
          viewMode: 'front',
          scene: 'editorial_warm',
          customNote: record.note,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="studio-layout">
      <div className="studio-stage-col">
        <div className="studio-mode-bar">
          <div className="seg-group seg-lg">
            <button
              type="button"
              className={`seg-btn ${stageMode === '3d' ? 'active' : ''}`}
              onClick={() => setStageMode('3d')}
            >
              {stageMode === '3d' && (
                <motion.span
                  layoutId="studioStageModePill"
                  className="seg-active-pill"
                  transition={SPRING_SNAPPY}
                />
              )}
              <span className="seg-btn-label">
                <Box size={15} /> <span>3D 试衣台</span>
              </span>
            </button>
            <button
              type="button"
              className={`seg-btn ${stageMode === '2d' ? 'active' : ''}`}
              onClick={() => setStageMode('2d')}
            >
              {stageMode === '2d' && (
                <motion.span
                  layoutId="studioStageModePill"
                  className="seg-active-pill"
                  transition={SPRING_SNAPPY}
                />
              )}
              <span className="seg-btn-label">
                <Layers size={15} /> <span>2D 拼贴</span>
              </span>
            </button>
            <button
              type="button"
              className={`seg-btn ${stageMode === 'ai' ? 'active' : ''}`}
              onClick={() => setStageMode('ai')}
            >
              {stageMode === 'ai' && (
                <motion.span
                  layoutId="studioStageModePill"
                  className="seg-active-pill"
                  transition={SPRING_SNAPPY}
                />
              )}
              <span className="seg-btn-label">
                <Sparkles size={14} /> <span>AI 试穿</span>
              </span>
            </button>
          </div>

          <div className="studio-top-actions">
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              className="btn btn-sm"
              disabled={selectedIds.length === 0}
              onClick={() => onMarkWornToday(selectedIds, slots)}
            >
              <CheckCircle2 size={14} /> <span className="hide-xs">记今日穿着</span>
              <span className="mobile-only-inline">记穿着</span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              className="btn btn-sm btn-primary btn-shimmer"
              disabled={selectedIds.length === 0}
              onClick={() => setShowSaveDialog(true)}
            >
              <Save size={14} /> <span className="hide-xs">保存穿搭</span>
              <span className="mobile-only-inline">保存</span>
            </motion.button>
          </div>
        </div>

        {stageMode === '3d' ? (
          <ThreeMannequinStage
            mode={mode}
            theme={theme}
            bodyShape={bodyShape}
            slots={slots}
            itemsById={itemsById}
            weather={weather}
            onChangeBodyShape={onChangeBodyShape}
            onEditItemBack={onEditItemBack}
            onSaveFitAdjust={onSaveFitAdjust}
          />
        ) : stageMode === '2d' ? (
          <CanvasCollageStage
            mode={mode}
            placements={placements}
            itemsById={itemsById}
            onChangePlacements={onChangePlacements}
            onResetLayout={() => onChangePlacements(buildDefaultPlacements(slots))}
          />
        ) : (
          <AiTryOnStage
            mode={mode}
            bodyShape={bodyShape}
            slots={slots}
            itemsById={itemsById}
            outfits={outfits}
            preferences={preferences}
            renderJobs={renderJobs}
            bridgeConfigured={bridgeConfigured}
            bridgeOnline={bridgeOnline}
            onDispatchOutfitTryOn={onDispatchOutfitTryOn}
            onCancelRenderJob={onCancelRenderJob}
            onSaveTryOnToCloud={onSaveTryOnToCloud}
            onUploadCloudAvatar={onUploadCloudAvatar}
            onClearCloudAvatar={onClearCloudAvatar}
            onOpenSettings={onOpenSettings}
          />
        )}
      </div>

      <div className="studio-controls-col">
        <div className="panel-card">
          <div className="panel-head-row">
            <div>
              <h3>随意穿搭 · 8 部位三层叠穿</h3>
              <p className="muted-xs">支持 内搭 → 中层叠穿（衬衫/毛衣/卫衣/马甲）→ 外套 完整层次；点锁后摇奖换搭</p>
            </div>
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              className={`btn btn-accent btn-shimmer ${shuffling ? 'is-shuffling-btn' : ''}`}
              onClick={handleRandomShuffle}
              disabled={readyItems.length === 0 || shuffling}
            >
              <Dices size={16} className={shuffling ? 'spin' : ''} />{' '}
              {shuffling ? '抽搭中…' : '随便搭一套'}
            </motion.button>
          </div>

          <div className="shuffle-filters">
            <select
              className="select-sm"
              value={randSeason}
              onChange={(e) => setRandSeason(e.target.value as SeasonKey | 'all')}
            >
              <option value="all">全部季节</option>
              {SEASONS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
            <select
              className="select-sm"
              value={randTemp}
              onChange={(e) => setRandTemp(e.target.value as TempKey | 'all')}
            >
              <option value="all">全部气温</option>
              {TEMP_RANGES.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label} ({t.rangeText})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onChangeSlots({}, true)}
              disabled={selectedIds.length === 0}
            >
              <Trash2 size={13} /> 清空全身
            </button>
          </div>

          <div className="slot-grid slot-grid-7 slot-grid-8">
            {SLOT_DEFS.map((slotDef) => {
              const rawSlotVal = slots[slotDef.key];
              const item = typeof rawSlotVal === 'string' ? itemsById.get(rawSlotVal) ?? null : null;
              const isLocked = Boolean(lockedSlots[slotDef.key]);
              const isActive = activeSlot === slotDef.key;
              return (
                <div
                  key={slotDef.key}
                  className={`slot-tile ${isActive ? 'active' : ''} ${shuffling && !isLocked ? 'slot-rolling' : ''}`}
                  onClick={() => setActiveSlot(slotDef.key)}
                >
                  <div className="slot-tile-head">
                    <span>{slotDef.label}</span>
                    <div className="slot-tile-icons" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className={`micro-icon ${isLocked ? 'locked' : ''}`}
                        onClick={() => handleToggleLock(slotDef.key)}
                        title={isLocked ? '取消锁定' : '随机时锁定此槽位'}
                      >
                        {isLocked ? <Lock size={11} /> : <Unlock size={11} />}
                      </button>
                      {item && (
                        <button
                          type="button"
                          className="micro-icon"
                          onClick={() => handleClearSlot(slotDef.key)}
                          title="脱下此件"
                        >
                          <X size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="slot-tile-thumb">
                    {item ? (
                      <GarmentImage mode={mode} imageId={item.frontImageId} alt={item.name} />
                    ) : (
                      <span className="muted-xs">+ 选</span>
                    )}
                  </div>
                  <div className="slot-tile-name">{item ? item.subCategory : '空'}</div>
                </div>
              );
            })}
          </div>
          {/* 上身自由强行叠穿 · 由内到外层级排序条 */}
          {upperLayerItems.length > 0 && (
            <div className="layer-order-bar">
              <div className="layer-order-head">
                <span className="layer-order-title">
                  <Layers size={12} /> 上身叠穿顺序（由内 → 到外，共 {upperLayerItems.length} 层）
                </span>
                <span className="muted-xs">点 ← → 随时调换里外顺序</span>
              </div>
              <div className="layer-order-track">
                {upperLayerItems.map((it, idx) => {
                  const posLabel =
                    upperLayerItems.length === 1
                      ? '第1层'
                      : idx === 0
                        ? '第1层·最里'
                        : idx === upperLayerItems.length - 1
                          ? `第${idx + 1}层·最外`
                          : `第${idx + 1}层`;
                  return (
                    <div key={it.id} className="layer-order-chip">
                      <span className="layer-chip-badge">{posLabel}</span>
                      <div className="layer-chip-thumb">
                        <GarmentImage mode={mode} imageId={it.frontImageId} alt={it.name} />
                      </div>
                      <span className="layer-chip-name" title={it.name}>
                        {it.subCategory}
                      </span>
                      <div className="layer-chip-ctrls">
                        <button
                          type="button"
                          className="micro-icon"
                          disabled={idx === 0}
                          onClick={() => handleMoveUpperLayer(idx, -1)}
                          title="往里移一层（更贴身）"
                        >
                          <ArrowLeft size={11} />
                        </button>
                        <button
                          type="button"
                          className="micro-icon"
                          disabled={idx === upperLayerItems.length - 1}
                          onClick={() => handleMoveUpperLayer(idx, 1)}
                          title="往外移一层（套在外面）"
                        >
                          <ArrowRight size={11} />
                        </button>
                        <button
                          type="button"
                          className="micro-icon"
                          onClick={() => handleRemoveUpperLayer(it.id)}
                          title="脱下此层"
                        >
                          <X size={11} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="panel-card picker-card">
          <div className="panel-head-row" style={{ flexWrap: 'wrap', gap: 6 }}>
            <h4>
              挑选「{activeIsUpper && showAllUpper ? '全部上衣与外套' : activeSlotDef.label}」（{pickerItems.length}）
            </h4>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              {activeIsUpper && (
                <>
                  <button
                    type="button"
                    className={`tiny-chip ${freeStackMode ? 'active' : ''}`}
                    onClick={() => setFreeStackMode((v) => !v)}
                    title="开启后连续点击多件上装/外套直接强行叠加，不会顶掉上一件"
                  >
                    <Layers size={11} style={{ display: 'inline', marginRight: 2 }} />
                    {freeStackMode ? '自由叠加已开' : '单选替换'}
                  </button>
                  <button
                    type="button"
                    className={`tiny-chip ${showAllUpper ? 'active' : ''}`}
                    onClick={() => setShowAllUpper((v) => !v)}
                    title="同屏显示全部上装与外套，方便一次连选叠加"
                  >
                    {showAllUpper ? '仅看当前槽位' : '全部上衣/外套'}
                  </button>
                </>
              )}
              {unavailableCountInSlot > 0 && (
                <button
                  type="button"
                  className="tiny-chip"
                  onClick={() => setShowUnavailable((v) => !v)}
                >
                  {showUnavailable
                    ? '仅看在柜可穿'
                    : `另有 ${unavailableCountInSlot} 件待洗/封存`}
                </button>
              )}
            </div>
          </div>

          {pickerItems.length === 0 ? (
            <div className="empty-inline">
              暂无可用的「{activeSlotDef.label}」，点顶部「+ 录入衣物」添加吧。
            </div>
          ) : (
            <div className="picker-grid">
              {pickerItems.map((item) => {
                const layerIdx = activeIsUpper ? upperLayers.indexOf(item.id) : -1;
                const isSelected = activeIsUpper
                  ? layerIdx >= 0
                  : slots[activeSlot] === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`picker-item ${isSelected ? 'selected' : ''} ${item.status !== 'in_closet' ? 'dimmed' : ''}`}
                    onClick={() => handleSelectItemForSlot(item)}
                  >
                    <div className="picker-thumb">
                      <GarmentImage mode={mode} imageId={item.frontImageId} alt={item.name} />
                      {activeIsUpper && layerIdx >= 0 ? (
                        <span className="badge-layer-num">第{layerIdx + 1}层</span>
                      ) : activeIsUpper && freeStackMode ? (
                        <span className="badge-layer-add">
                          <Plus size={9} /> 叠穿
                        </span>
                      ) : null}
                      {item.backImageId && <span className="badge-3d">双面</span>}
                    </div>
                    <div className="picker-title">{item.name}</div>
                    <div className="picker-sub picker-brand-line">
                      <BrandLogo brand={item.brand} size={14} />
                      <span>
                        {item.brand} · {item.colorName}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <AnimatePresence>
      {showSaveDialog && (
        <MotionModal size="sm" onClose={() => setShowSaveDialog(false)}>
          <div className="modal-header">
            <h3>保存此套穿搭方案</h3>
            <button className="icon-btn" onClick={() => setShowSaveDialog(false)}>
              <X size={18} />
            </button>
          </div>
          <div className="modal-body">
            <div className="form-section">
              <label className="field-label">方案名称</label>
              <input
                type="text"
                className="input-field"
                placeholder="如：冬季通勤羽绒+羊绒围巾"
                value={lookName}
                onChange={(e) => setLookName(e.target.value)}
              />
            </div>
            <div className="form-section">
              <label className="field-label">适用场合</label>
              <div className="tag-wrap">
                {OCCASION_OPTIONS.map((occ) => (
                  <button
                    key={occ}
                    type="button"
                    className={`mini-pill ${lookOccasion === occ ? 'active' : ''}`}
                    onClick={() => setLookOccasion(occ)}
                  >
                    {occ}
                  </button>
                ))}
              </div>
            </div>
            <div className="form-section">
              <label className="field-label">备注（选填）</label>
              <input
                type="text"
                className="input-field"
                placeholder="如：配白色中筒袜更显比例"
                value={lookNote}
                onChange={(e) => setLookNote(e.target.value)}
              />
            </div>
          </div>
          <div className="modal-footer">
            <button className="btn" onClick={() => setShowSaveDialog(false)}>
              取消
            </button>
            <button className="btn" disabled={saving} onClick={() => handleSaveSubmit(false)}>
              <Save size={15} /> {saving ? '保存中…' : '仅保存穿搭'}
            </button>
            {mode === 'cloud' && (
              <button
                className="btn btn-primary btn-shimmer"
                disabled={saving}
                onClick={() => handleSaveSubmit(true)}
              >
                <Laptop size={15} /> {saving ? '处理中…' : '保存并派电脑画试穿'}
              </button>
            )}
          </div>
        </MotionModal>
      )}
      </AnimatePresence>
    </div>
  );
};
