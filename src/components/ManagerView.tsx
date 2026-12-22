import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  BarChart3,
  Briefcase,
  CheckCircle2,
  Edit3,
  FolderOpen,
  Lock,
  MapPin,
  PackageCheck,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  WashingMachine,
  X,
} from 'lucide-react';
import type {
  GarmentItem,
  GarmentStatus,
  PackingList,
  PackingListEntry,
  SeasonKey,
  StorageMode,
} from '../types';
import {
  CATEGORIES,
  CATEGORY_MAP,
  GARMENT_STATUSES,
  PRESET_CITIES,
  SEASONS,
  STATUS_MAP,
} from '../data/taxonomy';
import { GarmentImage } from './GarmentImage';
import { BrandLogo } from './BrandLogo';
import { BRAND_CATALOG, BRAND_TIERS } from '../data/brands';
import { AnimatedNumber, EASE_EDITORIAL, SpotlightCard, SPRING_SNAPPY } from './MotionPrimitives';

interface ManagerViewProps {
  mode: StorageMode;
  items: GarmentItem[];
  packingLists: PackingList[];
  hiddenBrandIds: string[];
  customBrands: string[];
  onEditItem: (item: GarmentItem) => void;
  onQuickStatusChange: (item: GarmentItem, nextStatus: GarmentStatus) => Promise<void>;
  onBatchUpdateItems: (
    itemIds: string[],
    patch: Partial<Pick<GarmentItem, 'status' | 'storageLocation'>>,
    msg: string
  ) => Promise<void>;
  onSavePackingLists: (next: PackingList[], msg?: string) => Promise<void>;
  onHidePresetBrand: (brandId: string, brandName: string) => void;
  onRestorePresetBrand: (brandId: string) => void;
  onRestoreAllBrands: () => void;
  onDeleteCustomBrand: (brandName: string) => void;
}

type ManagerSubTab = 'locations' | 'laundry' | 'packing' | 'seasonal' | 'analytics';

export const ManagerView: React.FC<ManagerViewProps> = ({
  mode,
  items,
  packingLists,
  hiddenBrandIds,
  customBrands,
  onEditItem,
  onQuickStatusChange,
  onBatchUpdateItems,
  onSavePackingLists,
  onHidePresetBrand,
  onRestorePresetBrand,
  onRestoreAllBrands,
  onDeleteCustomBrand,
}) => {
  const [subTab, setSubTab] = useState<ManagerSubTab>('locations');
  const [batchSeason, setBatchSeason] = useState<SeasonKey>('summer');
  const [batchLocation, setBatchLocation] = useState('床底换季收纳箱');
  const [busy, setBusy] = useState(false);

  // 新建出差/旅行打包单状态
  const [tripDest, setTripDest] = useState('首尔');
  const [tripDays, setTripDays] = useState(4);
  const [tripOccasion, setTripOccasion] = useState('商务出差');
  const [activePackId, setActivePackId] = useState<string>(packingLists[0]?.id ?? '');
  const [addItemId, setAddItemId] = useState<string>('');
  const [showBrandAtlas, setShowBrandAtlas] = useState(false);
  const [atlasManageMode, setAtlasManageMode] = useState(false);
  const [showHiddenAtlas, setShowHiddenAtlas] = useState(false);

  const hiddenBrandSet = useMemo(() => new Set(hiddenBrandIds), [hiddenBrandIds]);
  const activeAtlasBrands = useMemo(
    () => BRAND_CATALOG.filter((b) => b.id === 'custom' || !hiddenBrandSet.has(b.id)),
    [hiddenBrandSet]
  );
  const hiddenAtlasBrands = useMemo(
    () => BRAND_CATALOG.filter((b) => b.id !== 'custom' && hiddenBrandSet.has(b.id)),
    [hiddenBrandSet]
  );
  const customOnlyBrands = useMemo(() => {
    const presetNames = new Set(BRAND_CATALOG.map((b) => b.name.toLowerCase()));
    return customBrands.filter((cb) => cb && !presetNames.has(cb.toLowerCase()));
  }, [customBrands]);

  const itemsById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const summary = useMemo(() => {
    let totalQty = 0;
    let totalValue = 0;
    let valuedWears = 0;
    let valuedSpend = 0;
    let laundryItems = 0;
    let storedItems = 0;

    for (const it of items) {
      const q = it.quantity || 1;
      totalQty += q;
      if (it.price && it.price > 0) {
        totalValue += it.price * q;
        if (it.wearCount > 0) {
          valuedSpend += it.price;
          valuedWears += it.wearCount;
        }
      }
      if (it.status === 'laundry' || it.status === 'dry_clean') laundryItems++;
      if (it.status === 'stored') storedItems++;
    }

    const avgCpw = valuedWears > 0 ? Math.round(valuedSpend / valuedWears) : 0;
    return { totalQty, totalValue, avgCpw, laundryItems, storedItems };
  }, [items]);

  const locationGroups = useMemo(() => {
    const map = new Map<string, GarmentItem[]>();
    for (const it of items) {
      const loc = it.storageLocation || CATEGORY_MAP[it.category].defaultLocation;
      const arr = map.get(loc) ?? [];
      arr.push(it);
      map.set(loc, arr);
    }
    return Array.from(map.entries()).sort((a, b) => b[1].length - a[1].length);
  }, [items]);

  const laundryList = useMemo(
    () => items.filter((i) => i.status === 'laundry' || i.status === 'dry_clean'),
    [items]
  );

  const seasonBatchTargets = useMemo(
    () =>
      items.filter(
        (i) => i.seasons.includes(batchSeason) && i.seasons.length <= 2 && i.status !== 'retired'
      ),
    [items, batchSeason]
  );

  const dustyItems = useMemo(() => {
    const cutoff = Date.now() - 45 * 24 * 3600 * 1000;
    return items.filter((i) => {
      if (i.status === 'retired' || i.status === 'stored') return false;
      if (i.wearCount === 0) return true;
      if (i.lastWornAt && new Date(i.lastWornAt).getTime() < cutoff) return true;
      return false;
    });
  }, [items]);

  const categoryStats = useMemo(() => {
    const maxCount = Math.max(
      1,
      ...CATEGORIES.map((c) => items.filter((i) => i.category === c.key).length)
    );
    return CATEGORIES.map((c) => {
      const list = items.filter((i) => i.category === c.key);
      const qty = list.reduce((s, i) => s + (i.quantity || 1), 0);
      const spend = list.reduce((s, i) => s + (i.price ? i.price * (i.quantity || 1) : 0), 0);
      return {
        meta: c,
        skuCount: list.length,
        qty,
        spend,
        pct: Math.round((list.length / maxCount) * 100),
      };
    });
  }, [items]);

  const brandStats = useMemo(() => {
    const map = new Map<string, { count: number; spend: number }>();
    for (const it of items) {
      const b = it.brand || '未填品牌';
      const cur = map.get(b) ?? { count: 0, spend: 0 };
      cur.count += it.quantity || 1;
      cur.spend += it.price ? it.price * (it.quantity || 1) : 0;
      map.set(b, cur);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 10);
  }, [items]);

  const cpwList = useMemo(
    () =>
      items
        .filter((i) => i.price && i.price > 0)
        .map((i) => ({
          item: i,
          cpw: i.wearCount > 0 ? Math.round(i.price! / i.wearCount) : i.price!,
        }))
        .sort((a, b) => a.cpw - b.cpw)
        .slice(0, 8),
    [items]
  );

  const activePack =
    packingLists.find((p) => p.id === activePackId) ?? packingLists[0] ?? null;

  const runBatch = async (
    ids: string[],
    patch: Partial<Pick<GarmentItem, 'status' | 'storageLocation'>>,
    msg: string
  ) => {
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await onBatchUpdateItems(ids, patch, msg);
    } finally {
      setBusy(false);
    }
  };

  /** 智能按出行天数与场景从真实衣橱一键生成打包清单 */
  const handleCreateSmartPacking = async () => {
    const ready = items.filter((i) => i.status === 'in_closet');
    const take = (cat: GarmentItem['category'], count: number) =>
      ready.filter((i) => i.category === cat).slice(0, count);

    const days = Math.max(1, Math.min(30, tripDays));
    const entries: PackingListEntry[] = [];
    const pushItems = (list: GarmentItem[], defaultQty = 1) => {
      for (const it of list) {
        if (!entries.some((e) => e.itemId === it.id)) {
          entries.push({
            itemId: it.id,
            packed: false,
            qty: Math.min(it.quantity || 1, defaultQty),
          });
        }
      }
    };

    pushItems(take('outerwear', days >= 5 ? 2 : 1));
    pushItems(take('top', Math.min(days, 4)));
    pushItems(take('bottom', Math.max(1, Math.ceil(days / 3))));
    pushItems(take('socks', 2), Math.min(days, 5));
    pushItems(take('innerwear', 2), Math.min(days, 5));
    pushItems(take('shoes', days >= 4 ? 2 : 1));
    pushItems(take('scarf_hat', 1));
    pushItems(take('bag_acc', 1));

    const now = new Date().toISOString();
    const nextList: PackingList = {
      id: `pack_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      title: `${tripDest || '出行'} ${days}天 · ${tripOccasion}`,
      destination: tripDest || '出行',
      days,
      occasion: tripOccasion,
      entries,
      createdAt: now,
      updatedAt: now,
    };

    setBusy(true);
    try {
      const updated = [nextList, ...packingLists];
      await onSavePackingLists(updated, `已生成「${nextList.title}」打包清单（${entries.length} 项）`);
      setActivePackId(nextList.id);
    } finally {
      setBusy(false);
    }
  };

  const togglePackEntry = async (pack: PackingList, itemId: string) => {
    const nextPack: PackingList = {
      ...pack,
      updatedAt: new Date().toISOString(),
      entries: pack.entries.map((e) =>
        e.itemId === itemId ? { ...e, packed: !e.packed } : e
      ),
    };
    await onSavePackingLists(packingLists.map((p) => (p.id === pack.id ? nextPack : p)));
  };

  const removePackEntry = async (pack: PackingList, itemId: string) => {
    const nextPack: PackingList = {
      ...pack,
      updatedAt: new Date().toISOString(),
      entries: pack.entries.filter((e) => e.itemId !== itemId),
    };
    await onSavePackingLists(packingLists.map((p) => (p.id === pack.id ? nextPack : p)));
  };

  const addPackEntry = async (pack: PackingList, itemId: string) => {
    if (!itemId || pack.entries.some((e) => e.itemId === itemId)) return;
    const nextPack: PackingList = {
      ...pack,
      updatedAt: new Date().toISOString(),
      entries: [...pack.entries, { itemId, packed: false, qty: 1 }],
    };
    await onSavePackingLists(
      packingLists.map((p) => (p.id === pack.id ? nextPack : p)),
      '已加入行李清单'
    );
    setAddItemId('');
  };

  const deletePackingList = async (id: string) => {
    const rest = packingLists.filter((p) => p.id !== id);
    await onSavePackingLists(rest, '已删除打包清单');
    if (activePackId === id) setActivePackId(rest[0]?.id ?? '');
  };

  return (
    <div className="manager-page">
      <div className="metrics-strip">
        <SpotlightCard className="metric-box">
          <strong>
            <AnimatedNumber value={summary.totalQty} />{' '}
            <small className="metric-sub">件/双 ({items.length}款)</small>
          </strong>
          <span>全衣物收纳资产</span>
        </SpotlightCard>
        <SpotlightCard className="metric-box">
          <strong>
            <AnimatedNumber value={summary.totalValue} prefix="¥" formatLocale />
          </strong>
          <span>
            已登记总价值{summary.avgCpw > 0 ? ` · 均次 ¥${summary.avgCpw}` : ''}
          </span>
        </SpotlightCard>
        <SpotlightCard className="metric-box">
          <strong>
            <AnimatedNumber value={summary.laundryItems} />
          </strong>
          <span>待洗 / 干洗护理中</span>
        </SpotlightCard>
        <SpotlightCard className="metric-box">
          <strong>
            <AnimatedNumber value={summary.storedItems} />
          </strong>
          <span>换季封存中</span>
        </SpotlightCard>
      </div>

      <div className="manager-subnav">
        {(
          [
            { key: 'locations', icon: <FolderOpen size={13} />, label: `收纳位置 (${locationGroups.length})` },
            { key: 'laundry', icon: <WashingMachine size={13} />, label: `洗衣篮 (${laundryList.length})` },
            { key: 'packing', icon: <Briefcase size={13} />, label: `出差打包 (${packingLists.length})` },
            { key: 'seasonal', icon: <Archive size={13} />, label: '换季 & 吃灰' },
            { key: 'analytics', icon: <BarChart3 size={13} />, label: '品牌 / CPW' },
          ] as { key: ManagerSubTab; icon: React.ReactNode; label: string }[]
        ).map((tab) => {
          const active = subTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              className={`filter-pill motion-pill ${active ? 'active' : ''}`}
              onClick={() => setSubTab(tab.key)}
            >
              {active && (
                <motion.span
                  layoutId="managerSubTabPill"
                  className="motion-pill-bg"
                  transition={SPRING_SNAPPY}
                />
              )}
              <span className="motion-pill-label">
                {tab.icon} {tab.label}
              </span>
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={subTab}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.2, ease: EASE_EDITORIAL }}
      >
      {/* 1. 收纳位置盘点 */}
      {subTab === 'locations' && (
        <div className="manager-grid">
          {locationGroups.length === 0 ? (
            <div className="empty-card">还没有录入衣物，录入后会自动按存放位置生成收纳地图。</div>
          ) : (
            locationGroups.map(([loc, list]) => {
              const qtySum = list.reduce((s, i) => s + (i.quantity || 1), 0);
              return (
                <section key={loc} className="panel-card location-card editorial-lift-card">
                  <div className="panel-head-row">
                    <div className="loc-head-title">
                      <MapPin size={15} />
                      <h4>{loc}</h4>
                    </div>
                    <span className="tiny-badge">
                      {list.length} 款 · {qtySum} 件/双
                    </span>
                  </div>

                  <div className="loc-item-list">
                    {list.map((it) => {
                      const unit = CATEGORY_MAP[it.category].unitLabel;
                      return (
                        <div key={it.id} className="loc-item-row">
                          <div className="loc-thumb">
                            <GarmentImage mode={mode} imageId={it.frontImageId} alt={it.name} />
                          </div>
                          <div className="loc-item-info">
                            <div className="loc-item-name">
                              {it.isPrivate && <Lock size={11} style={{ marginRight: 3 }} />}
                              <span>{it.name}</span>
                              {it.quantity > 1 && (
                                <strong className="qty-inline">
                                  ×{it.quantity}
                                  {unit}
                                </strong>
                              )}
                            </div>
                            <div className="muted-xs">
                              {CATEGORY_MAP[it.category].shortLabel} · {it.brand}
                              {it.size ? ` · ${it.size}` : ''}
                              {it.material ? ` · ${it.material}` : ''}
                            </div>
                          </div>
                          <div className="loc-item-ctrl">
                            <select
                              className="select-xs"
                              value={it.status}
                              onChange={(e) =>
                                onQuickStatusChange(it, e.target.value as GarmentStatus)
                              }
                            >
                              {GARMENT_STATUSES.map((st) => (
                                <option key={st.key} value={st.key}>
                                  {st.short}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="micro-icon"
                              onClick={() => onEditItem(it)}
                              title="编辑收纳信息"
                            >
                              <Edit3 size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>
      )}

      {/* 2. 洗衣篮与干洗追踪 */}
      {subTab === 'laundry' && (
        <div className="panel-card">
          <div className="panel-head-row">
            <div>
              <h3>待洗与干洗追踪（{laundryList.length} 款）</h3>
              <p className="muted-xs">处于待洗或干洗中的衣物会自动避开今日穿搭推荐和随机盲盒</p>
            </div>
            {laundryList.length > 0 && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() =>
                  runBatch(
                    laundryList.map((i) => i.id),
                    { status: 'in_closet' },
                    `已将 ${laundryList.length} 件衣物全部标记为洗净回柜`
                  )
                }
              >
                <PackageCheck size={15} /> 一键全部洗净回柜
              </button>
            )}
          </div>

          {laundryList.length === 0 ? (
            <div className="empty-inline">
              洗衣篮是空的！在衣橱卡片上点「待洗」，换下来的衣服、袜子和围巾就会汇总在这里。
            </div>
          ) : (
            <div className="loc-item-list">
              {laundryList.map((it) => (
                <div key={it.id} className="loc-item-row">
                  <div className="loc-thumb">
                    <GarmentImage mode={mode} imageId={it.frontImageId} alt={it.name} />
                  </div>
                  <div className="loc-item-info">
                    <div className="loc-item-name">
                      <span>{it.name}</span>
                      <span className={`status-inline st-${it.status}`}>
                        {STATUS_MAP[it.status].label}
                      </span>
                    </div>
                    <div className="muted-xs">
                      回柜位置：{it.storageLocation}
                      {it.note ? ` · 洗护备注：${it.note}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onQuickStatusChange(it, 'in_closet')}
                  >
                    <CheckCircle2 size={14} /> 已洗净回柜
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. 出差 / 旅行打包清单 */}
      {subTab === 'packing' && (
        <div className="manager-stack">
          <div className="panel-card">
            <div className="panel-head-row">
              <div>
                <h3>智能生成出差 / 旅行行李清单</h3>
                <p className="muted-xs">
                  自动按天数从你的真实衣橱预挑外套、内搭、裤装、袜子、内衣与鞋包，装箱时手机逐件打勾防漏带
                </p>
              </div>
            </div>
            <div className="seasonal-action-row">
              <input
                type="text"
                list="trip-cities"
                className="select-sm"
                placeholder="目的地（如 首尔）"
                value={tripDest}
                onChange={(e) => setTripDest(e.target.value)}
              />
              <datalist id="trip-cities">
                {PRESET_CITIES.map((c) => (
                  <option key={c.city} value={c.city} />
                ))}
              </datalist>
              <select
                className="select-sm"
                value={tripDays}
                onChange={(e) => setTripDays(Number(e.target.value))}
              >
                {[2, 3, 4, 5, 7, 10, 14].map((d) => (
                  <option key={d} value={d}>
                    出行 {d} 天
                  </option>
                ))}
              </select>
              <select
                className="select-sm"
                value={tripOccasion}
                onChange={(e) => setTripOccasion(e.target.value)}
              >
                <option value="商务出差">商务出差</option>
                <option value="休闲旅行">休闲旅行</option>
                <option value="回家探亲">回家探亲</option>
                <option value="户外运动">户外运动</option>
              </select>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy || items.length === 0}
                onClick={handleCreateSmartPacking}
              >
                <Sparkles size={14} /> 生成打包清单
              </button>
            </div>
          </div>

          {packingLists.length > 0 && (
            <div className="tag-wrap">
              {packingLists.map((pl) => {
                const packedCnt = pl.entries.filter((e) => e.packed).length;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    className={`filter-pill ${activePack?.id === pl.id ? 'active' : ''}`}
                    onClick={() => setActivePackId(pl.id)}
                  >
                    <Briefcase size={12} /> {pl.title} ({packedCnt}/{pl.entries.length})
                  </button>
                );
              })}
            </div>
          )}

          {activePack ? (
            <div className="panel-card">
              {(() => {
                const packedCnt = activePack.entries.filter((e) => e.packed).length;
                const pct =
                  activePack.entries.length > 0
                    ? Math.round((packedCnt / activePack.entries.length) * 100)
                    : 0;
                const availableToAdd = items.filter(
                  (i) => !activePack.entries.some((e) => e.itemId === i.id)
                );
                return (
                  <>
                    <div className="panel-head-row">
                      <div>
                        <h4>{activePack.title}</h4>
                        <p className="muted-xs">
                          装箱进度：{packedCnt} / {activePack.entries.length} 项（{pct}%）
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-ghost"
                        onClick={() => deletePackingList(activePack.id)}
                      >
                        <Trash2 size={13} /> 删除此清单
                      </button>
                    </div>

                    <div className="quota-bar" style={{ marginBottom: 12 }}>
                      <i style={{ width: `${pct}%` }} />
                    </div>

                    {availableToAdd.length > 0 && (
                      <div className="seasonal-action-row" style={{ marginBottom: 12 }}>
                        <select
                          className="select-sm"
                          style={{ flex: 1 }}
                          value={addItemId}
                          onChange={(e) => setAddItemId(e.target.value)}
                        >
                          <option value="">+ 从衣橱追加一件物品进行李箱…</option>
                          {availableToAdd.map((it) => (
                            <option key={it.id} value={it.id}>
                              [{CATEGORY_MAP[it.category].shortLabel}] {it.name}（{it.storageLocation}）
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={!addItemId}
                          onClick={() => addPackEntry(activePack, addItemId)}
                        >
                          <Plus size={13} /> 追加
                        </button>
                      </div>
                    )}

                    <div className="loc-item-list">
                      {activePack.entries.map((entry) => {
                        const it = itemsById.get(entry.itemId);
                        if (!it) return null;
                        const unit = CATEGORY_MAP[it.category].unitLabel;
                        return (
                          <div
                            key={entry.itemId}
                            className={`loc-item-row pack-row ${entry.packed ? 'packed' : ''}`}
                            onClick={() => togglePackEntry(activePack, entry.itemId)}
                          >
                            <input
                              type="checkbox"
                              checked={entry.packed}
                              onChange={() => {}}
                              style={{ width: 17, height: 17, accentColor: 'var(--ok)' }}
                            />
                            <div className="loc-thumb">
                              <GarmentImage mode={mode} imageId={it.frontImageId} alt={it.name} />
                            </div>
                            <div className="loc-item-info">
                              <div className="loc-item-name">
                                <span
                                  style={{
                                    textDecoration: entry.packed ? 'line-through' : 'none',
                                  }}
                                >
                                  {it.name}
                                </span>
                                {entry.qty > 1 && (
                                  <strong className="qty-inline">
                                    带 {entry.qty} {unit}
                                  </strong>
                                )}
                              </div>
                              <div className="muted-xs">
                                去哪里拿：<strong>{it.storageLocation}</strong> ·{' '}
                                {CATEGORY_MAP[it.category].label}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="micro-icon"
                              onClick={(e) => {
                                e.stopPropagation();
                                removePackEntry(activePack, entry.itemId);
                              }}
                              title="移出清单"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                );
              })()}
            </div>
          ) : (
            <div className="empty-card">
              点上方「生成打包清单」，出差前再也不会忘带袜子、围巾或替换内衣。
            </div>
          )}
        </div>
      )}

      {/* 4. 一键换季封存 + 吃灰盘点 */}
      {subTab === 'seasonal' && (
        <div className="manager-stack">
          <div className="panel-card">
            <div className="panel-head-row">
              <div>
                <h3>一键换季收箱 / 启封</h3>
                <p className="muted-xs">
                  按季节批量把过季衣服（含过季围巾/羊毛袜/羽绒服或夏装短袖）统一封存或启封回柜
                </p>
              </div>
            </div>

            <div className="seasonal-controls">
              <div className="tag-wrap">
                {SEASONS.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    className={`mini-pill ${batchSeason === s.key ? 'active' : ''}`}
                    onClick={() => setBatchSeason(s.key)}
                  >
                    {s.label}主穿单品
                  </button>
                ))}
              </div>
              <div className="seasonal-action-row">
                <input
                  type="text"
                  className="input-field"
                  style={{ maxWidth: 220 }}
                  value={batchLocation}
                  onChange={(e) => setBatchLocation(e.target.value)}
                  placeholder="封存目标箱子名称"
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy || seasonBatchTargets.length === 0}
                  onClick={() =>
                    runBatch(
                      seasonBatchTargets.map((i) => i.id),
                      { status: 'stored', storageLocation: batchLocation || '床底换季收纳箱' },
                      `已将 ${seasonBatchTargets.length} 件${SEASONS.find((s) => s.key === batchSeason)?.label}衣物批量封存至「${batchLocation}」`
                    )
                  }
                >
                  <Archive size={14} /> 批量封存这 {seasonBatchTargets.length} 款
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={busy || seasonBatchTargets.length === 0}
                  onClick={() =>
                    runBatch(
                      seasonBatchTargets.map((i) => i.id),
                      { status: 'in_closet' },
                      `已将 ${seasonBatchTargets.length} 款衣物批量启封回「在柜可穿」`
                    )
                  }
                >
                  <Sparkles size={14} /> 批量启封回柜
                </button>
              </div>
            </div>
          </div>

          <div className="panel-card">
            <div className="panel-head-row">
              <div>
                <h3>冷宫 / 长期未穿盘点（{dustyItems.length} 款）</h3>
                <p className="muted-xs">在柜可穿但从未穿过或超过 45 天未穿的衣物，适合唤醒或断舍离</p>
              </div>
            </div>
            {dustyItems.length === 0 ? (
              <div className="empty-inline">利用率极高，暂无长期吃灰衣物！</div>
            ) : (
              <div className="loc-item-list">
                {dustyItems.slice(0, 12).map((it) => (
                  <div key={it.id} className="loc-item-row">
                    <div className="loc-thumb">
                      <GarmentImage mode={mode} imageId={it.frontImageId} alt={it.name} />
                    </div>
                    <div className="loc-item-info">
                      <div className="loc-item-name">{it.name}</div>
                      <div className="muted-xs">
                        {CATEGORY_MAP[it.category].label} · 位置：{it.storageLocation} · 已穿{' '}
                        {it.wearCount} 次
                      </div>
                    </div>
                    <div className="loc-item-ctrl">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onQuickStatusChange(it, 'retired')}
                      >
                        标为闲置
                      </button>
                      <button type="button" className="micro-icon" onClick={() => onEditItem(it)}>
                        <Edit3 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. 全品类分布、品牌榜与单次穿着成本 */}
      {subTab === 'analytics' && (
        <div className="manager-grid">
          <section className="panel-card">
            <div className="panel-head-row">
              <h4>全 8 大类衣物分布</h4>
              <span className="muted-xs">涵盖袜子、围巾帽饰、内衣家居</span>
            </div>
            <div className="bar-stat-list">
              {categoryStats.map((row) => (
                <div key={row.meta.key} className="bar-stat-row">
                  <div className="bar-stat-top">
                    <strong>{row.meta.label}</strong>
                    <span className="muted-xs">
                      {row.skuCount} 款 / {row.qty} {row.meta.unitLabel}
                      {row.spend > 0 ? ` · ¥${row.spend.toLocaleString('zh-CN')}` : ''}
                    </span>
                  </div>
                  <div className="quota-bar">
                    <i style={{ width: `${row.skuCount > 0 ? Math.max(6, row.pct) : 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="panel-card">
            <div className="panel-head-row">
              <h4>品牌矢量资产墙 & 单次穿着成本 (CPW)</h4>
              <button
                type="button"
                className="btn btn-sm btn-accent"
                onClick={() => setShowBrandAtlas((v) => !v)}
              >
                {showBrandAtlas
                  ? '收起品牌图鉴'
                  : `管理品牌库 (${activeAtlasBrands.length}/${BRAND_CATALOG.length})`}
              </button>
            </div>
            <div className="brand-rank-list">
              {brandStats.length === 0 ? (
                <p className="muted-xs">录入衣物后自动统计常买品牌</p>
              ) : (
                brandStats.map(([b, st], idx) => (
                  <div key={b} className="rank-row">
                    <span className="rank-brand-cell">
                      <strong>#{idx + 1}</strong>
                      <BrandLogo brand={b} size={22} />
                      <span>{b}</span>
                    </span>
                    <span className="muted-xs">
                      {st.count} 件/双
                      {st.spend > 0 ? ` · ¥${st.spend.toLocaleString('zh-CN')}` : ''}
                    </span>
                  </div>
                ))
              )}
            </div>

            {showBrandAtlas && (
              <div className="brand-atlas-box">
                <div className="atlas-toolbar">
                  <span className="muted-xs">
                    {atlasManageMode
                      ? '点击任意不买的品牌方格即可移除（已录入衣物不受影响，底部可随时恢复）'
                      : `当前保留 ${activeAtlasBrands.length} 个预设品牌${
                          customOnlyBrands.length > 0 ? ` + ${customOnlyBrands.length} 个自建` : ''
                        }`}
                  </span>
                  <button
                    type="button"
                    className={`btn btn-sm ${atlasManageMode ? 'btn-danger-solid' : ''}`}
                    onClick={() => setAtlasManageMode((v) => !v)}
                  >
                    <Trash2 size={13} />
                    {atlasManageMode ? '完成精简' : '批量删除不买的品牌'}
                  </button>
                </div>

                {BRAND_TIERS.map((tierObj) => {
                  const list = activeAtlasBrands.filter((b) => b.tier === tierObj.key);
                  if (list.length === 0) return null;
                  return (
                    <div key={tierObj.key} className="atlas-tier-block">
                      <div className="field-label">
                        {tierObj.label}（{list.length}）
                      </div>
                      <div className="atlas-logo-grid">
                        {list.map((b) => {
                          const deletable = b.id !== 'custom';
                          return (
                            <div
                              key={b.id}
                              className={`atlas-tile ${
                                atlasManageMode && deletable ? 'is-deletable' : ''
                              }`}
                              title={
                                atlasManageMode && deletable ? `点击删除「${b.name}」` : b.name
                              }
                              onClick={() => {
                                if (atlasManageMode && deletable) {
                                  onHidePresetBrand(b.id, b.name);
                                }
                              }}
                            >
                              {deletable && (
                                <button
                                  type="button"
                                  className={`atlas-tile-del ${
                                    atlasManageMode ? 'always-show' : ''
                                  }`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onHidePresetBrand(b.id, b.name);
                                  }}
                                  title={`删除不买的品牌「${b.name}」`}
                                  aria-label={`删除 ${b.name}`}
                                >
                                  <X size={11} />
                                </button>
                              )}
                              <BrandLogo brand={b.name} size={24} maxWidthRatio={3.4} />
                              <span>{b.shortName}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {customOnlyBrands.length > 0 && (
                  <div className="atlas-tier-block">
                    <div className="field-label">我新增的自定义品牌（{customOnlyBrands.length}）</div>
                    <div className="atlas-logo-grid">
                      {customOnlyBrands.map((cb) => (
                        <div
                          key={cb}
                          className={`atlas-tile ${atlasManageMode ? 'is-deletable' : ''}`}
                          onClick={() => {
                            if (atlasManageMode) onDeleteCustomBrand(cb);
                          }}
                        >
                          <button
                            type="button"
                            className={`atlas-tile-del ${atlasManageMode ? 'always-show' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteCustomBrand(cb);
                            }}
                            title={`删除自定义品牌「${cb}」`}
                            aria-label={`删除 ${cb}`}
                          >
                            <X size={11} />
                          </button>
                          <BrandLogo brand={cb} size={24} maxWidthRatio={3.4} />
                          <span>{cb}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {hiddenAtlasBrands.length > 0 && (
                  <div className="brand-hidden-bar">
                    <button
                      type="button"
                      className="brand-hidden-toggle"
                      onClick={() => setShowHiddenAtlas((v) => !v)}
                    >
                      <span>已删除 {hiddenAtlasBrands.length} 个不买的品牌</span>
                      <span>{showHiddenAtlas ? '收起' : '查看 / 恢复'}</span>
                    </button>
                    {showHiddenAtlas && (
                      <div className="brand-hidden-drawer">
                        <div className="brand-hidden-head">
                          <span className="muted-xs">点击可重新加回品牌库：</span>
                          <button
                            type="button"
                            className="tiny-chip"
                            onClick={() => {
                              onRestoreAllBrands();
                              setShowHiddenAtlas(false);
                            }}
                          >
                            <RotateCcw size={11} /> 恢复全部默认品牌
                          </button>
                        </div>
                        <div className="brand-hidden-list">
                          {hiddenAtlasBrands.map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              className="brand-restore-pill"
                              onClick={() => onRestorePresetBrand(b.id)}
                              title={`恢复「${b.name}」`}
                            >
                              <BrandLogo brand={b.name} size={14} />
                              <span>+ {b.shortName}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {cpwList.length > 0 && (
              <>
                <h4 style={{ fontSize: 13.5, marginTop: 16, marginBottom: 8 }}>
                  最值回票价单品（单次成本最低）
                </h4>
                <div className="brand-rank-list">
                  {cpwList.map(({ item, cpw }) => (
                    <div key={item.id} className="rank-row">
                      <span className="rank-brand-cell">
                        <BrandLogo brand={item.brand} size={18} />
                        <span>{item.name}</span>
                      </span>
                      <span className="score-pill">
                        ¥{cpw}/次（穿 {item.wearCount} 次）
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      )}
      </motion.div>
      </AnimatePresence>
    </div>
  );
};
