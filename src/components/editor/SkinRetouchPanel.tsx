import { Sparkles, Wand2 } from 'lucide-react';

import { LightroomSlider } from './LightroomSlider';

export type SkinBrushSubMode = 'smooth' | 'spot';

interface SkinRetouchPanelProps {
  hasImage: boolean;
  skinSubMode: SkinBrushSubMode;
  spotBrushSize: number;
  spotFeather: number;
  smoothBrushSize: number;
  smoothStrength: number;
  smoothTexturePreserve: number;
  statusMessage: string;
  onSkinSubModeChange: (mode: SkinBrushSubMode) => void;
  onSpotBrushSizeChange: (size: number) => void;
  onSpotFeatherChange: (feather: number) => void;
  onSmoothBrushSizeChange: (size: number) => void;
  onSmoothStrengthChange: (strength: number) => void;
  onSmoothTexturePreserveChange: (preserve: number) => void;
}

export function SkinRetouchPanel({
  hasImage,
  skinSubMode,
  spotBrushSize,
  spotFeather,
  smoothBrushSize,
  smoothStrength,
  smoothTexturePreserve,
  statusMessage,
  onSkinSubModeChange,
  onSpotBrushSizeChange,
  onSpotFeatherChange,
  onSmoothBrushSizeChange,
  onSmoothStrengthChange,
  onSmoothTexturePreserveChange,
}: SkinRetouchPanelProps) {
  return (
    <div className="editor-panel-enter flex flex-col gap-2.5 pt-1">
      <p className="text-center text-xs text-[#B8B8B8]">
        {hasImage ? statusMessage : 'Mở ảnh để xóa mụn & làm đều da'}
      </p>

      {/* Mode toggle: Frequency Separation Brush vs Manual Spot Heal */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.06] p-0.5">
        <button
          type="button"
          onClick={() => onSkinSubModeChange('smooth')}
          className={`flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-all active:scale-95 ${
            skinSubMode === 'smooth'
              ? 'bg-white text-black'
              : 'text-[#A8A8A8] hover:text-white'
          }`}
          title="Quét cọ tách tần số làm đều da, giữ nguyên lỗ chân lông"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>Quét đều da</span>
        </button>
        <button
          type="button"
          onClick={() => onSkinSubModeChange('spot')}
          className={`flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-all active:scale-95 ${
            skinSubMode === 'spot'
              ? 'bg-white text-black'
              : 'text-[#A8A8A8] hover:text-white'
          }`}
          title="Chấm trực tiếp vào từng nốt mụn"
        >
          <Wand2 className="h-3.5 w-3.5 shrink-0" />
          <span>Chấm nốt</span>
        </button>
      </div>

      {skinSubMode === 'smooth' ? (
        <div className="flex flex-col gap-0.5 rounded-2xl bg-white/[0.04] px-3 py-1">
          <LightroomSlider
            compact
            label="Cỡ cọ"
            value={smoothBrushSize}
            min={12}
            max={80}
            step={2}
            defaultValue={32}
            formatValue={(v) => `${Math.round(v)}px`}
            onPreview={onSmoothBrushSizeChange}
            onCommit={onSmoothBrushSizeChange}
          />
          <LightroomSlider
            compact
            label="Độ mịn"
            value={Math.round(smoothStrength * 100)}
            min={10}
            max={100}
            step={5}
            defaultValue={60}
            formatValue={(v) => `${Math.round(v)}%`}
            onPreview={(v) => onSmoothStrengthChange(v / 100)}
            onCommit={(v) => onSmoothStrengthChange(v / 100)}
          />
          <LightroomSlider
            compact
            label="Lỗ chân lông"
            value={Math.round(smoothTexturePreserve * 100)}
            min={0}
            max={100}
            step={5}
            defaultValue={85}
            formatValue={(v) => `${Math.round(v)}%`}
            onPreview={(v) => onSmoothTexturePreserveChange(v / 100)}
            onCommit={(v) => onSmoothTexturePreserveChange(v / 100)}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-0.5 rounded-2xl bg-white/[0.04] px-3 py-1">
          <LightroomSlider
            compact
            label="Cỡ cọ"
            value={spotBrushSize}
            min={8}
            max={80}
            step={2}
            defaultValue={24}
            formatValue={(v) => `${Math.round(v)}px`}
            onPreview={onSpotBrushSizeChange}
            onCommit={onSpotBrushSizeChange}
          />
          <LightroomSlider
            compact
            label="Độ mềm"
            value={Math.round(spotFeather * 100)}
            min={10}
            max={100}
            step={5}
            defaultValue={60}
            formatValue={(v) => `${Math.round(v)}%`}
            onPreview={(v) => onSpotFeatherChange(v / 100)}
            onCommit={(v) => onSpotFeatherChange(v / 100)}
          />
        </div>
      )}
    </div>
  );
}
