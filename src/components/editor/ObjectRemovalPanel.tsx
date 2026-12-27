import {
  Brush,
  Eraser,
  Loader2,
  Pentagon,
  RotateCcw,
  Trash2,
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
  isProcessing: boolean;
  statusMessage: string;
  onShapeToolChange: (tool: RemovalShapeTool) => void;
  onBrushSizeChange: (size: number) => void;
  onApplyRemoval: () => void;
  onClearStrokes: () => void;
  onClearAllPatches: () => void;
}

export function ObjectRemovalPanel({
  hasImage,
  shapeTool,
  brushSize,
  pendingStrokesCount,
  draftPolygonPointsCount,
  appliedCount,
  isProcessing,
  statusMessage,
  onShapeToolChange,
  onBrushSizeChange,
  onApplyRemoval,
  onClearStrokes,
  onClearAllPatches,
}: ObjectRemovalPanelProps) {
  const canApply =
    hasImage &&
    !isProcessing &&
    (pendingStrokesCount > 0 || draftPolygonPointsCount >= 3);
  const canClearSelection =
    !isProcessing && (pendingStrokesCount > 0 || draftPolygonPointsCount > 0);

  return (
    <div className="editor-panel-enter flex flex-col gap-2.5 pt-1">
      <div className="flex items-center justify-center gap-1.5 text-center">
        {isProcessing && (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#E5A93C]" />
        )}
        <p className="text-xs text-[#B8B8B8]">
          {hasImage ? statusMessage : 'Mở ảnh để xóa vật thể'}
        </p>
      </div>

      {/* Shape Tool toggle */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.06] p-0.5">
        <button
          type="button"
          disabled={isProcessing}
          onClick={() => onShapeToolChange('polygon')}
          className={`flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-all active:scale-95 disabled:opacity-50 ${
            shapeTool === 'polygon'
              ? 'bg-white text-black'
              : 'text-[#A8A8A8] hover:text-white'
          }`}
          title="Chọn vùng đa giác"
        >
          <Pentagon className="h-3.5 w-3.5 shrink-0" />
          <span>Đa giác</span>
        </button>
        <button
          type="button"
          disabled={isProcessing}
          onClick={() => onShapeToolChange('brush')}
          className={`flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-all active:scale-95 disabled:opacity-50 ${
            shapeTool === 'brush'
              ? 'bg-white text-black'
              : 'text-[#A8A8A8] hover:text-white'
          }`}
          title="Tô vùng cần xóa"
        >
          <Brush className="h-3.5 w-3.5 shrink-0" />
          <span>Cọ vẽ</span>
        </button>
      </div>

      {shapeTool === 'brush' && (
        <div className="rounded-2xl bg-white/[0.04] px-3 py-1">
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
      )}

      {/* Clean Primary Action Row */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!canApply}
          onClick={onApplyRemoval}
          className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-black transition-all active:scale-[0.98] disabled:bg-white/15 disabled:text-white/40"
        >
          {isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Eraser className="h-4 w-4" />
          )}
          <span>{isProcessing ? 'Đang xử lý…' : 'Xóa vật thể'}</span>
        </button>

        {canClearSelection && (
          <button
            type="button"
            onClick={onClearStrokes}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[#D4D4D4] transition-all active:scale-90"
            title="Xóa vùng chọn"
            aria-label="Xóa vùng chọn"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        )}

        {appliedCount > 0 && (
          <button
            type="button"
            disabled={isProcessing}
            onClick={onClearAllPatches}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[#FF6B6B] transition-all active:scale-90 disabled:opacity-35"
            title="Xóa tất cả vùng đã sửa"
            aria-label="Xóa tất cả vùng đã sửa"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
