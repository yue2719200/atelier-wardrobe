import React, { useRef, useState } from 'react';
import {
  Cloud,
  Download,
  HardDrive,
  KeyRound,
  LogOut,
  MapPin,
  Moon,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { AiSettings, StorageMode, WardrobeCatalog } from '../types';
import { PRESET_CITIES } from '../data/taxonomy';
import {
  calcStorageBytes,
  changeCloudPasscode,
  exportFullBackup,
  importFullBackup,
  saveAiSettings,
} from '../lib/storage';

interface SettingsModalProps {
  mode: StorageMode;
  catalog: WardrobeCatalog;
  aiSettings: AiSettings;
  onClose: () => void;
  onUpdatePreferences: (patch: Partial<WardrobeCatalog['preferences']>) => Promise<void>;
  onUpdateAiSettings: (next: AiSettings) => void;
  onImportedCatalog: (next: WardrobeCatalog) => void;
  onSwitchMode: (mode: StorageMode) => void;
  onLogout: () => void;
}

const KV_FREE_BYTES = 1024 * 1024 * 1024; // 1 GB

export const SettingsModal: React.FC<SettingsModalProps> = ({
  mode,
  catalog,
  aiSettings,
  onClose,
  onUpdatePreferences,
  onUpdateAiSettings,
  onImportedCatalog,
  onSwitchMode,
  onLogout,
}) => {
  const [aiDraft, setAiDraft] = useState<AiSettings>(aiSettings);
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
    setStatusMsg('AI 配置已仅保存至本机浏览器，不上传代码或云端');
    setErrorMsg(null);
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
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet modal-sheet-md" onClick={(e) => e.stopPropagation()}>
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

          {/* 3. 可选外部大模型 API（仅存本机 localStorage） */}
          <div className="settings-card">
            <div className="settings-card-head">
              <strong>
                <Sparkles size={15} /> 可选 AI 造型师 / 识图大模型（OpenAI 兼容）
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
      </div>
    </div>
  );
};
