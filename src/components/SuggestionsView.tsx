import React, { useMemo, useState } from 'react';
import {
  Box,
  CalendarDays,
  CloudSun,
  Download,
  Laptop,
  Loader2,
  MapPin,
  Maximize2,
  RefreshCw,
  Sparkles,
  Trash2,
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
import { AnimatedNumber, SpotlightCard } from './MotionPrimitives';
import { resolveImageUrl } from '../lib/storage';
import { getAllSelectedItemIds } from '../lib/layering';

interface SuggestionsViewProps {
  mode: StorageMode;
  items: GarmentItem[];
  outfits: OutfitRecord[];
  wearLogs: WearLogEntry[];
  weather: WeatherInfo | null;
  aiSettings: AiSettings;
  renderJobs: CloudRenderJob[];
  onRefreshWeather: () => void;
  onApplySlotsToStudio: (slots: OutfitSlots, outfit?: OutfitRecord) => void;
  onDispatchOutfitTryOn: (opts: {
    slots: OutfitSlots;
    outfit?: OutfitRecord;
    viewMode?: TryOnViewMode;
    scene?: TryOnSceneMode;
  }) => Promise<void>;
  onCancelRenderJob: (jobId: string) => Promise<void>;
  onDeleteOutfit: (id: string) => void;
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
  onRefreshWeather,
  onApplySlotsToStudio,
  onDispatchOutfitTryOn,
  onCancelRenderJob,
  onDeleteOutfit,
  onDeleteWearLog,
  onOpenSettings,
}) => {
  const [occasion, setOccasion] = useState(OCCASION_OPTIONS[0]);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiSuggestions, setAiSuggestions] = useState<OutfitSuggestion[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [lightboxImgUrl, setLightboxImgUrl] = useState<string | null>(null);
  const [dispatchingOutfitId, setDispatchingOutfitId] = useState<string | null>(null);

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

  const itemsById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const ruleSuggestions = useMemo(
    () => generateSmartSuggestions(items, weather, occasion),
    [items, weather, occasion]
  );

  const displaySuggestions = aiSuggestions.length > 0 ? aiSuggestions : ruleSuggestions;

  const hasTextAi = Boolean(aiSettings.enabled && aiSettings.apiKey.trim());

  const handleAskAi = async () => {
    setAiError(null);
    setAiLoading(true);
    try {
      const prompt = aiPrompt.trim() || `今天打算${occasion}，请帮我搭配好看且合温度的衣服`;
      const res = await generateAiStylistSuggestions(aiSettings, items, weather, prompt);
      setAiSuggestions(res);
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
                  setAiSuggestions([]);
                }}
              >
                {occ}
              </button>
            ))}
          </div>
        </div>
      </SpotlightCard>

      {/* 可选 AI 造型师对话条 */}
      <div className="ai-bar-card">
        <div className="ai-bar-head">
          <div className="ai-bar-title">
            <Sparkles size={16} />
            <strong>AI 私人造型师</strong>
            <span className="muted-xs">
              {hasTextAi
                ? `已接入 ${aiSettings.model}（按需调用你自己的文本接口）`
                : '当前使用免费内置色彩 + 温感引擎；也可在设置选填 DeepSeek / 通义千问'}
            </span>
          </div>
          {!hasTextAi && (
            <button type="button" className="btn btn-sm" onClick={onOpenSettings}>
              设置 / 电脑桥接
            </button>
          )}
        </div>

        {hasTextAi && (
          <div className="ai-input-row">
            <input
              type="text"
              className="input-field"
              placeholder="输入你的具体诉求，如：明天降温有小雨想通勤利落显瘦，或者帮我把这件羽绒服搭出休闲感…"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAskAi()}
            />
            <button
              type="button"
              className="btn btn-primary"
              disabled={aiLoading}
              onClick={handleAskAi}
            >
              {aiLoading ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
              生成方案
            </button>
          </div>
        )}
        {aiError && <div className="alert-error mt-6">{aiError}</div>}
      </div>

      {/* 推荐搭配列表 */}
      <div className="section-block">
        <div className="section-header-row">
          <h3>{aiSuggestions.length > 0 ? 'AI 定制搭配方案' : `智能推荐 · ${occasion}`}</h3>
          {aiSuggestions.length > 0 && (
            <button type="button" className="btn btn-sm" onClick={() => setAiSuggestions([])}>
              切回免 Key 规则推荐
            </button>
          )}
        </div>

        {displaySuggestions.length === 0 ? (
          <div className="empty-card">
            <p>至少录入 1 件上装和 1 件下装（且处于「在柜可穿」状态），即可自动生成每日推荐搭配。</p>
          </div>
        ) : (
          <div className="suggestion-grid">
            {displaySuggestions.map((sug) => {
              const slotItems = getAllSelectedItemIds(sug.slots)
                .map((id) => itemsById.get(id))
                .filter((x): x is GarmentItem => Boolean(x));
              return (
                <div key={sug.id} className="suggestion-card">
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
                      <div key={it.id} className="sug-thumb-box" title={it.name}>
                        <GarmentImage mode={mode} imageId={it.frontImageId} alt={it.name} />
                        <span>{it.subCategory}</span>
                      </div>
                    ))}
                  </div>

                  <p className="sug-reason">{sug.reason}</p>

                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    onClick={() => onApplySlotsToStudio(sug.slots)}
                  >
                    <Box size={15} /> 上 3D 旋转台试穿
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 穿衣日记时间轴 */}
      <div className="section-block">
        <div className="section-header-row">
          <h3>
            <CalendarDays size={16} style={{ display: 'inline', marginRight: 6, verticalAlign: -2 }} />
            穿衣日记（{wearLogs.length} 条记录）
          </h3>
        </div>
        {wearLogs.length === 0 ? (
          <div className="empty-card">
            <p>在「3D 试衣与穿搭」中点击「记今日穿着」，这里会自动按日期记录你的每日穿衣档案与气温。</p>
          </div>
        ) : (
          <div className="suggestion-grid">
            {wearLogs.slice(0, 12).map((log) => {
              const wornItems = log.itemIds
                .map((id) => itemsById.get(id))
                .filter((x): x is GarmentItem => Boolean(x));
              return (
                <div key={log.id} className="suggestion-card">
                  <div className="sug-head">
                    <div>
                      <h4>{log.date}</h4>
                      {log.weatherSummary && <span className="tiny-badge">{log.weatherSummary}</span>}
                    </div>
                    <button
                      type="button"
                      className="icon-btn-sm"
                      onClick={() => onDeleteWearLog(log.id)}
                      title="删除这条记录"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="sug-thumbs">
                    {wornItems.map((it) => (
                      <div key={it.id} className="sug-thumb-box">
                        <GarmentImage mode={mode} imageId={it.frontImageId} alt={it.name} />
                        <span>{it.subCategory}</span>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn btn-block"
                    onClick={() => onApplySlotsToStudio(log.slots)}
                  >
                    <Box size={15} /> 复穿这套上 3D 台
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 已保存穿搭 Lookbook */}
      <div className="section-block">
        <div className="section-header-row">
          <h3>我的穿搭 Lookbook（{outfits.length} 套）</h3>
        </div>
        {outfits.length === 0 ? (
          <div className="empty-card">
            <p>在「3D 试衣与穿搭」中搭好满意的造型后点击「保存穿搭」，这里会沉淀你的专属 Lookbook，并可一键派给电脑 Antigravity 画真实试穿大片。</p>
          </div>
        ) : (
          <div className="suggestion-grid">
            {outfits.map((outfit) => {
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
                <div key={outfit.id} className="suggestion-card">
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
                            <span>{activeJob.status === 'running' ? '电脑绘制中' : '排队画试穿'}</span>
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
                    <button
                      type="button"
                      className="icon-btn-sm"
                      onClick={() => onDeleteOutfit(outfit.id)}
                      title="删除此穿搭"
                    >
                      <Trash2 size={14} />
                    </button>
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
                      <div key={it.id} className="sug-thumb-box">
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
                      <Box size={14} /> 上 3D 台
                    </button>
                    {mode === 'cloud' && (
                      activeJob ? (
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
                          className={`btn btn-sm ${outfit.tryOnImageId ? '' : 'btn-primary btn-shimmer'}`}
                          disabled={isBusy}
                          onClick={() => handleDispatchLookbook(outfit)}
                        >
                          {isBusy ? <Loader2 size={14} className="spin" /> : <Laptop size={14} />}
                          <span>{outfit.tryOnImageId ? '重画试穿' : '派电脑画试穿'}</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {lightboxImgUrl && (
        <div className="ai-lightbox" onClick={() => setLightboxImgUrl(null)}>
          <button
            type="button"
            className="icon-btn ai-lightbox-close"
            onClick={() => setLightboxUrlNullSafe(setLightboxImgUrl)}
          >
            <X size={20} />
          </button>
          <img
            src={lightboxImgUrl}
            alt="云端 AI 试穿高清大片"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};

function setLightboxUrlNullSafe(setter: React.Dispatch<React.SetStateAction<string | null>>) {
  setter(null);
}
