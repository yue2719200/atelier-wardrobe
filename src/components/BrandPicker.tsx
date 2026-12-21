import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { BRAND_CATALOG, BRAND_TIERS, type BrandTierKey } from '../data/brands';
import { BrandLogo } from './BrandLogo';

interface BrandPickerProps {
  value: string;
  onChange: (brandName: string) => void;
  customBrands?: string[];
  hiddenBrandIds?: string[];
  onHidePresetBrand?: (brandId: string, brandName: string) => void;
  onRestorePresetBrand?: (brandId: string) => void;
  onRestoreAllBrands?: () => void;
  onDeleteCustomBrand?: (brandName: string) => void;
}

const FEATURED_IDS = [
  'ralph-lauren',
  'descente',
  'loewe',
  'dior',
  'lacoste',
  'tommy-hilfiger',
  'thom-browne',
  'arcteryx',
  'uniqlo',
  'nike',
];

export const BrandPicker: React.FC<BrandPickerProps> = ({
  value,
  onChange,
  customBrands = [],
  hiddenBrandIds = [],
  onHidePresetBrand,
  onRestorePresetBrand,
  onRestoreAllBrands,
  onDeleteCustomBrand,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [tier, setTier] = useState<BrandTierKey | 'all'>('all');
  const [manageMode, setManageMode] = useState(false);
  const [showHiddenDrawer, setShowHiddenDrawer] = useState(false);

  const query = value.trim().toLowerCase();
  const hiddenSet = useMemo(() => new Set(hiddenBrandIds), [hiddenBrandIds]);
  const canDelete = Boolean(onHidePresetBrand);

  const activeCatalog = useMemo(
    () => BRAND_CATALOG.filter((b) => b.id === 'custom' || !hiddenSet.has(b.id)),
    [hiddenSet]
  );

  const hiddenPresetBrands = useMemo(
    () => BRAND_CATALOG.filter((b) => b.id !== 'custom' && hiddenSet.has(b.id)),
    [hiddenSet]
  );

  const visibleBrands = useMemo(() => {
    const base =
      tier === 'all' ? activeCatalog : activeCatalog.filter((b) => b.tier === tier);
    if (expanded) {
      if (!query) return base;
      const matched = base.filter(
        (b) =>
          b.name.toLowerCase().includes(query) ||
          b.shortName.toLowerCase().includes(query) ||
          b.aliases.some((a) => a.toLowerCase().includes(query))
      );
      return matched.length > 0 ? matched : base;
    }
    // 折叠态：优先展示搜索匹配项，否则展示未隐藏的精选常用品牌
    if (query) {
      const matched = activeCatalog.filter(
        (b) =>
          b.name.toLowerCase().includes(query) ||
          b.shortName.toLowerCase().includes(query) ||
          b.aliases.some((a) => a.toLowerCase().includes(query))
      );
      if (matched.length > 0) return matched.slice(0, 10);
    }
    const featured = FEATURED_IDS
      .map((id) => activeCatalog.find((b) => b.id === id))
      .filter((x): x is (typeof BRAND_CATALOG)[number] => Boolean(x));
    if (featured.length >= 6) return featured;
    const extras = activeCatalog.filter(
      (b) => b.id !== 'custom' && !featured.some((f) => f.id === b.id)
    );
    return [...featured, ...extras].slice(0, 10);
  }, [activeCatalog, expanded, tier, query]);

  const customExtras = useMemo(() => {
    const presetSet = new Set(BRAND_CATALOG.map((b) => b.name.toLowerCase()));
    return customBrands.filter((b) => b && !presetSet.has(b.toLowerCase())).slice(0, 12);
  }, [customBrands]);

  const handleRemovePreset = (id: string, name: string) => {
    if (id === 'custom') return;
    onHidePresetBrand?.(id, name);
    if (value.trim().toLowerCase() === name.toLowerCase()) {
      onChange('');
    }
  };

  const handleRemoveCustom = (cb: string) => {
    onDeleteCustomBrand?.(cb);
    if (value.trim() === cb) {
      onChange('');
    }
  };

  return (
    <div className="brand-picker-wrap">
      <div className="brand-input-box">
        <div className="brand-input-icon">
          <BrandLogo brand={value || '无品牌/定制'} size={22} />
        </div>
        <input
          type="text"
          className="brand-text-input"
          placeholder="输中/英文搜品牌（如 拉夫劳伦 / 迪桑特 / LOEWE / TB）"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        {canDelete && (
          <button
            type="button"
            className={`brand-expand-btn ${manageMode ? 'is-managing' : ''}`}
            onClick={() => {
              setManageMode((v) => !v);
              if (!expanded) setExpanded(true);
            }}
            title={manageMode ? '退出品牌删减模式' : '删除不买的品牌'}
          >
            <Trash2 size={12} />
            <span>{manageMode ? '完成' : '精简'}</span>
          </button>
        )}
        <button
          type="button"
          className="brand-expand-btn"
          onClick={() => setExpanded((v) => !v)}
          title={expanded ? '收起品牌库' : '展开全部品牌矢量图库'}
        >
          <Search size={12} />
          <span>{expanded ? '收起' : `${activeCatalog.length}品牌`}</span>
          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      </div>

      {manageMode && (
        <div className="brand-manage-tip">
          <span>点任意品牌即可删除隐藏（已录入衣物的品牌标不受影响，随时可恢复）</span>
        </div>
      )}

      {expanded && (
        <div className="brand-tier-tabs">
          <button
            type="button"
            className={`tiny-chip ${tier === 'all' ? 'active' : ''}`}
            onClick={() => setTier('all')}
          >
            全部 ({activeCatalog.length})
          </button>
          {BRAND_TIERS.map((t) => {
            const cnt = activeCatalog.filter((b) => b.tier === t.key).length;
            if (cnt === 0) return null;
            return (
              <button
                key={t.key}
                type="button"
                className={`tiny-chip ${tier === t.key ? 'active' : ''}`}
                onClick={() => setTier(t.key)}
              >
                {t.label} ({cnt})
              </button>
            );
          })}
        </div>
      )}

      <div className={`brand-logo-grid ${expanded ? 'expanded' : ''} ${manageMode ? 'manage-mode' : ''}`}>
        {visibleBrands.map((b) => {
          const isSelected = value.trim().toLowerCase() === b.name.toLowerCase();
          const deletable = canDelete && b.id !== 'custom';
          return (
            <div key={b.id} className="brand-chip-holder">
              <button
                type="button"
                className={`brand-logo-chip ${isSelected ? 'active' : ''} ${
                  manageMode && deletable ? 'deletable' : ''
                }`}
                onClick={() => {
                  if (manageMode && deletable) {
                    handleRemovePreset(b.id, b.name);
                  } else {
                    onChange(b.name);
                  }
                }}
                title={manageMode && deletable ? `点击删除「${b.name}」` : b.name}
              >
                <BrandLogo brand={b.name} size={20} />
                <span>{b.name}</span>
              </button>
              {deletable && (
                <button
                  type="button"
                  className={`brand-chip-del ${manageMode ? 'always-show' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemovePreset(b.id, b.name);
                  }}
                  title={`删除不买的品牌「${b.name}」`}
                  aria-label={`删除 ${b.name}`}
                >
                  <X size={11} />
                </button>
              )}
            </div>
          );
        })}

        {customExtras.map((cb) => (
          <div key={cb} className="brand-chip-holder">
            <button
              type="button"
              className={`brand-logo-chip ${value === cb ? 'active' : ''} ${
                manageMode && onDeleteCustomBrand ? 'deletable' : ''
              }`}
              onClick={() => {
                if (manageMode && onDeleteCustomBrand) {
                  handleRemoveCustom(cb);
                } else {
                  onChange(cb);
                }
              }}
              title={manageMode ? `点击删除自定义品牌「${cb}」` : cb}
            >
              <BrandLogo brand={cb} size={20} />
              <span>{cb}</span>
            </button>
            {onDeleteCustomBrand && (
              <button
                type="button"
                className={`brand-chip-del ${manageMode ? 'always-show' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemoveCustom(cb);
                }}
                title={`删除自定义品牌「${cb}」`}
                aria-label={`删除 ${cb}`}
              >
                <X size={11} />
              </button>
            )}
          </div>
        ))}
      </div>

      {hiddenPresetBrands.length > 0 && (
        <div className="brand-hidden-bar">
          <button
            type="button"
            className="brand-hidden-toggle"
            onClick={() => setShowHiddenDrawer((v) => !v)}
          >
            <span>已删除 {hiddenPresetBrands.length} 个不买的品牌</span>
            <span>{showHiddenDrawer ? '收起' : '查看 / 恢复'}</span>
          </button>
          {showHiddenDrawer && (
            <div className="brand-hidden-drawer">
              <div className="brand-hidden-head">
                <span className="muted-xs">点击任一品牌即可重新恢复显示：</span>
                {onRestoreAllBrands && (
                  <button
                    type="button"
                    className="tiny-chip"
                    onClick={() => {
                      onRestoreAllBrands();
                      setShowHiddenDrawer(false);
                    }}
                  >
                    <RotateCcw size={11} /> 全部恢复
                  </button>
                )}
              </div>
              <div className="brand-hidden-list">
                {hiddenPresetBrands.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className="brand-restore-pill"
                    onClick={() => onRestorePresetBrand?.(b.id)}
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
  );
};
