import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Download,
  ImagePlus,
  Loader2,
  Maximize2,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BodyShapeKey,
  GarmentItem,
  GeminiSettings,
  OutfitSlots,
  StorageMode,
  TryOnRenderRecord,
  TryOnSceneMode,
  TryOnViewMode,
} from '../types';
import {
  deleteSelfAvatarBlob,
  loadSelfAvatarBlob,
  loadSelfAvatarUrl,
  loadTryOnHistory,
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
  geminiSettings: GeminiSettings;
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

export const AiTryOnStage: React.FC<AiTryOnStageProps> = ({
  mode,
  bodyShape,
  slots,
  itemsById,
  geminiSettings,
  onOpenSettings,
}) => {
  const [viewMode, setViewMode] = useState<TryOnViewMode>('front');
  const [scene, setScene] = useState<TryOnSceneMode>('editorial_warm');
  const [customNote, setCustomNote] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<TryOnRenderRecord[]>(() => loadTryOnHistory());
  const [activeRecordId, setActiveRecordId] = useState<string>(() => loadTryOnHistory()[0]?.id ?? '');
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);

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
  const activeRecord =
    history.find((h) => h.id === activeRecordId) ?? history[0] ?? null;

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
      setActiveRecordId(rec.id);
      saveTryOnHistory(nextHist);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Gemini 试穿生成失败');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = (rec: TryOnRenderRecord) => {
    const a = document.createElement('a');
    a.href = rec.imageDataUrl;
    a.download = `atelier-ai-tryon-${rec.createdAt.slice(0, 10)}.jpg`;
    a.click();
  };

  const handleDeleteRecord = (id: string) => {
    const rest = history.filter((h) => h.id !== id);
    setHistory(rest);
    saveTryOnHistory(rest);
    if (activeRecordId === id) setActiveRecordId(rest[0]?.id ?? '');
  };

  return (
    <div className="ai-tryon-shell">
      {/* 顶部栏：Google Gemini 状态与本机参考照入口 */}
      <div className="ai-tryon-topbar">
        <div className="ai-tryon-badge">
          <Sparkles size={13} />
          <span>Google Gemini AI 真实贴合试穿</span>
          {isGeminiReady ? (
            <em className="ai-ready-dot">已就绪 · {geminiSettings.imageModel}</em>
          ) : (
            <em className="ai-pending-dot">未配置 Key</em>
          )}
        </div>

        <div className="ai-tryon-top-btns">
          <button
            type="button"
            className={`btn btn-sm ${avatarUrl ? 'btn-accent' : ''}`}
            onClick={() => avatarInputRef.current?.click()}
            title="上传你的全身参考照（仅存本机浏览器，不上云）"
          >
            {avatarUrl ? <UserCheck size={13} /> : <ImagePlus size={13} />}
            <span>{avatarUrl ? '已设本人底照' : '上传本人照(选填)'}</span>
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
        </div>
      </div>

      {/* 主展示区：生成结果 / 加载态 / 未配置引导 */}
      <div className="ai-tryon-viewport">
        {generating ? (
          <div className="ai-tryon-loading">
            <Loader2 size={30} className="spin" />
            <strong>Gemini 正在按真实布料与身形渲染上身大片…</strong>
            <p className="muted-xs">
              已打包 {activeItems.length} 件单品高清贴图{avatarUrl ? ' + 本人参考照' : ''}，通常耗时 8–20 秒
            </p>
          </div>
        ) : activeRecord ? (
          <div className="ai-tryon-result-wrap">
            <img
              src={activeRecord.imageDataUrl}
              alt="Gemini AI 真实试穿效果"
              className="ai-tryon-result-img"
              onClick={() => setLightboxOpen(true)}
            />
            <div className="ai-result-actions">
              <button
                type="button"
                className="hud-pill"
                onClick={() => setLightboxOpen(true)}
                title="全屏高清查看"
              >
                <Maximize2 size={12} /> 大图
              </button>
              <button
                type="button"
                className="hud-pill"
                onClick={() => handleDownload(activeRecord)}
                title="保存高清试穿图"
              >
                <Download size={12} /> 保存
              </button>
              <button
                type="button"
                className="hud-pill"
                onClick={() => handleDeleteRecord(activeRecord.id)}
                title="删除此张历史"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>
        ) : (
          <div className="ai-tryon-placeholder">
            <div className="ai-placeholder-icon">
              <Wand2 size={24} />
            </div>
            <h4>AI 真实布料贴合试穿（Google Gemini 原生生图适配）</h4>
            <p className="muted-xs">
              突破浏览器纯前端 2.5D 叠层限制：把当前选中的 {activeItems.length} 件衣物（及正背面图）打包交给 Google Gemini，生成真实袖口包裹、自然布料褶皱与光影贴合的全身穿搭大片。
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
              <button
                type="button"
                className="btn btn-primary btn-sm btn-shimmer mt-6"
                onClick={onOpenSettings}
              >
                <Settings size={14} /> 去设置填入 Google Gemini API Key
              </button>
            )}
            <div className="ai-privacy-note">
              <ShieldCheck size={12} />
              <span>API Key 与本人参考照仅存本机浏览器；云端模式经 Cloudflare 边缘节点转发（国内直连）且绝不落盘</span>
            </div>
          </div>
        )}
      </div>

      {/* 底部控制面板：视角 / 场景 / 微调指令 / 一键生成 */}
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
            <span>{isGeminiReady ? (generating ? '绘制中…' : 'AI 真实试穿') : '先配 Gemini Key'}</span>
          </motion.button>
        </div>

        {errorMsg && <div className="alert-error">{errorMsg}</div>}

        {history.length > 0 && (
          <div className="ai-history-strip">
            <span className="muted-xs" style={{ flexShrink: 0 }}>
              本机历史：
            </span>
            {history.map((h) => (
              <button
                key={h.id}
                type="button"
                className={`ai-hist-thumb ${activeRecord?.id === h.id ? 'active' : ''}`}
                onClick={() => setActiveRecordId(h.id)}
                title={`${h.itemNames.join(' + ')} (${h.modelUsed})`}
              >
                <img src={h.imageDataUrl} alt="试穿历史" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 全屏高清预览灯箱 */}
      {lightboxOpen && activeRecord && (
        <div className="ai-lightbox" onClick={() => setLightboxOpen(false)}>
          <button
            type="button"
            className="icon-btn ai-lightbox-close"
            onClick={() => setLightboxOpen(false)}
          >
            <X size={20} />
          </button>
          <img
            src={activeRecord.imageDataUrl}
            alt="全屏高清试穿预览"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
