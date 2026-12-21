import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Download,
  HardDrive,
  KeyRound,
  Loader2,
  LogOut,
  MapPin,
  Moon,
  Sparkles,
  Sun,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { AiSettings, GeminiSettings, StorageMode, WardrobeCatalog } from '../types';
import { PRESET_CITIES } from '../data/taxonomy';
import {
  calcStorageBytes,
  changeCloudPasscode,
  exportFullBackup,
  importFullBackup,
  saveAiSettings,
  saveGeminiSettings,
} from '../lib/storage';
import {
  GEMINI_IMAGE_MODEL_PRESETS,
  GEMINI_TEXT_MODEL_PRESETS,
  testGeminiConnection,
} from '../lib/gemini';
import { MotionModal } from './MotionPrimitives';

interface SettingsModalProps {
  mode: StorageMode;
  catalog: WardrobeCatalog;
  aiSettings: AiSettings;
  geminiSettings: GeminiSettings;
  onClose: () => void;
  onUpdatePreferences: (patch: Partial<WardrobeCatalog['preferences']>) => Promise<void>;
  onUpdateAiSettings: (next: AiSettings) => void;
  onUpdateGeminiSettings: (next: GeminiSettings) => void;
  onImportedCatalog: (next: WardrobeCatalog) => void;
  onSwitchMode: (mode: StorageMode) => void;
  onLogout: () => void;
}

const KV_FREE_BYTES = 1024 * 1024 * 1024; // 1 GB

export const SettingsModal: React.FC<SettingsModalProps> = ({
  mode,
  catalog,
  aiSettings,
  geminiSettings,
  onClose,
  onUpdatePreferences,
  onUpdateAiSettings,
  onUpdateGeminiSettings,
  onImportedCatalog,
  onSwitchMode,
  onLogout,
}) => {
  const [aiDraft, setAiDraft] = useState<AiSettings>(aiSettings);
  const [geminiDraft, setGeminiDraft] = useState<GeminiSettings>(geminiSettings);
  const [testingGemini, setTestingGemini] = useState(false);
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const usedBytes = calcStorageBytes(catalog);
  const usedMb = (usedBytes / (1024 * 1024)).toFixed(2);
  const pct = Math.min(100, (usedBytes / KV_FREE_BYTES) * 100);

  const handleSaveAi = () => {
    saveAiSettings(aiDraft);
    onUpdateAiSettings(aiDraft);
    setStatusMsg('OpenAI 兼容接口配置已仅保存至本机浏览器');
    setErrorMsg(null);
  };

  const handleSaveGemini = () => {
    const cleaned: GeminiSettings = {
      ...geminiDraft,
      apiKey: geminiDraft.apiKey.trim(),
      baseUrl: (geminiDraft.baseUrl || 'https://generativelanguage.googleapis.com').trim(),
      imageModel: geminiDraft.imageModel.trim() || 'gemini-2.5-flash-image',
      textModel: geminiDraft.textModel.trim() || 'gemini-2.5-flash',
    };
    setGeminiDraft(cleaned);
    saveGeminiSettings(cleaned);
    onUpdateGeminiSettings(cleaned);
    setStatusMsg('Google Gemini 配置已仅保存至本机浏览器（绝不上传云端或代码库）');
    setErrorMsg(null);
  };

  const handleTestGemini = async () => {
    setTestingGemini(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await testGeminiConnection(mode, geminiDraft);
      const imgHint = res.imageModels.length
        ? `；检测到图像模型：${res.imageModels.slice(0, 3).join(', ')}`
        : '';
      setStatusMsg(`Google Gemini 接口连通正常（发现 ${res.modelCount} 个模型${imgHint}）`);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Gemini 连通性测试失败');
    } finally {
      setTestingGemini(false);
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
      setStatusMsg('全量备份（含全部衣物正反面抠图）已导出');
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
            <h2>衣橱设置与存储空间</h2>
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
              {catalog.items.filter((i) => i.backImageId).length} 张背面图）。透明 WebP
              每件约 80–150 KB，1 GB 免费 KV 可轻松存 6,500+ 件。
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

          {/* 2. 视觉主题与天气城市 */}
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

          {/* 3. Google Gemini API（AI 真实贴合试穿 + 棚拍洗图 + 视觉识图） */}
          <div className="settings-card settings-card-featured">
            <div className="settings-card-head">
              <strong>
                <Wand2 size={15} /> Google Gemini API（AI 真实试穿 / 棚拍洗图 / 识图）
              </strong>
              <label className="inline-check">
                <input
                  type="checkbox"
                  checked={geminiDraft.enabled}
                  onChange={(e) => setGeminiDraft({ ...geminiDraft, enabled: e.target.checked })}
                />
                启用
              </label>
            </div>
            <p className="muted-xs mt-4">
              填入 Google AI Studio 获取的 Gemini API Key，即可在穿搭工坊解锁<strong>真实布料贴合全身试穿</strong>与单件<strong>实拍一键棚拍洗图</strong>。Key 仅存本机浏览器 localStorage；云端模式下由你的 Cloudflare Worker 边缘节点透明转发（不落盘、免代理直连）。
            </p>

            <div className="form-section mt-6">
              <label className="field-label">Google Gemini API Key</label>
              <input
                type="password"
                className="input-field"
                placeholder="粘贴你的 Gemini API Key"
                value={geminiDraft.apiKey}
                onChange={(e) => setGeminiDraft({ ...geminiDraft, apiKey: e.target.value })}
              />
            </div>

            <div className="form-row-2 mt-6">
              <div className="form-section">
                <label className="field-label">图像试穿 / 洗图模型</label>
                <input
                  type="text"
                  list="gemini-image-models"
                  className="input-field"
                  placeholder="gemini-2.5-flash-image"
                  value={geminiDraft.imageModel}
                  onChange={(e) => setGeminiDraft({ ...geminiDraft, imageModel: e.target.value })}
                />
                <datalist id="gemini-image-models">
                  {GEMINI_IMAGE_MODEL_PRESETS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </datalist>
              </div>
              <div className="form-section">
                <label className="field-label">文本推荐 / 视觉识图模型</label>
                <input
                  type="text"
                  list="gemini-text-models"
                  className="input-field"
                  placeholder="gemini-2.5-flash"
                  value={geminiDraft.textModel}
                  onChange={(e) => setGeminiDraft({ ...geminiDraft, textModel: e.target.value })}
                />
                <datalist id="gemini-text-models">
                  {GEMINI_TEXT_MODEL_PRESETS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </datalist>
              </div>
            </div>

            <div className="form-section mt-6">
              <label className="field-label">接口地址（默认官方，也可填自建反代地址）</label>
              <input
                type="url"
                className="input-field"
                placeholder="https://generativelanguage.googleapis.com"
                value={geminiDraft.baseUrl}
                onChange={(e) => setGeminiDraft({ ...geminiDraft, baseUrl: e.target.value })}
              />
            </div>

            <div className="form-row-3 mt-6">
              <div className="form-section">
                <label className="field-label">默认试穿模特</label>
                <select
                  className="input-field"
                  value={geminiDraft.gender}
                  onChange={(e) =>
                    setGeminiDraft({
                      ...geminiDraft,
                      gender: e.target.value as GeminiSettings['gender'],
                    })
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
                  value={geminiDraft.heightCm ?? ''}
                  onChange={(e) =>
                    setGeminiDraft({
                      ...geminiDraft,
                      heightCm: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                />
              </div>
              <div className="form-section">
                <label className="field-label">参考体重 (kg)</label>
                <input
                  type="number"
                  min={35}
                  max={140}
                  className="input-field"
                  value={geminiDraft.weightKg ?? ''}
                  onChange={(e) =>
                    setGeminiDraft({
                      ...geminiDraft,
                      weightKg: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                />
              </div>
            </div>

            <div className="settings-inline-actions mt-6">
              <button type="button" className="btn btn-sm btn-primary" onClick={handleSaveGemini}>
                保存 Gemini 配置
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={testingGemini || !geminiDraft.apiKey.trim()}
                onClick={handleTestGemini}
              >
                {testingGemini ? <Loader2 size={14} className="spin" /> : <CheckCircle2 size={14} />}
                {testingGemini ? '检测中…' : '测试 API 连通性'}
              </button>
            </div>
          </div>

          {/* 4. 可选其他 OpenAI 兼容大模型 API（仅存本机 localStorage） */}
          <div className="settings-card">
            <div className="settings-card-head">
              <strong>
                <Sparkles size={15} /> 其他 OpenAI 兼容文本/识图接口（选填）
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
              API Key 仅保存在你的本机浏览器 localStorage，不写入代码仓库也不存入 KV。可填 DeepSeek、通义千问（DashScope）、Gemini OpenAI 兼容网关等。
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
                  placeholder="qwen-vl-plus / gemini-2.5-flash"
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
              保存本机 AI 配置
            </button>
          </div>

          {/* 4. 修改云端口令 */}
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

          {/* 5. 全量备份与恢复 */}
          <div className="settings-card">
            <div className="settings-card-head">
              <strong>数据防丢 · 全量导出与迁移</strong>
            </div>
            <p className="muted-xs mt-4">
              导出单文件 JSON（内含全部衣服标签、穿搭记录以及正反面透明抠图），可随时在本地与云端之间无损迁移。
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
