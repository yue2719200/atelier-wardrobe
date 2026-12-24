import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudSun,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Laptop,
  Layers,
  LayoutGrid,
  Loader2,
  MapPin,
  Maximize2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  Wind,
  X,
} from 'lucide-react';
import type {
  AiSettings,
  CloudRenderJob,
  GarmentItem,
  OutfitRecord,
  OutfitSlots,
  OutfitSuggestion,
  StorageMode,
  TryOnSceneMode,
  TryOnViewMode,
  WearLogEntry,
  WeatherInfo,
} from '../types';
import { OCCASION_OPTIONS } from '../data/taxonomy';
import { generateAiStylistSuggestions, generateSmartSuggestions } from '../lib/recommender';
import { GarmentImage } from './GarmentImage';
import { BrandLogo } from './BrandLogo';
import {
  AnimatedNumber,
  EASE_EDITORIAL,
  MotionModal,
  SPRING_SNAPPY,
  SpotlightCard,
} from './MotionPrimitives';
import { resolveImageUrl } from '../lib/storage';
import { getAllSelectedItemIds, withUpperLayers } from '../lib/layering';

type FocusTab = 'all' | 'stylist' | 'diary' | 'lookbook';
type SectionKey = 'stylist' | 'recommend' | 'diary' | 'lookbook';
type StylistEngine = 'antigravity' | 'api';

const COLLAPSE_STORAGE_KEY = 'atelier_suggest_collapsed_v1';

const QUICK_STYLIST_PROMPTS: { label: string; prompt: string }[] = [
  { label: '通勤利落显瘦', prompt: '结合今天气温，给我搭 3 套通勤利落、显高显瘦、室内外温差好穿脱的叠穿造型' },
  { label: '降温防风叠穿', prompt: '降温防风场景，帮我设计由内到外层次分明又保暖不臃肿的多层叠穿方案' },
  { label: '周末松弛感', prompt: '周末出门咖啡逛街，帮我搭出松弛老钱风/高质感休闲搭配，注意鞋包呼应' },
  { label: '盘活吃灰单品', prompt: '优先挑选我衣橱里穿着次数最少的单品，帮我搭配出实穿好看的新鲜组合' },
];

const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function parseDateBadge(dateStr: string): { monthDay: string; year: string; weekday: string } {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return { monthDay: dateStr, year: '', weekday: '' };
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const wd = Number.isNaN(d.getTime()) ? '' : WEEKDAY_CN[d.getDay()];
  return { monthDay: `${m[2]}.${m[3]}`, year: m[1], weekday: wd };
}

function buildSlotsFromSelectedIds(itemIds: string[], itemsById: Map<string, GarmentItem>): OutfitSlots {
  const upperLayers: string[] = [];
  const slots: OutfitSlots = {};
  const selected = itemIds
    .map((id) => itemsById.get(id))
    .filter((x): x is GarmentItem => Boolean(x));

  // 上装优先排内层，外套排外层
  const tops = selected.filter((i) => i.category === 'top');
  const outers = selected.filter((i) => i.category === 'outerwear');
  for (const t of tops) upperLayers.push(t.id);
  for (const o of outers) upperLayers.push(o.id);

  for (const it of selected) {
    if (it.category === 'bottom') slots.bottom = it.id;
    else if (it.category === 'socks') slots.socks = it.id;
    else if (it.category === 'shoes') slots.shoes = it.id;
    else if (it.category === 'scarf_hat') slots.scarf_hat = it.id;
    else if (it.category === 'bag_acc') slots.bag_acc = it.id;
    else if (it.category === 'innerwear') slots.innerwear = it.id;
  }
  return withUpperLayers(slots, upperLayers, itemsById);
}

interface SuggestionsViewProps {
  mode: StorageMode;
  items: GarmentItem[];
  outfits: OutfitRecord[];
  wearLogs: WearLogEntry[];
  weather: WeatherInfo | null;
  aiSettings: AiSettings;
  renderJobs: CloudRenderJob[];
  bridgeOnline: boolean;
  onRefreshWeather: () => void;
  onApplySlotsToStudio: (slots: OutfitSlots, outfit?: OutfitRecord) => void;
  onDispatchOutfitTryOn: (opts: {
    slots: OutfitSlots;
    outfit?: OutfitRecord;
    viewMode?: TryOnViewMode;
    scene?: TryOnSceneMode;
  }) => Promise<void>;
  onDispatchStylistAdvice: (opts: { prompt: string; occasion: string }) => Promise<void>;
  onCancelRenderJob: (jobId: string) => Promise<void>;
  onUpdateOutfit: (record: OutfitRecord) => Promise<void>;
  onDeleteOutfit: (id: string) => void;
  onMarkWornToday: (itemIds: string[], currentSlots: OutfitSlots) => Promise<void>;
  onSaveWearLog: (entry: WearLogEntry) => Promise<void>;
  onDeleteWearLog: (id: string) => void;
  onOpenSettings: () => void;
}

export const SuggestionsView: React.FC<SuggestionsViewProps> = ({
  mode,
  items,
  outfits,
  wearLogs,
  weather,
  aiSettings,
  renderJobs,
  bridgeOnline,
  onRefreshWeather,
  onApplySlotsToStudio,
  onDispatchOutfitTryOn,
  onDispatchStylistAdvice,
  onCancelRenderJob,
  onUpdateOutfit,
  onDeleteOutfit,
  onMarkWornToday,
  onSaveWearLog,
  onDeleteWearLog,
  onOpenSettings,
}) => {
  const [focusTab, setFocusTab] = useState<FocusTab>('all');
  const [collapsed, setCollapsed] = useState<Record<SectionKey, boolean>>(() => {
    try {
      const raw = localStorage.getItem(COLLAPSE_STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        return {
          stylist: Boolean(p.stylist),
          recommend: Boolean(p.recommend),
          diary: Boolean(p.diary),
          lookbook: Boolean(p.lookbook),
        };
      }
    } catch {
      // ignore
    }
    return { stylist: false, recommend: false, diary: false, lookbook: false };
  });

  const [occasion, setOccasion] = useState(OCCASION_OPTIONS[0]);
  const hasTextAi = Boolean(aiSettings.enabled && aiSettings.apiKey.trim());
  const [stylistEngine, setStylistEngine] = useState<StylistEngine>(() =>
    mode === 'cloud' ? 'antigravity' : 'api'
  );
  const [aiPrompt, setAiPrompt] = useState('');
  const [apiSuggestions, setApiSuggestions] = useState<OutfitSuggestion[]>([]);
  const [preferRuleView, setPreferRuleView] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [lightboxImgUrl, setLightboxImgUrl] = useState<string | null>(null);
  const [dispatchingOutfitId, setDispatchingOutfitId] = useState<string | null>(null);
  const [dispatchingSugId, setDispatchingSugId] = useState<string | null>(null);
  const [markingOutfitId, setMarkingOutfitId] = useState<string | null>(null);

  // V2.3 穿衣日记卡片流 / 月历视图切换状态
  const [diaryViewMode, setDiaryViewMode] = useState<'cards' | 'calendar'>('cards');
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  // V2.1 穿衣日记编辑 / 补记弹窗状态
  const [editingLog, setEditingLog] = useState<{
    isNew: boolean;
    id: string;
    date: string;
    weatherSummary: string;
    note: string;
    itemIds: string[];
    createdAt: string;
  } | null>(null);
  const [logPickerSearch, setLogPickerSearch] = useState('');
  const [savingLog, setSavingLog] = useState(false);

  // V2.2 Lookbook 穿搭名称/场合/备注编辑弹窗状态
  const [editingOutfit, setEditingOutfit] = useState<{
    record: OutfitRecord;
    name: string;
    occasion: string;
    note: string;
  } | null>(null);
  const [savingOutfitEdit, setSavingOutfitEdit] = useState(false);

  const openEditOutfitModal = (outfit: OutfitRecord) => {
    setEditingOutfit({
      record: outfit,
      name: outfit.name,
      occasion: outfit.occasion || OCCASION_OPTIONS[0],
      note: outfit.note || '',
    });
  };

  const handleConfirmSaveOutfitEdit = async () => {
    if (!editingOutfit || !editingOutfit.name.trim()) return;
    setSavingOutfitEdit(true);
    try {
      await onUpdateOutfit({
        ...editingOutfit.record,
        name: editingOutfit.name.trim(),
        occasion: editingOutfit.occasion,
        note: editingOutfit.note.trim() || undefined,
      });
      setEditingOutfit(null);
    } finally {
      setSavingOutfitEdit(false);
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify(collapsed));
    } catch {
      // ignore
    }
  }, [collapsed]);

  const toggleSection = (key: SectionKey) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const anySectionExpanded = useMemo(
    () => Object.values(collapsed).some((v) => !v),
    [collapsed]
  );

  const toggleAllSections = () => {
    const nextVal = anySectionExpanded;
    setCollapsed({
      stylist: nextVal,
      recommend: nextVal,
      diary: nextVal,
      lookbook: nextVal,
    });
  };

  const itemsById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  // Antigravity 私人造型师进行中任务 & 最近一次完成方案
  const activeStylistJob = useMemo(
    () =>
      renderJobs.find(
        (j) =>
          j.kind === 'stylist_advice' && (j.status === 'pending' || j.status === 'running')
      ) || null,
    [renderJobs]
  );

  const latestStylistDoneJob = useMemo(
    () =>
      renderJobs.find(
        (j) =>
          j.kind === 'stylist_advice' &&
          j.status === 'done' &&
          Array.isArray(j.stylistSuggestions) &&
          j.stylistSuggestions.length > 0
      ) || null,
    [renderJobs]
  );

  const latestStylistFailedJob = useMemo(() => {
    const first = renderJobs.find((j) => j.kind === 'stylist_advice');
    return first && first.status === 'failed' ? first : null;
  }, [renderJobs]);

  // 当 Antigravity 刚完成新方案时自动切回 AI 方案视图并展开推荐区块
  useEffect(() => {
    if (latestStylistDoneJob) {
      setPreferRuleView(false);
    }
  }, [latestStylistDoneJob?.id]);

  const ruleSuggestions = useMemo(
    () => generateSmartSuggestions(items, weather, occasion),
    [items, weather, occasion]
  );

  const agySuggestions = latestStylistDoneJob?.stylistSuggestions ?? [];
  const activeAiSource: 'api' | 'antigravity' | 'rule' = preferRuleView
    ? 'rule'
    : apiSuggestions.length > 0
      ? 'api'
      : agySuggestions.length > 0
        ? 'antigravity'
        : 'rule';

  const displaySuggestions =
    activeAiSource === 'api'
      ? apiSuggestions
      : activeAiSource === 'antigravity'
        ? agySuggestions
        : ruleSuggestions;

  const openCloudTryOnLightbox = async (imageId: string) => {
    const url = await resolveImageUrl(mode, imageId);
    if (url) setLightboxImgUrl(url);
  };

  const downloadCloudTryOn = async (imageId: string, name: string) => {
    const url = await resolveImageUrl(mode, imageId);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name.replace(/[\\/:*?"<>|]/g, '_')}-tryon.webp`;
    a.click();
  };

  const handleAskStylist = async (overridePrompt?: string) => {
    const promptText =
      (overridePrompt ?? aiPrompt).trim() ||
      `今天打算${occasion}，请结合实时气温帮我用衣橱里的衣服搭 3 套高级、有叠穿层次的造型`;
    if (overridePrompt) setAiPrompt(overridePrompt);
    setAiError(null);
    setPreferRuleView(false);

    if (stylistEngine === 'antigravity') {
      if (mode !== 'cloud') {
        setAiError('请先切换到 Cloudflare 云同步模式后再派单给电脑 Antigravity');
        return;
      }
      setAiLoading(true);
      try {
        await onDispatchStylistAdvice({ prompt: promptText, occasion });
        setApiSuggestions([]);
      } catch (e) {
        setAiError(e instanceof Error ? e.message : '派单给电脑造型师失败');
      } finally {
        setAiLoading(false);
      }
      return;
    }

    setAiLoading(true);
    try {
      const res = await generateAiStylistSuggestions(aiSettings, items, weather, promptText);
      setApiSuggestions(res);
    } catch (e) {
      setAiError(e instanceof Error ? e.message : 'AI 造型师调用失败');
    } finally {
      setAiLoading(false);
    }
  };

  const handleDispatchLookbook = async (outfit: OutfitRecord) => {
    setDispatchingOutfitId(outfit.id);
    try {
      await onDispatchOutfitTryOn({
        slots: outfit.slots,
        outfit,
        viewMode: 'front',
        scene: 'editorial_warm',
      });
    } finally {
      setDispatchingOutfitId(null);
    }
  };

  const handleDispatchSuggestionTryOn = async (sug: OutfitSuggestion) => {
    setDispatchingSugId(sug.id);
    try {
      await onDispatchOutfitTryOn({
        slots: sug.slots,
        viewMode: 'front',
        scene: 'editorial_warm',
      });
    } finally {
      setDispatchingSugId(null);
    }
  };

  const openEditWearLog = (log: WearLogEntry) => {
    setLogPickerSearch('');
    setEditingLog({
      isNew: false,
      id: log.id,
      date: log.date,
      weatherSummary: log.weatherSummary || '',
      note: log.note || '',
      itemIds: [...log.itemIds],
      createdAt: log.createdAt,
    });
  };

  const openNewWearLog = (presetDate?: string) => {
    setLogPickerSearch('');
    const targetDate = presetDate || new Date().toISOString().slice(0, 10);
    setEditingLog({
      isNew: true,
      id: `wear_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      date: targetDate,
      weatherSummary:
        !presetDate && weather ? `${weather.city} ${weather.temp}°C ${weather.weatherLabel}` : '',
      note: '',
      itemIds: [],
      createdAt: new Date().toISOString(),
    });
  };

  /** V2.3 月历数据：按 YYYY-MM-DD 映射当天最新穿衣日记 + 构造当月网格 */
  const wearLogByDate = useMemo(() => {
    const map = new Map<string, WearLogEntry>();
    for (const log of wearLogs) {
      if (!map.has(log.date)) map.set(log.date, log);
    }
    return map;
  }, [wearLogs]);

  const calendarCells = useMemo(() => {
    const { year, month } = calendarMonth;
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateStr: string; day: number } | null> = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    const ym = `${year}-${String(month + 1).padStart(2, '0')}`;
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ dateStr: `${ym}-${String(d).padStart(2, '0')}`, day: d });
    }
    return cells;
  }, [calendarMonth]);

  const calendarMonthLoggedCount = useMemo(() => {
    const ym = `${calendarMonth.year}-${String(calendarMonth.month + 1).padStart(2, '0')}-`;
    let cnt = 0;
    for (const k of wearLogByDate.keys()) {
      if (k.startsWith(ym)) cnt++;
    }
    return cnt;
  }, [calendarMonth, wearLogByDate]);

  const shiftCalendarMonth = (delta: number) => {
    setCalendarMonth((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const todayDateStr = new Date().toISOString().slice(0, 10);

  const handleMarkLookbookWornToday = async (outfit: OutfitRecord) => {
    const ids = getAllSelectedItemIds(outfit.slots).filter((id) => itemsById.has(id));
    if (ids.length === 0) return;
    setMarkingOutfitId(outfit.id);
    try {
      await onMarkWornToday(ids, outfit.slots);
    } finally {
      setMarkingOutfitId(null);
    }
  };

  const handleToggleLogItem = (itemId: string) => {
    if (!editingLog) return;
    setEditingLog((prev) => {
      if (!prev) return prev;
      const exists = prev.itemIds.includes(itemId);
      return {
        ...prev,
        itemIds: exists
          ? prev.itemIds.filter((id) => id !== itemId)
          : [...prev.itemIds, itemId],
      };
    });
  };

  const handleConfirmSaveWearLog = async () => {
    if (!editingLog || !editingLog.date) return;
    setSavingLog(true);
    try {
      const nextSlots = buildSlotsFromSelectedIds(editingLog.itemIds, itemsById);
      await onSaveWearLog({
        id: editingLog.id,
        date: editingLog.date,
        slots: nextSlots,
        itemIds: editingLog.itemIds,
        weatherSummary: editingLog.weatherSummary.trim() || undefined,
        note: editingLog.note.trim() || undefined,
        createdAt: editingLog.createdAt,
      });
      setEditingLog(null);
    } finally {
      setSavingLog(false);
    }
  };

  const selectableLogItems = useMemo(() => {
    const q = logPickerSearch.trim().toLowerCase();
    return items.filter((it) => {
      if (it.isPrivate && it.category === 'innerwear') return false;
      if (!q) return true;
      const hay = `${it.name} ${it.brand} ${it.subCategory} ${it.colorName}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, logPickerSearch]);

  const showStylistBlock = focusTab === 'all' || focusTab === 'stylist';
  const showDiaryBlock = focusTab === 'all' || focusTab === 'diary';
  const showLookbookBlock = focusTab === 'all' || focusTab === 'lookbook';

  const isSectionOpen = (key: SectionKey) => focusTab !== 'all' || !collapsed[key];

  const focusTabs: { key: FocusTab; label: string; count?: number }[] = [
    { key: 'all', label: '全部总览' },
    { key: 'stylist', label: '造型与推荐', count: displaySuggestions.length },
    { key: 'diary', label: '穿衣日记', count: wearLogs.length },
    { key: 'lookbook', label: 'Lookbook', count: outfits.length },
  ];

  const readyGarmentCount = useMemo(
    () => items.filter((i) => !i.isPrivate && i.category !== 'innerwear' && i.status === 'in_closet').length,
    [items]
  );

  return (
    <div className="suggestions-page">
      {/* 实时气象与推荐控制台 */}
      <SpotlightCard className="weather-hero-card">
        <div className="weather-left">
          <div className="weather-city">
            <MapPin size={15} />
            <span>{weather?.city ?? '上海'}</span>
            <button
              type="button"
              className="micro-icon"
              onClick={onRefreshWeather}
              title="刷新实时天气"
            >
              <RefreshCw size={13} />
            </button>
          </div>
          {weather ? (
            <div className="weather-main-row">
              <span className="weather-temp">
                <AnimatedNumber value={weather.temp} suffix="°" />
              </span>
              <div>
                <div className="weather-desc">
                  <CloudSun size={15} /> {weather.weatherLabel} · 体感 {weather.apparentTemp}°C
                </div>
                <div className="muted-xs">
                  今日 {weather.tempMin}° / {weather.tempMax}° · 降水概率 {weather.precipProb}% ·{' '}
                  <Wind size={11} style={{ display: 'inline' }} /> {weather.windSpeed} km/h
                </div>
              </div>
            </div>
          ) : (
            <p className="muted-sm">暂未获取到实时天气，默认按当前季节给出搭配推荐</p>
          )}
        </div>

        <div className="weather-right">
          <label className="field-label">今日场合</label>
          <div className="tag-wrap mobile-scroll-row">
            {OCCASION_OPTIONS.map((occ) => (
              <button
                key={occ}
                type="button"
                className={`mini-pill ${occasion === occ ? 'active' : ''}`}
                onClick={() => {
                  setOccasion(occ);
                  setApiSuggestions([]);
                }}
              >
                {occ}
              </button>
            ))}
          </div>
        </div>
      </SpotlightCard>

      {/* V2.1 聚焦视图导航条（Motion layoutId 弹簧滑块）+ 一键全收/全展 */}
      <div className="suggest-dock-bar">
        <div className="suggest-focus-tabs" role="tablist" aria-label="穿搭建议分区">
          {focusTabs.map((t) => {
            const active = focusTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`suggest-focus-btn ${active ? 'active' : ''}`}
                onClick={() => setFocusTab(t.key)}
              >
                {active && (
                  <motion.span
                    layoutId="suggestFocusPill"
                    className="suggest-focus-pill"
                    transition={SPRING_SNAPPY}
                  />
                )}
                <span className="suggest-focus-inner">
                  <span>{t.label}</span>
                  {typeof t.count === 'number' && (
                    <em className="suggest-focus-count">{t.count}</em>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {focusTab === 'all' && (
          <button
            type="button"
            className="btn btn-sm suggest-fold-all-btn"
            onClick={toggleAllSections}
            title={anySectionExpanded ? '一键折叠全部区块，页面更清爽' : '展开全部区块'}
          >
            {anySectionExpanded ? <EyeOff size={13} /> : <Eye size={13} />}
            <span>{anySectionExpanded ? '全部收起' : '全部展开'}</span>
          </button>
        )}
      </div>

      {/* 区块 1：AI 私人造型师（支持电脑 Antigravity 免 Key + 自填 API） */}
      {showStylistBlock && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: EASE_EDITORIAL }}
          className="collapsible-section ai-stylist-panel"
        >
          <div
            className="section-collapse-head"
            onClick={() => focusTab === 'all' && toggleSection('stylist')}
            role={focusTab === 'all' ? 'button' : undefined}
            tabIndex={focusTab === 'all' ? 0 : undefined}
            onKeyDown={(e) => {
              if (focusTab === 'all' && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                toggleSection('stylist');
              }
            }}
          >
            <div className="section-head-left">
              <span className="section-ico-chip accent">
                <Wand2 size={15} />
              </span>
              <div className="section-head-text">
                <h3>AI 私人造型师</h3>
                <span className="muted-xs">
                  {activeStylistJob
                    ? '电脑 Antigravity 正在为你构思专属搭配…'
                    : stylistEngine === 'antigravity'
                      ? mode === 'cloud'
                        ? bridgeOnline
                          ? '电脑 Antigravity 在线 · 免 Key 直连衣橱多层叠穿策划'
                          : '电脑 Antigravity 待机 · 派单后上线自动回复'
                        : '需云同步模式连接电脑 Antigravity'
                      : hasTextAi
                        ? `自填接口 · ${aiSettings.model}`
                        : '暂未填外部 API Key，推荐直接使用免 Key 电脑 Antigravity'}
                </span>
              </div>
            </div>
            <div className="section-head-right">
              {activeStylistJob && (
                <span className="tiny-badge badge-job-active">
                  <Loader2 size={10} className="spin" /> 思考中
                </span>
              )}
              {focusTab === 'all' && (
                <span className={`collapse-chevron ${isSectionOpen('stylist') ? 'open' : ''}`}>
                  <ChevronDown size={16} />
                </span>
              )}
            </div>
          </div>

          <AnimatePresence initial={false}>
            {isSectionOpen('stylist') && (
              <motion.div
                key="stylist-body"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.24, ease: EASE_EDITORIAL }}
                style={{ overflow: 'hidden' }}
              >
                <div className="stylist-body-inner">
                  {/* 引擎切换胶囊 */}
                  <div className="stylist-engine-row">
                    <div className="seg-group">
                      <button
                        type="button"
                        className={`seg-btn ${stylistEngine === 'antigravity' ? 'active' : ''}`}
                        onClick={() => {
                          setStylistEngine('antigravity');
                          setAiError(null);
                        }}
                      >
                        <Laptop size={13} /> 电脑 Antigravity（免 Key）
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${stylistEngine === 'api' ? 'active' : ''}`}
                        onClick={() => {
                          setStylistEngine('api');
                          setAiError(null);
                        }}
                      >
                        <Sparkles size={13} /> 自填 API 接口
                      </button>
                    </div>
                    <button type="button" className="btn btn-sm" onClick={onOpenSettings}>
                      桥接与设置
                    </button>
                  </div>

                  {/* 快捷灵感标签 */}
                  <div className="stylist-quick-chips">
                    {QUICK_STYLIST_PROMPTS.map((q) => (
                      <button
                        key={q.label}
                        type="button"
                        className="mini-pill"
                        disabled={Boolean(activeStylistJob) || aiLoading}
                        onClick={() => handleAskStylist(q.prompt)}
                      >
                        <Sparkles size={11} /> {q.label}
                      </button>
                    ))}
                  </div>

                  {/* 输入提问行 */}
                  {stylistEngine === 'api' && !hasTextAi ? (
                    <div className="stylist-api-empty">
                      <span className="muted-sm">
                        当前未配置外部 DeepSeek / 通义千问 Key；建议直接切换到左侧「电脑 Antigravity（免 Key）」零成本使用。
                      </span>
                      <button type="button" className="btn btn-sm" onClick={onOpenSettings}>
                        去配置 API Key
                      </button>
                    </div>
                  ) : (
                    <div className="ai-input-row">
                      <input
                        type="text"
                        className="input-field"
                        placeholder={
                          stylistEngine === 'antigravity'
                            ? '告诉电脑 Antigravity 你的穿衣诉求：如 明天上海降温有雨，帮我用衣橱里的衬衫和卫衣搭出层次感…'
                            : '输入你的具体诉求，如：明天降温有小雨想通勤利落显瘦…'
                        }
                        value={aiPrompt}
                        onChange={(e) => setAiPrompt(e.target.value)}
                        onKeyDown={(e) =>
                          e.key === 'Enter' && !aiLoading && !activeStylistJob && handleAskStylist()
                        }
                      />
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        className="btn btn-primary btn-shimmer"
                        disabled={aiLoading || Boolean(activeStylistJob)}
                        onClick={() => handleAskStylist()}
                      >
                        {aiLoading || activeStylistJob ? (
                          <Loader2 size={15} className="spin" />
                        ) : stylistEngine === 'antigravity' ? (
                          <Laptop size={15} />
                        ) : (
                          <Sparkles size={15} />
                        )}
                        <span>
                          {activeStylistJob
                            ? '电脑构思中…'
                            : stylistEngine === 'antigravity'
                              ? '派电脑造型'
                              : '生成方案'}
                        </span>
                      </motion.button>
                    </div>
                  )}

                  {/* AffectUI 风格 Agent 运行状态轨 */}
                  <AnimatePresence>
                    {activeStylistJob && (
                      <motion.div
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        className="agent-trace-card"
                      >
                        <div className="agent-trace-top">
                          <div className="agent-trace-title">
                            <span className="agent-pulse-dot" />
                            <strong>
                              {activeStylistJob.status === 'running'
                                ? '电脑 Antigravity 正在深度搭配你的衣橱…'
                                : '已派单至云端队列，电脑 15 秒内自动接单…'}
                            </strong>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-ghost"
                            onClick={() => onCancelRenderJob(activeStylistJob.id)}
                          >
                            <X size={13} /> 取消任务
                          </button>
                        </div>
                        <div className="agent-trace-steps">
                          <span className="trace-step done">
                            <Check size={11} /> 诉求已入队
                          </span>
                          <span className="trace-sep" />
                          <span
                            className={`trace-step ${
                              activeStylistJob.status === 'running' ? 'active' : ''
                            }`}
                          >
                            读取 {readyGarmentCount} 件可穿衣物与气温
                          </span>
                          <span className="trace-sep" />
                          <span className="trace-step">回传 3 套叠穿方案</span>
                        </div>
                        {activeStylistJob.stylistPrompt && (
                          <div className="muted-xs">本次诉求：{activeStylistJob.stylistPrompt}</div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* 造型师总寄语气泡 */}
                  {latestStylistDoneJob?.stylistSummary && activeAiSource === 'antigravity' && (
                    <div className="stylist-summary-callout">
                      <Sparkles size={14} />
                      <div>
                        <strong>Antigravity 造型师点评：</strong>
                        <span>{latestStylistDoneJob.stylistSummary}</span>
                      </div>
                    </div>
                  )}

                  {latestStylistFailedJob && !activeStylistJob && !aiError && (
                    <div className="alert-error mt-4">
                      上次电脑造型未完成：{latestStylistFailedJob.error}
                    </div>
                  )}
                  {aiError && <div className="alert-error mt-4">{aiError}</div>}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.section>
      )}

      {/* 区块 2：推荐搭配列表 */}
      {showStylistBlock && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, delay: 0.03, ease: EASE_EDITORIAL }}
          className="collapsible-section"
        >
          <div
            className="section-collapse-head"
            onClick={() => focusTab === 'all' && toggleSection('recommend')}
            role={focusTab === 'all' ? 'button' : undefined}
            tabIndex={focusTab === 'all' ? 0 : undefined}
            onKeyDown={(e) => {
              if (focusTab === 'all' && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                toggleSection('recommend');
              }
            }}
          >
            <div className="section-head-left">
              <span className="section-ico-chip">
                <Sparkles size={15} />
              </span>
              <div className="section-head-text">
                <h3>
                  {activeAiSource === 'antigravity'
                    ? 'Antigravity 私人造型方案'
                    : activeAiSource === 'api'
                      ? 'AI 定制搭配方案'
                      : `智能推荐 · ${occasion}`}
                  <span className="section-count-pill">{displaySuggestions.length} 套</span>
                </h3>
                {!isSectionOpen('recommend') && displaySuggestions[0] && (
                  <span className="muted-xs">首推：{displaySuggestions[0].title}</span>
                )}
              </div>
            </div>
            <div className="section-head-right" onClick={(e) => e.stopPropagation()}>
              {activeAiSource !== 'rule' ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setPreferRuleView(true)}
                >
                  切回免费规则推荐
                </button>
              ) : agySuggestions.length > 0 || apiSuggestions.length > 0 ? (
                <button
                  type="button"
                  className="btn btn-sm btn-accent"
                  onClick={() => setPreferRuleView(false)}
                >
                  看 AI 定制方案
                </button>
              ) : null}
              {focusTab === 'all' && (
                <button
                  type="button"
                  className={`collapse-chevron-btn ${isSectionOpen('recommend') ? 'open' : ''}`}
                  onClick={() => toggleSection('recommend')}
                  aria-label="折叠或展开推荐搭配"
                >
                  <ChevronDown size={16} />
                </button>
              )}
            </div>
          </div>

          <AnimatePresence initial={false}>
            {isSectionOpen('recommend') && (
              <motion.div
                key="recommend-body"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.24, ease: EASE_EDITORIAL }}
                style={{ overflow: 'hidden' }}
              >
                <div className="section-collapse-body">
                  {displaySuggestions.length === 0 ? (
                    <div className="empty-card">
                      <p>至少录入 1 件上装和 1 件下装（且处于「在柜可穿」状态），即可自动生成每日推荐搭配。</p>
                    </div>
                  ) : (
                    <div className="suggestion-grid">
                      {displaySuggestions.map((sug, idx) => {
                        const slotItems = getAllSelectedItemIds(sug.slots)
                          .map((id) => itemsById.get(id))
                          .filter((x): x is GarmentItem => Boolean(x));
                        const busyTryOn = dispatchingSugId === sug.id;
                        return (
                          <motion.div
                            key={sug.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{
                              duration: 0.22,
                              delay: Math.min(idx, 6) * 0.03,
                              ease: EASE_EDITORIAL,
                            }}
                          >
                            <SpotlightCard className="suggestion-card editorial-lift-card">
                              <div className="sug-head">
                                <div>
                                  <h4>{sug.title}</h4>
                                  <div className="tag-wrap mt-4">
                                    {sug.tags.map((t) => (
                                      <span key={t} className="tiny-badge">
                                        {t}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                                <span className="score-pill">{sug.score} 分</span>
                              </div>

                              <div className="sug-thumbs">
                                {slotItems.map((it) => (
                                  <div key={it.id} className="sug-thumb-box" title={`${it.brand} ${it.name}`}>
                                    <GarmentImage mode={mode} imageId={it.frontImageId} alt={it.name} />
                                    <span>{it.subCategory}</span>
                                  </div>
                                ))}
                              </div>

                              <p className="sug-reason">{sug.reason}</p>

                              <div className="lookbook-action-row">
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => onApplySlotsToStudio(sug.slots)}
                                >
                                  <Layers size={14} /> 上试穿工坊
                                </button>
                                {mode === 'cloud' && (
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    disabled={busyTryOn}
                                    onClick={() => handleDispatchSuggestionTryOn(sug)}
                                  >
                                    {busyTryOn ? (
                                      <Loader2 size={14} className="spin" />
                                    ) : (
                                      <Laptop size={14} />
                                    )}
                                    <span>直接画实穿图</span>
                                  </button>
                                )}
                              </div>
                            </SpotlightCard>
                          </motion.div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.section>
      )}

      {/* 区块 3：穿衣日记时间轴（V2.1 支持编辑、改日期、补记与增删单品） */}
      {showDiaryBlock && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, delay: 0.06, ease: EASE_EDITORIAL }}
          className="collapsible-section"
        >
          <div
            className="section-collapse-head"
            onClick={() => focusTab === 'all' && toggleSection('diary')}
            role={focusTab === 'all' ? 'button' : undefined}
            tabIndex={focusTab === 'all' ? 0 : undefined}
            onKeyDown={(e) => {
              if (focusTab === 'all' && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                toggleSection('diary');
              }
            }}
          >
            <div className="section-head-left">
              <span className="section-ico-chip">
                <CalendarDays size={15} />
              </span>
              <div className="section-head-text">
                <h3>
                  穿衣日记
                  <span className="section-count-pill">{wearLogs.length} 条</span>
                </h3>
                {!isSectionOpen('diary') && wearLogs[0] && (
                  <span className="muted-xs">最近记录：{wearLogs[0].date}</span>
                )}
              </div>
            </div>
            <div className="section-head-right" onClick={(e) => e.stopPropagation()}>
              <div className="seg-group">
                <button
                  type="button"
                  className={`seg-btn ${diaryViewMode === 'cards' ? 'active' : ''}`}
                  onClick={() => setDiaryViewMode('cards')}
                  title="卡片时间轴视图"
                >
                  <LayoutGrid size={12} /> <span className="hide-xs">卡片</span>
                </button>
                <button
                  type="button"
                  className={`seg-btn ${diaryViewMode === 'calendar' ? 'active' : ''}`}
                  onClick={() => setDiaryViewMode('calendar')}
                  title="按月查看每日穿搭日历"
                >
                  <CalendarDays size={12} /> <span className="hide-xs">月历</span>
                </button>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-accent"
                onClick={() => openNewWearLog()}
                title="手动补记今天或前几天的穿搭日记"
              >
                <Plus size={13} /> 补记日记
              </button>
              {focusTab === 'all' && (
                <button
                  type="button"
                  className={`collapse-chevron-btn ${isSectionOpen('diary') ? 'open' : ''}`}
                  onClick={() => toggleSection('diary')}
                  aria-label="折叠或展开穿衣日记"
                >
                  <ChevronDown size={16} />
                </button>
              )}
            </div>
          </div>

          <AnimatePresence initial={false}>
            {isSectionOpen('diary') && (
              <motion.div
                key="diary-body"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.24, ease: EASE_EDITORIAL }}
                style={{ overflow: 'hidden' }}
              >
                <div className="section-collapse-body">
                  {diaryViewMode === 'calendar' ? (
                    <div className="diary-calendar-shell">
                      <div className="diary-cal-bar">
                        <div className="diary-cal-nav">
                          <button
                            type="button"
                            className="icon-btn-sm"
                            onClick={() => shiftCalendarMonth(-1)}
                            title="上个月"
                          >
                            <ChevronLeft size={15} />
                          </button>
                          <strong>
                            {calendarMonth.year} 年 {calendarMonth.month + 1} 月
                          </strong>
                          <button
                            type="button"
                            className="icon-btn-sm"
                            onClick={() => shiftCalendarMonth(1)}
                            title="下个月"
                          >
                            <ChevronRight size={15} />
                          </button>
                        </div>
                        <div className="diary-cal-meta">
                          <span className="tiny-badge">本月已记 {calendarMonthLoggedCount} 天</span>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                              const now = new Date();
                              setCalendarMonth({ year: now.getFullYear(), month: now.getMonth() });
                            }}
                          >
                            回到本月
                          </button>
                        </div>
                      </div>

                      <div className="diary-cal-weekdays">
                        {WEEKDAY_CN.map((w) => (
                          <span key={w}>{w.replace('周', '')}</span>
                        ))}
                      </div>

                      <div className="diary-cal-grid">
                        {calendarCells.map((cell, i) => {
                          if (!cell) {
                            return <div key={`empty-${i}`} className="diary-cal-cell is-pad" />;
                          }
                          const log = wearLogByDate.get(cell.dateStr);
                          const firstItem = log
                            ? log.itemIds
                                .map((id) => itemsById.get(id))
                                .find((x): x is GarmentItem => Boolean(x))
                            : undefined;
                          const isToday = cell.dateStr === todayDateStr;
                          return (
                            <button
                              key={cell.dateStr}
                              type="button"
                              className={`diary-cal-cell ${log ? 'has-log' : ''} ${
                                isToday ? 'is-today' : ''
                              }`}
                              onClick={() =>
                                log ? openEditWearLog(log) : openNewWearLog(cell.dateStr)
                              }
                              title={
                                log
                                  ? `${cell.dateStr}：已记 ${log.itemIds.length} 件，点击编辑`
                                  : `${cell.dateStr}：点击补记这天穿搭`
                              }
                            >
                              <span className="diary-cal-day">{cell.day}</span>
                              {log && firstItem ? (
                                <div className="diary-cal-thumb">
                                  <GarmentImage
                                    mode={mode}
                                    imageId={firstItem.frontImageId}
                                    alt={firstItem.name}
                                  />
                                  {log.itemIds.length > 1 && (
                                    <em>+{log.itemIds.length - 1}</em>
                                  )}
                                </div>
                              ) : (
                                <span className="diary-cal-add-hint">+</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : wearLogs.length === 0 ? (
                    <div className="empty-card">
                      <p>在「AI 试穿穿搭」点「记今日穿着」或直接点右上角「+ 补记日记」，按日期沉淀你的穿衣档案。</p>
                    </div>
                  ) : (
                    <div className="diary-timeline-grid">
                      {wearLogs.slice(0, 24).map((log, idx) => {
                        const wornItems = log.itemIds
                          .map((id) => itemsById.get(id))
                          .filter((x): x is GarmentItem => Boolean(x));
                        const badge = parseDateBadge(log.date);
                        return (
                          <motion.article
                            key={log.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{
                              duration: 0.22,
                              delay: Math.min(idx, 6) * 0.025,
                              ease: EASE_EDITORIAL,
                            }}
                            className="suggestion-card diary-entry-card editorial-lift-card"
                          >
                              <div className="diary-card-head">
                                <div className="diary-date-lockup">
                                  <div className="diary-date-pill">
                                    <strong>{badge.monthDay}</strong>
                                    <span>
                                      {badge.year} {badge.weekday}
                                    </span>
                                  </div>
                                  <div className="diary-meta-tags">
                                    {log.weatherSummary && (
                                      <span className="tiny-badge">{log.weatherSummary}</span>
                                    )}
                                    <span className="muted-xs">{wornItems.length} 件单品</span>
                                  </div>
                                </div>
                                <div className="diary-head-actions">
                                  <button
                                    type="button"
                                    className="icon-btn-sm"
                                    onClick={() => openEditWearLog(log)}
                                    title="编辑日期、天气、备注或增删单品"
                                  >
                                    <Edit3 size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn-sm"
                                    onClick={() => onDeleteWearLog(log.id)}
                                    title="删除这条记录"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </div>

                              {log.note && <p className="diary-note-quote">{log.note}</p>}

                              <div className="sug-thumbs">
                                {wornItems.map((it) => (
                                  <div key={it.id} className="sug-thumb-box" title={it.name}>
                                    <GarmentImage mode={mode} imageId={it.frontImageId} alt={it.name} />
                                    <span>{it.subCategory}</span>
                                  </div>
                                ))}
                              </div>

                              <div className="lookbook-action-row">
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => onApplySlotsToStudio(log.slots)}
                                >
                                  <Layers size={14} /> 复穿这套去试穿
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => openEditWearLog(log)}
                                >
                                  <Edit3 size={13} /> 改日期/编辑
                                </button>
                              </div>
                            </motion.article>
                          );
                        })}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.section>
      )}

      {/* 区块 4：已保存穿搭 Lookbook */}
      {showLookbookBlock && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, delay: 0.09, ease: EASE_EDITORIAL }}
          className="collapsible-section"
        >
          <div
            className="section-collapse-head"
            onClick={() => focusTab === 'all' && toggleSection('lookbook')}
            role={focusTab === 'all' ? 'button' : undefined}
            tabIndex={focusTab === 'all' ? 0 : undefined}
            onKeyDown={(e) => {
              if (focusTab === 'all' && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                toggleSection('lookbook');
              }
            }}
          >
            <div className="section-head-left">
              <span className="section-ico-chip">
                <Bookmark size={15} />
              </span>
              <div className="section-head-text">
                <h3>
                  我的穿搭 Lookbook
                  <span className="section-count-pill">{outfits.length} 套</span>
                </h3>
                {!isSectionOpen('lookbook') && outfits[0] && (
                  <span className="muted-xs">最近保存：{outfits[0].name}</span>
                )}
              </div>
            </div>
            <div className="section-head-right">
              {focusTab === 'all' && (
                <span className={`collapse-chevron ${isSectionOpen('lookbook') ? 'open' : ''}`}>
                  <ChevronDown size={16} />
                </span>
              )}
            </div>
          </div>

          <AnimatePresence initial={false}>
            {isSectionOpen('lookbook') && (
              <motion.div
                key="lookbook-body"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.24, ease: EASE_EDITORIAL }}
                style={{ overflow: 'hidden' }}
              >
                <div className="section-collapse-body">
                  {outfits.length === 0 ? (
                    <div className="empty-card">
                      <p>在「AI 试穿穿搭」中搭好满意的造型后点击「保存穿搭」，这里会沉淀你的专属 Lookbook，并可一键派给电脑 Antigravity 画真实试穿大片。</p>
                    </div>
                  ) : (
                    <div className="suggestion-grid">
                      {outfits.map((outfit, idx) => {
                        const slotItems = getAllSelectedItemIds(outfit.slots)
                          .map((id) => itemsById.get(id))
                          .filter((x): x is GarmentItem => Boolean(x));
                        const activeJob = renderJobs.find(
                          (j) =>
                            j.kind === 'outfit_tryon' &&
                            j.outfitId === outfit.id &&
                            (j.status === 'pending' || j.status === 'running')
                        );
                        const isBusy = Boolean(activeJob) || dispatchingOutfitId === outfit.id;

                        return (
                          <motion.div
                            key={outfit.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{
                              duration: 0.22,
                              delay: Math.min(idx, 6) * 0.03,
                              ease: EASE_EDITORIAL,
                            }}
                          >
                            <SpotlightCard className="suggestion-card editorial-lift-card">
                              <div className="sug-head">
                                <div>
                                  <h4>{outfit.name}</h4>
                                  <div className="tag-wrap mt-4">
                                    <span className="tiny-badge">{outfit.occasion}</span>
                                    {activeJob ? (
                                      <button
                                        type="button"
                                        className="tiny-badge badge-job-active is-cancelable"
                                        onClick={() => onCancelRenderJob(activeJob.id)}
                                        title="点击取消本次绘制任务"
                                      >
                                        <Loader2 size={10} className="spin" />
                                        <span>
                                          {activeJob.status === 'running' ? '电脑绘制中' : '排队画试穿'}
                                        </span>
                                        <X size={10} />
                                      </button>
                                    ) : outfit.tryOnImageId ? (
                                      <span className="tiny-badge badge-cloud-tryon">
                                        <Sparkles size={10} style={{ display: 'inline', marginRight: 2 }} />
                                        云端 AI 试穿大片
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                                <div className="diary-head-actions">
                                  <button
                                    type="button"
                                    className="icon-btn-sm"
                                    onClick={() => openEditOutfitModal(outfit)}
                                    title="编辑穿搭名称、场合与备注"
                                  >
                                    <Edit3 size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn-sm"
                                    onClick={() => onDeleteOutfit(outfit.id)}
                                    title="删除此穿搭"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </div>

                              {outfit.tryOnImageId && (
                                <div className="lookbook-tryon-hero">
                                  <div
                                    className="lookbook-tryon-click"
                                    onClick={() => openCloudTryOnLightbox(outfit.tryOnImageId!)}
                                  >
                                    <GarmentImage
                                      mode={mode}
                                      imageId={outfit.tryOnImageId}
                                      alt={`${outfit.name} AI 试穿大片`}
                                      className="lookbook-tryon-img"
                                    />
                                  </div>
                                  <div className="lookbook-tryon-tools">
                                    <button
                                      type="button"
                                      className="hud-pill"
                                      onClick={() => openCloudTryOnLightbox(outfit.tryOnImageId!)}
                                      title="全屏查看高清试穿大片"
                                    >
                                      <Maximize2 size={11} />
                                    </button>
                                    <button
                                      type="button"
                                      className="hud-pill"
                                      onClick={() => downloadCloudTryOn(outfit.tryOnImageId!, outfit.name)}
                                      title="保存试穿大片"
                                    >
                                      <Download size={11} />
                                    </button>
                                  </div>
                                </div>
                              )}

                              <div className="sug-thumbs">
                                {slotItems.map((it) => (
                                  <div key={it.id} className="sug-thumb-box" title={it.name}>
                                    <GarmentImage mode={mode} imageId={it.frontImageId} alt={it.name} />
                                    <span>{it.subCategory}</span>
                                  </div>
                                ))}
                              </div>
                              {outfit.note && <p className="sug-reason">{outfit.note}</p>}
                              <div className="lookbook-action-row">
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => onApplySlotsToStudio(outfit.slots, outfit)}
                                >
                                  <Layers size={14} /> 载入试穿
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  disabled={markingOutfitId === outfit.id || slotItems.length === 0}
                                  onClick={() => handleMarkLookbookWornToday(outfit)}
                                  title="直接记入今天的穿衣日记，并为整套单品穿着次数 +1"
                                >
                                  {markingOutfitId === outfit.id ? (
                                    <Loader2 size={13} className="spin" />
                                  ) : (
                                    <CheckCircle2 size={13} />
                                  )}
                                  <span>今日穿这套</span>
                                </button>
                                {mode === 'cloud' &&
                                  (activeJob ? (
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-danger-ghost"
                                      onClick={() => onCancelRenderJob(activeJob.id)}
                                    >
                                      <X size={14} />
                                      <span>取消{activeJob.status === 'running' ? '绘制' : '排队'}</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      className={`btn btn-sm ${
                                        outfit.tryOnImageId ? '' : 'btn-primary btn-shimmer'
                                      }`}
                                      disabled={isBusy}
                                      onClick={() => handleDispatchLookbook(outfit)}
                                    >
                                      {isBusy ? (
                                        <Loader2 size={14} className="spin" />
                                      ) : (
                                        <Laptop size={14} />
                                      )}
                                      <span>{outfit.tryOnImageId ? '重画试穿' : '派电脑画试穿'}</span>
                                    </button>
                                  ))}
                              </div>
                            </SpotlightCard>
                          </motion.div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.section>
      )}

      {/* V2.1 穿衣日记编辑 / 补记原生 Bottom Sheet 弹窗 */}
      <AnimatePresence>
        {editingLog && (
          <MotionModal size="md" onClose={() => setEditingLog(null)}>
            <div className="modal-header">
              <div>
                <h3>{editingLog.isNew ? '补记穿衣日记' : '编辑穿衣日记'}</h3>
                <p className="muted-xs">修改日期、天气与穿搭心得，勾选增删单品会自动校准穿着次数</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setEditingLog(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="modal-body diary-edit-body">
              <div className="diary-edit-grid2">
                <div className="form-section">
                  <label className="field-label">穿着日期</label>
                  <input
                    type="date"
                    className="input-field"
                    value={editingLog.date}
                    onChange={(e) => setEditingLog({ ...editingLog, date: e.target.value })}
                  />
                </div>
                <div className="form-section">
                  <label className="field-label">当日天气（选填）</label>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="如：上海 8°C 晴转多云"
                    value={editingLog.weatherSummary}
                    onChange={(e) =>
                      setEditingLog({ ...editingLog, weatherSummary: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="form-section">
                <label className="field-label">穿搭心得 / 备注（选填）</label>
                <textarea
                  className="input-field diary-note-textarea"
                  rows={2}
                  placeholder="如：衬衫叠半拉链卫衣刚刚好，室内脱羽绒服依然有型…"
                  value={editingLog.note}
                  onChange={(e) => setEditingLog({ ...editingLog, note: e.target.value })}
                />
              </div>

              <div className="form-section">
                <div className="diary-picker-head">
                  <label className="field-label">
                    当天穿的单品（已选 {editingLog.itemIds.length} 件）
                  </label>
                  <div className="diary-picker-search">
                    <Search size={12} />
                    <input
                      type="text"
                      placeholder="搜衣名或品牌…"
                      value={logPickerSearch}
                      onChange={(e) => setLogPickerSearch(e.target.value)}
                    />
                  </div>
                </div>
                <div className="diary-item-picker-grid">
                  {selectableLogItems.map((it) => {
                    const checked = editingLog.itemIds.includes(it.id);
                    return (
                      <button
                        key={it.id}
                        type="button"
                        className={`diary-pick-card ${checked ? 'selected' : ''}`}
                        onClick={() => handleToggleLogItem(it.id)}
                      >
                        <div className="diary-pick-thumb">
                          <GarmentImage mode={mode} imageId={it.frontImageId} alt={it.name} />
                          {checked && (
                            <span className="diary-pick-check">
                              <Check size={11} />
                            </span>
                          )}
                        </div>
                        <div className="diary-pick-title">{it.name}</div>
                        <div className="diary-pick-brand">
                          <BrandLogo brand={it.brand} size={12} />
                          <span>{it.subCategory}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn" onClick={() => setEditingLog(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary btn-shimmer"
                disabled={savingLog || !editingLog.date || editingLog.itemIds.length === 0}
                onClick={handleConfirmSaveWearLog}
              >
                {savingLog ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
                <span>{savingLog ? '保存中…' : '保存日记'}</span>
              </button>
            </div>
          </MotionModal>
        )}
      </AnimatePresence>

      {/* V2.2 Lookbook 穿搭编辑弹窗（改名/改场合/补备注，保留云端 AI 试穿大片） */}
      <AnimatePresence>
        {editingOutfit && (
          <MotionModal size="sm" onClose={() => setEditingOutfit(null)}>
            <div className="modal-header">
              <div>
                <h3>编辑 Lookbook 穿搭</h3>
                <p className="muted-xs">修改名称、场合与备注，不影响已保存的云端 AI 试穿大片</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setEditingOutfit(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-section">
                <label className="field-label">穿搭名称</label>
                <input
                  type="text"
                  className="input-field"
                  value={editingOutfit.name}
                  onChange={(e) => setEditingOutfit({ ...editingOutfit, name: e.target.value })}
                />
              </div>
              <div className="form-section">
                <label className="field-label">适用场合</label>
                <div className="tag-wrap">
                  {OCCASION_OPTIONS.map((occ) => (
                    <button
                      key={occ}
                      type="button"
                      className={`mini-pill ${editingOutfit.occasion === occ ? 'active' : ''}`}
                      onClick={() => setEditingOutfit({ ...editingOutfit, occasion: occ })}
                    >
                      {occ}
                    </button>
                  ))}
                </div>
              </div>
              <div className="form-section">
                <label className="field-label">穿搭备注（选填）</label>
                <textarea
                  className="input-field diary-note-textarea"
                  rows={2}
                  placeholder="记录穿法细节、配饰搭配或适合温度…"
                  value={editingOutfit.note}
                  onChange={(e) => setEditingOutfit({ ...editingOutfit, note: e.target.value })}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn" onClick={() => setEditingOutfit(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary btn-shimmer"
                disabled={savingOutfitEdit || !editingOutfit.name.trim()}
                onClick={handleConfirmSaveOutfitEdit}
              >
                {savingOutfitEdit ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
                <span>{savingOutfitEdit ? '保存中…' : '保存修改'}</span>
              </button>
            </div>
          </MotionModal>
        )}
      </AnimatePresence>

      {/* Motion 缩放灯箱 */}
      <AnimatePresence>
        {lightboxImgUrl && (
          <motion.div
            className="ai-lightbox"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setLightboxImgUrl(null)}
          >
            <button
              type="button"
              className="icon-btn ai-lightbox-close"
              onClick={() => setLightboxImgUrl(null)}
            >
              <X size={20} />
            </button>
            <motion.img
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={SPRING_SNAPPY}
              src={lightboxImgUrl}
              alt="云端 AI 试穿高清大片"
              onClick={(e) => e.stopPropagation()}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
