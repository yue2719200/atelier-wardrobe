import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  ClipboardList,
  Cloud,
  HardDrive,
  Images,
  Laptop,
  Layers,
  Loader2,
  Moon,
  Plus,
  Settings,
  Shirt,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiSettings,
  CanvasPlacement,
  CloudRenderJob,
  GarmentItem,
  GarmentStatus,
  OutfitRecord,
  OutfitSlots,
  PackingList,
  RenderJobStatus,
  StorageMode,
  TryOnSceneMode,
  TryOnViewMode,
  WardrobeCatalog,
  WearLogEntry,
  WeatherInfo,
} from './types';
import { STATUS_MAP } from './data/taxonomy';
import { BRAND_BY_ID, BRAND_CATALOG } from './data/brands';
import {
  cancelRenderJob,
  checkAuthStatus,
  createEmptyCatalog,
  deleteGarmentImage,
  enqueueRenderJob,
  fetchRenderJobs,
  fetchWeather,
  loadAiSettings,
  loadCatalog,
  logoutCloud,
  saveCatalog,
  uploadGarmentImage,
} from './lib/storage';
import { createDemoGarmentItems } from './lib/demoSamples';
import {
  computeSlotsSignature,
  getAllSelectedItemIds,
  getUpperLayers,
  withUpperLayers,
} from './lib/layering';
import { AuthGate } from './components/AuthGate';
import { ClosetView } from './components/ClosetView';
import { buildDefaultPlacements, StylingStudio } from './components/StylingStudio';
import { SuggestionsView } from './components/SuggestionsView';
import { GarmentImage } from './components/GarmentImage';
import { EASE_EDITORIAL, MotionModal, SPRING_SNAPPY } from './components/MotionPrimitives';

// V2.2 按需懒加载次级页面与重型弹窗，首屏主包直降 50%+
const ManagerView = lazy(() =>
  import('./components/ManagerView').then((m) => ({ default: m.ManagerView }))
);
const CutoutEditorModal = lazy(() =>
  import('./components/CutoutEditorModal').then((m) => ({ default: m.CutoutEditorModal }))
);
const BatchImportModal = lazy(() =>
  import('./components/BatchImportModal').then((m) => ({ default: m.BatchImportModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);

type TabKey = 'closet' | 'studio' | 'suggest' | 'manager';

export const App: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const [cloudAvailable, setCloudAvailable] = useState(false);
  const [cloudInitialized, setCloudInitialized] = useState(false);
  const [cloudAuthenticated, setCloudAuthenticated] = useState(false);
  const [mode, setMode] = useState<StorageMode | null>(null);

  const [catalog, setCatalog] = useState<WardrobeCatalog>(createEmptyCatalog);
  const [activeTab, setActiveTab] = useState<TabKey>('closet');
  const [slots, setSlots] = useState<OutfitSlots>({});
  const [placements, setPlacements] = useState<CanvasPlacement[]>([]);
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const [aiSettings, setAiSettings] = useState<AiSettings>(() => loadAiSettings());
  const [renderJobs, setRenderJobs] = useState<CloudRenderJob[]>([]);
  const [bridgeConfigured, setBridgeConfigured] = useState(false);
  const [bridgeOnline, setBridgeOnline] = useState(false);
  const [bridgeLastSeenAt, setBridgeLastSeenAt] = useState<string | null>(null);
  const prevJobStatusRef = useRef<Map<string, RenderJobStatus>>(new Map());

  const [editorState, setEditorState] = useState<{
    open: boolean;
    item: GarmentItem | null;
    initialSide: 'front' | 'back';
  }>({ open: false, item: null, initialSide: 'front' });
  const [batchOpen, setBatchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deleteConfirmItem, setDeleteConfirmItem] = useState<GarmentItem | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const st = await checkAuthStatus();
      if (!alive) return;
      setCloudAvailable(st.available);
      setCloudInitialized(st.initialized);
      setCloudAuthenticated(st.authenticated);
      if (st.available && st.authenticated) {
        setMode('cloud');
      } else if (!st.available && localStorage.getItem('atelier_preferred_mode') === 'local') {
        setMode('local');
      }
      setBooting(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!mode) return;
    let alive = true;
    (async () => {
      setSyncing(true);
      try {
        const data = await loadCatalog(mode);
        if (!alive) return;
        setCatalog(data);
        if (data.items.length > 0) {
          const ready = data.items.filter(
            (i) => !i.isPrivate && i.category !== 'innerwear' && i.status === 'in_closet'
          );
          const initialSlots: OutfitSlots = {
            outerwear: ready.find((i) => i.category === 'outerwear')?.id,
            top: ready.find((i) => i.category === 'top')?.id,
            bottom: ready.find((i) => i.category === 'bottom')?.id,
            socks: ready.find((i) => i.category === 'socks')?.id,
            shoes: ready.find((i) => i.category === 'shoes')?.id,
            scarf_hat: ready.find((i) => i.category === 'scarf_hat')?.id,
            bag_acc: ready.find((i) => i.category === 'bag_acc')?.id,
          };
          setSlots(initialSlots);
          setPlacements(buildDefaultPlacements(initialSlots));
        }
      } catch (e) {
        showToast(e instanceof Error ? e.message : '加载衣橱数据失败');
      } finally {
        if (alive) setSyncing(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [mode, showToast]);

  useEffect(() => {
    const theme = catalog.preferences.theme || 'light';
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.getElementById('metaThemeColor');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0E0E10' : '#F7F5F0');
  }, [catalog.preferences.theme]);

  const refreshWeather = useCallback(async () => {
    const { city, lat, lon } = catalog.preferences;
    const w = await fetchWeather(city, lat, lon);
    if (w) setWeather(w);
  }, [catalog.preferences]);

  useEffect(() => {
    if (mode) refreshWeather();
  }, [mode, refreshWeather]);

  const refreshRenderJobs = useCallback(async () => {
    if (mode !== 'cloud') return;
    try {
      const res = await fetchRenderJobs();
      const prevMap = prevJobStatusRef.current;
      let anyJustDone = false;
      let anyStylistDone = false;
      let doneLabel = '';
      let failedMsg = '';
      for (const job of res.jobs) {
        const prev = prevMap.get(job.id);
        if ((prev === 'pending' || prev === 'running') && job.status === 'done') {
          if (job.kind === 'stylist_advice') {
            anyStylistDone = true;
          } else {
            anyJustDone = true;
            doneLabel = job.outfitName || job.garmentName || '画图任务';
          }
        } else if ((prev === 'pending' || prev === 'running') && job.status === 'failed') {
          failedMsg = job.error || '电脑端执行失败';
        }
      }
      const nextMap = new Map<string, RenderJobStatus>();
      for (const j of res.jobs) nextMap.set(j.id, j.status);
      prevJobStatusRef.current = nextMap;

      setRenderJobs(res.jobs);
      setBridgeConfigured(res.bridgeConfigured);
      setBridgeOnline(res.bridgeOnline);
      setBridgeLastSeenAt(res.lastSeenAt);

      if (anyJustDone) {
        const fresh = await loadCatalog('cloud');
        setCatalog(fresh);
        showToast(`电脑 Antigravity 已完成「${doneLabel}」并自动传回云端！`);
      } else if (anyStylistDone) {
        showToast('电脑 Antigravity 私人造型师已为你生成定制搭配方案！');
      } else if (failedMsg) {
        showToast(`电脑任务未完成：${failedMsg}`);
      }
    } catch {
      // 忽略网络瞬时抖动
    }
  }, [mode, showToast]);

  useEffect(() => {
    if (mode === 'cloud') {
      refreshRenderJobs();
    } else {
      setRenderJobs([]);
      setBridgeConfigured(false);
      setBridgeOnline(false);
      setBridgeLastSeenAt(null);
      prevJobStatusRef.current = new Map();
    }
  }, [mode, refreshRenderJobs]);

  const activeRenderJobCount = useMemo(
    () => renderJobs.filter((j) => j.status === 'pending' || j.status === 'running').length,
    [renderJobs]
  );

  // 仅当存在进行中画图任务时每 4 秒低频轮询；完成后立即停表，0 额外消耗
  useEffect(() => {
    if (mode !== 'cloud' || activeRenderJobCount === 0) return;
    const tid = window.setInterval(() => {
      refreshRenderJobs();
    }, 4000);
    return () => window.clearInterval(tid);
  }, [mode, activeRenderJobCount, refreshRenderJobs]);

  const persistCatalog = useCallback(
    async (next: WardrobeCatalog, successMsg?: string) => {
      if (!mode) return;
      setSyncing(true);
      try {
        const saved = await saveCatalog(mode, next);
        setCatalog(saved);
        if (successMsg) showToast(successMsg);
      } catch (e) {
        showToast(e instanceof Error ? e.message : '保存失败，请重试');
        throw e;
      } finally {
        setSyncing(false);
      }
    },
    [mode, showToast]
  );

  const presetBrandNameSet = useMemo(
    () => new Set(BRAND_CATALOG.map((b) => b.name.toLowerCase())),
    []
  );

  const customBrands = useMemo(
    () =>
      catalog.customBrands.filter((b) => b && b !== '未填品牌' && !presetBrandNameSet.has(b.toLowerCase())),
    [catalog.customBrands, presetBrandNameSet]
  );

  const hiddenBrandIds = catalog.hiddenBrandIds ?? [];

  const handleHidePresetBrand = useCallback(
    async (brandId: string, brandName: string) => {
      if (brandId === 'custom') return;
      const prev = catalog.hiddenBrandIds ?? [];
      if (prev.includes(brandId)) return;
      const nextHidden = [...prev, brandId];
      const nextCustom = catalog.customBrands.filter(
        (b) => b.toLowerCase() !== brandName.toLowerCase()
      );
      await persistCatalog(
        { ...catalog, hiddenBrandIds: nextHidden, customBrands: nextCustom },
        `已删除不买的品牌「${brandName}」，随时可在底部恢复`
      );
    },
    [catalog, persistCatalog]
  );

  const handleRestorePresetBrand = useCallback(
    async (brandId: string) => {
      const nextHidden = (catalog.hiddenBrandIds ?? []).filter((id) => id !== brandId);
      const label = BRAND_BY_ID[brandId]?.name ?? brandId;
      await persistCatalog(
        { ...catalog, hiddenBrandIds: nextHidden },
        `已恢复品牌「${label}」`
      );
    },
    [catalog, persistCatalog]
  );

  const handleRestoreAllBrands = useCallback(async () => {
    await persistCatalog({ ...catalog, hiddenBrandIds: [] }, '已恢复全部默认品牌');
  }, [catalog, persistCatalog]);

  const handleDeleteCustomBrand = useCallback(
    async (brandName: string) => {
      const nextCustom = catalog.customBrands.filter((b) => b !== brandName);
      await persistCatalog(
        { ...catalog, customBrands: nextCustom },
        `已删除自定义品牌「${brandName}」`
      );
    },
    [catalog, persistCatalog]
  );

  const knownLocations = useMemo(
    () =>
      Array.from(
        new Set([
          ...(catalog.customLocations ?? []),
          ...catalog.items.map((i) => i.storageLocation).filter(Boolean),
        ])
      ),
    [catalog]
  );

  const laundryBadge = useMemo(
    () =>
      catalog.items.filter((i) => i.status === 'laundry' || i.status === 'dry_clean').length,
    [catalog.items]
  );

  const handleSaveGarment = async (item: GarmentItem, removedImageIds: string[]) => {
    if (!mode) return;
    const exists = catalog.items.some((x) => x.id === item.id);
    const nextItems = exists
      ? catalog.items.map((x) => (x.id === item.id ? item : x))
      : [item, ...catalog.items];
    const isCustomBrand =
      Boolean(item.brand) &&
      item.brand !== '未填品牌' &&
      !presetBrandNameSet.has(item.brand.toLowerCase());
    const nextBrands =
      isCustomBrand && !catalog.customBrands.includes(item.brand)
        ? [item.brand, ...catalog.customBrands]
        : catalog.customBrands;
    const existingLocs = catalog.customLocations ?? [];
    const nextLocations =
      item.storageLocation && !existingLocs.includes(item.storageLocation)
        ? [item.storageLocation, ...existingLocs]
        : existingLocs;

    await persistCatalog(
      { ...catalog, items: nextItems, customBrands: nextBrands, customLocations: nextLocations },
      exists ? `已更新「${item.name}」` : `已将「${item.name}」收入衣橱`
    );

    for (const oldId of removedImageIds) {
      deleteGarmentImage(mode, oldId);
    }
    setEditorState({ open: false, item: null, initialSide: 'front' });
  };

  const handleSaveBatch = async (
    newItems: GarmentItem[],
    opts?: { autoWash?: boolean }
  ) => {
    const newBrands = Array.from(
      new Set([
        ...newItems
          .map((i) => i.brand)
          .filter((b) => b && b !== '未填品牌' && !presetBrandNameSet.has(b.toLowerCase())),
        ...catalog.customBrands,
      ])
    );
    const newLocs = Array.from(
      new Set([
        ...newItems.map((i) => i.storageLocation).filter(Boolean),
        ...(catalog.customLocations ?? []),
      ])
    );
    await persistCatalog(
      {
        ...catalog,
        items: [...newItems, ...catalog.items],
        customBrands: newBrands,
        customLocations: newLocs,
      },
      `已批量收入 ${newItems.length} 件衣物至衣橱`
    );
    if (opts?.autoWash && mode === 'cloud' && newItems.length > 0) {
      await handleBatchWashItems(newItems);
    }
  };

  const handleReorderItems = async (
    nextItems: GarmentItem[],
    msg = '已保存衣橱排序并同步云端'
  ) => {
    await persistCatalog({ ...catalog, items: nextItems }, msg);
  };

  const handleQuickStatusChange = async (item: GarmentItem, nextStatus: GarmentStatus) => {
    const now = new Date().toISOString();
    const nextItems = catalog.items.map((x) =>
      x.id === item.id ? { ...x, status: nextStatus, updatedAt: now } : x
    );
    await persistCatalog(
      { ...catalog, items: nextItems },
      `「${item.subCategory}」已更新为：${STATUS_MAP[nextStatus].label}`
    );
  };

  const handleBatchUpdateItems = async (
    itemIds: string[],
    patch: Partial<Pick<GarmentItem, 'status' | 'storageLocation'>>,
    msg: string
  ) => {
    const idSet = new Set(itemIds);
    const now = new Date().toISOString();
    const nextItems = catalog.items.map((x) =>
      idSet.has(x.id) ? { ...x, ...patch, updatedAt: now } : x
    );
    await persistCatalog({ ...catalog, items: nextItems }, msg);
  };

  /** V2.3 首页衣橱批量删除（单次 KV 写 + 同步回收全部正反面图片） */
  const handleBatchDeleteItems = async (itemIds: string[]) => {
    if (!mode || itemIds.length === 0) return;
    const idSet = new Set(itemIds);
    const removed = catalog.items.filter((x) => idSet.has(x.id));
    if (removed.length === 0) return;
    const nextItems = catalog.items.filter((x) => !idSet.has(x.id));
    const cleanSlots: OutfitSlots = { ...slots };
    const cleanUpper = getUpperLayers(cleanSlots).filter((id) => !idSet.has(id));
    const updatedSlots = withUpperLayers(cleanSlots, cleanUpper);
    (['bottom', 'socks', 'shoes', 'scarf_hat', 'bag_acc', 'innerwear'] as const).forEach((k) => {
      if (updatedSlots[k] && idSet.has(updatedSlots[k]!)) delete updatedSlots[k];
    });
    setSlots(updatedSlots);
    setPlacements((prev) => prev.filter((p) => !idSet.has(p.itemId)));
    await persistCatalog({ ...catalog, items: nextItems }, `已批量删除 ${removed.length} 件衣物`);
    for (const it of removed) {
      deleteGarmentImage(mode, it.frontImageId);
      if (it.backImageId) deleteGarmentImage(mode, it.backImageId);
    }
  };

  /** V2.3 批量排队派电脑 Antigravity 洗棚拍图 + 去吊牌 + 自动识图填品牌/颜色 */
  const handleBatchWashItems = async (targetItems: GarmentItem[]) => {
    if (mode !== 'cloud') {
      showToast('请先切换到 Cloudflare 云同步模式再批量派单洗图');
      return;
    }
    if (targetItems.length === 0) return;
    let queued = 0;
    for (const item of targetItems) {
      try {
        const res = await enqueueRenderJob({
          kind: 'garment_wash',
          garmentId: item.id,
          garmentName: `${item.name}(正面)`,
          garmentSide: 'front',
          sourceImageId: item.frontImageId,
          customNote: '彻底去除衣服上的纸质吊牌与挂绳，去除衣架、防盗扣及电商水印文字，整理平顺自然',
          autoFillMeta: true,
        });
        prevJobStatusRef.current.set(res.job.id, res.job.status);
        if (!res.deduplicated) queued++;
      } catch {
        // 单件异常不阻断其余排队
      }
    }
    await refreshRenderJobs();
    showToast(
      queued > 0
        ? `已将 ${queued} 件衣物排入电脑修图识图队列，Antigravity 将逐件洗净回传！`
        : '所选衣物均已在修图队列中，请稍候…'
    );
  };

  const handleSavePackingLists = async (nextLists: PackingList[], msg?: string) => {
    await persistCatalog({ ...catalog, packingLists: nextLists }, msg);
  };

  const handleDeleteGarment = (item: GarmentItem) => {
    if (!mode) return;
    setDeleteConfirmItem(item);
  };

  const handleConfirmDeleteGarment = async () => {
    if (!mode || !deleteConfirmItem) return;
    const item = deleteConfirmItem;
    setDeletingItem(true);
    try {
      const nextItems = catalog.items.filter((x) => x.id !== item.id);
      const cleanSlots: OutfitSlots = { ...slots };
      const cleanUpper = getUpperLayers(cleanSlots).filter((id) => id !== item.id);
      const updatedSlots = withUpperLayers(cleanSlots, cleanUpper);
      (['bottom', 'socks', 'shoes', 'scarf_hat', 'bag_acc', 'innerwear'] as const).forEach((k) => {
        if (updatedSlots[k] === item.id) delete updatedSlots[k];
      });
      setSlots(updatedSlots);
      setPlacements((prev) => prev.filter((p) => p.itemId !== item.id));
      await persistCatalog({ ...catalog, items: nextItems }, `已删除「${item.name}」`);
      deleteGarmentImage(mode, item.frontImageId);
      if (item.backImageId) deleteGarmentImage(mode, item.backImageId);
      setDeleteConfirmItem(null);
    } finally {
      setDeletingItem(false);
    }
  };

  const handleQuickWearItem = async (item: GarmentItem) => {
    const now = new Date().toISOString();
    const nextItems = catalog.items.map((x) =>
      x.id === item.id
        ? { ...x, wearCount: (x.wearCount || 0) + 1, lastWornAt: now, updatedAt: now }
        : x
    );
    await persistCatalog(
      { ...catalog, items: nextItems },
      `「${item.name}」穿着次数 +1（累计 ${(item.wearCount || 0) + 1} 次）`
    );
  };

  const handleTryOnStudio = (item: GarmentItem) => {
    let nextSlots: OutfitSlots;
    if (item.category === 'top' || item.category === 'outerwear') {
      const prevUpper = getUpperLayers(slots);
      const nextUpper = prevUpper.includes(item.id) ? prevUpper : [...prevUpper, item.id];
      const byId = new Map(catalog.items.map((x) => [x.id, x]));
      nextSlots = withUpperLayers(slots, nextUpper, byId);
    } else {
      const slotKey = item.category as Exclude<keyof OutfitSlots, 'upperLayers'>;
      nextSlots = { ...slots, [slotKey]: item.id };
    }
    setSlots(nextSlots);
    setPlacements(buildDefaultPlacements(nextSlots));
    setActiveTab('studio');
    showToast(`已将「${item.subCategory}」叠穿加入 AI 试穿工坊`);
  };

  const handleSeedDemo = async () => {
    if (!mode) return;
    const demoItems = await createDemoGarmentItems(mode);
    const nextCatalog: WardrobeCatalog = {
      ...catalog,
      items: [...demoItems, ...catalog.items],
    };
    await persistCatalog(nextCatalog, '已载入 7 件全品类双面样衣（含中筒袜与羊绒围巾）！');
    const demoSlots: OutfitSlots = {
      outerwear: demoItems.find((i) => i.category === 'outerwear')?.id,
      top: demoItems.find((i) => i.category === 'top')?.id,
      bottom: demoItems.find((i) => i.category === 'bottom')?.id,
      socks: demoItems.find((i) => i.category === 'socks')?.id,
      shoes: demoItems.find((i) => i.category === 'shoes')?.id,
      scarf_hat: demoItems.find((i) => i.category === 'scarf_hat')?.id,
      bag_acc: demoItems.find((i) => i.category === 'bag_acc')?.id,
    };
    setSlots(demoSlots);
    setPlacements(buildDefaultPlacements(demoSlots));
    setActiveTab('studio');
  };

  const handleChangeSlots = (nextSlots: OutfitSlots, autoRebuild = true) => {
    setSlots(nextSlots);
    if (autoRebuild) {
      setPlacements(buildDefaultPlacements(nextSlots));
    }
  };

  const handleSaveOutfit = async (record: OutfitRecord) => {
    await persistCatalog(
      { ...catalog, outfits: [record, ...catalog.outfits] },
      `已保存穿搭「${record.name}」`
    );
  };

  const handleUpdateOutfit = async (updated: OutfitRecord) => {
    await persistCatalog(
      {
        ...catalog,
        outfits: catalog.outfits.map((o) => (o.id === updated.id ? updated : o)),
      },
      `已更新穿搭「${updated.name}」`
    );
  };

  const handleDeleteOutfit = async (id: string) => {
    const target = catalog.outfits.find((o) => o.id === id);
    await persistCatalog(
      { ...catalog, outfits: catalog.outfits.filter((o) => o.id !== id) },
      '已删除穿搭方案'
    );
    if (mode && target?.tryOnImageId) {
      deleteGarmentImage(mode, target.tryOnImageId);
    }
  };

  /** 将 AI 试穿成品图压缩上传至云端 KV，并绑定/新建对应 Lookbook 方案以供跨设备零算力秒复用 */
  const handleSaveTryOnToCloud = async (
    blob: Blob,
    targetSlots: OutfitSlots,
    caption?: string
  ) => {
    if (!mode) return;
    const up = await uploadGarmentImage(mode, blob);
    const sigOf = (s: OutfitSlots) => computeSlotsSignature(s);
    const targetSig = sigOf(targetSlots);
    const existing = catalog.outfits.find((o) => sigOf(o.slots) === targetSig);

    if (existing) {
      const oldImgId = existing.tryOnImageId;
      const nextOutfits = catalog.outfits.map((o) =>
        o.id === existing.id
          ? {
              ...o,
              tryOnImageId: up.id,
              tryOnImageSize: up.size,
              tryOnCaption: caption || o.tryOnCaption,
            }
          : o
      );
      await persistCatalog(
        { ...catalog, outfits: nextOutfits },
        `已将试穿大片同步到云端「${existing.name}」，手机电脑均可秒看`
      );
      if (oldImgId && oldImgId !== up.id) {
        deleteGarmentImage(mode, oldImgId);
      }
      return;
    }

    const slotItems = getAllSelectedItemIds(targetSlots)
      .map((id) => catalog.items.find((i) => i.id === id))
      .filter((x): x is GarmentItem => Boolean(x));
    const seasonSet = new Set(slotItems.flatMap((i) => i.seasons));
    const autoName =
      slotItems
        .slice(0, 2)
        .map((i) => i.subCategory)
        .join(' + ') || `AI 试穿穿搭 ${new Date().toLocaleDateString('zh-CN')}`;

    const newRecord: OutfitRecord = {
      id: `look_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      name: `${autoName} · AI试穿`,
      occasion: '日常通勤',
      seasons: seasonSet.size ? Array.from(seasonSet) : ['spring', 'autumn'],
      slots: { ...targetSlots },
      placements: buildDefaultPlacements(targetSlots),
      tryOnImageId: up.id,
      tryOnImageSize: up.size,
      tryOnCaption: caption,
      createdAt: new Date().toISOString(),
    };
    await persistCatalog(
      { ...catalog, outfits: [newRecord, ...catalog.outfits] },
      `已保存「${newRecord.name}」及高清试穿大片到云端 Lookbook`
    );
  };

  const handleDeleteWearLog = async (id: string) => {
    const removed = catalog.wearLogs.find((w) => w.id === id);
    const nextLogs = catalog.wearLogs.filter((w) => w.id !== id);
    let nextItems = catalog.items;
    if (removed && removed.itemIds.length > 0) {
      const decSet = new Set(removed.itemIds);
      nextItems = catalog.items.map((item) =>
        decSet.has(item.id)
          ? { ...item, wearCount: Math.max(0, (item.wearCount || 0) - 1) }
          : item
      );
    }
    await persistCatalog(
      { ...catalog, items: nextItems, wearLogs: nextLogs },
      '已删除穿衣日记并同步校准穿着次数'
    );
  };

  /** V2.1 编辑已有穿衣日记（改日期/天气/备注/增删衣服）或补记一条新日记，自动校准穿着次数并按日期倒序排列 */
  const handleSaveWearLog = async (entry: WearLogEntry) => {
    const existing = catalog.wearLogs.find((w) => w.id === entry.id);
    const prevIds = new Set(existing?.itemIds ?? []);
    const nextIds = new Set(entry.itemIds);

    const nextLogs = (
      existing
        ? catalog.wearLogs.map((w) => (w.id === entry.id ? entry : w))
        : [entry, ...catalog.wearLogs]
    )
      .slice()
      .sort((a, b) => {
        const dateDiff = b.date.localeCompare(a.date);
        if (dateDiff !== 0) return dateDiff;
        return b.createdAt.localeCompare(a.createdAt);
      })
      .slice(0, 120);

    const nextItems = catalog.items.map((item) => {
      const wasIn = prevIds.has(item.id);
      const nowIn = nextIds.has(item.id);
      if (!wasIn && !nowIn) return item;
      const delta = (nowIn ? 1 : 0) - (wasIn ? 1 : 0);
      const latestLog = nextLogs.find((l) => l.itemIds.includes(item.id));
      return {
        ...item,
        wearCount: Math.max(0, (item.wearCount || 0) + delta),
        lastWornAt: latestLog ? `${latestLog.date}T12:00:00.000Z` : item.lastWornAt,
      };
    });

    await persistCatalog(
      { ...catalog, items: nextItems, wearLogs: nextLogs },
      existing ? `已更新 ${entry.date} 的穿衣日记` : `已补记 ${entry.date} 的穿衣日记`
    );
  };

  const handleMarkWornToday = async (itemIds: string[], currentSlots: OutfitSlots) => {
    const now = new Date().toISOString();
    const today = new Date().toISOString().slice(0, 10);
    const idSet = new Set(itemIds);
    const nextItems = catalog.items.map((item) =>
      idSet.has(item.id)
        ? { ...item, wearCount: (item.wearCount || 0) + 1, lastWornAt: now }
        : item
    );
    const logEntry: WearLogEntry = {
      id: `wear_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      date: today,
      slots: { ...currentSlots },
      itemIds: [...itemIds],
      weatherSummary: weather ? `${weather.city} ${weather.temp}°C ${weather.weatherLabel}` : undefined,
      createdAt: now,
    };
    await persistCatalog(
      { ...catalog, items: nextItems, wearLogs: [logEntry, ...catalog.wearLogs].slice(0, 120) },
      `已记录今日穿着（${itemIds.length} 件）并同步至穿衣日记`
    );
  };

  const handleUpdatePreferences = async (patch: Partial<WardrobeCatalog['preferences']>) => {
    await persistCatalog({
      ...catalog,
      preferences: { ...catalog.preferences, ...patch },
    });
  };

  /** 上传或替换云端本人全身参考照（存入私人 KV 供电脑 Antigravity 画试穿时拉取） */
  const handleUploadCloudAvatar = async (blob: Blob) => {
    if (!mode) return;
    const oldId = catalog.preferences.avatarImageId;
    const up = await uploadGarmentImage(mode, blob);
    await persistCatalog(
      {
        ...catalog,
        preferences: {
          ...catalog.preferences,
          avatarImageId: up.id,
          avatarSize: up.size,
        },
      },
      '本人全身参考照已存入私人云端，电脑画试穿时自动参考'
    );
    if (oldId && oldId !== up.id) {
      deleteGarmentImage(mode, oldId);
    }
  };

  const handleClearCloudAvatar = async () => {
    if (!mode) return;
    const oldId = catalog.preferences.avatarImageId;
    await persistCatalog(
      {
        ...catalog,
        preferences: {
          ...catalog.preferences,
          avatarImageId: undefined,
          avatarSize: undefined,
        },
      },
      '已清除云端本人参考照'
    );
    if (oldId) deleteGarmentImage(mode, oldId);
  };

  /** 一键派单给电脑 Antigravity 画整套真实试穿大片（自动确保穿搭已入库） */
  const handleDispatchOutfitTryOn = async (opts: {
    slots: OutfitSlots;
    outfit?: OutfitRecord;
    viewMode?: TryOnViewMode;
    scene?: TryOnSceneMode;
    customNote?: string;
  }) => {
    if (mode !== 'cloud') {
      showToast('请先切换到 Cloudflare 云同步模式再派单给电脑');
      return;
    }
    const sigOf = (s: OutfitSlots) => computeSlotsSignature(s);
    const targetSig = sigOf(opts.slots);
    let targetOutfit =
      opts.outfit || catalog.outfits.find((o) => sigOf(o.slots) === targetSig) || null;

    if (!targetOutfit) {
      const slotItems = getAllSelectedItemIds(opts.slots)
        .map((id) => catalog.items.find((i) => i.id === id))
        .filter((x): x is GarmentItem => Boolean(x));
      if (slotItems.length === 0) {
        showToast('请先至少选 1 件单品');
        return;
      }
      const seasonSet = new Set(slotItems.flatMap((i) => i.seasons));
      const autoName =
        slotItems
          .slice(0, 2)
          .map((i) => i.subCategory)
          .join(' + ') || `AI 试穿穿搭 ${new Date().toLocaleDateString('zh-CN')}`;
      targetOutfit = {
        id: `look_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
        name: autoName,
        occasion: '日常通勤',
        seasons: seasonSet.size ? Array.from(seasonSet) : ['spring', 'autumn'],
        slots: { ...opts.slots },
        placements: buildDefaultPlacements(opts.slots),
        note: opts.customNote,
        createdAt: new Date().toISOString(),
      };
      await persistCatalog({
        ...catalog,
        outfits: [targetOutfit, ...catalog.outfits],
      });
    }

    const res = await enqueueRenderJob({
      kind: 'outfit_tryon',
      outfitId: targetOutfit.id,
      outfitName: targetOutfit.name,
      slots: targetOutfit.slots,
      viewMode: opts.viewMode || 'front',
      scene: opts.scene || 'editorial_warm',
      customNote: opts.customNote,
    });
    prevJobStatusRef.current.set(res.job.id, res.job.status);
    await refreshRenderJobs();
    showToast(
      res.deduplicated
        ? `「${targetOutfit.name}」已在绘制队列中，请稍候…`
        : bridgeOnline
          ? `已派单给电脑 Antigravity 绘制「${targetOutfit.name}」，完成后自动传回！`
          : `已加入云端队列：待电脑启动 Antigravity 后自动画完「${targetOutfit.name}」并回传！`
    );
  };

  /** 一键派单给电脑 Antigravity 将单件实拍修图/洗成高定纯白棚拍透明 WebP 并可选自动识别填充属性 */
  const handleDispatchGarmentWash = async (
    item: GarmentItem,
    side: 'front' | 'back' = 'front',
    opts?: { customNote?: string; autoFillMeta?: boolean }
  ) => {
    if (mode !== 'cloud') {
      showToast('请先切换到 Cloudflare 云同步模式再派单洗图');
      return;
    }
    const sourceImageId =
      side === 'back' && item.backImageId ? item.backImageId : item.frontImageId;
    const res = await enqueueRenderJob({
      kind: 'garment_wash',
      garmentId: item.id,
      garmentName: `${item.name}(${side === 'back' ? '背面' : '正面'})`,
      garmentSide: side,
      sourceImageId,
      customNote: opts?.customNote,
      autoFillMeta: opts?.autoFillMeta !== false,
    });
    prevJobStatusRef.current.set(res.job.id, res.job.status);
    await refreshRenderJobs();
    showToast(
      res.deduplicated
        ? `「${item.name}」已在修图洗图队列中`
        : bridgeOnline
          ? `已派单给电脑修图「${item.name}」${opts?.autoFillMeta !== false ? '并自动识图填标签' : ''}，完成后自动刷新！`
          : `已加入云端修图队列：电脑开机启动 Antigravity 后自动修完回传！`
    );
  };

  /** V2.1 一键派单给电脑 Antigravity 私人造型师，免 API Key 结合衣橱与天气生成定制搭配方案 */
  const handleDispatchStylistAdvice = async (opts: { prompt: string; occasion: string }) => {
    if (mode !== 'cloud') {
      showToast('请先切换到 Cloudflare 云同步模式再使用电脑 Antigravity 造型师');
      return;
    }
    const weatherText = weather
      ? `${weather.city} ${weather.temp}°C ${weather.weatherLabel}（体感 ${weather.apparentTemp}°C，${weather.tempMin}°~${weather.tempMax}°，降水 ${weather.precipProb}%）`
      : undefined;
    const res = await enqueueRenderJob({
      kind: 'stylist_advice',
      stylistPrompt: opts.prompt,
      stylistOccasion: opts.occasion,
      stylistWeather: weatherText,
    });
    prevJobStatusRef.current.set(res.job.id, res.job.status);
    await refreshRenderJobs();
    showToast(
      res.deduplicated
        ? '电脑 Antigravity 造型师正在为你构思搭配方案，请稍候…'
        : bridgeOnline
          ? '已派单给电脑 Antigravity 私人造型师，约 15–25 秒自动返回方案！'
          : '已加入云端队列：待电脑启动 Antigravity 桥接后自动生成造型方案！'
    );
  };

  const handleCancelRenderJob = async (jobId: string) => {
    await cancelRenderJob(jobId);
    prevJobStatusRef.current.delete(jobId);
    await refreshRenderJobs();
    showToast('已取消该云端画图任务');
  };

  const handleLogout = async () => {
    await logoutCloud();
    setCloudAuthenticated(false);
    setMode(null);
    setSettingsOpen(false);
    showToast('已安全退出云端登录');
  };

  if (booting) {
    return (
      <div className="boot-screen">
        <Loader2 size={26} className="spin" />
        <span>正在连接 Atelier 私人衣橱…</span>
      </div>
    );
  }

  if (!mode) {
    return (
      <AuthGate
        cloudAvailable={cloudAvailable}
        initialized={cloudInitialized}
        onAuthenticated={() => {
          setCloudInitialized(true);
          setCloudAuthenticated(true);
          localStorage.setItem('atelier_preferred_mode', 'cloud');
          setMode('cloud');
        }}
        onUseLocalMode={() => {
          localStorage.setItem('atelier_preferred_mode', 'local');
          setMode('local');
        }}
      />
    );
  }

  const isDark = catalog.preferences.theme === 'dark';

  const navItems: { key: TabKey; label: string; mobileLabel: string; icon: React.ReactNode; badge?: number }[] = [
    { key: 'closet', label: '衣橱', mobileLabel: '衣橱', icon: <Shirt size={16} /> },
    { key: 'studio', label: 'AI 试穿穿搭', mobileLabel: 'AI穿搭', icon: <Layers size={16} /> },
    { key: 'suggest', label: '穿搭建议', mobileLabel: '推荐', icon: <Sparkles size={16} /> },
    {
      key: 'manager',
      label: '衣物管家',
      mobileLabel: '管家',
      icon: <ClipboardList size={16} />,
      badge: laundryBadge > 0 ? laundryBadge : undefined,
    },
  ];

  return (
    <MotionConfig reducedMotion="user">
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-bar-inner">
          <div className="brand-lockup" onClick={() => setActiveTab('closet')}>
            <img src="/icon.svg" alt="Atelier" className="brand-icon" />
            <div>
              <div className="brand-name">ATELIER</div>
              <div className="brand-sub hide-xs">全衣物管家 · AI 实穿穿搭助手</div>
            </div>
          </div>

          <nav className="desktop-nav" aria-label="主导航">
            {navItems.map((nav) => {
              const active = activeTab === nav.key;
              return (
                <button
                  key={nav.key}
                  type="button"
                  className={`nav-link ${active ? 'active' : ''}`}
                  onClick={() => setActiveTab(nav.key)}
                >
                  {active && (
                    <motion.span
                      layoutId="desktopNavPill"
                      className="nav-active-pill"
                      transition={SPRING_SNAPPY}
                    />
                  )}
                  <span className="nav-link-content">
                    {nav.icon}
                    <span>{nav.label}</span>
                    {nav.badge && <span className="nav-dot-badge">{nav.badge}</span>}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="top-actions">
            {activeRenderJobCount > 0 && (
              <button
                type="button"
                className="sync-chip sync-chip-busy"
                onClick={() => setActiveTab('studio')}
                title="电脑 Antigravity 正在处理云端画图队列，点击查看"
              >
                <Laptop size={13} />
                <span>绘图中 ({activeRenderJobCount})</span>
              </button>
            )}

            <span className="sync-chip" title={mode === 'cloud' ? 'Cloudflare KV 云同步' : '本机存储'}>
              {syncing ? (
                <Loader2 size={13} className="spin" />
              ) : mode === 'cloud' ? (
                <Cloud size={13} />
              ) : (
                <HardDrive size={13} />
              )}
              <span className="hide-xs">{syncing ? '同步中' : mode === 'cloud' ? 'KV 云同步' : '本机模式'}</span>
            </span>

            <button
              type="button"
              className="btn btn-sm hide-xs"
              onClick={() => setBatchOpen(true)}
              title="批量多图极速抠图入库"
            >
              <Images size={14} /> 批量导入
            </button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              className="btn btn-primary btn-sm btn-shimmer hide-xs"
              onClick={() => setEditorState({ open: true, item: null, initialSide: 'front' })}
            >
              <Plus size={15} /> 录入衣物
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              className="icon-btn"
              onClick={() => handleUpdatePreferences({ theme: isDark ? 'light' : 'dark' })}
              title={isDark ? '切换杂志奶油白' : '切换暗黑棚拍'}
              aria-label="切换明暗主题"
            >
              {isDark ? <Sun size={17} /> : <Moon size={17} />}
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              className="icon-btn"
              onClick={() => setSettingsOpen(true)}
              title="设置与 KV 空间"
              aria-label="衣橱设置"
            >
              <Settings size={17} />
            </motion.button>
          </div>
        </div>
      </header>

      <main className="main-container">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
          >
          {activeTab === 'closet' && (
            <ClosetView
              mode={mode}
              items={catalog.items}
              outfits={catalog.outfits}
              knownLocations={knownLocations}
              renderJobs={renderJobs}
              onAddNew={() => setEditorState({ open: true, item: null, initialSide: 'front' })}
              onBatchImport={() => setBatchOpen(true)}
              onEdit={(item, initialSide = 'front') =>
                setEditorState({ open: true, item, initialSide })
              }
              onDelete={handleDeleteGarment}
              onTryOn={handleTryOnStudio}
              onReorderItems={handleReorderItems}
              onQuickStatusChange={handleQuickStatusChange}
              onQuickWearItem={handleQuickWearItem}
              onBatchUpdateItems={handleBatchUpdateItems}
              onBatchDeleteItems={handleBatchDeleteItems}
              onBatchWashItems={handleBatchWashItems}
              onDispatchGarmentWash={handleDispatchGarmentWash}
              onCancelRenderJob={handleCancelRenderJob}
              onSeedDemo={handleSeedDemo}
            />
          )}

          {activeTab === 'studio' && (
            <StylingStudio
              mode={mode}
              bodyShape={catalog.preferences.bodyShape}
              preferences={catalog.preferences}
              items={catalog.items}
              outfits={catalog.outfits}
              slots={slots}
              placements={placements}
              renderJobs={renderJobs}
              bridgeConfigured={bridgeConfigured}
              bridgeOnline={bridgeOnline}
              onChangeSlots={handleChangeSlots}
              onChangePlacements={setPlacements}
              onSaveOutfit={handleSaveOutfit}
              onDispatchOutfitTryOn={handleDispatchOutfitTryOn}
              onCancelRenderJob={handleCancelRenderJob}
              onSaveTryOnToCloud={handleSaveTryOnToCloud}
              onUploadCloudAvatar={handleUploadCloudAvatar}
              onClearCloudAvatar={handleClearCloudAvatar}
              onRefreshBridgeStatus={refreshRenderJobs}
              onMarkWornToday={handleMarkWornToday}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}

          {activeTab === 'suggest' && (
            <SuggestionsView
              mode={mode}
              items={catalog.items}
              outfits={catalog.outfits}
              wearLogs={catalog.wearLogs}
              weather={weather}
              aiSettings={aiSettings}
              renderJobs={renderJobs}
              bridgeOnline={bridgeOnline}
              onRefreshWeather={refreshWeather}
              onApplySlotsToStudio={(nextSlots, outfit) => {
                setSlots(nextSlots);
                setPlacements(outfit?.placements ?? buildDefaultPlacements(nextSlots));
                setActiveTab('studio');
                showToast('已载入至 AI 试穿工坊');
              }}
              onDispatchOutfitTryOn={handleDispatchOutfitTryOn}
              onDispatchStylistAdvice={handleDispatchStylistAdvice}
              onCancelRenderJob={handleCancelRenderJob}
              onUpdateOutfit={handleUpdateOutfit}
              onDeleteOutfit={handleDeleteOutfit}
              onMarkWornToday={handleMarkWornToday}
              onSaveWearLog={handleSaveWearLog}
              onDeleteWearLog={handleDeleteWearLog}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}

          {activeTab === 'manager' && (
            <Suspense
              fallback={
                <div className="lazy-view-fallback">
                  <Loader2 size={20} className="spin" />
                  <span>正在加载衣物管家…</span>
                </div>
              }
            >
              <ManagerView
                mode={mode}
                items={catalog.items}
                packingLists={catalog.packingLists}
                hiddenBrandIds={hiddenBrandIds}
                customBrands={customBrands}
                onEditItem={(item) => setEditorState({ open: true, item, initialSide: 'front' })}
                onQuickStatusChange={handleQuickStatusChange}
                onBatchUpdateItems={handleBatchUpdateItems}
                onSavePackingLists={handleSavePackingLists}
                onHidePresetBrand={handleHidePresetBrand}
                onRestorePresetBrand={handleRestorePresetBrand}
                onRestoreAllBrands={handleRestoreAllBrands}
                onDeleteCustomBrand={handleDeleteCustomBrand}
              />
            </Suspense>
          )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* 手机端悬浮毛玻璃灵动岛 Dock 导航栏 */}
      <nav className="mobile-bottom-nav" aria-label="移动端主导航">
        <div className="mobile-dock-inner">
          {navItems.slice(0, 2).map((nav) => {
            const active = activeTab === nav.key;
            return (
              <button
                key={nav.key}
                type="button"
                className={`mob-tab ${active ? 'active' : ''}`}
                onClick={() => setActiveTab(nav.key)}
              >
                {active && (
                  <motion.span
                    layoutId="mobileDockPill"
                    className="mob-active-bg"
                    transition={SPRING_SNAPPY}
                  />
                )}
                <span className="mob-tab-inner">
                  {nav.icon}
                  <span>{nav.mobileLabel}</span>
                </span>
              </button>
            );
          })}

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            className="mob-tab mob-fab btn-shimmer"
            onClick={() => setEditorState({ open: true, item: null, initialSide: 'front' })}
            aria-label="录入衣物"
          >
            <Plus size={22} strokeWidth={2.4} />
          </motion.button>

          {navItems.slice(2).map((nav) => {
            const active = activeTab === nav.key;
            return (
              <button
                key={nav.key}
                type="button"
                className={`mob-tab ${active ? 'active' : ''}`}
                onClick={() => setActiveTab(nav.key)}
              >
                {active && (
                  <motion.span
                    layoutId="mobileDockPill"
                    className="mob-active-bg"
                    transition={SPRING_SNAPPY}
                  />
                )}
                <span className="mob-tab-inner">
                  <span className="mob-icon-wrap">
                    {nav.icon}
                    {nav.badge && <i className="mob-dot-badge">{nav.badge}</i>}
                  </span>
                  <span>{nav.mobileLabel}</span>
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <AnimatePresence>
        {editorState.open && (
          <Suspense fallback={null}>
            <CutoutEditorModal
              key="cutout-editor"
              mode={mode}
              aiSettings={aiSettings}
              existingItem={editorState.item}
              customBrands={customBrands}
              hiddenBrandIds={hiddenBrandIds}
              knownLocations={knownLocations}
              initialSide={editorState.initialSide}
              onClose={() => setEditorState({ open: false, item: null, initialSide: 'front' })}
              onSave={handleSaveGarment}
              onDispatchGarmentWash={handleDispatchGarmentWash}
              onHidePresetBrand={handleHidePresetBrand}
              onRestorePresetBrand={handleRestorePresetBrand}
              onRestoreAllBrands={handleRestoreAllBrands}
              onDeleteCustomBrand={handleDeleteCustomBrand}
            />
          </Suspense>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {batchOpen && (
          <Suspense fallback={null}>
            <BatchImportModal
              key="batch-import"
              mode={mode}
              customBrands={customBrands}
              hiddenBrandIds={hiddenBrandIds}
              knownLocations={knownLocations}
              onClose={() => setBatchOpen(false)}
              onSaveBatch={handleSaveBatch}
            />
          </Suspense>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {settingsOpen && (
          <Suspense fallback={null}>
            <SettingsModal
              key="settings-modal"
              mode={mode}
              catalog={catalog}
              aiSettings={aiSettings}
              renderJobs={renderJobs}
              bridgeConfigured={bridgeConfigured}
              bridgeOnline={bridgeOnline}
              bridgeLastSeenAt={bridgeLastSeenAt}
              onClose={() => setSettingsOpen(false)}
              onUpdatePreferences={handleUpdatePreferences}
              onUpdateAiSettings={setAiSettings}
              onUploadCloudAvatar={handleUploadCloudAvatar}
              onClearCloudAvatar={handleClearCloudAvatar}
              onRefreshBridgeStatus={refreshRenderJobs}
              onImportedCatalog={(next) => {
                setCatalog(next);
                showToast('备份已成功导入');
              }}
              onSwitchMode={(nextMode) => {
                setSettingsOpen(false);
                if (nextMode === 'cloud' && !cloudAuthenticated) {
                  setMode(null);
                } else {
                  setMode(nextMode);
                }
              }}
              onLogout={handleLogout}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* V2.2 高定 Motion 删除确认弹框（替代浏览器原生 window.confirm） */}
      <AnimatePresence>
        {deleteConfirmItem && (
          <MotionModal
            size="sm"
            onClose={() => !deletingItem && setDeleteConfirmItem(null)}
          >
            <div className="modal-header">
              <div>
                <h3>确认删除这件衣物？</h3>
                <p className="muted-xs">删除后图片与档案将从云端/本机移除，不可撤销</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                disabled={deletingItem}
                onClick={() => setDeleteConfirmItem(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="wash-modal-preview">
                <div className="wash-modal-thumb">
                  <GarmentImage
                    mode={mode}
                    imageId={deleteConfirmItem.frontImageId}
                    alt={deleteConfirmItem.name}
                  />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{deleteConfirmItem.name}</div>
                  <div className="muted-xs mt-4">
                    {deleteConfirmItem.brand} · {deleteConfirmItem.subCategory} · 穿{' '}
                    {deleteConfirmItem.wearCount} 次
                  </div>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn"
                disabled={deletingItem}
                onClick={() => setDeleteConfirmItem(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-danger-solid"
                disabled={deletingItem}
                onClick={handleConfirmDeleteGarment}
              >
                {deletingItem ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />}
                <span>{deletingItem ? '正在删除…' : '确认删除'}</span>
              </button>
            </div>
          </MotionModal>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast}
            className="toast-pill"
            initial={{ opacity: 0, y: 20, x: '-50%', scale: 0.94 }}
            animate={{ opacity: 1, y: 0, x: '-50%', scale: 1 }}
            exit={{ opacity: 0, y: 12, x: '-50%', scale: 0.94 }}
            transition={SPRING_SNAPPY}
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
};

export default App;
