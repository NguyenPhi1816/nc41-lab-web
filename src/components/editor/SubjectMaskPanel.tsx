import {
  Brush,
  Check,
  Contrast,
  Eye,
  EyeOff,
  Minus,
  Pentagon,
  Plus,
  Trash2,
  Undo2,
} from 'lucide-react';

import { LightroomSlider } from './LightroomSlider';
import type {
  SubjectMaskShapeTool,
  SubjectMaskStrokeMode,
} from '@/utils/subjectMaskRaster';

interface SubjectMaskPanelProps {
  hasImage: boolean;
  shapeTool: SubjectMaskShapeTool;
  strokeMode: SubjectMaskStrokeMode;
  brushSize: number;
  featherAmount: number;
  draftPolygonPointsCount: number;
  hasMask: boolean;
  showMask: boolean;
  invertMask: boolean;
  subjectExposure: number;
  backgroundExposure: number;
  onShapeToolChange: (tool: SubjectMaskShapeTool) => void;
  onStrokeModeChange: (mode: SubjectMaskStrokeMode) => void;
  onBrushSizeChange: (size: number) => void;
  onFeatherPreview: (amount: number) => void;
  onFeatherCommit: (amount: number) => void;
  onClosePolygon: () => void;
  onUndoDraftPoint: () => void;
  onClearMask: () => void;
  onToggleShowMask: () => void;
  onToggleInvert: () => void;
  onSubjectExposurePreview: (ev: number) => void;
  onSubjectExposureCommit: (ev: number) => void;
  onBackgroundExposurePreview: (ev: number) => void;
  onBackgroundExposureCommit: (ev: number) => void;
}

function formatEv(v: number): string {
  if (Math.abs(v) < 0.005) return '0.00';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
}

export function SubjectMaskPanel({
  hasImage,
  shapeTool,
  strokeMode,
  brushSize,
  featherAmount,
  draftPolygonPointsCount,
  hasMask,
  showMask,
  invertMask,
  subjectExposure,
  backgroundExposure,
  onShapeToolChange,
  onStrokeModeChange,
  onBrushSizeChange,
  onFeatherPreview,
  onFeatherCommit,
  onClosePolygon,
  onUndoDraftPoint,
  onClearMask,
  onToggleShowMask,
  onToggleInvert,
  onSubjectExposurePreview,
  onSubjectExposureCommit,
  onBackgroundExposurePreview,
  onBackgroundExposureCommit,
}: SubjectMaskPanelProps) {
  const hint = !hasImage
    ? 'Mở ảnh để vẽ vùng chủ thể'
    : draftPolygonPointsCount > 0
      ? draftPolygonPointsCount < 3
        ? `Đã chọn ${draftPolygonPointsCount} điểm (tối thiểu 3)`
        : `${draftPolygonPointsCount} điểm · chạm điểm đầu để đóng`
      : shapeTool === 'polygon'
        ? strokeMode === 'add'
          ? 'Chạm các điểm quanh chủ thể'
          : 'Chạm các điểm để bỏ bớt vùng'
        : strokeMode === 'add'
          ? 'Tô lên vùng chủ thể'
          : 'Tô để xóa bớt vùng chọn';

  return (
    <div className="editor-panel-enter flex flex-col gap-2 pb-1 pt-1">
      <p className="text-center text-xs text-[#B8B8B8]">{hint}</p>

      {/* Exposure sliders */}
      <div className={`flex flex-col gap-1 ${!hasMask ? 'opacity-45' : ''}`}>
        <LightroomSlider
          variant="large"
          label="Chủ thể"
          value={subjectExposure}
          min={-2}
          max={2}
          step={0.05}
          defaultValue={0}
          formatValue={formatEv}
          onPreview={onSubjectExposurePreview}
          onCommit={onSubjectExposureCommit}
        />
        <LightroomSlider
          variant="large"
          label="Nền"
          value={backgroundExposure}
          min={-2}
          max={2}
          step={0.05}
          defaultValue={0}
          formatValue={formatEv}
          onPreview={onBackgroundExposurePreview}
          onCommit={onBackgroundExposureCommit}
        />
      </div>

      {/* Tool selector row: Polygon/Brush + Add/Erase */}
      <div className="flex items-center gap-1.5">
        <div className="grid flex-1 grid-cols-2 gap-0.5 rounded-xl bg-white/[0.06] p-0.5">
          <button
            type="button"
            onClick={() => onShapeToolChange('polygon')}
            className={`flex h-9 items-center justify-center gap-1 rounded-lg text-xs font-medium transition-all active:scale-95 ${
              shapeTool === 'polygon'
                ? 'bg-white text-black'
                : 'text-[#A8A8A8] hover:text-white'
            }`}
            title="Vẽ đa giác"
          >
            <Pentagon className="h-3.5 w-3.5 shrink-0" />
            <span>Đa giác</span>
          </button>
          <button
            type="button"
            onClick={() => onShapeToolChange('brush')}
            className={`flex h-9 items-center justify-center gap-1 rounded-lg text-xs font-medium transition-all active:scale-95 ${
              shapeTool === 'brush'
                ? 'bg-white text-black'
                : 'text-[#A8A8A8] hover:text-white'
            }`}
            title="Tô bằng cọ vẽ"
          >
            <Brush className="h-3.5 w-3.5 shrink-0" />
            <span>Cọ vẽ</span>
          </button>
        </div>

        <div className="grid flex-1 grid-cols-2 gap-0.5 rounded-xl bg-white/[0.06] p-0.5">
          <button
            type="button"
            onClick={() => onStrokeModeChange('add')}
            className={`flex h-9 items-center justify-center gap-1 rounded-lg text-xs font-medium transition-all active:scale-95 ${
              strokeMode === 'add'
                ? 'bg-[#E5A93C] text-black'
                : 'text-[#A8A8A8] hover:text-white'
            }`}
            title="Thêm vùng chọn"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Thêm</span>
          </button>
          <button
            type="button"
            onClick={() => onStrokeModeChange('erase')}
            className={`flex h-9 items-center justify-center gap-1 rounded-lg text-xs font-medium transition-all active:scale-95 ${
              strokeMode === 'erase'
                ? 'bg-[#F43F5E] text-white'
                : 'text-[#A8A8A8] hover:text-white'
            }`}
            title="Bỏ bớt vùng chọn"
          >
            <Minus className="h-3.5 w-3.5 shrink-0" />
            <span>Bớt</span>
          </button>
        </div>
      </div>

      {/* Draft Polygon actions OR Brush size slider */}
      {shapeTool === 'brush' ? (
        <div className="rounded-2xl bg-white/[0.04] px-3 py-0.5">
          <LightroomSlider
            compact
            label="Cỡ cọ"
            value={brushSize}
            min={12}
            max={140}
            step={2}
            defaultValue={44}
            formatValue={(v) => `${Math.round(v)}px`}
            onPreview={onBrushSizeChange}
            onCommit={onBrushSizeChange}
          />
        </div>
      ) : (
        draftPolygonPointsCount > 0 && (
          <div className="flex min-h-[42px] items-center justify-end gap-1.5 rounded-2xl bg-white/[0.04] px-2.5 py-1">
            <button
              type="button"
              onClick={onUndoDraftPoint}
              className="flex h-8 items-center gap-1 rounded-lg bg-white/[0.1] px-2.5 text-xs text-[#E5E5E5] active:scale-95"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span>Lùi</span>
            </button>
            {draftPolygonPointsCount >= 3 && (
              <button
                type="button"
                onClick={onClosePolygon}
                className="flex h-8 items-center gap-1 rounded-lg bg-[#E5A93C] px-3 text-xs font-semibold text-black active:scale-95"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Xong</span>
              </button>
            )}
          </div>
        )
      )}

      {/* Edge softness (Feather) slider + Quick mask actions */}
      <div className="flex items-center gap-2">
        <div className="flex-1 rounded-2xl bg-white/[0.04] px-3 py-0.5">
          <LightroomSlider
            compact
            label="Mềm biên"
            value={featherAmount}
            min={0}
            max={100}
            step={1}
            defaultValue={25}
            formatValue={(v) => `${Math.round(v)}`}
            onPreview={onFeatherPreview}
            onCommit={onFeatherCommit}
          />
        </div>

        <button
          type="button"
          onClick={onToggleShowMask}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all active:scale-90 ${
            showMask
              ? 'bg-[#E5A93C]/20 text-[#E5A93C]'
              : 'bg-white/[0.08] text-[#A8A8A8]'
          }`}
          title={showMask ? 'Ẩn vùng chọn' : 'Hiện vùng chọn'}
          aria-label={showMask ? 'Ẩn vùng chọn' : 'Hiện vùng chọn'}
        >
          {showMask ? (
            <Eye className="h-4 w-4" />
          ) : (
            <EyeOff className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          disabled={!hasMask}
          onClick={onToggleInvert}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all active:scale-90 disabled:opacity-35 ${
            invertMask
              ? 'bg-[#E5A93C]/20 text-[#E5A93C]'
              : 'bg-white/[0.08] text-[#A8A8A8]'
          }`}
          title={invertMask ? 'Đang xem nền' : 'Xem vùng nền'}
          aria-label={invertMask ? 'Đang xem nền' : 'Xem vùng nền'}
        >
          <Contrast className="h-4 w-4" />
        </button>

        <button
          type="button"
          disabled={!hasMask && draftPolygonPointsCount === 0}
          onClick={onClearMask}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[#FF6B6B] transition-all active:scale-90 disabled:opacity-35"
          title="Xóa vùng chọn"
          aria-label="Xóa vùng chọn"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
