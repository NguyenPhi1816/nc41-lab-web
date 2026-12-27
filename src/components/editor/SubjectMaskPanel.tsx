import {
  Contrast,
  Eye,
  EyeOff,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
} from 'lucide-react';

import { LightroomSlider } from './LightroomSlider';
import type {
  SubjectMaskResult,
  SubjectPointLabel,
} from '@/engine/subjectMask.types';

export type SubjectPanelStatus =
  | 'idle'
  | 'loading_model'
  | 'encoding'
  | 'ready'
  | 'error';

interface SubjectMaskPanelProps {
  hasImage: boolean;
  status: SubjectPanelStatus;
  statusMessage: string;
  progress: number | null;
  maskResult: SubjectMaskResult | null;
  pointsCount: number;
  pointMode: SubjectPointLabel;
  isDecoding: boolean;
  showMask: boolean;
  invertMask: boolean;
  subjectExposure: number;
  backgroundExposure: number;
  onRetryScan: () => void;
  onPointModeChange: (mode: SubjectPointLabel) => void;
  onToggleShowMask: () => void;
  onToggleInvert: () => void;
  onClearPoints: () => void;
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
  status,
  statusMessage,
  progress,
  maskResult,
  pointsCount,
  pointMode,
  isDecoding,
  showMask,
  invertMask,
  subjectExposure,
  backgroundExposure,
  onRetryScan,
  onPointModeChange,
  onToggleShowMask,
  onToggleInvert,
  onClearPoints,
  onSubjectExposurePreview,
  onSubjectExposureCommit,
  onBackgroundExposurePreview,
  onBackgroundExposureCommit,
}: SubjectMaskPanelProps) {
  const isBusy = status === 'loading_model' || status === 'encoding';
  const isReady = status === 'ready';

  if (!isReady) {
    return (
      <div className="flex flex-col items-center gap-2.5 pb-2 pt-1 text-center">
        <div className="flex items-center justify-center gap-2">
          {isBusy && (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#E5A93C]" />
          )}
          <p className="text-xs text-[#B8B8B8]">
            {hasImage
              ? statusMessage
              : 'Mở ảnh để tự động tách chủ thể'}
          </p>
        </div>

        {status === 'loading_model' && progress !== null && (
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[#E5A93C] transition-all duration-150"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}

        {status === 'error' && hasImage && (
          <button
            type="button"
            onClick={onRetryScan}
            className="flex h-9 items-center justify-center gap-1.5 rounded-full bg-white px-5 text-xs font-semibold text-black transition-all active:scale-[0.98]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Thử lại</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="editor-panel-enter flex flex-col gap-2 pb-1 pt-1">
      {/* Real-time Subject & Background Exposure Sliders */}
      <div className="flex flex-col gap-1 rounded-xl bg-white/[0.04] px-3 py-1.5">
        <LightroomSlider
          compact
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
          compact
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

      {/* Refine selection row (mobile-friendly touch targets) */}
      <div className="flex items-center justify-between gap-2">
        <div className="grid flex-1 grid-cols-2 gap-1 rounded-full bg-white/[0.06] p-0.5">
          <button
            type="button"
            onClick={() => onPointModeChange(1)}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-full text-xs font-medium transition-all active:scale-95 ${
              pointMode === 1
                ? 'bg-white text-black shadow-sm'
                : 'text-[#A8A8A8] hover:text-white'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Chọn thêm</span>
          </button>
          <button
            type="button"
            onClick={() => onPointModeChange(0)}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-full text-xs font-medium transition-all active:scale-95 ${
              pointMode === 0
                ? 'bg-white text-black shadow-sm'
                : 'text-[#A8A8A8] hover:text-white'
            }`}
          >
            <Minus className="h-3.5 w-3.5" />
            <span>Bỏ bớt</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleShowMask}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all active:scale-90 ${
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
          disabled={!maskResult}
          onClick={onToggleInvert}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all active:scale-90 disabled:opacity-35 ${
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
          disabled={!maskResult && pointsCount === 0}
          onClick={onClearPoints}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[#A8A8A8] transition-all active:scale-90 disabled:opacity-35"
          title="Chọn lại"
          aria-label="Chọn lại"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>

      {isDecoding && (
        <div className="flex items-center justify-center gap-1.5">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E5A93C]" />
          <span className="text-xs text-[#A3A3A3]">
            Đang cập nhật vùng chọn…
          </span>
        </div>
      )}
    </div>
  );
}
