import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  FlipHorizontal2,
  Grid,
  LayoutGrid,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import type { CanvasPlacement, GarmentItem, StorageMode } from '../types';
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
        <button type="button" className="hud-btn" onClick={onResetLayout}>
          <LayoutGrid size={13} /> 自动排版
        </button>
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
