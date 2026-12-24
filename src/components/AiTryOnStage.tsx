import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Clock,
  Download,
  ImagePlus,
  Laptop,
  Loader2,
  Maximize2,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
  Wand2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  BodyShapeKey,
  CloudRenderJob,
  GarmentItem,
  OutfitRecord,
  OutfitSlots,
  StorageMode,
  TryOnSceneMode,
  TryOnViewMode,
  UserPreferences,
} from '../types';
import { resolveImageUrl } from '../lib/storage';
import { computeSlotsSignature, getUpperLayers } from '../lib/layering';
import { GarmentImage } from './GarmentImage';
import { SPRING_SNAPPY } from './MotionPrimitives';

interface AiTryOnStageProps {
  mode: StorageMode;
  bodyShape: BodyShapeKey;
  slots: OutfitSlots;
  itemsById: Map<string, GarmentItem>;
  outfits: OutfitRecord[];
  preferences: UserPreferences;
  renderJobs: CloudRenderJob[];
  bridgeConfigured: boolean;
  bridgeOnline: boolean;
  onDispatchOutfitTryOn: (opts: {
    slots: OutfitSlots;
    outfit?: OutfitRecord;
    viewMode: TryOnViewMode;
    scene: TryOnSceneMode;
    customNote?: string;
  }) => Promise<void>;
  onCancelRenderJob: (jobId: string) => Promise<void>;
  onSaveTryOnToCloud: (blob: Blob, slots: OutfitSlots, caption?: string) => Promise<void>;
  onUploadCloudAvatar: (blob: Blob) => Promise<void>;
  onClearCloudAvatar: () => Promise<void>;
  onRefreshBridgeStatus: () => Promise<void>;
  onOpenSettings: () => void;
}

const VIEW_OPTIONS: { key: TryOnViewMode; label: string; desc: string }[] = [
  { key: 'front', label: '全身正面大片', desc: '3:4 竖屏全身' },
  { key: 'front_back', label: '正面 + 背面双视角', desc: '4:3 正反对照' },
  { key: 'three_view', label: '正 · 侧 · 背三视图', desc: '16:9 棚拍全视角' },
];

const SCENE_OPTIONS: { key: TryOnSceneMode; label: string }[] = [
  { key: 'studio_white', label: '纯白高定影棚' },
  { key: 'editorial_warm', label: '暖灰杂志棚拍' },
  { key: 'street_natural', label: '城市自然街拍' },
  { key: 'business_window', label: '商务落地窗' },
];

const LAYERING_QUICK_TAGS: { label: string; text: string }[] = [
  { label: '外套敞开露内搭', text: '外套敞开不拉拉链露出内搭与中层层次' },
  { label: '下摆露白T边', text: '内搭T恤下摆自然露出2-3cm白边增加层次' },
  { label: '露衬衫领/袖口', text: '中层衬衫领口与袖口从外层自然叠露' },
  { label: '内搭扎裤腰', text: '内搭上衣下摆扎进裤腰拉高腰线' },
  { label: '卷裤脚露中筒袜', text: '裤脚微卷露出中筒袜与鞋面衔接' },
  { label: '围巾绕颈垂坠', text: '围巾自然绕颈搭在外套领口外侧' },
];

function slotsSignature(slots?: OutfitSlots): string {
  return computeSlotsSignature(slots);
}

async function compressFileToWebpBlob(inputBlob: Blob, maxDim = 1440): Promise<Blob> {
  const url = URL.createObjectURL(inputBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('读取图片失败'));
      el.src = url;
    });
    const sc = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round(img.naturalWidth * sc));
    const h = Math.max(1, Math.round(img.naturalHeight * sc));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(img, 0, 0, w, h);
    return await new Promise<Blob>((resolve, reject) => {
      c.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('压缩图片失败'))),
        'image/webp',
        0.9
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const AiTryOnStage: React.FC<AiTryOnStageProps> = ({
  mode,
  slots,
  itemsById,
  outfits,
  preferences,
  renderJobs,
  bridgeConfigured,
  bridgeOnline,
  onDispatchOutfitTryOn,
  onCancelRenderJob,
  onSaveTryOnToCloud,
  onUploadCloudAvatar,
  onClearCloudAvatar,
  onRefreshBridgeStatus,
  onOpenSettings,
}) => {
  const [viewMode, setViewMode] = useState<TryOnViewMode>('front');
  const [scene, setScene] = useState<TryOnSceneMode>('editorial_warm');
  const [selectedLayerTags, setSelectedLayerTags] = useState<string[]>([]);
  const [customNote, setCustomNote] = useState('');
  const [dispatching, setDispatching] = useState(false);
  const [savingCloud, setSavingCloud] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [refreshingBridge, setRefreshingBridge] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const externalImgRef = useRef<HTMLInputElement | null>(null);

  const activeItems = useMemo(() => {
    const out: { slot: string; layerBadge?: string; item: GarmentItem }[] = [];
    const upperIds = getUpperLayers(slots);
    const validUpper = upperIds
      .map((id) => itemsById.get(id))
      .filter((x): x is GarmentItem => Boolean(x));
    validUpper.forEach((item, idx) => {
      const badge =
        validUpper.length === 1
          ? undefined
          : idx === 0
            ? '第1层·里'
            : idx === validUpper.length - 1
              ? `第${idx + 1}层·外`
              : `第${idx + 1}层`;
      out.push({ slot: `upper_${idx}`, layerBadge: badge, item });
    });

    const rest: ('bottom' | 'socks' | 'shoes' | 'scarf_hat' | 'bag_acc')[] = [
      'bottom',
      'socks',
      'shoes',
      'scarf_hat',
      'bag_acc',
    ];
    for (const k of rest) {
      const id = slots[k];
      const item = typeof id === 'string' ? itemsById.get(id) : undefined;
      if (item) out.push({ slot: k, item });
    }
    return out;
  }, [slots, itemsById]);

  const currentSig = useMemo(() => slotsSignature(slots), [slots]);

  /** 匹配当前穿搭组合对应的 Lookbook 记录（是否已有云端大片） */
  const matchedOutfit = useMemo(() => {
    if (activeItems.length === 0) return null;
    return outfits.find((o) => slotsSignature(o.slots) === currentSig) ?? null;
  }, [outfits, currentSig, activeItems.length]);

  const matchedCloudOutfit = matchedOutfit?.tryOnImageId ? matchedOutfit : null;

  /** 匹配当前穿搭正在排队或绘制中的云端任务 */
  const activeJob = useMemo(() => {
    if (activeItems.length === 0) return null;
    return (
      renderJobs.find(
        (j) =>
          j.kind === 'outfit_tryon' &&
          (j.status === 'pending' || j.status === 'running') &&
          ((matchedOutfit && j.outfitId === matchedOutfit.id) ||
            (j.slots && slotsSignature(j.slots) === currentSig))
      ) ?? null
    );
  }, [renderJobs, matchedOutfit, currentSig, activeItems.length]);

  /** 最近一次同穿搭失败任务（便于提示用户重试） */
  const recentFailedJob = useMemo(() => {
    if (activeJob || activeItems.length === 0) return null;
    return (
      renderJobs.find(
        (j) =>
          j.kind === 'outfit_tryon' &&
          j.status === 'failed' &&
          ((matchedOutfit && j.outfitId === matchedOutfit.id) ||
            (j.slots && slotsSignature(j.slots) === currentSig))
      ) ?? null
    );
  }, [renderJobs, activeJob, matchedOutfit, currentSig, activeItems.length]);

  const handleUploadAvatar = async (file: File) => {
    setAvatarBusy(true);
    setErrorMsg(null);
    try {
      const webpBlob = await compressFileToWebpBlob(file, 1080);
      await onUploadCloudAvatar(webpBlob);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '上传本人参考照失败');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleDispatch = async () => {
    if (mode !== 'cloud') {
      setErrorMsg('当前为本机离线模式，请先切换为 Cloudflare 云同步模式后再派单给电脑 Antigravity。');
      return;
    }
    if (activeItems.length === 0) {
      setErrorMsg('请先在右侧 7 大部位里至少选 1 件衣物');
      return;
    }
    setDispatching(true);
    setErrorMsg(null);
    const mergedNote = [...selectedLayerTags, customNote.trim()].filter(Boolean).join('；');
    try {
      await onDispatchOutfitTryOn({
        slots,
        outfit: matchedOutfit ?? undefined,
        viewMode,
        scene,
        customNote: mergedNote || undefined,
      });
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '派发云端画图任务失败');
    } finally {
      setDispatching(false);
    }
  };

  /** 也保留手动导入外部画好大片直接存云端 KV 的通道 */
  const handleUploadExternalTryOn = async (file: File) => {
    if (activeItems.length === 0) {
      setErrorMsg('请先在右侧选中这套穿搭对应的衣物，再上传成图绑定到云端');
      return;
    }
    setSavingCloud(true);
    setErrorMsg(null);
    try {
      const webpBlob = await compressFileToWebpBlob(file, 1440);
      await onSaveTryOnToCloud(webpBlob, slots);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '上传成图至云端失败');
    } finally {
      setSavingCloud(false);
    }
  };

  const handleOpenCloudLightbox = async () => {
    if (!matchedCloudOutfit?.tryOnImageId) return;
    const url = await resolveImageUrl(mode, matchedCloudOutfit.tryOnImageId);
    if (url) setLightboxUrl(url);
  };

  const handleDownloadCloud = async () => {
    if (!matchedCloudOutfit?.tryOnImageId) return;
    const url = await resolveImageUrl(mode, matchedCloudOutfit.tryOnImageId);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${matchedCloudOutfit.name.replace(/[\\/:*?"<>|]/g, '_')}-tryon.webp`;
    a.click();
  };

  const avatarImageId = preferences.avatarImageId;

  return (
    <div className="ai-tryon-shell">
      {/* 顶部栏：电脑 Antigravity 桥接在线态 + 本人云端参考照 + 手动上传 */}
      <div className="ai-tryon-topbar">
        <div className="ai-tryon-badge">
          <Sparkles size={13} />
          <span>Antigravity 真实试穿</span>
          {activeJob ? (
            <em className="ai-pending-dot">
              {activeJob.status === 'running' ? '电脑正在绘图中…' : '云端排队中'}
            </em>
          ) : matchedCloudOutfit ? (
            <em className="ai-ready-dot">已命中云端大片 · 零算力复用</em>
          ) : mode === 'cloud' && bridgeOnline ? (
            <em className="ai-ready-dot">电脑在线 · 自动接单</em>
          ) : (
            <em className="ai-pending-dot">
              {bridgeConfigured ? '电脑离线 · 下单自动排队' : '待启用电脑桥接'}
            </em>
          )}
        </div>

        <div className="ai-tryon-top-btns">
          <button
            type="button"
            className="btn btn-sm"
            disabled={savingCloud || activeItems.length === 0}
            onClick={() => externalImgRef.current?.click()}
            title="手动导入已画好的试穿图绑定至这套穿搭云端 KV"
          >
            {savingCloud ? <Loader2 size={13} className="spin" /> : <Upload size={13} />}
            <span className="hide-xs">传成图</span>
          </button>
          <button
            type="button"
            className={`btn btn-sm ${avatarImageId ? 'btn-accent' : ''}`}
            disabled={avatarBusy}
            onClick={() => avatarInputRef.current?.click()}
            title="上传本人全身参考照存入私人 KV，电脑 Antigravity 画试穿时会自动参考你的身形与脸部"
          >
            {avatarBusy ? (
              <Loader2 size={13} className="spin" />
            ) : avatarImageId ? (
              <UserCheck size={13} />
            ) : (
              <ImagePlus size={13} />
            )}
            <span>{avatarImageId ? '已设底照' : '本人照'}</span>
          </button>
          {avatarImageId && (
            <button
              type="button"
              className="micro-icon"
              onClick={onClearCloudAvatar}
              title="清除云端本人参考照"
            >
              <X size={13} />
            </button>
          )}
          {mode === 'cloud' && (
            <button
              type="button"
              className="icon-btn-sm"
              disabled={refreshingBridge}
              onClick={async () => {
                setRefreshingBridge(true);
                try {
                  await onRefreshBridgeStatus();
                } finally {
                  setRefreshingBridge(false);
                }
              }}
              title="刷新电脑 Antigravity 在线状态与队列"
            >
              <RefreshCw size={13} className={refreshingBridge ? 'spin' : ''} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn-sm"
            onClick={onOpenSettings}
            title="电脑 Antigravity 桥接与模特体型设置"
          >
            <Settings size={14} />
          </button>
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleUploadAvatar(f);
              e.target.value = '';
            }}
          />
          <input
            ref={externalImgRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleUploadExternalTryOn(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* 主展示区：进行中云端队列 / 云端命中大片 / 空态引导 */}
      <div className="ai-tryon-viewport">
        {activeJob ? (
          <div className="ai-tryon-loading">
            <div className="bridge-job-icon">
              {activeJob.status === 'running' ? (
                <Loader2 size={28} className="spin" />
              ) : (
                <Clock size={26} />
              )}
            </div>
            <strong>
              {activeJob.status === 'running'
                ? '电脑 Antigravity 正在绘制真实布料贴合大片…'
                : bridgeOnline
                  ? '已派单至云端队列，电脑 Antigravity 15 秒内自动认领…'
                  : '已加入云端队列 · 电脑离线，待开机启动 Antigravity 后自动接单'}
            </strong>
            <p className="muted-xs">
              画好后将自动压缩为高清 WebP 回传至云端 KV 并刷新展示，你可以先离开此页面去做其他事。
            </p>
            {activeItems.length > 0 && (
              <div className="ai-preview-strip">
                {activeItems.map(({ slot, layerBadge, item }) => (
                  <div key={`${slot}-${item.id}`} className="ai-strip-chip">
                    {layerBadge && <em className="ai-layer-tag">{layerBadge}</em>}
                    <GarmentImage mode={mode} imageId={item.frontImageId} alt={item.name} />
                    <span>{item.subCategory}</span>
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              className="btn btn-sm mt-4"
              onClick={() => onCancelRenderJob(activeJob.id)}
            >
              <X size={13} /> 取消此绘制任务
            </button>
          </div>
        ) : matchedCloudOutfit?.tryOnImageId ? (
          <div className="ai-tryon-result-wrap">
            <div
              onClick={handleOpenCloudLightbox}
              style={{ cursor: 'zoom-in', display: 'flex', justifyContent: 'center' }}
            >
              <GarmentImage
                mode={mode}
                imageId={matchedCloudOutfit.tryOnImageId}
                alt={`${matchedCloudOutfit.name} 云端 AI 试穿大片`}
                className="ai-tryon-result-img"
              />
            </div>
            <div className="ai-result-actions">
              <button
                type="button"
                className="hud-pill"
                onClick={handleOpenCloudLightbox}
                title="全屏高清查看"
              >
                <Maximize2 size={12} /> 大图
              </button>
              <button
                type="button"
                className="hud-pill"
                onClick={handleDownloadCloud}
                title="保存试穿大片"
              >
                <Download size={12} /> 保存
              </button>
            </div>
          </div>
        ) : (
          <div className="ai-tryon-placeholder">
            <div className="ai-placeholder-icon">
              <Wand2 size={24} />
            </div>
            <h4>免 API Key · 派给电脑 Antigravity 自动画试穿大片</h4>
            <p className="muted-xs">
              选好右侧单品（当前 {activeItems.length} 件）后点击下方按钮：系统会自动保存穿搭并派发云端任务，你的电脑 Antigravity 后台自动接单绘制真实褶皱贴合大片并回传云端 KV，一次生成，手机电脑永久零算力秒看。
            </p>

            {activeItems.length > 0 && (
              <div className="ai-preview-strip">
                {avatarImageId && (
                  <div className="ai-strip-chip is-avatar">
                    <GarmentImage mode={mode} imageId={avatarImageId} alt="本人参考照" />
                    <span>本人照</span>
                  </div>
                )}
                {activeItems.map(({ slot, layerBadge, item }) => (
                  <div key={`${slot}-${item.id}`} className="ai-strip-chip">
                    {layerBadge && <em className="ai-layer-tag">{layerBadge}</em>}
                    <GarmentImage mode={mode} imageId={item.frontImageId} alt={item.name} />
                    <span>{item.subCategory}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="ai-privacy-note">
              {bridgeOnline ? <Laptop size={12} /> : <WifiOff size={12} />}
              <span>
                {bridgeOnline
                  ? '本机 Antigravity 守护进程在线，下单后约 30–60 秒自动回图'
                  : '电脑不在线也可随时下单排队，下次打开电脑 Antigravity 会自动补画回传'}
              </span>
            </div>
            <div className="ai-privacy-note" style={{ marginTop: 0 }}>
              <ShieldCheck size={12} />
              <span>成品压缩 ~150 KB WebP 存入你的私人 KV，1 GB 可存数千套</span>
            </div>
          </div>
        )}
      </div>

      {/* 底部控制面板 */}
      <div className="ai-tryon-controls">
        <div className="ai-ctrl-row">
          <div className="tag-wrap mobile-scroll-row">
            {VIEW_OPTIONS.map((v) => (
              <button
                key={v.key}
                type="button"
                className={`mini-pill ${viewMode === v.key ? 'active' : ''}`}
                onClick={() => setViewMode(v.key)}
                title={v.desc}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        <div className="ai-ctrl-row">
          <div className="tag-wrap mobile-scroll-row">
            {SCENE_OPTIONS.map((s) => (
              <button
                key={s.key}
                type="button"
                className={`tiny-chip ${scene === s.key ? 'active' : ''}`}
                onClick={() => setScene(s.key)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="ai-ctrl-row">
          <div className="tag-wrap mobile-scroll-row ai-layering-chips">
            {LAYERING_QUICK_TAGS.map((tag) => {
              const active = selectedLayerTags.includes(tag.text);
              return (
                <button
                  key={tag.label}
                  type="button"
                  className={`tiny-chip ${active ? 'active' : ''}`}
                  onClick={() =>
                    setSelectedLayerTags((prev) =>
                      prev.includes(tag.text)
                        ? prev.filter((x) => x !== tag.text)
                        : [...prev, tag.text]
                    )
                  }
                >
                  {active ? '✓ ' : '+ '}
                  {tag.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="ai-prompt-submit-row">
          <input
            type="text"
            className="input-field"
            placeholder="可选穿法细节：如 外套敞开露白T、裤脚微卷露中筒袜…"
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !dispatching && !activeJob && handleDispatch()}
          />
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            className="btn btn-primary btn-shimmer"
            disabled={dispatching || Boolean(activeJob) || activeItems.length === 0}
            onClick={handleDispatch}
          >
            {dispatching || activeJob ? (
              <Loader2 size={15} className="spin" />
            ) : (
              <Laptop size={15} />
            )}
            <span>
              {activeJob
                ? activeJob.status === 'running'
                  ? '电脑绘制中…'
                  : '排队等接单…'
                : dispatching
                  ? '派单中…'
                  : matchedCloudOutfit
                    ? '派电脑重画试穿'
                    : '派电脑 Antigravity 画试穿'}
            </span>
          </motion.button>
        </div>

        {recentFailedJob?.error && !errorMsg && (
          <div className="alert-error">上次任务未完成：{recentFailedJob.error}</div>
        )}
        {errorMsg && <div className="alert-error">{errorMsg}</div>}
      </div>

      {/* Motion 缩放高清预览灯箱 */}
      <AnimatePresence>
        {lightboxUrl && (
          <motion.div
            className="ai-lightbox"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setLightboxUrl(null)}
          >
            <button
              type="button"
              className="icon-btn ai-lightbox-close"
              onClick={() => setLightboxUrl(null)}
            >
              <X size={20} />
            </button>
            <motion.img
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={SPRING_SNAPPY}
              src={lightboxUrl}
              alt="全屏高清试穿预览"
              onClick={(e) => e.stopPropagation()}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
