import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Cloud, HardDrive, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { loginPasscode, setupPasscode } from '../lib/storage';
import { EASE_EDITORIAL, SpotlightCard } from './MotionPrimitives';

interface AuthGateProps {
  cloudAvailable: boolean;
  initialized: boolean;
  onAuthenticated: () => void;
  onUseLocalMode: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  cloudAvailable,
  initialized,
  onAuthenticated,
  onUseLocalMode,
}) => {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = passcode.trim();
    if (trimmed.length < 4) {
      setError('请至少输入 4 位口令');
      return;
    }
    if (!initialized && trimmed !== confirmPasscode.trim()) {
      setError('两次输入的口令不一致');
      return;
    }
    setLoading(true);
    try {
      if (initialized) {
        await loginPasscode(trimmed);
      } else {
        await setupPasscode(trimmed);
      }
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : '验证失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-screen">
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.42, ease: EASE_EDITORIAL }}
        style={{ width: '100%', maxWidth: 440 }}
      >
      <SpotlightCard className="auth-card">
        <div className="auth-brand">
          <img src="/icon.svg" alt="Atelier" className="auth-logo" />
          <div>
            <h1>Atelier · 私人电子衣橱</h1>
            <p className="muted-sm">拍照/搜官图一键抠图 · 自由叠穿与 AI 实穿大片 · 全平台云同步</p>
          </div>
        </div>

        {cloudAvailable ? (
          <form onSubmit={handleSubmit} className="auth-form">
            <div className="auth-badge-row">
              <span className="pill-info">
                <Cloud size={14} /> Cloudflare KV 1GB 私人空间
              </span>
              <span className="pill-info">
                <ShieldCheck size={14} /> 口令加密保护
              </span>
            </div>

            <h2>{initialized ? '解锁你的云端衣橱' : '首次使用 · 设置私人访问口令'}</h2>
            <p className="muted-sm">
              {initialized
                ? '输入你设定的私人访问口令，即可在手机与电脑间实时同步全部衣物与穿搭。'
                : '该口令将通过 PBKDF2 不可逆加盐哈希存入你的私人 KV，防止他人打开链接查看你的衣橱（尤其是内衣等私密单品）。'}
            </p>

            <div className="form-section">
              <label className="field-label">私人访问口令（4–64 位）</label>
              <div className="input-with-icon">
                <KeyRound size={16} />
                <input
                  type="password"
                  autoFocus
                  placeholder={initialized ? '请输入私人访问口令' : '设置你的专属口令'}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                />
              </div>
            </div>

            {!initialized && (
              <div className="form-section">
                <label className="field-label">确认口令</label>
                <div className="input-with-icon">
                  <KeyRound size={16} />
                  <input
                    type="password"
                    placeholder="再次输入以确认"
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                  />
                </div>
              </div>
            )}

            {error && <div className="alert-error">{error}</div>}

            <motion.button
              type="submit"
              whileTap={{ scale: 0.97 }}
              className="btn btn-primary btn-block btn-shimmer"
              disabled={loading}
            >
              {loading && <Loader2 size={16} className="spin" />}
              {initialized ? '解锁进入衣橱' : '初始化口令并进入衣橱'}
            </motion.button>
          </form>
        ) : (
          <div className="auth-form">
            <h2>本地预览模式</h2>
            <p className="muted-sm">
              当前未检测到线上 Cloudflare Worker 接口，可直接进入本机离线衣橱体验全部抠图、2D 拼贴与衣物管理功能。
            </p>
          </div>
        )}

        <div className="auth-divider">
          <span>或者</span>
        </div>

        <button type="button" className="btn btn-block" onClick={onUseLocalMode}>
          <HardDrive size={16} /> 仅在本设备本地使用（不上云，数据存浏览器 IndexedDB）
        </button>
      </SpotlightCard>
      </motion.div>
    </div>
  );
};
