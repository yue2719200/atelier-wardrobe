import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  CloudUpload,
  Download,
  ImagePlus,
  Loader2,
  Maximize2,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BodyShapeKey,
  GarmentItem,
  GeminiSettings,
  OutfitRecord,
  OutfitSlots,
  StorageMode,
  TryOnRenderRecord,
  TryOnSceneMode,
  TryOnViewMode,
} from '../types';
import {
  dataUrlToBlob,
  deleteSelfAvatarBlob,
  loadSelfAvatarBlob,
  loadSelfAvatarUrl,
  loadTryOnHistory,
  resolveImageUrl,
  saveSelfAvatarBlob,
  saveTryOnHistory,
} from '../lib/storage';
import { generateGeminiVirtualTryOn } from '../lib/gemini';
import { GarmentImage } from './GarmentImage';

interface AiTryOnStageProps {
  mode: StorageMode;
  bodyShape: BodyShapeKey;
  slots: OutfitSlots;
  itemsById: Map<string, GarmentItem>;
  outfits: OutfitRecord[];
  geminiSettings: GeminiSettings;
  onSaveTryOnToCloud: (blob: Blob, slots: OutfitSlots, caption?: string) => Promise<void>;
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

function slotsSignature(slots: OutfitSlots): string {
  return (['outerwear', 'top', 'bottom', 'socks', 'shoes', 'scarf_hat', 'bag_acc'] as const)
    .map((k) => `${k}:${slots[k] || ''}`)
    .join('|');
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
  bodyShape,
  slots,
  itemsById,
  outfits,
  geminiSettings,
  onSaveTryOnToCloud,
  onOpenSettings,
}) => {
  const [viewMode, setViewMode] = useState<TryOnViewMode>('front');
  const [scene, setScene] = useState<TryOnSceneMode>('editorial_warm');
  const [customNote, setCustomNote] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [savingCloud, setSavingCloud] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<TryOnRenderRecord[]>(() => loadTryOnHistory());
  const [selectedLocalId, setSelectedLocalId] = useState<string>('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const externalImgRef = useRef<HTMLInputElement | null>(null);

  const activeItems = useMemo(() => {
    const order: (keyof OutfitSlots)[] = [
      'outerwear',
      'top',
      'bottom',
      'socks',
      'shoes',
      'scarf_hat',
      'bag_acc',
    ];
    return order
      .map((k) => ({ slot: k, item: slots[k] ? itemsById.get(slots[k]!) : undefined }))
      .filter((x): x is { slot: keyof OutfitSlots; item: GarmentItem } => Boolean(x.item));
  }, [slots, itemsById]);

  const currentSig = useMemo(() => slotsSignature(slots), [slots]);

  /** 智能命中：检测当前穿搭组合是否已经在云端 KV 存过 AI 试穿大片（零算力秒复用） */
  const matchedCloudOutfit = useMemo(() => {
    if (activeItems.length === 0) return null;
    return outfits.find((o) => Boolean(o.tryOnImageId) && slotsSignature(o.slots) === currentSig) ?? null;
  }, [outfits, currentSig, activeItems.length]);

  // 切换衣物组合时，若命中云端大片则优先切回展示云端缓存，避免误看上一套的本地图
  useEffect(() => {
    setSelectedLocalId('');
  }, [currentSig]);

  useEffect(() => {
    let alive = true;
    loadSelfAvatarUrl().then((u) => {
      if (alive) setAvatarUrl(u);
    });
    return () => {
      alive = false;
    };
  }, []);

  const isGeminiReady = Boolean(geminiSettings.enabled && geminiSettings.apiKey.trim());
  const selectedLocalRecord = selectedLocalId
    ? history.find((h) => h.id === selectedLocalId) ?? null
    : null;

  // 显示优先级：用户刚生成/手动点选的本机记录 > 当前穿搭命中的云端已存大片 > 空态引导
  const showingCloudCache = Boolean(!selectedLocalRecord && matchedCloudOutfit?.tryOnImageId);

  const handleUploadAvatar = async (file: File) => {
    setErrorMsg(null);
    const url = await saveSelfAvatarBlob(file);
    setAvatarUrl(url);
  };

  const handleClearAvatar = async () => {
    await deleteSelfAvatarBlob();
    setAvatarUrl(null);
  };

  const handleGenerate = async () => {
    if (!isGeminiReady) {
      onOpenSettings();
      return;
    }
    if (activeItems.length === 0) {
      setErrorMsg('请先在右侧 7 大部位里至少选 1 件衣物');
      return;
    }
    setGenerating(true);
    setErrorMsg(null);
    try {
      const avatarBlob = await loadSelfAvatarBlob();
      const res = await generateGeminiVirtualTryOn({
        mode,
        settings: geminiSettings,
        items: activeItems,
        bodyShape,
        viewMode,
        scene,
        selfAvatarBlob: avatarBlob,
        customNote,
      });
      const rec: TryOnRenderRecord = {
        id: `tryon_${Date.now()}`,
        imageDataUrl: res.imageDataUrl,
        viewMode,
        scene,
        modelUsed: res.modelUsed,
        itemNames: activeItems.map((x) => x.item.subCategory),
        caption: res.caption || undefined,
        createdAt: new Date().toISOString(),
      };
      const nextHist = [rec, ...history].slice(0, 8);
      setHistory(nextHist);
      setSelectedLocalId(rec.id);
      saveTryOnHistory(nextHist);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Gemini 试穿生成失败');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveCurrentLocalToCloud = async () => {
    if (!selectedLocalRecord || activeItems.length === 0) return;
    setSavingCloud(true);
    setErrorMsg(null);
    try {
      const rawBlob = await dataUrlToBlob(selectedLocalRecord.imageDataUrl);
      const webpBlob = await compressFileToWebpBlob(rawBlob, 1440);
      await onSaveTryOnToCloud(webpBlob, slots, selectedLocalRecord.caption);
      setSelectedLocalId('');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '保存至云端失败');
    } finally {
      setSavingCloud(false);
    }
  };

  /** 支持直接导入外部（如 Antigravity / 其他 AI）画好的试穿大片并一键存入云端 Lookbook */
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
      setSelectedLocalId('');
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

  const handleDownloadLocal = (rec: TryOnRenderRecord) => {
    const a = document.createElement('a');
    a.href = rec.imageDataUrl;
    a.download = `atelier-ai-tryon-${rec.createdAt.slice(0, 10)}.jpg`;
    a.click();
  };

  const handleDeleteLocalRecord = (id: string) => {
    const rest = history.filter((h) => h.id !== id);
    setHistory(rest);
    saveTryOnHistory(rest);
    if (selectedLocalId === id) setSelectedLocalId('');
  };

  return (
    <div className="ai-tryon-shell">
      {/* 顶部栏：云端复用状态 / Google Gemini 状态与本机参考照 */}
      <div className="ai-tryon-topbar">
        <div className="ai-tryon-badge">
          <Sparkles size={13} />
          <span>AI 真实贴合试穿</span>
          {showingCloudCache ? (
            <em className="ai-ready-dot">已命中云端大片 · 零算力复用</em>
          ) : isGeminiReady ? (
            <em className="ai-ready-dot">Gemini 就绪</em>
          ) : (
            <em className="ai-pending-dot">支持 Gemini / 电脑代画写回</em>
          )}
        </div>

        <div className="ai-tryon-top-btns">
          <button
            type="button"
            className="btn btn-sm"
            disabled={savingCloud || activeItems.length === 0}
            onClick={() => externalImgRef.current?.click()}
            title="把电脑 Antigravity 或外部画好的试穿大片直接绑定存进这套穿搭的云端 KV"
          >
            {savingCloud ? <Loader2 size={13} className="spin" /> : <Upload size={13} />}
            <span className="hide-xs">传成图存云端</span>
          </button>
          <button
            type="button"
            className={`btn btn-sm ${avatarUrl ? 'btn-accent' : ''}`}
            onClick={() => avatarInputRef.current?.click()}
            title="上传你的全身参考照（仅存本机浏览器，不上云）"
          >
            {avatarUrl ? <UserCheck size={13} /> : <ImagePlus size={13} />}
            <span>{avatarUrl ? '已设底照' : '本人照'}</span>
          </button>
          {avatarUrl && (
            <button
              type="button"
              className="micro-icon"
              onClick={handleClearAvatar}
              title="清除本机参考照"
            >
              <X size={13} />
            </button>
          )}
          <button type="button" className="icon-btn-sm" onClick={onOpenSettings} title="配置 Google Gemini API">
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

      {/* 主展示区：加载态 / 刚生成的本机图 / 云端已存命中大片 / 引导页 */}
      <div className="ai-tryon-viewport">
        {generating ? (
          <div className="ai-tryon-loading">
            <Loader2 size={30} className="spin" />
            <strong>Gemini 正在按真实布料与身形渲染上身大片…</strong>
            <p className="muted-xs">
              已打包 {activeItems.length} 件单品高清贴图{avatarUrl ? ' + 本人参考照' : ''}，画好后可一键存云端永久复用
            </p>
          </div>
        ) : selectedLocalRecord ? (
          <div className="ai-tryon-result-wrap">
            <img
              src={selectedLocalRecord.imageDataUrl}
              alt="Gemini AI 真实试穿效果"
              className="ai-tryon-result-img"
              onClick={() => setLightboxUrl(selectedLocalRecord.imageDataUrl)}
            />
            <div className="ai-result-actions">
              <button
                type="button"
                className="hud-pill hud-pill-accent"
                disabled={savingCloud}
                onClick={handleSaveCurrentLocalToCloud}
                title="压缩并存入云端 KV，手机电脑以后秒开零算力复用"
              >
                {savingCloud ? <Loader2 size={12} className="spin" /> : <CloudUpload size={12} />}
                <span>存云端复用</span>
              </button>
              <button
                type="button"
                className="hud-pill"
                onClick={() => setLightboxUrl(selectedLocalRecord.imageDataUrl)}
                title="全屏高清查看"
              >
                <Maximize2 size={12} />
              </button>
              <button
                type="button"
                className="hud-pill"
                onClick={() => handleDownloadLocal(selectedLocalRecord)}
                title="保存本地"
              >
                <Download size={12} />
              </button>
              <button
                type="button"
                className="hud-pill"
                onClick={() => handleDeleteLocalRecord(selectedLocalRecord.id)}
                title="关闭/删除本地预览"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>
        ) : showingCloudCache && matchedCloudOutfit?.tryOnImageId ? (
          <div className="ai-tryon-result-wrap">
            <div onClick={handleOpenCloudLightbox} style={{ cursor: 'zoom-in', display: 'flex', justifyContent: 'center' }}>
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
            <h4>一次生成 · 永久存云端零算力复用</h4>
            <p className="muted-xs">
              支持两种方式获取这套（{activeItems.length} 件单品）的真实布料贴合试穿大片：① 填 Google Gemini Key 手机直接画完一键存云端；② 先点上方「保存穿搭」，让电脑 Antigravity 画好写回 KV（或点右上角「传成图存云端」直接挂上）。
            </p>

            {activeItems.length > 0 && (
              <div className="ai-preview-strip">
                {avatarUrl && (
                  <div className="ai-strip-chip is-avatar">
                    <img src={avatarUrl} alt="本人参考照" />
                    <span>本人照</span>
                  </div>
                )}
                {activeItems.map(({ item }) => (
                  <div key={item.id} className="ai-strip-chip">
                    <GarmentImage mode={mode} imageId={item.frontImageId} alt={item.name} />
                    <span>{item.subCategory}</span>
                  </div>
                ))}
              </div>
            )}

            {!isGeminiReady && (
              <div className="settings-inline-actions mt-6" style={{ justifyContent: 'center' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm btn-shimmer"
                  onClick={onOpenSettings}
                >
                  <Settings size={14} /> 配置 Google Gemini Key
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={activeItems.length === 0}
                  onClick={() => externalImgRef.current?.click()}
                >
                  <Upload size={14} /> 导入已画好大片存云端
                </button>
              </div>
            )}
            <div className="ai-privacy-note">
              <ShieldCheck size={12} />
              <span>云端试穿大片压缩为 ~150 KB WebP 存入你的私人 KV，1 GB 可存数千套</span>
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

        <div className="ai-prompt-submit-row">
          <input
            type="text"
            className="input-field"
            placeholder="可选穿法细节：如 外套敞开露白T、裤脚微卷露中筒袜…"
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !generating && handleGenerate()}
          />
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            className="btn btn-primary btn-shimmer"
            disabled={generating || activeItems.length === 0}
            onClick={handleGenerate}
          >
            {generating ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
            <span>
              {isGeminiReady
                ? generating
                  ? '绘制中…'
                  : showingCloudCache
                    ? '重新绘制'
                    : 'Gemini 实时试穿'
                : '配置 Gemini Key'}
            </span>
          </motion.button>
        </div>

        {errorMsg && <div className="alert-error">{errorMsg}</div>}

        {history.length > 0 && (
          <div className="ai-history-strip">
            <span className="muted-xs" style={{ flexShrink: 0 }}>
              本机草稿：
            </span>
            {matchedCloudOutfit?.tryOnImageId && (
              <button
                type="button"
                className={`tiny-chip ${showingCloudCache ? 'active' : ''}`}
                onClick={() => setSelectedLocalId('')}
              >
                云端已存
              </button>
            )}
            {history.map((h) => (
              <button
                key={h.id}
                type="button"
                className={`ai-hist-thumb ${selectedLocalRecord?.id === h.id ? 'active' : ''}`}
                onClick={() => setSelectedLocalId(h.id)}
                title={`${h.itemNames.join(' + ')} (${h.modelUsed})`}
              >
                <img src={h.imageDataUrl} alt="试穿历史" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 全屏高清预览灯箱 */}
      {lightboxUrl && (
        <div className="ai-lightbox" onClick={() => setLightboxUrl(null)}>
          <button
            type="button"
            className="icon-btn ai-lightbox-close"
            onClick={() => setLightboxUrl(null)}
          >
            <X size={20} />
          </button>
          <img
            src={lightboxUrl}
            alt="全屏高清试穿预览"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
