import {
  Brush,
  Check,
  Eraser,
  Loader2,
  Pentagon,
  Redo2,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  Zap,
} from 'lucide-react';

import type { VisionInpaintMode } from '@/types/api';
import { LightroomSlider } from './LightroomSlider';

export type RemovalShapeTool = 'brush' | 'polygon';

interface ObjectRemovalPanelProps {
  hasImage: boolean;
  mode: VisionInpaintMode;
  shapeTool: RemovalShapeTool;
  prompt: string;
  brushSize: number;
  pendingStrokesCount: number;
  draftPolygonPointsCount: number;
  appliedCount: number;
  canUndoPatch: boolean;
  canRedoPatch: boolean;
  isProcessing: boolean;
  statusMessage: string;
  onModeChange: (mode: VisionInpaintMode) => void;
  onShapeToolChange: (tool: RemovalShapeTool) => void;
  onPromptChange: (prompt: string) => void;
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
  mode,
  shapeTool,
  prompt,
  brushSize,
  pendingStrokesCount,
  draftPolygonPointsCount,
  appliedCount,
  canUndoPatch,
  canRedoPatch,
  isProcessing,
  statusMessage,
  onModeChange,
  onShapeToolChange,
  onPromptChange,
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
          {hasImage ? statusMessage : 'Mở ảnh để xóa vật thể rác'}
        </p>
      </div>

      {/* Model Mode + Shape Tool toggles */}
      <div className="grid grid-cols-2 gap-1.5">
        <div className="grid grid-cols-2 gap-0.5 rounded-xl bg-white/[0.04] p-0.5">
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onModeChange('fast')}
            className={`flex h-7 items-center justify-center gap-1 rounded-lg text-[11px] font-medium transition-all disabled:opacity-50 ${
              mode === 'fast'
                ? 'bg-white text-black'
                : 'text-[#A8A8A8] hover:text-white'
            }`}
            title="Xóa nhanh bằng LaMa"
          >
            <Zap className="h-3 w-3 shrink-0" />
            <span>Nhanh</span>
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onModeChange('generative')}
            className={`flex h-7 items-center justify-center gap-1 rounded-lg text-[11px] font-medium transition-all disabled:opacity-50 ${
              mode === 'generative'
                ? 'bg-white text-black'
                : 'text-[#A8A8A8] hover:text-white'
            }`}
            title="Tái tạo AI bằng FLUX.1 Fill"
          >
            <Sparkles className="h-3 w-3 shrink-0" />
            <span>FLUX</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-0.5 rounded-xl bg-white/[0.04] p-0.5">
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onShapeToolChange('polygon')}
            className={`flex h-7 items-center justify-center gap-1 rounded-lg text-[11px] font-medium transition-all disabled:opacity-50 ${
              shapeTool === 'polygon'
                ? 'bg-white text-black'
                : 'text-[#A8A8A8] hover:text-white'
            }`}
            title="Vẽ vùng chọn đa giác giống Photoshop"
          >
            <Pentagon className="h-3 w-3 shrink-0" />
            <span>Đa giác</span>
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onShapeToolChange('brush')}
            className={`flex h-7 items-center justify-center gap-1 rounded-lg text-[11px] font-medium transition-all disabled:opacity-50 ${
              shapeTool === 'brush'
                ? 'bg-white text-black'
                : 'text-[#A8A8A8] hover:text-white'
            }`}
            title="Tô bằng cọ tròn"
          >
            <Brush className="h-3 w-3 shrink-0" />
            <span>Cọ vẽ</span>
          </button>
        </div>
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
              ? 'Chạm các điểm bao quanh vật thể'
              : draftPolygonPointsCount < 3
                ? `Đã đặt ${draftPolygonPointsCount} điểm (cần ≥ 3)`
                : `${draftPolygonPointsCount} điểm · chạm điểm đầu để khép`}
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
                <span>Khép</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Optional Prompt Input (FLUX.1 Fill generative mode) */}
      {mode === 'generative' && (
        <input
          type="text"
          value={prompt}
          maxLength={300}
          disabled={isProcessing}
          onChange={(e) => onPromptChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && canApply) {
              e.preventDefault();
              onApplyRemoval();
            }
          }}
          placeholder="Prompt tùy chọn (vd: Xóa vật thể này, sunny road, no pole)"
          className="h-8 w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs text-white placeholder:text-[#787878] focus:border-white/35 focus:outline-none disabled:opacity-50"
        />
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
          title="Hoàn tác lần xóa"
          aria-label="Hoàn tác lần xóa"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          disabled={!canRedoPatch || isProcessing}
          onClick={onRedoPatch}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#9A9A9A] transition-all active:scale-90 disabled:opacity-35"
          title="Làm lại lần xóa"
          aria-label="Làm lại lần xóa"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          disabled={appliedCount === 0 || isProcessing}
          onClick={onClearAllPatches}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#FF6B6B] transition-all active:scale-90 disabled:opacity-35"
          title="Xóa toàn bộ vùng đã dọn"
          aria-label="Xóa toàn bộ vùng đã dọn"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
