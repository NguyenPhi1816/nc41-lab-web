import { Eraser, Loader2, Redo2, RotateCcw, Trash2, Undo2 } from 'lucide-react';

import { LightroomSlider } from './LightroomSlider';

interface ObjectRemovalPanelProps {
  hasImage: boolean;
  brushSize: number;
  pendingStrokesCount: number;
  appliedCount: number;
  canUndoPatch: boolean;
  canRedoPatch: boolean;
  isProcessing: boolean;
  statusMessage: string;
  onBrushSizeChange: (size: number) => void;
  onApplyRemoval: () => void;
  onClearStrokes: () => void;
  onUndoPatch: () => void;
  onRedoPatch: () => void;
  onClearAllPatches: () => void;
}

export function ObjectRemovalPanel({
  hasImage,
  brushSize,
  pendingStrokesCount,
  appliedCount,
  canUndoPatch,
  canRedoPatch,
  isProcessing,
  statusMessage,
  onBrushSizeChange,
  onApplyRemoval,
  onClearStrokes,
  onUndoPatch,
  onRedoPatch,
  onClearAllPatches,
}: ObjectRemovalPanelProps) {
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

      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          disabled={!hasImage || pendingStrokesCount === 0 || isProcessing}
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
          disabled={pendingStrokesCount === 0 || isProcessing}
          onClick={onClearStrokes}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#9A9A9A] transition-all active:scale-90 disabled:opacity-35"
          title="Xóa nét vẽ"
          aria-label="Xóa nét vẽ"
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
