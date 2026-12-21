import React, { useEffect, useState } from 'react';
import type { StorageMode } from '../types';
import { getSyncImageSrc, resolveImageUrl } from '../lib/storage';

interface GarmentImageProps {
  mode: StorageMode;
  imageId?: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
}

export const GarmentImage: React.FC<GarmentImageProps> = ({
  mode,
  imageId,
  alt,
  className,
  style,
}) => {
  const [src, setSrc] = useState<string | null>(() => getSyncImageSrc(mode, imageId));

  useEffect(() => {
    let alive = true;
    if (!imageId) {
      setSrc(null);
      return;
    }
    const sync = getSyncImageSrc(mode, imageId);
    if (sync) {
      setSrc(sync);
      return;
    }
    resolveImageUrl(mode, imageId).then((url) => {
      if (alive) setSrc(url);
    });
    return () => {
      alive = false;
    };
  }, [mode, imageId]);

  if (!src) {
    return (
      <div
        className={`garment-img-placeholder ${className ?? ''}`}
        style={style}
        aria-label={alt}
      >
        <span>无图</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      style={style}
      loading="lazy"
      decoding="async"
    />
  );
};
