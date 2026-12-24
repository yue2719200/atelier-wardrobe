import React, { useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  HardDrive,
  ImagePlus,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  MapPin,
  Moon,
  RefreshCw,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import type { AiSettings, CloudRenderJob, StorageMode, WardrobeCatalog } from '../types';
import { PRESET_CITIES } from '../data/taxonomy';
import {
  calcStorageBytes,
  changeCloudPasscode,
  exportFullBackup,
  generateBridgeToken,
  importFullBackup,
  saveAiSettings,
} from '../lib/storage';
import { GarmentImage } from './GarmentImage';
import { MotionModal } from './MotionPrimitives';

interface SettingsModalProps {
  mode: StorageMode;
  catalog: WardrobeCatalog;
  aiSettings: AiSettings;
  renderJobs: CloudRenderJob[];
  bridgeConfigured: boolean;
  bridgeOnline: boolean;
  bridgeLastSeenAt: string | null;
  onClose: () => void;
  onUpdatePreferences: (patch: Partial<WardrobeCatalog['preferences']>) => Promise<void>;
  onUpdateAiSettings: (next: AiSettings) => void;
  onUploadCloudAvatar: (blob: Blob) => Promise<void>;
  onClearCloudAvatar: () => Promise<void>;
  onRefreshBridgeStatus: () => Promise<void>;
  onImportedCatalog: (next: WardrobeCatalog) => void;
  onSwitchMode: (mode: StorageMode) => void;
  onLogout: () => void;
}

const KV_FREE_BYTES = 1024 * 1024 * 1024; // 1 GB

async function compressAvatarBlob(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('读取图片失败'));
      el.src = url;
    });
    const sc = Math.min(1, 1080 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * sc));
    c.height = Math.max(1, Math.round(img.naturalHeight * sc));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((resolve, reject) => {
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('压缩图片失败'))), 'image/webp', 0.9);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  mode,
  catalog,
  aiSettings,
  renderJobs,
  bridgeConfigured,
  bridgeOnline,
  bridgeLastSeenAt,
  onClose,
  onUpdatePreferences,
  onUpdateAiSettings,
  onUploadCloudAvatar,
  onClearCloudAvatar,
  onRefreshBridgeStatus,
  onImportedCatalog,
  onSwitchMode,
  onLogout,
}) => {
  const [aiDraft, setAiDraft] = useState<AiSettings>(aiSettings);
  const [modelGender, setModelGender] = useState<'male' | 'female' | 'neutral'>(
    catalog.preferences.modelGender ?? 'male'
  );
  const [modelHeight, setModelHeight] = useState<string>(
    String(catalog.preferences.modelHeightCm ?? 175)
  );
  const [modelWeight, setModelWeight] = useState<string>(
    String(catalog.preferences.modelWeightKg ?? 68)
  );
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [confirmResetToken, setConfirmResetToken] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const usedBytes = calcStorageBytes(catalog);
  const usedMb = (usedBytes / (1024 * 1024)).toFixed(2);
  const pct = Math.min(100, (usedBytes / KV_FREE_BYTES) * 100);
  const activeJobCount = renderJobs.filter(
    (j) => j.status === 'pending' || j.status === 'running'
  ).length;

  const handleSaveAi = () => {
    saveAiSettings(aiDraft);
    onUpdateAiSettings(aiDraft);
    setStatusMsg('可选 OpenAI 兼容文本/识图配置已仅保存至本机浏览器');
    setErrorMsg(null);
  };

  const handleSaveModelProfile = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await onUpdatePreferences({
        modelGender,
        modelHeightCm: modelHeight ? Number(modelHeight) : undefined,
        modelWeightKg: modelWeight ? Number(modelWeight) : undefined,
      });
      setStatusMsg('默认试穿模特体型参数已同步至云端，电脑 Antigravity 画图时自动生效');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '保存模特参数失败');
    } finally {
      setBusy(false);
    }
  };

  const handleAvatarFile = async (file: File) => {
    setAvatarBusy(true);
    setErrorMsg(null);
    try {
      const blob = await compressAvatarBlob(file);
      await onUploadCloudAvatar(blob);
      setStatusMsg('本人全身参考照已加密压缩存入你的私人 KV');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '上传参考照失败');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleCreateBridgeToken = async (confirmed = false) => {
    if (bridgeConfigured && !confirmed) {
      setConfirmResetToken(true);
      return;
    }
    setConfirmResetToken(false);
    setTokenBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await generateBridgeToken();
      setGeneratedToken(res.token);
      setCopiedToken(false);
      await onRefreshBridgeStatus();
      setStatusMsg('已生成全新高强度桥接令牌（仅展示这一次，请复制写入本机 bridge.config.json）');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '生成桥接令牌失败');
    } finally {
      setTokenBusy(false);
    }
  };

  const handleCopyToken = async () => {
    if (!generatedToken) return;
    try {
      await navigator.clipboard.writeText(generatedToken);
      setCopiedToken(true);
      window.setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      setErrorMsg('浏览器剪贴板受限，请手动选中复制');
    }
  };

  const handleChangePasscode = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (newPass.trim().length < 4) {
      setErrorMsg('新口令至少 4 位');
      return;
    }
    setBusy(true);
    try {
      await changeCloudPasscode(oldPass.trim(), newPass.trim());
      setOldPass('');
      setNewPass('');
      setStatusMsg('云端私人访问口令已更新');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '修改口令失败');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const jsonStr = await exportFullBackup(mode, catalog);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `atelier-wardrobe-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg('全量备份（含全部衣物抠图、云端试穿大片与参考照）已导出');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '导出备份失败');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (file: File) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const text = await file.text();
      const migrated = await importFullBackup(mode, text);
      onImportedCatalog(migrated);
      setStatusMsg(`已成功恢复 ${migrated.items.length} 件衣物与 ${migrated.outfits.length} 套穿搭`);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '导入备份失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <MotionModal size="md" onClose={onClose}>
      <div className="modal-header">
        <div>
          <h2>衣橱设置与电脑桥接</h2>
          <p className="muted-sm">
            当前模式：{mode === 'cloud' ? 'Cloudflare Workers + KV 云同步' : '本机浏览器离线存储'}
          </p>
        </div>
        <button className="icon-btn" onClick={onClose}>
          <X size={20} />
        </button>
      </div>

      <div className="modal-body settings-stack">
        {statusMsg && <div className="alert-ok">{statusMsg}</div>}
        {errorMsg && <div className="alert-error">{errorMsg}</div>}

        {/* 1. KV 空间实时仪表盘 */}
        <div className="settings-card">
          <div className="settings-card-head">
            <strong>
              {mode === 'cloud' ? <Cloud size={15} /> : <HardDrive size={15} />}{' '}
              {mode === 'cloud' ? 'Cloudflare KV 免费空间用量' : '本地 IndexedDB 已用空间'}
            </strong>
            <span>
              {usedMb} MB / 1,024 MB ({pct.toFixed(2)}%)
            </span>
          </div>
          <div className="quota-bar">
            <i style={{ width: `${Math.max(1.5, pct)}%` }} />
          </div>
          <p className="muted-xs mt-4">
            当前共 {catalog.items.length} 件衣物（含{' '}
            {catalog.items.filter((i) => i.backImageId).length} 张背面图）与{' '}
            {catalog.outfits.filter((o) => o.tryOnImageId).length} 张云端试穿大片。透明 WebP 每件约
            80–150 KB，1 GB 免费 KV 可轻松存数千件。
          </p>
          <div className="settings-inline-actions mt-6">
            {mode === 'local' ? (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onSwitchMode('cloud')}
              >
                <Cloud size={14} /> 切换为 Cloudflare 云同步
              </button>
            ) : (
              <button type="button" className="btn btn-sm" onClick={onLogout}>
                <LogOut size={14} /> 锁定 / 退出云端登录
              </button>
            )}
          </div>
        </div>

        {/* 2. 电脑 Antigravity 自动画图桥接（零 API Key） */}
        <div className="settings-card settings-card-featured">
          <div className="settings-card-head">
            <strong>
              <Laptop size={15} /> 电脑 Antigravity 自动画图桥接（免 API Key）
            </strong>
            <span className={`bridge-status-pill ${bridgeOnline ? 'online' : ''}`}>
              {bridgeOnline ? <Laptop size={11} /> : <WifiOff size={11} />}
              <span>
                {mode !== 'cloud'
                  ? '需云端模式'
                  : bridgeOnline
                    ? '本机在线'
                    : bridgeConfigured
                      ? '本机离线（支持排队）'
                      : '待绑定'}
              </span>
            </span>
          </div>
          <p className="muted-xs mt-4">
            手机或网页点「派电脑画试穿」或「派电脑洗棚拍图」后，任务写入云端队列；你电脑上的
            Antigravity Sidecar 每 15 秒低功耗拉单，自动生图并把高清 WebP 传回云端 KV。
            {activeJobCount > 0 ? ` 当前队列有 ${activeJobCount} 个进行中任务。` : ''}
            {bridgeLastSeenAt
              ? ` 最近心跳：${new Date(bridgeLastSeenAt).toLocaleString('zh-CN')}。`
              : ''}
          </p>

          {/* 云端本人参考照 + 默认模特体型 */}
          <div className="bridge-avatar-row mt-6">
            <div className="bridge-avatar-thumb">
              {catalog.preferences.avatarImageId ? (
                <GarmentImage
                  mode={mode}
                  imageId={catalog.preferences.avatarImageId}
                  alt="本人参考照"
                />
              ) : (
                <ImagePlus size={18} />
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>本人全身参考照（可选 · 存私人 KV）</div>
              <p className="muted-xs">
                上传后，电脑 Antigravity 会直接按你的身形与样貌试穿；不传则按下方模特参数生成。
              </p>
              <div className="settings-inline-actions mt-4">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={avatarBusy}
                  onClick={() => avatarInputRef.current?.click()}
                >
                  {avatarBusy ? <Loader2 size={13} className="spin" /> : <Upload size={13} />}
                  {catalog.preferences.avatarImageId ? '更换底照' : '上传本人全身照'}
                </button>
                {catalog.preferences.avatarImageId && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-ghost"
                    onClick={onClearCloudAvatar}
                  >
                    <Trash2 size={13} /> 清除
                  </button>
                )}
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleAvatarFile(f);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>
          </div>

          <div className="form-row-3 mt-6">
            <div className="form-section">
              <label className="field-label">默认试穿模特</label>
              <select
                className="input-field"
                value={modelGender}
                onChange={(e) =>
                  setModelGender(e.target.value as 'male' | 'female' | 'neutral')
                }
              >
                <option value="male">亚洲男模</option>
                <option value="female">亚洲女模</option>
                <option value="neutral">极简中性</option>
              </select>
            </div>
            <div className="form-section">
              <label className="field-label">参考身高 (cm)</label>
              <input
                type="number"
                min={140}
                max={210}
                className="input-field"
                value={modelHeight}
                onChange={(e) => setModelHeight(e.target.value)}
              />
            </div>
            <div className="form-section">
              <label className="field-label">参考体重 (kg)</label>
              <input
                type="number"
                min={35}
                max={140}
                className="input-field"
                value={modelWeight}
                onChange={(e) => setModelWeight(e.target.value)}
              />
            </div>
          </div>

          <div className="settings-inline-actions mt-6">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={busy}
              onClick={handleSaveModelProfile}
            >
              保存默认模特参数
            </button>
            {mode === 'cloud' && (
              <>
                {confirmResetToken ? (
                  <div className="inline-confirm-group">
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-solid"
                      disabled={tokenBusy}
                      onClick={() => handleCreateBridgeToken(true)}
                    >
                      {tokenBusy ? <Loader2 size={13} className="spin" /> : <KeyRound size={13} />}
                      确认重置（旧令牌失效）
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={tokenBusy}
                      onClick={() => setConfirmResetToken(false)}
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={tokenBusy}
                    onClick={() => handleCreateBridgeToken(false)}
                  >
                    {tokenBusy ? <Loader2 size={13} className="spin" /> : <KeyRound size={13} />}
                    {bridgeConfigured ? '重置本机桥接令牌' : '生成本机桥接令牌'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={onRefreshBridgeStatus}
                  title="刷新电脑桥接在线状态"
                >
                  <RefreshCw size={13} /> 刷新状态
                </button>
              </>
            )}
          </div>

          {generatedToken && (
            <div className="bridge-token-box mt-6">
              <div className="muted-xs" style={{ marginBottom: 4 }}>
                本令牌仅显示这一次（服务端仅存 SHA-256 哈希），请粘贴到电脑桥接配置文件：
              </div>
              <div className="bridge-token-row">
                <code>{generatedToken}</code>
                <button type="button" className="btn btn-sm btn-primary" onClick={handleCopyToken}>
                  {copiedToken ? <Check size={13} /> : <Copy size={13} />}
                  {copiedToken ? '已复制' : '复制'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 3. 视觉主题与天气城市 */}
        <div className="settings-card">
          <div className="settings-card-head">
            <strong>
              <MapPin size={15} /> 主题风格与实时天气城市
            </strong>
          </div>
          <div className="form-row-2 mt-6">
            <div>
              <label className="field-label">界面主题</label>
              <div className="seg-group">
                <button
                  type="button"
                  className={`seg-btn ${catalog.preferences.theme === 'light' ? 'active' : ''}`}
                  onClick={() => onUpdatePreferences({ theme: 'light' })}
                >
                  <Sun size={13} /> 杂志奶油白
                </button>
                <button
                  type="button"
                  className={`seg-btn ${catalog.preferences.theme === 'dark' ? 'active' : ''}`}
                  onClick={() => onUpdatePreferences({ theme: 'dark' })}
                >
                  <Moon size={13} /> 暗黑棚拍
                </button>
              </div>
            </div>
            <div>
              <label className="field-label">天气定位城市</label>
              <select
                className="input-field"
                value={catalog.preferences.city}
                onChange={(e) => {
                  const target = PRESET_CITIES.find((c) => c.city === e.target.value);
                  if (target) {
                    onUpdatePreferences({
                      city: target.city,
                      lat: target.lat,
                      lon: target.lon,
                    });
                  }
                }}
              >
                {PRESET_CITIES.map((c) => (
                  <option key={c.city} value={c.city}>
                    {c.city}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* 4. 可选 OpenAI 兼容文本/识图接口（仅存本机 localStorage） */}
        <div className="settings-card">
          <div className="settings-card-head">
            <strong>
              <Sparkles size={15} /> 可选 OpenAI 兼容文本/识图接口（选填）
            </strong>
            <label className="inline-check">
              <input
                type="checkbox"
                checked={aiDraft.enabled}
                onChange={(e) => setAiDraft({ ...aiDraft, enabled: e.target.checked })}
              />
              启用
            </label>
          </div>
          <p className="muted-xs mt-4">
            默认内置免费色彩与温感推荐引擎，无需填写任何 Key。如需外接 DeepSeek / 通义千问等文本造型师，可在此选填（仅存本机浏览器）。
          </p>
          <div className="form-section mt-6">
            <label className="field-label">Base URL</label>
            <input
              type="url"
              className="input-field"
              placeholder="https://api.deepseek.com/v1"
              value={aiDraft.baseUrl}
              onChange={(e) => setAiDraft({ ...aiDraft, baseUrl: e.target.value })}
            />
          </div>
          <div className="form-row-2 mt-6">
            <div className="form-section">
              <label className="field-label">穿搭推荐模型名</label>
              <input
                type="text"
                className="input-field"
                placeholder="deepseek-chat / qwen-plus"
                value={aiDraft.model}
                onChange={(e) => setAiDraft({ ...aiDraft, model: e.target.value })}
              />
            </div>
            <div className="form-section">
              <label className="field-label">视觉识图模型名（可选）</label>
              <input
                type="text"
                className="input-field"
                placeholder="qwen-vl-plus"
                value={aiDraft.visionModel ?? ''}
                onChange={(e) => setAiDraft({ ...aiDraft, visionModel: e.target.value })}
              />
            </div>
          </div>
          <div className="form-section mt-6">
            <label className="field-label">API Key</label>
            <input
              type="password"
              className="input-field"
              placeholder="sk-..."
              value={aiDraft.apiKey}
              onChange={(e) => setAiDraft({ ...aiDraft, apiKey: e.target.value })}
            />
          </div>
          <button type="button" className="btn btn-sm btn-primary mt-6" onClick={handleSaveAi}>
            保存本机文本 AI 配置
          </button>
        </div>

        {/* 5. 修改云端口令 */}
        {mode === 'cloud' && (
          <div className="settings-card">
            <div className="settings-card-head">
              <strong>
                <KeyRound size={15} /> 修改私人访问口令
              </strong>
            </div>
            <div className="form-row-2 mt-6">
              <input
                type="password"
                className="input-field"
                placeholder="当前口令"
                value={oldPass}
                onChange={(e) => setOldPass(e.target.value)}
              />
              <input
                type="password"
                className="input-field"
                placeholder="新口令（4位以上）"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-sm mt-6"
              disabled={busy}
              onClick={handleChangePasscode}
            >
              更新云端口令
            </button>
          </div>
        )}

        {/* 6. 全量备份与恢复 */}
        <div className="settings-card">
          <div className="settings-card-head">
            <strong>数据防丢 · 全量导出与迁移</strong>
          </div>
          <p className="muted-xs mt-4">
            导出单文件 JSON（内含全部衣服标签、穿搭记录、正反面透明抠图及云端试穿大片），可随时在本地与云端之间无损迁移。
          </p>
          <div className="settings-inline-actions mt-6">
            <button type="button" className="btn btn-sm" disabled={busy} onClick={handleExport}>
              <Download size={14} /> 导出全量备份
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={() => importInputRef.current?.click()}
            >
              <Upload size={14} /> 导入恢复备份
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImportFile(f);
                e.target.value = '';
              }}
            />
          </div>
        </div>
      </div>
    </MotionModal>
  );
};
