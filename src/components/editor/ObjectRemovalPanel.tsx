import {
  Brush,
  Check,
  Eraser,
  Loader2,
  Pentagon,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
} from 'lucide-react';

import { LightroomSlider } from './LightroomSlider';

export type RemovalShapeTool = 'brush' | 'polygon';

interface ObjectRemovalPanelProps {
  hasImage: boolean;
  shapeTool: RemovalShapeTool;
  brushSize: number;
  pendingStrokesCount: number;
  draftPolygonPointsCount: number;
  appliedCount: number;
  canUndoPatch: boolean;
  canRedoPatch: boolean;
  isProcessing: boolean;
  statusMessage: string;
  onShapeToolChange: (tool: RemovalShapeTool) => void;
  onBrushSizeChange: (size: number) => void;
  onClosePolygon: () => void;
  onUndoDraftPoint: () => void;
  onApplyRemoval: () => void;
  onClearStrokes: () => void;
  onUndoPatch: () => void;
  onRedoPatch: () => void;
  onClearAllPatches: () => void;
}

export function ObjectRemovalPanel({
  hasImage,
  shapeTool,
  brushSize,
  pendingStrokesCount,
  draftPolygonPointsCount,
  appliedCount,
  canUndoPatch,
  canRedoPatch,
  isProcessing,
  statusMessage,
  onShapeToolChange,
  onBrushSizeChange,
  onClosePolygon,
  onUndoDraftPoint,
  onApplyRemoval,
  onClearStrokes,
  onUndoPatch,
  onRedoPatch,
  onClearAllPatches,
}: ObjectRemovalPanelProps) {
  const canApply =
    hasImage &&
    !isProcessing &&
    (pendingStrokesCount > 0 || draftPolygonPointsCount >= 3);
  const canClearSelection =
    !isProcessing && (pendingStrokesCount > 0 || draftPolygonPointsCount > 0);

  return (
    <div className="flex flex-col gap-2 pb-1">
      <div className="flex items-center justify-center gap-1.5 text-center">
        {isProcessing && (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#E5A93C]" />
        )}
        <p className="text-xs text-[#B8B8B8]">
          {hasImage ? statusMessage : 'Mở ảnh để xóa vật thể'}
        </p>
      </div>

      {/* Shape Tool toggle */}
      <div className="grid grid-cols-2 gap-0.5 rounded-xl bg-white/[0.04] p-0.5">
        <button
          type="button"
          disabled={isProcessing}
          onClick={() => onShapeToolChange('polygon')}
          className={`flex h-7 items-center justify-center gap-1.5 rounded-lg text-[11px] font-medium transition-all disabled:opacity-50 ${
            shapeTool === 'polygon'
              ? 'bg-white text-black'
              : 'text-[#A8A8A8] hover:text-white'
          }`}
          title="Chọn vùng đa giác"
        >
          <Pentagon className="h-3 w-3 shrink-0" />
          <span>Đa giác</span>
        </button>
        <button
          type="button"
          disabled={isProcessing}
          onClick={() => onShapeToolChange('brush')}
          className={`flex h-7 items-center justify-center gap-1.5 rounded-lg text-[11px] font-medium transition-all disabled:opacity-50 ${
            shapeTool === 'brush'
              ? 'bg-white text-black'
              : 'text-[#A8A8A8] hover:text-white'
          }`}
          title="Tô vùng cần xóa"
        >
          <Brush className="h-3 w-3 shrink-0" />
          <span>Cọ vẽ</span>
        </button>
      </div>

      {/* Brush Slider OR Polygon Draft Actions */}
      {shapeTool === 'brush' ? (
        <div className="rounded-xl bg-white/[0.04] px-3 py-1.5">
          <LightroomSlider
            compact
            label="Cỡ cọ"
            value={brushSize}
            min={12}
            max={120}
            step={2}
            defaultValue={40}
            formatValue={(v) => `${Math.round(v)}px`}
            onPreview={onBrushSizeChange}
            onCommit={onBrushSizeChange}
          />
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-2.5 py-1.5">
          <span className="text-[11px] text-[#A8A8A8]">
            {draftPolygonPointsCount === 0
              ? 'Chạm các điểm quanh vật thể'
              : draftPolygonPointsCount < 3
                ? `Đã chọn ${draftPolygonPointsCount} điểm (tối thiểu 3)`
                : `${draftPolygonPointsCount} điểm · chạm điểm đầu để hoàn tất`}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {draftPolygonPointsCount > 0 && (
              <button
                type="button"
                disabled={isProcessing}
                onClick={onUndoDraftPoint}
                className="flex h-6 items-center gap-1 rounded-md bg-white/[0.08] px-2 text-[11px] text-[#E5E5E5] active:scale-95 disabled:opacity-40"
              >
                <Undo2 className="h-3 w-3" />
                <span>Lùi</span>
              </button>
            )}
            {draftPolygonPointsCount >= 3 && (
              <button
                type="button"
                disabled={isProcessing}
                onClick={onClosePolygon}
                className="flex h-6 items-center gap-1 rounded-md bg-[#F43F5E] px-2 text-[11px] font-medium text-white active:scale-95 disabled:opacity-40"
              >
                <Check className="h-3 w-3" />
                <span>Xong</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          disabled={!canApply}
          onClick={onApplyRemoval}
          className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-black transition-all active:scale-[0.98] disabled:bg-white/15 disabled:text-white/40"
        >
          {isProcessing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Eraser className="h-3.5 w-3.5" />
          )}
          <span>{isProcessing ? 'Đang xử lý…' : 'Xóa vật thể'}</span>
        </button>

        <button
          type="button"
          disabled={!canClearSelection}
          onClick={onClearStrokes}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#9A9A9A] transition-all active:scale-90 disabled:opacity-35"
          title="Xóa vùng chọn"
          aria-label="Xóa vùng chọn"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          disabled={!canUndoPatch || isProcessing}
          onClick={onUndoPatch}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#9A9A9A] transition-all active:scale-90 disabled:opacity-35"
          title="Hoàn tác"
          aria-label="Hoàn tác"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          disabled={!canRedoPatch || isProcessing}
          onClick={onRedoPatch}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#9A9A9A] transition-all active:scale-90 disabled:opacity-35"
          title="Làm lại"
          aria-label="Làm lại"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          disabled={appliedCount === 0 || isProcessing}
          onClick={onClearAllPatches}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#FF6B6B] transition-all active:scale-90 disabled:opacity-35"
          title="Xóa tất cả vùng đã sửa"
          aria-label="Xóa tất cả vùng đã sửa"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
