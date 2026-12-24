import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FlipHorizontal2,
  Grid,
  LayoutGrid,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import type { CanvasPlacement, GarmentItem, StorageMode } from '../types';
import { resolveImageUrl } from '../lib/storage';
import { GarmentImage } from './GarmentImage';

interface CanvasCollageStageProps {
  mode: StorageMode;
  placements: CanvasPlacement[];
  itemsById: Map<string, GarmentItem>;
  onChangePlacements: (next: CanvasPlacement[]) => void;
  onResetLayout: () => void;
}

type BackdropStyle = 'ivory' | 'grid' | 'studio';

export const CanvasCollageStage: React.FC<CanvasCollageStageProps> = ({
  mode,
  placements,
  itemsById,
  onChangePlacements,
  onResetLayout,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(placements[0]?.itemId ?? null);
  const [backdrop, setBackdrop] = useState<BackdropStyle>('grid');
  const [exporting, setExporting] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    itemId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const selected = placements.find((p) => p.itemId === selectedId) ?? null;
  const selectedItem = selected ? itemsById.get(selected.itemId) : null;

  const updatePlacement = (itemId: string, patch: Partial<CanvasPlacement>) => {
    onChangePlacements(
      placements.map((p) => (p.itemId === itemId ? { ...p, ...patch } : p))
    );
  };

  const handlePointerDown = (e: React.PointerEvent, p: CanvasPlacement) => {
    e.stopPropagation();
    setSelectedId(p.itemId);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      itemId: p.itemId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: p.x,
      origY: p.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    const rect = stage.getBoundingClientRect();
    const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
    const nx = Math.max(8, Math.min(92, drag.origX + dxPct));
    const ny = Math.max(8, Math.min(92, drag.origY + dyPct));
    updatePlacement(drag.itemId, { x: Number(nx.toFixed(1)), y: Number(ny.toFixed(1)) });
  };

  const handlePointerUp = () => {
    dragStateRef.current = null;
  };

  const adjustLayer = (delta: number) => {
    if (!selected) return;
    updatePlacement(selected.itemId, { zIndex: Math.max(1, selected.zIndex + delta) });
  };

  const removeSelected = () => {
    if (!selected) return;
    onChangePlacements(placements.filter((p) => p.itemId !== selected.itemId));
    setSelectedId(null);
  };

  /** V2.3 原生 Canvas 2D 一键导出 1080×1350（4:5 杂志比例）高清穿搭拼贴图 PNG */
  const handleExportCollagePng = async () => {
    if (placements.length === 0 || exporting) return;
    setExporting(true);
    try {
      const W = 1080;
      const H = 1350;
      const BOARD_H = 1170;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // 1. 绘制选定底纸风格
      if (backdrop === 'studio') {
        const g = ctx.createRadialGradient(W * 0.5, BOARD_H * 0.38, 60, W * 0.5, BOARD_H * 0.5, W * 0.78);
        g.addColorStop(0, '#F0EDE7');
        g.addColorStop(1, '#DED8CD');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.fillStyle = backdrop === 'ivory' ? '#FAF8F3' : '#F7F4ED';
        ctx.fillRect(0, 0, W, H);
        if (backdrop === 'grid') {
          ctx.strokeStyle = 'rgba(130, 118, 102, 0.12)';
          ctx.lineWidth = 1;
          for (let x = 0; x <= W; x += 40) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, BOARD_H);
            ctx.stroke();
          }
          for (let y = 0; y <= BOARD_H; y += 40) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(W, y);
            ctx.stroke();
          }
        }
      }

      // 2. 按 zIndex 从底到顶绘制每件衣物
      const sorted = [...placements].sort((a, b) => a.zIndex - b.zIndex);
      const loadHtmlImage = (src: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = src;
        });

      const baseBox = 360;
      const labels: string[] = [];
      for (const p of sorted) {
        const item = itemsById.get(p.itemId);
        if (!item) continue;
        labels.push(
          item.brand && item.brand !== '未填品牌'
            ? `${item.brand.split(' ')[0]} · ${item.subCategory}`
            : item.subCategory
        );
        const imgId = p.side === 'back' && item.backImageId ? item.backImageId : item.frontImageId;
        const url = await resolveImageUrl(mode, imgId);
        if (!url) continue;
        try {
          const img = await loadHtmlImage(url);
          const ratio = Math.min(
            baseBox / Math.max(1, img.naturalWidth),
            baseBox / Math.max(1, img.naturalHeight)
          );
          const drawW = img.naturalWidth * ratio * p.scale;
          const drawH = img.naturalHeight * ratio * p.scale;
          const cx = (p.x / 100) * W;
          const cy = (p.y / 100) * BOARD_H;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate((p.rotation * Math.PI) / 180);
          ctx.shadowColor = 'rgba(20, 18, 15, 0.16)';
          ctx.shadowBlur = 24;
          ctx.shadowOffsetY = 12;
          ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
          ctx.restore();
        } catch {
          // 跳过单张加载失败
        }
      }

      // 3. 底部极简杂志铭牌栏
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, BOARD_H, W, H - BOARD_H);
      ctx.strokeStyle = 'rgba(28, 26, 24, 0.08)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, BOARD_H);
      ctx.lineTo(W, BOARD_H);
      ctx.stroke();

      ctx.fillStyle = '#181715';
      ctx.font = '700 28px Georgia, "Songti SC", serif';
      ctx.fillText('ATELIER', 48, BOARD_H + 66);

      ctx.fillStyle = '#8C7A62';
      ctx.font = '600 18px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('LOOKBOOK COLLAGE', 184, BOARD_H + 64);

      const dateText = new Date().toISOString().slice(0, 10);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#7A746C';
      ctx.font = '600 19px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`${dateText} · ${labels.length} PIECES`, W - 48, BOARD_H + 64);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#4B4640';
      ctx.font = '500 20px "Segoe UI", system-ui, sans-serif';
      const summaryLine = labels.join('  /  ');
      ctx.fillText(
        summaryLine.length > 56 ? `${summaryLine.slice(0, 55)}…` : summaryLine,
        48,
        BOARD_H + 122
      );

      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `atelier-collage-${dateText}.png`;
      a.click();
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="collage-shell">
      <div className="stage-hud-top">
        <div className="hud-btn-group">
          <button
            type="button"
            className={`hud-btn ${backdrop === 'ivory' ? 'active' : ''}`}
            onClick={() => setBackdrop('ivory')}
          >
            画廊白
          </button>
          <button
            type="button"
            className={`hud-btn ${backdrop === 'grid' ? 'active' : ''}`}
            onClick={() => setBackdrop('grid')}
          >
            <Grid size={12} /> 格纹纸
          </button>
          <button
            type="button"
            className={`hud-btn ${backdrop === 'studio' ? 'active' : ''}`}
            onClick={() => setBackdrop('studio')}
          >
            棚拍灰
          </button>
        </div>
        <div className="hud-btn-group">
          <button type="button" className="hud-btn" onClick={onResetLayout}>
            <LayoutGrid size={13} /> 自动排版
          </button>
          <button
            type="button"
            className="hud-btn active"
            disabled={placements.length === 0 || exporting}
            onClick={handleExportCollagePng}
            title="导出 1080×1350 高清穿搭拼贴 PNG"
          >
            {exporting ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
            <span>{exporting ? '导出中…' : '导出拼贴图'}</span>
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className={`collage-board backdrop-${backdrop}`}
        onClick={() => setSelectedId(null)}
      >
        {placements.length === 0 && (
          <div className="stage-empty-overlay">
            <p>自由拼贴画布：点下方衣物即可加入，自由拖拽叠放</p>
            <span>支持任意缩放、旋转、调整叠穿前后顺序与正反面翻转</span>
          </div>
        )}

        {[...placements]
          .sort((a, b) => a.zIndex - b.zIndex)
          .map((p) => {
            const item = itemsById.get(p.itemId);
            if (!item) return null;
            const imgId = p.side === 'back' && item.backImageId ? item.backImageId : item.frontImageId;
            const isSel = selectedId === p.itemId;
            return (
              <div
                key={p.itemId}
                className={`collage-item ${isSel ? 'selected' : ''}`}
                style={{
                  left: `${p.x}%`,
                  top: `${p.y}%`,
                  zIndex: p.zIndex,
                  transform: `translate(-50%, -50%) scale(${p.scale}) rotate(${p.rotation}deg)`,
                }}
                onPointerDown={(e) => handlePointerDown(e, p)}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onClick={(e) => e.stopPropagation()}
              >
                <GarmentImage mode={mode} imageId={imgId} alt={item.name} className="collage-img" />
                {isSel && (
                  <span className="collage-tag">
                    {item.subCategory} · {p.side === 'back' && item.backImageId ? '背面' : '正面'}
                  </span>
                )}
              </div>
            );
          })}
      </div>

      {selected && selectedItem && (
        <div className="collage-controls">
          <span className="collage-sel-name">{selectedItem.name}</span>
          <div className="hud-btn-group">
            <button
              type="button"
              className="hud-btn"
              onClick={() =>
                updatePlacement(selected.itemId, { scale: Math.max(0.45, +(selected.scale - 0.1).toFixed(2)) })
              }
              title="缩小"
            >
              <Minus size={13} />
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={() =>
                updatePlacement(selected.itemId, { scale: Math.min(2.0, +(selected.scale + 0.1).toFixed(2)) })
              }
              title="放大"
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={() =>
                updatePlacement(selected.itemId, { rotation: Math.max(-45, selected.rotation - 6) })
              }
              title="左旋"
            >
              <RotateCcw size={13} />
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={() =>
                updatePlacement(selected.itemId, { rotation: Math.min(45, selected.rotation + 6) })
              }
              title="右旋"
            >
              <RotateCw size={13} />
            </button>
            <button type="button" className="hud-btn" onClick={() => adjustLayer(1)} title="图层上移">
              <ArrowUp size={13} />
            </button>
            <button type="button" className="hud-btn" onClick={() => adjustLayer(-1)} title="图层下移">
              <ArrowDown size={13} />
            </button>
            {selectedItem.backImageId && (
              <button
                type="button"
                className="hud-btn active"
                onClick={() =>
                  updatePlacement(selected.itemId, {
                    side: selected.side === 'front' ? 'back' : 'front',
                  })
                }
                title="切换正反面"
              >
                <FlipHorizontal2 size={13} /> {selected.side === 'front' ? '切背面' : '切正面'}
              </button>
            )}
            <button type="button" className="hud-btn" onClick={removeSelected} title="移出画布">
              <Trash2 size={13} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
