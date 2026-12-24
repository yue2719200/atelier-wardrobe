import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  ArrowUpToLine,
  Check,
  CheckCircle2,
  CheckSquare,
  Edit3,
  Eye,
  EyeOff,
  FlipHorizontal2,
  GripVertical,
  Images,
  Laptop,
  Layers,
  Loader2,
  Lock,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wand2,
  WashingMachine,
  X,
} from 'lucide-react';
import type {
  CategoryKey,
  CloudRenderJob,
  GarmentItem,
  GarmentStatus,
  OutfitRecord,
  SeasonKey,
  StorageMode,
} from '../types';
import {
  CATEGORIES,
  CATEGORY_MAP,
  GARMENT_STATUSES,
  SEASONS,
  STATUS_MAP,
  STORAGE_LOCATIONS,
  STYLE_OPTIONS,
  TEMP_RANGES,
} from '../data/taxonomy';
import { getAllSelectedItemIds } from '../lib/layering';
import { GarmentImage } from './GarmentImage';
import { BrandLogo } from './BrandLogo';
import { AnimatedNumber, EASE_EDITORIAL, MotionModal, SpotlightCard } from './MotionPrimitives';

const QUICK_WASH_TAGS: { label: string; text: string }[] = [
  { label: '去吊牌/挂绳', text: '彻底去除衣服上的纸质吊牌与挂绳，无痕补全底下布料' },
  { label: '去衣架/水印', text: '去除衣架、防盗扣及电商水印文字' },
  { label: '熨平拉整下摆', text: '熨平明显褶皱并把下摆整理平顺自然' },
  { label: '局部图补全整件', text: '按原面料纹理将残缺局部图补全为完整整件衣物' },
  { label: '尽量保原图细节', text: '尽量保留原图版型、Logo、纽扣与走线细节不变' },
];

interface ClosetViewProps {
  mode: StorageMode;
  items: GarmentItem[];
  outfits: OutfitRecord[];
  knownLocations: string[];
  renderJobs: CloudRenderJob[];
  onAddNew: () => void;
  onBatchImport: () => void;
  onEdit: (item: GarmentItem, initialSide?: 'front' | 'back') => void;
  onDelete: (item: GarmentItem) => void;
  onTryOn: (item: GarmentItem) => void;
  onReorderItems: (nextItems: GarmentItem[], msg?: string) => Promise<void>;
  onQuickStatusChange: (item: GarmentItem, nextStatus: GarmentStatus) => Promise<void>;
  onQuickWearItem: (item: GarmentItem) => Promise<void>;
  onBatchUpdateItems: (
    itemIds: string[],
    patch: Partial<Pick<GarmentItem, 'status' | 'storageLocation'>>,
    msg: string
  ) => Promise<void>;
  onBatchDeleteItems: (itemIds: string[]) => Promise<void>;
  onBatchWashItems: (targetItems: GarmentItem[]) => Promise<void>;
  onDispatchGarmentWash: (
    item: GarmentItem,
    side: 'front' | 'back',
    opts?: { customNote?: string; autoFillMeta?: boolean }
  ) => Promise<void>;
  onCancelRenderJob: (jobId: string) => Promise<void>;
  onSeedDemo: () => Promise<void>;
}

export const ClosetView: React.FC<ClosetViewProps> = ({
  mode,
  items,
  outfits,
  knownLocations,
  renderJobs,
  onAddNew,
  onBatchImport,
  onEdit,
  onDelete,
  onTryOn,
  onReorderItems,
  onQuickStatusChange,
  onQuickWearItem,
  onBatchUpdateItems,
  onBatchDeleteItems,
  onBatchWashItems,
  onDispatchGarmentWash,
  onCancelRenderJob,
  onSeedDemo,
}) => {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<CategoryKey | 'all'>('all');
  const [subCatFilter, setSubCatFilter] = useState<string>('all');
  const [seasonFilter, setSeasonFilter] = useState<SeasonKey | 'all'>('all');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<GarmentStatus | 'all'>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [showPrivate, setShowPrivate] = useState(false);
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [flippedIds, setFlippedIds] = useState<Record<string, boolean>>({});
  const [seeding, setSeeding] = useState(false);

  // V2.0 首页衣橱自定义排序状态（桌面拖拽 + 手机按钮 + 一键智能归组）
  const [reorderMode, setReorderMode] = useState(false);
  const [draftItems, setDraftItems] = useState<GarmentItem[] | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);

  // V2.3 首页衣橱批量多选管理状态（改状态/改位置/批量派电脑修图识图/批量删除）
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [confirmBatchDel, setConfirmBatchDel] = useState(false);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const mergedLocations = useMemo(
    () => Array.from(new Set([...knownLocations, ...STORAGE_LOCATIONS])),
    [knownLocations]
  );

  const toggleSelectMode = () => {
    if (selectMode) {
      setSelectMode(false);
      setSelectedIds([]);
      setConfirmBatchDel(false);
    } else {
      if (reorderMode) {
        setDraftItems(null);
        setReorderMode(false);
      }
      setSelectMode(true);
      setSelectedIds([]);
      setConfirmBatchDel(false);
    }
  };

  const toggleSelectItem = (id: string) => {
    setConfirmBatchDel(false);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // V2.2 点击衣橱卡片弹出的单品高定档案预览抽屉状态
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);
  const [previewSide, setPreviewSide] = useState<'front' | 'back'>('front');
  const [wearBusy, setWearBusy] = useState(false);

  const previewItem = useMemo(
    () => (previewItemId ? items.find((i) => i.id === previewItemId) || null : null),
    [previewItemId, items]
  );

  const previewRelatedOutfits = useMemo(() => {
    if (!previewItem) return [];
    return outfits.filter((o) => getAllSelectedItemIds(o.slots).includes(previewItem.id));
  }, [previewItem, outfits]);

  const openPreviewModal = (item: GarmentItem) => {
    if (reorderMode) return;
    if (selectMode) {
      toggleSelectItem(item.id);
      return;
    }
    setPreviewItemId(item.id);
    setPreviewSide(flippedIds[item.id] && item.backImageId ? 'back' : 'front');
  };

  // V1.9.1 衣橱卡片快捷修图/洗棚拍图与自动识图弹窗状态
  const [washTarget, setWashTarget] = useState<{
    item: GarmentItem;
    side: 'front' | 'back';
  } | null>(null);
  const [washTags, setWashTags] = useState<string[]>([
    QUICK_WASH_TAGS[0].text,
    QUICK_WASH_TAGS[1].text,
  ]);
  const [washCustomNote, setWashCustomNote] = useState('');
  const [washAutoMeta, setWashAutoMeta] = useState(true);
  const [washSubmitting, setWashSubmitting] = useState(false);

  const openQuickWashModal = (item: GarmentItem, side: 'front' | 'back') => {
    setWashTarget({ item, side });
    setWashTags([QUICK_WASH_TAGS[0].text, QUICK_WASH_TAGS[1].text]);
    setWashCustomNote('');
    setWashAutoMeta(true);
  };

  const handleConfirmQuickWash = async () => {
    if (!washTarget) return;
    setWashSubmitting(true);
    try {
      const merged = [...washTags, washCustomNote.trim()].filter(Boolean).join('；');
      await onDispatchGarmentWash(washTarget.item, washTarget.side, {
        customNote: merged || undefined,
        autoFillMeta: washAutoMeta,
      });
      setWashTarget(null);
    } finally {
      setWashSubmitting(false);
    }
  };

  const activeAdvancedFilterCount =
    (brandFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (locationFilter !== 'all' ? 1 : 0) +
    (showPrivate ? 1 : 0);

  const hasAnyFilter =
    Boolean(search.trim()) ||
    catFilter !== 'all' ||
    subCatFilter !== 'all' ||
    seasonFilter !== 'all' ||
    brandFilter !== 'all' ||
    statusFilter !== 'all' ||
    locationFilter !== 'all';

  const resetAllFilters = () => {
    setSearch('');
    setCatFilter('all');
    setSubCatFilter('all');
    setSeasonFilter('all');
    setBrandFilter('all');
    setStatusFilter('all');
    setLocationFilter('all');
  };

  const privateCount = useMemo(() => items.filter((i) => i.isPrivate).length, [items]);
  const totalPieces = useMemo(
    () => items.reduce((sum, i) => sum + (i.quantity || 1), 0),
    [items]
  );
  const laundryCount = useMemo(
    () => items.filter((i) => i.status === 'laundry' || i.status === 'dry_clean').length,
    [items]
  );
  const dualSideCount = useMemo(() => items.filter((i) => Boolean(i.backImageId)).length, [items]);

  const brandsWithCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      if (item.isPrivate && !showPrivate) continue;
      const b = item.brand || '未填品牌';
      map.set(b, (map.get(b) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [items, showPrivate]);

  /** V2.1.1 选中一级分类后实时生成二级细分品类（已有件数优先排前，兼容自定义二级名） */
  const subCategoriesWithCount = useMemo(() => {
    if (catFilter === 'all') return [];
    const presetList = CATEGORY_MAP[catFilter].subCategories.map((s) => s.name);
    const presetOrder = new Map<string, number>(presetList.map((n, i) => [n, i]));
    const countMap = new Map<string, number>();
    for (const name of presetList) countMap.set(name, 0);
    for (const item of items) {
      if (item.category !== catFilter) continue;
      if (item.isPrivate && !showPrivate && catFilter !== 'innerwear') continue;
      const sub = (item.subCategory || '').trim();
      if (!sub) continue;
      countMap.set(sub, (countMap.get(sub) ?? 0) + 1);
    }
    return Array.from(countMap.entries()).sort((a, b) => {
      const aHas = a[1] > 0 ? 1 : 0;
      const bHas = b[1] > 0 ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      if (a[1] !== b[1]) return b[1] - a[1];
      return (presetOrder.get(a[0]) ?? 999) - (presetOrder.get(b[0]) ?? 999);
    });
  }, [items, catFilter, showPrivate]);

  /** 品牌快捷条随一级/二级分类联动统计，避免点出空结果 */
  const scopedBrandsWithCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      if (item.isPrivate && !showPrivate && catFilter !== 'innerwear') continue;
      if (catFilter !== 'all' && item.category !== catFilter) continue;
      if (subCatFilter !== 'all' && item.subCategory !== subCatFilter) continue;
      const b = item.brand || '未填品牌';
      map.set(b, (map.get(b) ?? 0) + 1);
    }
    if (brandFilter !== 'all' && !map.has(brandFilter)) {
      map.set(brandFilter, 0);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [items, showPrivate, catFilter, subCatFilter, brandFilter]);

  const locationsWithCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      const loc = item.storageLocation || CATEGORY_MAP[item.category].defaultLocation;
      map.set(loc, (map.get(loc) ?? 0) + (item.quantity || 1));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [items]);

  const activeItems = reorderMode && draftItems ? draftItems : items;

  const hasDraftOrderChange = useMemo(() => {
    if (!reorderMode || !draftItems) return false;
    if (draftItems.length !== items.length) return true;
    for (let i = 0; i < draftItems.length; i++) {
      if (draftItems[i].id !== items[i].id) return true;
    }
    return false;
  }, [reorderMode, draftItems, items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeItems.filter((item) => {
      if (item.isPrivate && !showPrivate && catFilter !== 'innerwear') return false;
      if (catFilter !== 'all' && item.category !== catFilter) return false;
      if (subCatFilter !== 'all' && item.subCategory !== subCatFilter) return false;
      if (seasonFilter !== 'all' && !item.seasons.includes(seasonFilter)) return false;
      if (brandFilter !== 'all' && item.brand !== brandFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (locationFilter !== 'all' && item.storageLocation !== locationFilter) return false;
      if (q) {
        const hay = `${item.name} ${item.subCategory} ${item.brand} ${item.colorName} ${item.storageLocation} ${item.material ?? ''} ${item.note ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    activeItems,
    showPrivate,
    catFilter,
    subCatFilter,
    seasonFilter,
    brandFilter,
    statusFilter,
    locationFilter,
    search,
  ]);

  const enterReorderMode = () => {
    if (selectMode) {
      setSelectMode(false);
      setSelectedIds([]);
      setConfirmBatchDel(false);
    }
    setDraftItems([...items]);
    setDraggedId(null);
    setDragOverId(null);
    setReorderMode(true);
  };

  const cancelReorderMode = () => {
    setDraftItems(null);
    setDraggedId(null);
    setDragOverId(null);
    setReorderMode(false);
  };

  /** 将当前可见列表（含筛选态子集）的新顺序安全回填至全局衣橱对应槽位，不打乱未展示单品 */
  const applyVisibleReorder = (nextVisible: GarmentItem[]) => {
    const base = draftItems ? [...draftItems] : [...items];
    const visibleIdSet = new Set(filteredItems.map((x) => x.id));
    const slotIndices: number[] = [];
    base.forEach((it, i) => {
      if (visibleIdSet.has(it.id)) slotIndices.push(i);
    });
    if (slotIndices.length !== nextVisible.length) {
      setDraftItems(nextVisible);
      return;
    }
    slotIndices.forEach((globalIdx, k) => {
      base[globalIdx] = nextVisible[k];
    });
    setDraftItems(base);
  };

  const moveVisibleItem = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= filteredItems.length ||
      toIdx >= filteredItems.length
    ) {
      return;
    }
    const nextVisible = [...filteredItems];
    const [moved] = nextVisible.splice(fromIdx, 1);
    nextVisible.splice(toIdx, 0, moved);
    applyVisibleReorder(nextVisible);
  };

  const moveVisibleById = (srcId: string, targetId: string) => {
    if (srcId === targetId) return;
    const fromIdx = filteredItems.findIndex((x) => x.id === srcId);
    const toIdx = filteredItems.findIndex((x) => x.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    moveVisibleItem(fromIdx, toIdx);
  };

  const applySortPreset = (preset: 'category' | 'brand' | 'wear' | 'newest') => {
    const catRank = new Map<CategoryKey, number>(CATEGORIES.map((c, idx) => [c.key, idx]));
    const nextVisible = [...filteredItems].sort((a, b) => {
      if (preset === 'category') {
        const diff = (catRank.get(a.category) ?? 99) - (catRank.get(b.category) ?? 99);
        if (diff !== 0) return diff;
        const brandDiff = (a.brand || '').localeCompare(b.brand || '', 'zh-CN');
        if (brandDiff !== 0) return brandDiff;
        return b.createdAt.localeCompare(a.createdAt);
      }
      if (preset === 'brand') {
        const aEmpty = !a.brand || a.brand === '未填品牌';
        const bEmpty = !b.brand || b.brand === '未填品牌';
        if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
        const brandDiff = (a.brand || '').localeCompare(b.brand || '', 'zh-CN');
        if (brandDiff !== 0) return brandDiff;
        return (catRank.get(a.category) ?? 99) - (catRank.get(b.category) ?? 99);
      }
      if (preset === 'wear') {
        const diff = (b.wearCount || 0) - (a.wearCount || 0);
        if (diff !== 0) return diff;
        return b.createdAt.localeCompare(a.createdAt);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
    applyVisibleReorder(nextVisible);
  };

  const handleSaveReorder = async () => {
    if (!draftItems || !hasDraftOrderChange) {
      cancelReorderMode();
      return;
    }
    setSavingOrder(true);
    try {
      await onReorderItems(draftItems, '已保存衣橱排序并同步云端');
      setReorderMode(false);
      setDraftItems(null);
      setDraggedId(null);
      setDragOverId(null);
    } finally {
      setSavingOrder(false);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await onSeedDemo();
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="closet-page">
      <div className="metrics-strip">
        <SpotlightCard className="metric-box">
          <strong>
            <AnimatedNumber value={items.length} />{' '}
            <small className="metric-sub">
              (<AnimatedNumber value={totalPieces} />件/双)
            </small>
          </strong>
          <span>全衣物收纳总数</span>
        </SpotlightCard>
        <SpotlightCard className="metric-box">
          <strong>
            <AnimatedNumber value={laundryCount} />
          </strong>
          <span>待洗 / 干洗中</span>
        </SpotlightCard>
        <SpotlightCard className="metric-box">
          <strong>
            <AnimatedNumber value={dualSideCount} />
          </strong>
          <span>正反双面建档</span>
        </SpotlightCard>
        <SpotlightCard className="metric-box">
          <strong>
            <AnimatedNumber value={brandsWithCount.length} />
          </strong>
          <span>收纳品牌数</span>
        </SpotlightCard>
      </div>

      <div className="filter-panel">
        <div className="filter-top-row">
          <div className="search-box">
            <Search size={15} />
            <input
              type="search"
              placeholder="搜衣服、品牌、位置…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {items.length > 1 && (
            <button
              type="button"
              className={`btn btn-sm ${reorderMode ? 'btn-primary' : ''}`}
              disabled={savingOrder}
              onClick={() => (reorderMode ? handleSaveReorder() : enterReorderMode())}
              title={reorderMode ? '保存当前衣橱顺序' : '自定义拖拽或按钮调整首页衣物顺序'}
            >
              {savingOrder ? (
                <Loader2 size={13} className="spin" />
              ) : reorderMode ? (
                <Check size={13} />
              ) : (
                <ArrowUpDown size={13} />
              )}
              <span>{reorderMode ? '保存排序' : '排序'}</span>
            </button>
          )}

          {items.length > 0 && (
            <button
              type="button"
              className={`btn btn-sm ${selectMode ? 'btn-primary' : ''}`}
              onClick={toggleSelectMode}
              title={selectMode ? '退出批量管理' : '批量多选改状态、换位置、派电脑修图识图或删除'}
            >
              <CheckSquare size={13} />
              <span>{selectMode ? `完成 (${selectedIds.length})` : '多选'}</span>
            </button>
          )}

          {/* 移动端精致筛选折叠开关，解放首屏空间 */}
          <button
            type="button"
            className={`btn btn-sm mobile-only-flex ${
              showMobileFilters || activeAdvancedFilterCount > 0 ? 'btn-accent' : ''
            }`}
            onClick={() => setShowMobileFilters((v) => !v)}
          >
            <SlidersHorizontal size={13} />
            <span>筛选</span>
            {activeAdvancedFilterCount > 0 && (
              <span className="pill-dot-num">{activeAdvancedFilterCount}</span>
            )}
          </button>

          <button
            type="button"
            className="btn btn-sm btn-accent mobile-only-flex"
            onClick={onBatchImport}
            title="批量多图导入"
          >
            <Images size={13} />
            <span>批量</span>
          </button>

          <div className={`filter-advanced-group ${showMobileFilters ? 'open' : ''}`}>
            <select
              className="select-sm"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              aria-label="按品牌筛选"
            >
              <option value="all">全部品牌 ({brandsWithCount.length})</option>
              {brandsWithCount.map(([b, cnt]) => (
                <option key={b} value={b}>
                  {b} ({cnt})
                </option>
              ))}
            </select>

            <select
              className="select-sm"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as GarmentStatus | 'all')}
              aria-label="按状态筛选"
            >
              <option value="all">全部状态</option>
              {GARMENT_STATUSES.map((st) => (
                <option key={st.key} value={st.key}>
                  {st.label}
                </option>
              ))}
            </select>

            <select
              className="select-sm"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              aria-label="按收纳位置筛选"
            >
              <option value="all">全部位置</option>
              {locationsWithCount.map(([loc, cnt]) => (
                <option key={loc} value={loc}>
                  {loc} ({cnt})
                </option>
              ))}
            </select>

            <button
              type="button"
              className={`btn btn-sm ${showPrivate ? 'btn-accent' : ''}`}
              onClick={() => setShowPrivate((v) => !v)}
            >
              {showPrivate ? <Eye size={14} /> : <EyeOff size={14} />}
              <span>{showPrivate ? '已显私密' : `隐藏私密(${privateCount})`}</span>
            </button>

            <button type="button" className="btn btn-sm btn-accent hide-xs" onClick={onBatchImport}>
              <Images size={14} /> 批量导入
            </button>

            {hasAnyFilter && (
              <button type="button" className="btn btn-sm" onClick={resetAllFilters}>
                <RotateCcw size={13} /> 重置
              </button>
            )}
          </div>
        </div>

        <div className="filter-chips-row">
          <button
            type="button"
            className={`filter-pill ${catFilter === 'all' ? 'active' : ''}`}
            onClick={() => {
              setCatFilter('all');
              setSubCatFilter('all');
            }}
          >
            全部
          </button>
          {CATEGORIES.map((c) => {
            const count = items.filter(
              (i) => i.category === c.key && (showPrivate || !i.isPrivate || c.key === 'innerwear')
            ).length;
            return (
              <button
                key={c.key}
                type="button"
                className={`filter-pill ${catFilter === c.key ? 'active' : ''}`}
                onClick={() => {
                  setCatFilter(c.key);
                  setSubCatFilter('all');
                  if (c.key === 'innerwear') setShowPrivate(true);
                }}
              >
                {c.shortLabel}
                <span className="pill-count">{count}</span>
              </button>
            );
          })}

          <span className="filter-sep" />

          <button
            type="button"
            className={`filter-pill ${seasonFilter === 'all' ? 'active' : ''}`}
            onClick={() => setSeasonFilter('all')}
          >
            四季
          </button>
          {SEASONS.map((s) => (
            <button
              key={s.key}
              type="button"
              className={`filter-pill ${seasonFilter === s.key ? 'active' : ''}`}
              onClick={() => setSeasonFilter(s.key)}
            >
              {s.short}
            </button>
          ))}
        </div>

        {/* V2.1.1 选中一级大类后平滑展开二级细分品类条 */}
        <AnimatePresence initial={false}>
          {catFilter !== 'all' && subCategoriesWithCount.length > 0 && (
            <motion.div
              key={`subcat-${catFilter}`}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: EASE_EDITORIAL }}
              style={{ overflow: 'hidden' }}
            >
              <div className="subcat-filter-strip" role="group" aria-label="二级细分品类筛选">
                <span className="subcat-strip-label">细分</span>
                <button
                  type="button"
                  className={`subcat-pill ${subCatFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setSubCatFilter('all')}
                >
                  全部{CATEGORY_MAP[catFilter].shortLabel}
                </button>
                {subCategoriesWithCount.map(([subName, cnt]) => (
                  <button
                    key={subName}
                    type="button"
                    className={`subcat-pill ${subCatFilter === subName ? 'active' : ''} ${
                      cnt === 0 ? 'is-empty' : ''
                    }`}
                    onClick={() => setSubCatFilter(subCatFilter === subName ? 'all' : subName)}
                  >
                    <span>{subName}</span>
                    <small>{cnt}</small>
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {scopedBrandsWithCount.length > 0 && (
          <div className="brand-filter-strip">
            <button
              type="button"
              className={`brand-strip-pill ${brandFilter === 'all' ? 'active' : ''}`}
              onClick={() => setBrandFilter('all')}
            >
              全部品牌
            </button>
            {scopedBrandsWithCount.slice(0, 14).map(([b, cnt]) => (
              <button
                key={b}
                type="button"
                className={`brand-strip-pill ${brandFilter === b ? 'active' : ''}`}
                onClick={() => setBrandFilter(brandFilter === b ? 'all' : b)}
              >
                <BrandLogo brand={b} size={16} />
                <span>{b}</span>
                <small>{cnt}</small>
              </button>
            ))}
          </div>
        )}
      </div>

      {selectMode && items.length > 0 && (
        <div className="reorder-banner batch-manage-banner">
          <div className="reorder-banner-top">
            <div className="reorder-banner-hint">
              <CheckSquare size={15} />
              <span>
                <strong>批量管理</strong> · 已选 <strong>{selectedIds.length}</strong> 件
                （点击下方衣物卡片勾选或取消）
              </span>
            </div>
            <div className="reorder-banner-actions">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const visIds = filteredItems.map((x) => x.id);
                  const allChecked = visIds.length > 0 && visIds.every((id) => selectedIdSet.has(id));
                  setSelectedIds(allChecked ? [] : visIds);
                  setConfirmBatchDel(false);
                }}
              >
                {filteredItems.length > 0 && filteredItems.every((x) => selectedIdSet.has(x.id))
                  ? '取消全选'
                  : `全选当前 (${filteredItems.length})`}
              </button>
              <button type="button" className="btn btn-sm" onClick={toggleSelectMode}>
                退出多选
              </button>
            </div>
          </div>

          <div className="batch-manage-actions">
            <select
              className="select-sm"
              disabled={batchBusy || selectedIds.length === 0}
              value=""
              onChange={async (e) => {
                const nextStatus = e.target.value as GarmentStatus;
                if (!nextStatus) return;
                setBatchBusy(true);
                try {
                  await onBatchUpdateItems(
                    selectedIds,
                    { status: nextStatus },
                    `已将 ${selectedIds.length} 件衣物批量更新为「${STATUS_MAP[nextStatus].label}」`
                  );
                } finally {
                  setBatchBusy(false);
                }
              }}
            >
              <option value="">批量改状态…</option>
              {GARMENT_STATUSES.map((st) => (
                <option key={st.key} value={st.key}>
                  全部改为：{st.label}
                </option>
              ))}
            </select>

            <select
              className="select-sm"
              disabled={batchBusy || selectedIds.length === 0}
              value=""
              onChange={async (e) => {
                const nextLoc = e.target.value;
                if (!nextLoc) return;
                setBatchBusy(true);
                try {
                  await onBatchUpdateItems(
                    selectedIds,
                    { storageLocation: nextLoc },
                    `已将 ${selectedIds.length} 件衣物批量移至「${nextLoc}」`
                  );
                } finally {
                  setBatchBusy(false);
                }
              }}
            >
              <option value="">批量改收纳位置…</option>
              {mergedLocations.map((loc) => (
                <option key={loc} value={loc}>
                  移至：{loc}
                </option>
              ))}
            </select>

            {mode === 'cloud' && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={batchBusy || selectedIds.length === 0}
                onClick={async () => {
                  const targets = items.filter((it) => selectedIdSet.has(it.id));
                  if (targets.length === 0) return;
                  setBatchBusy(true);
                  try {
                    await onBatchWashItems(targets);
                    setSelectedIds([]);
                  } finally {
                    setBatchBusy(false);
                  }
                }}
              >
                {batchBusy ? <Loader2 size={13} className="spin" /> : <Wand2 size={13} />}
                <span>批量派电脑修图识图 ({selectedIds.length})</span>
              </button>
            )}

            {confirmBatchDel ? (
              <div className="inline-confirm-group">
                <button
                  type="button"
                  className="btn btn-sm btn-danger-solid"
                  disabled={batchBusy || selectedIds.length === 0}
                  onClick={async () => {
                    setBatchBusy(true);
                    try {
                      await onBatchDeleteItems(selectedIds);
                      setSelectedIds([]);
                      setConfirmBatchDel(false);
                    } finally {
                      setBatchBusy(false);
                    }
                  }}
                >
                  {batchBusy ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />}
                  <span>确认删这 {selectedIds.length} 件</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={batchBusy}
                  onClick={() => setConfirmBatchDel(false)}
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-danger-ghost"
                disabled={batchBusy || selectedIds.length === 0}
                onClick={() => setConfirmBatchDel(true)}
              >
                <Trash2 size={13} /> 批量删除
              </button>
            )}
          </div>
        </div>
      )}

      {reorderMode && items.length > 1 && (
        <div className="reorder-banner">
          <div className="reorder-banner-top">
            <div className="reorder-banner-hint">
              <ArrowUpDown size={15} />
              <span>
                <strong>排序模式</strong> · 电脑直接拖拽卡片换位，手机点底部 <code>←</code> /{' '}
                <code>置顶</code> / <code>→</code> 调序
                {hasAnyFilter ? '（仅重排当前筛选可见单品）' : ''}
              </span>
            </div>
            <div className="reorder-banner-actions">
              <button
                type="button"
                className="btn btn-sm"
                disabled={savingOrder}
                onClick={cancelReorderMode}
              >
                <RotateCcw size={13} /> 撤销
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={savingOrder}
                onClick={handleSaveReorder}
              >
                {savingOrder ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
                <span>{hasDraftOrderChange ? '完成并保存' : '退出排序'}</span>
              </button>
            </div>
          </div>
          <div className="reorder-presets-row">
            <span className="muted-xs">一键归组：</span>
            <button
              type="button"
              className="mini-pill"
              onClick={() => applySortPreset('category')}
            >
              按品类归组
            </button>
            <button
              type="button"
              className="mini-pill"
              onClick={() => applySortPreset('brand')}
            >
              按品牌归组
            </button>
            <button
              type="button"
              className="mini-pill"
              onClick={() => applySortPreset('wear')}
            >
              穿次优先
            </button>
            <button
              type="button"
              className="mini-pill"
              onClick={() => applySortPreset('newest')}
            >
              最新入库
            </button>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <SpotlightCard className="hero-empty-state">
          <div className="hero-empty-badge">ATELIER WARDROBE & INVENTORY</div>
          <h2 className="editorial-heading">全衣物管理 + AI 实穿穿搭助手</h2>
          <p>
            把外套、短袖、裤装、袜子、围巾、帽子、鞋包乃至内衣统统收纳进云端衣橱。记录每件衣物的存放位置、待洗/换季状态和穿次，并在 AI 试穿工坊自由叠穿生成真实试穿大片。
          </p>
          <div className="hero-empty-actions">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              className="btn btn-primary btn-lg btn-shimmer"
              onClick={onAddNew}
            >
              <Plus size={18} /> 单件拍照 / 精修入库
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              className="btn btn-accent btn-lg"
              onClick={onBatchImport}
            >
              <Images size={17} /> 批量极速导入多张官图
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              className="btn btn-lg"
              disabled={seeding}
              onClick={handleSeed}
            >
              {seeding ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />}
              {seeding ? '正在生成 7 件双面样衣…' : '一键载入 7 件双面样衣体验'}
            </motion.button>
          </div>
        </SpotlightCard>
      ) : filteredItems.length === 0 ? (
        <div className="empty-card">
          <p>当前筛选条件下没有找到匹配的衣物，试试重置筛选或录入新单品。</p>
          {hasAnyFilter && (
            <button type="button" className="btn btn-sm mt-6" onClick={resetAllFilters}>
              <RotateCcw size={13} /> 重置全部筛选
            </button>
          )}
        </div>
      ) : (
        <div className="closet-grid">
          {filteredItems.map((item, idx) => {
            const isFlipped = Boolean(flippedIds[item.id]) && Boolean(item.backImageId);
            const unit = CATEGORY_MAP[item.category].unitLabel;
            const statusMeta = STATUS_MAP[item.status] || STATUS_MAP.in_closet;
            const isInCloset = item.status === 'in_closet';
            const activeWashJob = renderJobs.find(
              (j) =>
                j.kind === 'garment_wash' &&
                j.garmentId === item.id &&
                (j.status === 'pending' || j.status === 'running')
            );

            const isDragging = reorderMode && draggedId === item.id;
            const isDragOver = reorderMode && dragOverId === item.id && draggedId !== item.id;
            const isBatchSelected = selectMode && selectedIdSet.has(item.id);

            return (
              <motion.article
                key={item.id}
                layout={reorderMode ? 'position' : false}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.22,
                  delay: reorderMode ? 0 : Math.min(idx, 8) * 0.02,
                  ease: EASE_EDITORIAL,
                }}
                className={`garment-card ${!isInCloset ? 'card-not-ready' : ''} ${
                  reorderMode ? 'is-reordering' : ''
                } ${isDragging ? 'is-dragging' : ''} ${isDragOver ? 'is-drag-over' : ''} ${
                  selectMode ? 'is-selectable' : ''
                } ${isBatchSelected ? 'is-batch-selected' : ''}`}
              >
                <div
                  className="garment-card-drag-shell"
                  draggable={reorderMode}
                  onDragStart={(e) => {
                    if (!reorderMode) return;
                    setDraggedId(item.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', item.id);
                  }}
                  onDragOver={(e) => {
                    if (!reorderMode) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverId !== item.id) setDragOverId(item.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverId === item.id) setDragOverId(null);
                  }}
                  onDrop={(e) => {
                    if (!reorderMode) return;
                    e.preventDefault();
                    const srcId = draggedId || e.dataTransfer.getData('text/plain');
                    if (srcId && srcId !== item.id) {
                      moveVisibleById(srcId, item.id);
                    }
                    setDraggedId(null);
                    setDragOverId(null);
                  }}
                  onDragEnd={() => {
                    setDraggedId(null);
                    setDragOverId(null);
                  }}
                >
                <div
                  className={`garment-card-visual ${!reorderMode ? 'is-clickable' : ''}`}
                  onClick={() => openPreviewModal(item)}
                  title={reorderMode ? undefined : '点击预览单品大图与完整档案'}
                >
                  {/* 正反面双面翻转容器 */}
                  <div className={`flip-card-inner ${isFlipped ? 'is-flipped' : ''}`}>
                    <div className="flip-face flip-front">
                      <GarmentImage
                        mode={mode}
                        imageId={item.frontImageId}
                        alt={item.name}
                        className="garment-card-img"
                      />
                    </div>
                    {item.backImageId && (
                      <div className="flip-face flip-back">
                        <GarmentImage
                          mode={mode}
                          imageId={item.backImageId}
                          alt={`${item.name} 背面`}
                          className="garment-card-img"
                        />
                      </div>
                    )}
                  </div>

                  <div className="card-badges-tl">
                    <span className="cat-badge">{item.subCategory}</span>
                    {item.quantity > 1 && (
                      <span className="qty-badge">
                        ×{item.quantity}
                        {unit}
                      </span>
                    )}
                    {item.isPrivate && (
                      <span className="private-badge" title="私密衣物">
                        <Lock size={11} />
                      </span>
                    )}
                  </div>

                  {activeWashJob ? (
                    <button
                      type="button"
                      className="status-corner-badge st-washing is-cancelable"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCancelRenderJob(activeWashJob.id);
                      }}
                      title="点击取消本次棚拍洗图任务"
                    >
                      <Loader2 size={10} className="spin" />
                      <span>{activeWashJob.status === 'running' ? '洗棚拍中' : '排队洗图'}</span>
                      <X size={11} className="cancel-x-ico" />
                    </button>
                  ) : !isInCloset ? (
                    <span className={`status-corner-badge st-${item.status}`}>
                      {statusMeta.short}
                    </span>
                  ) : null}

                  {selectMode ? (
                    <span
                      className={`batch-check-pill ${isBatchSelected ? 'checked' : ''}`}
                      aria-hidden="true"
                    >
                      {isBatchSelected && <Check size={12} />}
                    </span>
                  ) : reorderMode ? (
                    <span className="reorder-rank-pill" title="按住拖拽调整顺序">
                      <GripVertical size={11} />
                      <span>#{idx + 1}</span>
                    </span>
                  ) : item.backImageId ? (
                    <button
                      type="button"
                      className={`flip-pill ${isFlipped ? 'active' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setFlippedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
                      }}
                      title="翻转查看正反面"
                    >
                      <FlipHorizontal2 size={12} />
                      <span>{isFlipped ? '背面' : '正面'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="flip-pill subtle"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEdit(item, 'back');
                      }}
                      title="补充背面图，AI 双视角试穿更真实"
                    >
                      +背面
                    </button>
                  )}
                </div>

                <div
                  className={`garment-card-body ${!reorderMode ? 'is-clickable' : ''}`}
                  onClick={() => openPreviewModal(item)}
                >
                  <div className="card-title-row">
                    <h4 title={item.name}>{item.name}</h4>
                    <span
                      className="color-dot"
                      style={{ backgroundColor: item.colorHex }}
                      title={item.colorName}
                    />
                  </div>
                  {item.brand && item.brand !== '未填品牌' ? (
                    <div className="card-brand-stack" title={item.brand}>
                      <div className="card-brand-top">
                        <span className="card-brand-logo-wrap">
                          <BrandLogo brand={item.brand} size={20} />
                        </span>
                        <span className="season-tags">
                          {item.seasons.map((s) => SEASONS.find((x) => x.key === s)?.short).join('·')}
                        </span>
                      </div>
                      <div className="card-brand-name">{item.brand}</div>
                    </div>
                  ) : (
                    <div className="card-meta-row">
                      <span className="brand-text" title={item.brand}>
                        <BrandLogo brand={item.brand} size={16} />
                        <span>{item.brand}</span>
                      </span>
                      <span className="season-tags">
                        {item.seasons.map((s) => SEASONS.find((x) => x.key === s)?.short).join('·')}
                      </span>
                    </div>
                  )}
                  <div className="card-sub-row">
                    <span className="loc-text" title={item.storageLocation}>
                      <MapPin size={10} /> {item.storageLocation}
                    </span>
                    <span>穿 {item.wearCount} 次</span>
                  </div>
                </div>

                {selectMode ? (
                  <div className="batch-select-foot">
                    <button
                      type="button"
                      className={`batch-select-toggle-btn ${isBatchSelected ? 'checked' : ''}`}
                      onClick={() => toggleSelectItem(item.id)}
                    >
                      {isBatchSelected ? <Check size={13} /> : <CheckSquare size={13} />}
                      <span>{isBatchSelected ? '已选中（点击取消）' : '点击勾选此件'}</span>
                    </button>
                  </div>
                ) : reorderMode ? (
                  <div className="reorder-card-actions">
                    <button
                      type="button"
                      className="reorder-act-btn"
                      disabled={idx === 0}
                      onClick={() => moveVisibleItem(idx, idx - 1)}
                      title="向前移动一位"
                    >
                      <ArrowLeft size={13} />
                      <span>前移</span>
                    </button>
                    <button
                      type="button"
                      className="reorder-act-btn accent"
                      disabled={idx === 0}
                      onClick={() => moveVisibleItem(idx, 0)}
                      title="直接置顶到最前"
                    >
                      <ArrowUpToLine size={13} />
                      <span>置顶</span>
                    </button>
                    <button
                      type="button"
                      className="reorder-act-btn"
                      disabled={idx === filteredItems.length - 1}
                      onClick={() => moveVisibleItem(idx, idx + 1)}
                      title="向后移动一位"
                    >
                      <span>后移</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>
                ) : (
                <div className="garment-card-actions">
                  {!item.isPrivate && item.category !== 'innerwear' && (
                    <button
                      type="button"
                      className="card-act-btn primary"
                      onClick={() => onTryOn(item)}
                      title="加入 AI 试穿工坊叠穿"
                    >
                      <Layers size={13} /> 试穿
                    </button>
                  )}
                  <button
                    type="button"
                    className="card-act-btn"
                    onClick={() =>
                      onQuickStatusChange(item, isInCloset ? 'laundry' : 'in_closet')
                    }
                    title={isInCloset ? '标记为待洗' : '洗完/启封回柜'}
                  >
                    {isInCloset ? (
                      <>
                        <WashingMachine size={13} /> 待洗
                      </>
                    ) : item.status === 'stored' ? (
                      <>
                        <Archive size={13} /> 启封
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={13} /> 回柜
                      </>
                    )}
                  </button>
                  {mode === 'cloud' && (
                    <button
                      type="button"
                      className={`card-act-btn card-act-icon ${activeWashJob ? 'is-cancel' : ''}`}
                      onClick={() =>
                        activeWashJob
                          ? onCancelRenderJob(activeWashJob.id)
                          : openQuickWashModal(
                              item,
                              isFlipped && item.backImageId ? 'back' : 'front'
                            )
                      }
                      title={
                        activeWashJob
                          ? '点击取消本次棚拍洗图任务'
                          : '派电脑 Antigravity 修图（去吊牌/洗棚拍图）并自动识别品牌颜色'
                      }
                      aria-label={activeWashJob ? '取消棚拍洗图' : '派电脑修图与识图'}
                    >
                      {activeWashJob ? <X size={13} /> : <Wand2 size={13} />}
                    </button>
                  )}
                  <button
                    type="button"
                    className="card-act-btn card-act-icon"
                    onClick={() => onEdit(item, 'front')}
                    title="编辑详情"
                    aria-label="编辑详情"
                  >
                    <Edit3 size={13} />
                  </button>
                  <button
                    type="button"
                    className="card-act-btn card-act-icon danger"
                    onClick={() => onDelete(item)}
                    title="删除此件"
                    aria-label="删除此件"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                )}
                </div>
              </motion.article>
            );
          })}
        </div>
      )}

      {/* V2.2 单品高定档案预览抽屉（放大正反图、完整参数与 CPW、一键试穿/修图/+1穿次） */}
      <AnimatePresence>
        {previewItem && (
          <MotionModal size="md" onClose={() => setPreviewItemId(null)}>
            <div className="modal-header">
              <div style={{ minWidth: 0 }}>
                <h3 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {previewItem.name}
                </h3>
                <p className="muted-xs">
                  {CATEGORY_MAP[previewItem.category].label} · {previewItem.subCategory} ·{' '}
                  {(STATUS_MAP[previewItem.status] || STATUS_MAP.in_closet).label}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setPreviewItemId(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body garment-preview-body">
              <div className="garment-preview-stage">
                <GarmentImage
                  mode={mode}
                  imageId={
                    previewSide === 'back' && previewItem.backImageId
                      ? previewItem.backImageId
                      : previewItem.frontImageId
                  }
                  alt={previewItem.name}
                  className="garment-preview-img"
                />
                <div className="garment-preview-side-bar">
                  {previewItem.backImageId ? (
                    <div className="seg-group">
                      <button
                        type="button"
                        className={`seg-btn ${previewSide === 'front' ? 'active' : ''}`}
                        onClick={() => setPreviewSide('front')}
                      >
                        正面高清图
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${previewSide === 'back' ? 'active' : ''}`}
                        onClick={() => setPreviewSide('back')}
                      >
                        背面高清图
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        const target = previewItem;
                        setPreviewItemId(null);
                        onEdit(target, 'back');
                      }}
                    >
                      <Plus size={13} /> 补充背面图
                    </button>
                  )}
                </div>
              </div>

              <div className="garment-preview-brand-banner">
                <div className="garment-preview-brand-left">
                  <BrandLogo brand={previewItem.brand} size={24} />
                  <div>
                    <div className="garment-preview-brand-name">{previewItem.brand}</div>
                    <div className="muted-xs" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span
                        className="color-dot"
                        style={{ backgroundColor: previewItem.colorHex, width: 10, height: 10 }}
                      />
                      <span>{previewItem.colorName}</span>
                      {previewItem.material && <span>· {previewItem.material}</span>}
                      {previewItem.size && <span>· 尺码 {previewItem.size}</span>}
                    </div>
                  </div>
                </div>
                <span className="score-pill">穿 {previewItem.wearCount} 次</span>
              </div>

              <div className="garment-preview-specs">
                <div className="spec-cell">
                  <span>收纳位置</span>
                  <strong>{previewItem.storageLocation || '未设置'}</strong>
                </div>
                <div className="spec-cell">
                  <span>适用季节</span>
                  <strong>
                    {previewItem.seasons
                      .map((s) => SEASONS.find((x) => x.key === s)?.label)
                      .filter(Boolean)
                      .join(' / ') || '四季'}
                  </strong>
                </div>
                <div className="spec-cell">
                  <span>适温区间</span>
                  <strong>
                    {previewItem.tempRange
                      .map((t) => TEMP_RANGES.find((x) => x.key === t)?.label)
                      .filter(Boolean)
                      .join(' · ') || '通用'}
                  </strong>
                </div>
                <div className="spec-cell">
                  <span>件数 / 单价</span>
                  <strong>
                    {previewItem.quantity || 1}
                    {CATEGORY_MAP[previewItem.category].unitLabel}
                    {previewItem.price && previewItem.price > 0
                      ? ` · ¥${previewItem.price}（均次 ¥${Math.round(
                          previewItem.price / Math.max(1, previewItem.wearCount)
                        )}）`
                      : ''}
                  </strong>
                </div>
                {previewItem.purchasedAt && (
                  <div className="spec-cell">
                    <span>购入日期</span>
                    <strong>{previewItem.purchasedAt}</strong>
                  </div>
                )}
                <div className="spec-cell">
                  <span>已收录 Lookbook</span>
                  <strong>{previewRelatedOutfits.length} 套搭配</strong>
                </div>
              </div>

              {previewItem.styles.length > 0 && (
                <div className="tag-wrap">
                  {previewItem.styles.map((st) => (
                    <span key={st} className="tiny-badge">
                      {STYLE_OPTIONS.find((x) => x.key === st)?.label || st}
                    </span>
                  ))}
                </div>
              )}

              {previewItem.note && <p className="diary-note-quote">{previewItem.note}</p>}
            </div>

            <div className="modal-footer garment-preview-footer">
              <button
                type="button"
                className="btn btn-sm"
                disabled={wearBusy}
                onClick={async () => {
                  setWearBusy(true);
                  try {
                    await onQuickWearItem(previewItem);
                  } finally {
                    setWearBusy(false);
                  }
                }}
              >
                {wearBusy ? <Loader2 size={13} className="spin" /> : <CheckCircle2 size={13} />}
                <span>记穿 +1</span>
              </button>
              {mode === 'cloud' && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const target = previewItem;
                    const side = previewSide;
                    setPreviewItemId(null);
                    openQuickWashModal(target, side);
                  }}
                >
                  <Wand2 size={13} /> 派电脑修图
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const target = previewItem;
                  setPreviewItemId(null);
                  onEdit(target, 'front');
                }}
              >
                <Edit3 size={13} /> 编辑详情
              </button>
              {!previewItem.isPrivate && previewItem.category !== 'innerwear' && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm btn-shimmer"
                  onClick={() => {
                    const target = previewItem;
                    setPreviewItemId(null);
                    onTryOn(target);
                  }}
                >
                  <Layers size={13} /> 加入 AI 试穿
                </button>
              )}
            </div>
          </MotionModal>
        )}
      </AnimatePresence>

      {/* V1.9.1 衣橱卡片点击魔法棒弹出的修图指令与自动识图弹窗 */}
      <AnimatePresence>
        {washTarget && (
          <MotionModal size="sm" onClose={() => setWashTarget(null)}>
            <div className="modal-header">
              <div>
                <h3>派电脑修图 · 棚拍洗图 & 自动识图</h3>
                <p className="muted-xs">写一句修图要求（如去吊牌），电脑修好自动替换并补齐标签</p>
              </div>
              <button className="icon-btn" onClick={() => setWashTarget(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="wash-modal-preview">
                <div className="wash-modal-thumb">
                  <GarmentImage
                    mode={mode}
                    imageId={
                      washTarget.side === 'back' && washTarget.item.backImageId
                        ? washTarget.item.backImageId
                        : washTarget.item.frontImageId
                    }
                    alt={washTarget.item.name}
                  />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>{washTarget.item.name}</div>
                  <div className="muted-xs mt-4">
                    当前品牌：{washTarget.item.brand} · 颜色：{washTarget.item.colorName}
                  </div>
                  {washTarget.item.backImageId && (
                    <div className="seg-group mt-6">
                      <button
                        type="button"
                        className={`seg-btn ${washTarget.side === 'front' ? 'active' : ''}`}
                        onClick={() => setWashTarget({ ...washTarget, side: 'front' })}
                      >
                        修正面图
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${washTarget.side === 'back' ? 'active' : ''}`}
                        onClick={() => setWashTarget({ ...washTarget, side: 'back' })}
                      >
                        修背面图
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="form-section">
                <label className="field-label">快捷修图选项（可多选）</label>
                <div className="tag-wrap">
                  {QUICK_WASH_TAGS.map((t) => {
                    const active = washTags.includes(t.text);
                    return (
                      <button
                        key={t.label}
                        type="button"
                        className={`mini-pill ${active ? 'active' : ''}`}
                        onClick={() =>
                          setWashTags((prev) =>
                            prev.includes(t.text)
                              ? prev.filter((x) => x !== t.text)
                              : [...prev, t.text]
                          )
                        }
                      >
                        {active ? '✓ ' : '+ '}
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="form-section">
                <label className="field-label">自定义修图要求（选填）</label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="如：去掉胸前蓝色吊牌和挂绳、把下摆拉平、补全成深蓝直筒长裤…"
                  value={washCustomNote}
                  onChange={(e) => setWashCustomNote(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !washSubmitting && handleConfirmQuickWash()}
                />
              </div>

              <label className="wash-meta-check">
                <input
                  type="checkbox"
                  checked={washAutoMeta}
                  onChange={(e) => setWashAutoMeta(e.target.checked)}
                />
                <span>
                  修图回传时自动识别并填好<strong>品牌（亮官方标）、颜色、品类、季节、适温与材质</strong>（不覆盖你手填的价格/位置/尺码）
                </span>
              </label>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn" onClick={() => setWashTarget(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary btn-shimmer"
                disabled={washSubmitting}
                onClick={handleConfirmQuickWash}
              >
                {washSubmitting ? <Loader2 size={14} className="spin" /> : <Laptop size={14} />}
                <span>{washSubmitting ? '正在派单…' : '立即派电脑修图识图'}</span>
              </button>
            </div>
          </MotionModal>
        )}
      </AnimatePresence>
    </div>
  );
};
