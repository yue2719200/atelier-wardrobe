import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  Box,
  ClipboardList,
  Cloud,
  HardDrive,
  Images,
  Loader2,
  Moon,
  Plus,
  Settings,
  Shirt,
  Sparkles,
  Sun,
} from 'lucide-react';
import type {
  AiSettings,
  BodyShapeKey,
  CanvasPlacement,
  GarmentItem,
  GarmentStatus,
  GeminiSettings,
  OutfitRecord,
  OutfitSlots,
  PackingList,
  StorageMode,
  WardrobeCatalog,
  WearLogEntry,
  WeatherInfo,
} from './types';
import { STATUS_MAP } from './data/taxonomy';
import { BRAND_BY_ID, BRAND_CATALOG } from './data/brands';
import {
  checkAuthStatus,
  createEmptyCatalog,
  deleteGarmentImage,
  fetchWeather,
  loadAiSettings,
  loadCatalog,
  loadGeminiSettings,
  logoutCloud,
  saveCatalog,
  uploadGarmentImage,
} from './lib/storage';
import { createDemoGarmentItems } from './lib/demoSamples';
import { AuthGate } from './components/AuthGate';
import { ClosetView } from './components/ClosetView';
import { buildDefaultPlacements, StylingStudio } from './components/StylingStudio';
import { SuggestionsView } from './components/SuggestionsView';
import { ManagerView } from './components/ManagerView';
import { CutoutEditorModal } from './components/CutoutEditorModal';
import { BatchImportModal } from './components/BatchImportModal';
import { SettingsModal } from './components/SettingsModal';
import { EASE_EDITORIAL, SPRING_SNAPPY } from './components/MotionPrimitives';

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
  const [geminiSettings, setGeminiSettings] = useState<GeminiSettings>(() => loadGeminiSettings());

  const [editorState, setEditorState] = useState<{
    open: boolean;
    item: GarmentItem | null;
    initialSide: 'front' | 'back';
  }>({ open: false, item: null, initialSide: 'front' });
  const [batchOpen, setBatchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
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

  const handleSaveBatch = async (newItems: GarmentItem[]) => {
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
  };

  const handleSaveFitAdjust = async (
    itemId: string,
    fitAdjust: { yOffset: number; scale: number }
  ) => {
    const now = new Date().toISOString();
    const nextItems = catalog.items.map((x) =>
      x.id === itemId ? { ...x, fitAdjust, updatedAt: now } : x
    );
    await persistCatalog({ ...catalog, items: nextItems }, '已记住该件在 3D 人台的上身版型位置');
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

  const handleSavePackingLists = async (nextLists: PackingList[], msg?: string) => {
    await persistCatalog({ ...catalog, packingLists: nextLists }, msg);
  };

  const handleDeleteGarment = async (item: GarmentItem) => {
    if (!mode) return;
    if (!window.confirm(`确认从衣橱中删除「${item.name}」？`)) return;
    const nextItems = catalog.items.filter((x) => x.id !== item.id);
    const cleanSlots: OutfitSlots = { ...slots };
    (Object.keys(cleanSlots) as (keyof OutfitSlots)[]).forEach((k) => {
      if (cleanSlots[k] === item.id) delete cleanSlots[k];
    });
    setSlots(cleanSlots);
    setPlacements((prev) => prev.filter((p) => p.itemId !== item.id));
    await persistCatalog({ ...catalog, items: nextItems }, `已删除「${item.name}」`);
    deleteGarmentImage(mode, item.frontImageId);
    if (item.backImageId) deleteGarmentImage(mode, item.backImageId);
  };

  const handleTryOn3D = (item: GarmentItem) => {
    const slotKey = item.category as keyof OutfitSlots;
    const nextSlots: OutfitSlots = { ...slots, [slotKey]: item.id };
    setSlots(nextSlots);
    setPlacements(buildDefaultPlacements(nextSlots));
    setActiveTab('studio');
    showToast(`已将「${item.subCategory}」穿上 3D 试衣台`);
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
    const sigOf = (s: OutfitSlots) =>
      (['outerwear', 'top', 'bottom', 'socks', 'shoes', 'scarf_hat', 'bag_acc'] as const)
        .map((k) => `${k}:${s[k] || ''}`)
        .join('|');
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

    const slotItems = Object.values(targetSlots)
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
    await persistCatalog(
      { ...catalog, wearLogs: catalog.wearLogs.filter((w) => w.id !== id) },
      '已删除穿衣日记'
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
    { key: 'studio', label: '3D 试衣与穿搭', mobileLabel: '3D穿搭', icon: <Box size={16} /> },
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
              <div className="brand-sub hide-xs">全衣物管家 · 3D 穿搭助手</div>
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
              onAddNew={() => setEditorState({ open: true, item: null, initialSide: 'front' })}
              onBatchImport={() => setBatchOpen(true)}
              onEdit={(item, initialSide = 'front') =>
                setEditorState({ open: true, item, initialSide })
              }
              onDelete={handleDeleteGarment}
              onTryOn3D={handleTryOn3D}
              onQuickStatusChange={handleQuickStatusChange}
              onSeedDemo={handleSeedDemo}
            />
          )}

          {activeTab === 'studio' && (
            <StylingStudio
              mode={mode}
              theme={catalog.preferences.theme}
              bodyShape={catalog.preferences.bodyShape}
              items={catalog.items}
              outfits={catalog.outfits}
              slots={slots}
              placements={placements}
              weather={weather}
              geminiSettings={geminiSettings}
              onChangeSlots={handleChangeSlots}
              onChangePlacements={setPlacements}
              onChangeBodyShape={(shape: BodyShapeKey) =>
                handleUpdatePreferences({ bodyShape: shape })
              }
              onSaveOutfit={handleSaveOutfit}
              onSaveTryOnToCloud={handleSaveTryOnToCloud}
              onMarkWornToday={handleMarkWornToday}
              onEditItemBack={(item) =>
                setEditorState({ open: true, item, initialSide: 'back' })
              }
              onSaveFitAdjust={handleSaveFitAdjust}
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
              geminiSettings={geminiSettings}
              onRefreshWeather={refreshWeather}
              onApplySlotsToStudio={(nextSlots, outfit) => {
                setSlots(nextSlots);
                setPlacements(outfit?.placements ?? buildDefaultPlacements(nextSlots));
                setActiveTab('studio');
                showToast('已载入至 3D 试衣台');
              }}
              onDeleteOutfit={handleDeleteOutfit}
              onDeleteWearLog={handleDeleteWearLog}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}

          {activeTab === 'manager' && (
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
          <CutoutEditorModal
            key="cutout-editor"
            mode={mode}
            aiSettings={aiSettings}
            geminiSettings={geminiSettings}
            existingItem={editorState.item}
            customBrands={customBrands}
            hiddenBrandIds={hiddenBrandIds}
            knownLocations={knownLocations}
            initialSide={editorState.initialSide}
            onClose={() => setEditorState({ open: false, item: null, initialSide: 'front' })}
            onSave={handleSaveGarment}
            onHidePresetBrand={handleHidePresetBrand}
            onRestorePresetBrand={handleRestorePresetBrand}
            onRestoreAllBrands={handleRestoreAllBrands}
            onDeleteCustomBrand={handleDeleteCustomBrand}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {batchOpen && (
          <BatchImportModal
            key="batch-import"
            mode={mode}
            customBrands={customBrands}
            hiddenBrandIds={hiddenBrandIds}
            knownLocations={knownLocations}
            onClose={() => setBatchOpen(false)}
            onSaveBatch={handleSaveBatch}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {settingsOpen && (
          <SettingsModal
            key="settings-modal"
            mode={mode}
            catalog={catalog}
            aiSettings={aiSettings}
            geminiSettings={geminiSettings}
            onClose={() => setSettingsOpen(false)}
            onUpdatePreferences={handleUpdatePreferences}
            onUpdateAiSettings={setAiSettings}
            onUpdateGeminiSettings={setGeminiSettings}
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
