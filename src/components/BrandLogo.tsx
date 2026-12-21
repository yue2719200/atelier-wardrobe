import React from 'react';
import { findBrandMeta } from '../data/brands';
import brandSvgManifest from '../data/brandSvgManifest.json';

interface ManifestEntry {
  file: string;
  source?: string;
  colorMode?: 'mono-dark' | 'mono-light' | 'color';
  monoDark?: boolean;
  monoLight?: boolean;
  aspect?: number;
  bytes?: number;
}

const MANIFEST = brandSvgManifest as Record<string, ManifestEntry>;

interface BrandLogoProps {
  brand?: string;
  size?: number;
  /** 仅图标紧凑模式（用于极窄位置）或完整展宽模式（用于品牌墙/选择器） */
  maxWidthRatio?: number;
  className?: string;
}

export function getBrandSvgInfo(brand?: string): ManifestEntry | null {
  const meta = findBrandMeta(brand);
  if (!meta) return null;
  return MANIFEST[meta.id] ?? null;
}

/**
 * 真实官方品牌 SVG 矢量组件（本地自托管于 /brands/<id>.svg，无外链风险、无白底）
 * - 自动识别宽字标与紧凑徽章宽高比，清晰呈现不压扁
 * - 单色黑/白官方标随明暗主题与按钮选中态自动适配，彩色官方标保留原厂色彩
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  brand,
  size = 20,
  maxWidthRatio,
  className,
}) => {
  const meta = findBrandMeta(brand);
  const entry = meta ? MANIFEST[meta.id] : undefined;

  if (entry) {
    const aspect = entry.aspect ?? 2;
    const isWide = aspect >= 2.2;
    const colorMode =
      entry.colorMode ?? (entry.monoLight ? 'mono-light' : entry.monoDark ? 'mono-dark' : 'color');

    const imgHeight = isWide ? Math.max(11, Math.round(size * 0.72)) : size;
    const ratioCap = maxWidthRatio ?? (isWide ? 3.5 : 1.9);
    const maxW = Math.round(size * ratioCap);

    return (
      <span
        className={`brand-real-wrap mode-${colorMode} ${className ?? ''}`}
        style={{ height: size, maxWidth: maxW }}
        title={meta?.name || brand}
      >
        <img
          src={entry.file}
          alt={meta?.name || brand || '品牌标'}
          className="brand-real-img"
          style={{ height: imgHeight, maxWidth: maxW }}
          loading="lazy"
          decoding="async"
        />
      </span>
    );
  }

  // 无品牌/定制：极简矢量衣架图标
  if (!brand || meta?.id === 'custom') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`brand-svg-mark ${className ?? ''}`}
        aria-label="无品牌/定制"
      >
        <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 13c0-2 1.5-3.5 3.2-3.5s3.2 1.5 3.2 3.2c0 1.4-1 2.4-2.2 2.8L20 17v2" />
          <path d="M20 19L7.5 27.5h25L20 19Z" />
        </g>
      </svg>
    );
  }

  // 少数未公开官方 SVG 的品牌或用户输入的小众品牌：使用克制极简的排版铭牌（不手绘伪造图案）
  const label = meta?.shortName || brand.trim().slice(0, 6);
  return (
    <span
      className={`brand-word-fallback ${className ?? ''}`}
      style={{ fontSize: Math.max(10, Math.round(size * 0.56)) }}
      title={meta?.name || brand}
    >
      {label}
    </span>
  );
};
