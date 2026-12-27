import {
  ChevronLeft,
  Circle,
  Contrast,
  Droplets,
  FlipHorizontal2,
  FlipVertical2,
  Focus,
  Grid3X3,
  Haze,
  Moon,
  Palette,
  RotateCcw,
  RotateCw,
  Sparkles,
  Sun,
  Sunrise,
  Thermometer,
  Triangle,
  Wand2,
  Waves,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';

import { getHslModifiedCount, type EditorToolTab } from './editorToolUtils';
import { LightroomSlider } from './LightroomSlider';
import {
  CROP_ASPECT_OPTIONS,
  CropAspectRatio,
  HslColorBand,
  ORDERED_HSL_BANDS,
  computeCropRectForAspect,
  type HslChannelAdjustment,
  type LightroomAdjustments,
} from '@/types/film';
import { formatSignedInt } from '@/utils/formatters';

export type CropSubTab = 'ASPECT' | 'ROTATE';

interface EditorAdjustmentPanelsProps {
  tool: Exclude<EditorToolTab, 'PRESETS' | 'SUBJECT' | 'REMOVE'>;
  cropSubTab?: CropSubTab;
  lr: LightroomAdjustments;
  hasImage: boolean;
  imageWidth?: number;
  imageHeight?: number;
  onPreviewLr: (patch: Partial<LightroomAdjustments>) => void;
  onCommitLr: (patch: Partial<LightroomAdjustments>) => void;
  onAutoLight: () => void;
}

type SliderParamDef = {
  id: string;
  label: string;
  icon: LucideIcon;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  gradient?: string;
  formatValue: (v: number) => string;
  formatShort: (v: number) => string;
  isModified: boolean;
  onPreview: (v: number) => void;
  onCommit: (v: number) => void;
};

type HslParamKey = 'hue' | 'sat' | 'lum';

const HSL_PARAMS: readonly { id: HslParamKey; label: string }[] = [
  { id: 'hue', label: 'Sắc độ' },
  { id: 'sat', label: 'Bão hòa' },
  { id: 'lum', label: 'Độ sáng' },
];

const TEMP_GRADIENT =
  'linear-gradient(90deg, #3B82F6 0%, #93C5FD 32%, #E5E7EB 50%, #FCD34D 72%, #F97316 100%)';
const TINT_GRADIENT =
  'linear-gradient(90deg, #22C55E 0%, #86EFAC 32%, #E5E7EB 50%, #F0ABFC 72%, #EC4899 100%)';

const RING_SIZE = 48;
const RING_STROKE = 2.5;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatLightroomEv(ev: number): string {
  const clean = Math.abs(ev) < 0.01 ? 0 : ev;
  const sign = clean > 0 ? '+' : clean < 0 ? '-' : '';
  return `${sign}${Math.abs(clean).toFixed(2)}`;
}

function formatLightroomEvShort(ev: number): string {
  const clean = Math.abs(ev) < 0.05 ? 0 : ev;
  const sign = clean > 0 ? '+' : clean < 0 ? '-' : '';
  return `${sign}${Math.abs(clean).toFixed(1)}`;
}

function formatDegrees(deg: number): string {
  const clean = Math.abs(deg) < 0.05 ? 0 : deg;
  const sign = clean > 0 ? '+' : clean < 0 ? '-' : '';
  return `${sign}${Math.abs(clean).toFixed(1)}°`;
}

function formatSignedShort(v: number): string {
  return formatSignedInt(Math.round(v));
}

function formatIntShort(v: number): string {
  return `${Math.round(v)}`;
}

export function DialProgressRing({
  value,
  min,
  max,
  defaultValue,
  selected,
}: {
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  selected: boolean;
}) {
  const isSymmetric = min < defaultValue && defaultValue < max;
  const fraction = isSymmetric
    ? Math.min(
        1,
        Math.abs(value - defaultValue) /
          Math.max(defaultValue - min, max - defaultValue, 1e-6)
      )
    : Math.min(
        1,
        Math.max(0, (value - min) / Math.max(max - min, 1e-6))
      );

  if (fraction <= 0.005) return null;

  const isNegative = value < defaultValue;
  const dashLength = RING_CIRCUMFERENCE * fraction;
  const strokeColor = selected
    ? '#FFFFFF'
    : isNegative
      ? '#E5E5E5'
      : '#E5A93C';

  return (
    <svg
      width={RING_SIZE}
      height={RING_SIZE}
      viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      className="pointer-events-none absolute inset-0 -rotate-90"
      aria-hidden="true"
    >
      <circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RING_RADIUS}
        fill="none"
        stroke={strokeColor}
        strokeWidth={RING_STROKE}
        strokeLinecap="round"
        strokeDasharray={`${dashLength} ${RING_CIRCUMFERENCE}`}
        style={
          isNegative
            ? { transform: 'scaleY(-1)', transformOrigin: '50% 50%' }
            : undefined
        }
      />
    </svg>
  );
}

function buildAllAdjustParams(
  lr: LightroomAdjustments,
  onPreviewLr: (patch: Partial<LightroomAdjustments>) => void,
  onCommitLr: (patch: Partial<LightroomAdjustments>) => void
): SliderParamDef[] {
  const params: SliderParamDef[] = [
    // Light
    {
      id: 'exposure',
      label: 'Phơi sáng',
      icon: Sun,
      value: lr.exposure,
      min: -5,
      max: 5,
      step: 0.05,
      defaultValue: 0,
      formatValue: formatLightroomEv,
      formatShort: formatLightroomEvShort,
      isModified: Math.abs(lr.exposure) > 0.01,
      onPreview: (exposure) => onPreviewLr({ exposure }),
      onCommit: (exposure) => onCommitLr({ exposure }),
    },
    {
      id: 'contrast',
      label: 'Tương phản',
      icon: Contrast,
      value: lr.contrast,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.contrast) > 0.5,
      onPreview: (contrast) => onPreviewLr({ contrast }),
      onCommit: (contrast) => onCommitLr({ contrast }),
    },
    {
      id: 'highlights',
      label: 'Vùng sáng',
      icon: Sunrise,
      value: lr.highlights,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.highlights) > 0.5,
      onPreview: (highlights) => onPreviewLr({ highlights }),
      onCommit: (highlights) => onCommitLr({ highlights }),
    },
    {
      id: 'shadows',
      label: 'Vùng tối',
      icon: Moon,
      value: lr.shadows,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.shadows) > 0.5,
      onPreview: (shadows) => onPreviewLr({ shadows }),
      onCommit: (shadows) => onCommitLr({ shadows }),
    },
    {
      id: 'whites',
      label: 'Điểm trắng',
      icon: Circle,
      value: lr.whites,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.whites) > 0.5,
      onPreview: (whites) => onPreviewLr({ whites }),
      onCommit: (whites) => onCommitLr({ whites }),
    },
    {
      id: 'blacks',
      label: 'Điểm đen',
      icon: Zap,
      value: lr.blacks,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.blacks) > 0.5,
      onPreview: (blacks) => onPreviewLr({ blacks }),
      onCommit: (blacks) => onCommitLr({ blacks }),
    },
    // Color
    {
      id: 'temp',
      label: 'Nhiệt độ',
      icon: Thermometer,
      value: lr.temp,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      gradient: TEMP_GRADIENT,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.temp) > 0.5,
      onPreview: (temp) => onPreviewLr({ temp }),
      onCommit: (temp) => onCommitLr({ temp }),
    },
    {
      id: 'tint',
      label: 'Sắc thái',
      icon: Droplets,
      value: lr.tint,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      gradient: TINT_GRADIENT,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.tint) > 0.5,
      onPreview: (tint) => onPreviewLr({ tint }),
      onCommit: (tint) => onCommitLr({ tint }),
    },
    {
      id: 'vibrance',
      label: 'Rực rỡ',
      icon: Sparkles,
      value: lr.vibrance,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.vibrance) > 0.5,
      onPreview: (vibrance) => onPreviewLr({ vibrance }),
      onCommit: (vibrance) => onCommitLr({ vibrance }),
    },
    {
      id: 'saturation',
      label: 'Bão hòa',
      icon: Palette,
      value: lr.saturation,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.saturation) > 0.5,
      onPreview: (saturation) => onPreviewLr({ saturation }),
      onCommit: (saturation) => onCommitLr({ saturation }),
    },
    // Effects
    {
      id: 'texture',
      label: 'Kết cấu',
      icon: Grid3X3,
      value: lr.texture,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.texture) > 0.5,
      onPreview: (texture) => onPreviewLr({ texture }),
      onCommit: (texture) => onCommitLr({ texture }),
    },
    {
      id: 'clarity',
      label: 'Độ trong',
      icon: Focus,
      value: lr.clarity,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.clarity) > 0.5,
      onPreview: (clarity) => onPreviewLr({ clarity }),
      onCommit: (clarity) => onCommitLr({ clarity }),
    },
    {
      id: 'dehaze',
      label: 'Khử sương',
      icon: Haze,
      value: lr.dehaze,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.dehaze) > 0.5,
      onPreview: (dehaze) => onPreviewLr({ dehaze }),
      onCommit: (dehaze) => onCommitLr({ dehaze }),
    },
    {
      id: 'vignette',
      label: 'Tối góc',
      icon: Waves,
      value: lr.vignette,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(lr.vignette) > 0.5,
      onPreview: (vignette) => onPreviewLr({ vignette }),
      onCommit: (vignette) => onCommitLr({ vignette }),
    },
    {
      id: 'fade',
      label: 'Ánh mờ',
      icon: Wind,
      value: lr.fade,
      min: 0,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatIntShort,
      formatShort: formatIntShort,
      isModified: lr.fade > 0.5,
      onPreview: (fade) => onPreviewLr({ fade }),
      onCommit: (fade) => onCommitLr({ fade }),
    },
    {
      id: 'grain',
      label: 'Hạt nhiễu',
      icon: Sparkles,
      value: lr.grain,
      min: 0,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatIntShort,
      formatShort: formatIntShort,
      isModified: lr.grain > 0.5,
      onPreview: (grain) => onPreviewLr({ grain }),
      onCommit: (grain) => onCommitLr({ grain }),
    },
  ];

  if (lr.grain > 0) {
    params.push({
      id: 'grainSize',
      label: 'Cỡ hạt',
      icon: Circle,
      value: lr.grainSize,
      min: 0,
      max: 100,
      step: 1,
      defaultValue: 35,
      formatValue: formatIntShort,
      formatShort: formatIntShort,
      isModified: Math.abs(lr.grainSize - 35) > 0.5,
      onPreview: (grainSize) => onPreviewLr({ grainSize }),
      onCommit: (grainSize) => onCommitLr({ grainSize }),
    });
  }

  // Detail
  params.push(
    {
      id: 'sharpening',
      label: 'Làm nét',
      icon: Triangle,
      value: lr.sharpening,
      min: 0,
      max: 150,
      step: 1,
      defaultValue: 0,
      formatValue: formatIntShort,
      formatShort: formatIntShort,
      isModified: lr.sharpening > 0.5,
      onPreview: (sharpening) => onPreviewLr({ sharpening }),
      onCommit: (sharpening) => onCommitLr({ sharpening }),
    },
    {
      id: 'noiseReduction',
      label: 'Giảm nhiễu',
      icon: Waves,
      value: lr.noiseReduction,
      min: 0,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatIntShort,
      formatShort: formatIntShort,
      isModified: lr.noiseReduction > 0.5,
      onPreview: (noiseReduction) => onPreviewLr({ noiseReduction }),
      onCommit: (noiseReduction) => onCommitLr({ noiseReduction }),
    },
    {
      id: 'colorNoiseReduction',
      label: 'Nhiễu màu',
      icon: Droplets,
      value: lr.colorNoiseReduction,
      min: 0,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatIntShort,
      formatShort: formatIntShort,
      isModified: lr.colorNoiseReduction > 0.5,
      onPreview: (colorNoiseReduction) =>
        onPreviewLr({ colorNoiseReduction }),
      onCommit: (colorNoiseReduction) => onCommitLr({ colorNoiseReduction }),
    }
  );

  return params;
}

export function EditorAdjustmentPanels({
  tool,
  cropSubTab = 'ASPECT',
  lr,
  hasImage,
  imageWidth = 3,
  imageHeight = 2,
  onPreviewLr,
  onCommitLr,
  onAutoLight,
}: EditorAdjustmentPanelsProps) {
  const [selectedParamId, setSelectedParamId] = useState<string>('exposure');
  const [hslOpen, setHslOpen] = useState(false);
  const [activeHslBand, setActiveHslBand] = useState<HslColorBand>(
    HslColorBand.RED
  );
  const [activeHslParam, setActiveHslParam] = useState<HslParamKey>('hue');

  // =========================================================================
  // 1. CROP & STRAIGHTEN (Cắt xén)
  // =========================================================================
  if (tool === 'CROP') {
    const currentRotation = (((lr.rotation ?? 0) % 360) + 360) % 360;
    const currentAspect = lr.cropAspect ?? CropAspectRatio.ORIGINAL;
    const rotCode = Math.round(currentRotation / 90) % 4;
    const isRotated90 = rotCode === 1 || rotCode === 3;
    const safeImgW = Math.max(1, imageWidth);
    const safeImgH = Math.max(1, imageHeight);
    const orientedW = isRotated90 ? safeImgH : safeImgW;
    const orientedH = isRotated90 ? safeImgW : safeImgH;

    const handleSelectAspect = (aspect: CropAspectRatio) => {
      const nextRect = computeCropRectForAspect(orientedW, orientedH, aspect, {
        cropX: lr.cropX ?? 0,
        cropY: lr.cropY ?? 0,
        cropW: lr.cropW ?? 1,
        cropH: lr.cropH ?? 1,
      });
      onCommitLr({ cropAspect: aspect, ...nextRect });
    };

    const handleRotate90 = (deltaDeg: number) => {
      const nextRot = (currentRotation + deltaDeg) % 360;
      const nextRotCode = Math.round(nextRot / 90) % 4;
      const nextRotated90 = nextRotCode === 1 || nextRotCode === 3;
      const nextOrientedW = nextRotated90 ? safeImgH : safeImgW;
      const nextOrientedH = nextRotated90 ? safeImgW : safeImgH;
      const nextRect = computeCropRectForAspect(
        nextOrientedW,
        nextOrientedH,
        currentAspect
      );
      onCommitLr({ rotation: nextRot, ...nextRect });
    };

    if (cropSubTab === 'ASPECT') {
      return (
        <div
          key="crop-aspect"
          className="editor-panel-enter flex flex-col gap-2 py-2"
        >
          <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto px-4 py-0.5">
            {CROP_ASPECT_OPTIONS.map((opt) => {
              const active = currentAspect === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleSelectAspect(opt.value)}
                  className={`font-mono-tech flex min-h-[42px] min-w-[64px] shrink-0 snap-start items-center justify-center rounded-full px-4 text-xs transition-all active:scale-95 ${
                    active
                      ? 'bg-white font-semibold text-black shadow-sm'
                      : 'bg-white/[0.08] text-[#B8B8B8] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    return (
      <div
        key="crop-rotate"
        className="editor-panel-enter flex flex-col gap-2.5 pt-1"
      >
        <LightroomSlider
          variant="large"
          label="Xoay góc"
          value={lr.straighten}
          min={-45}
          max={45}
          step={0.5}
          defaultValue={0}
          formatValue={formatDegrees}
          onPreview={(straighten) => onPreviewLr({ straighten })}
          onCommit={(straighten) => onCommitLr({ straighten })}
        />

        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => handleRotate90(270)}
            className="flex h-11 items-center justify-center rounded-2xl bg-white/[0.08] text-[#E5E5E5] transition-all hover:bg-white/[0.14] active:scale-95"
            aria-label="Xoay trái 90 độ"
            title="Xoay trái 90°"
          >
            <RotateCcw className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => handleRotate90(90)}
            className="flex h-11 items-center justify-center rounded-2xl bg-white/[0.08] text-[#E5E5E5] transition-all hover:bg-white/[0.14] active:scale-95"
            aria-label="Xoay phải 90 độ"
            title="Xoay phải 90°"
          >
            <RotateCw className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => onCommitLr({ flipH: !lr.flipH })}
            className={`flex h-11 items-center justify-center rounded-2xl transition-all active:scale-95 ${
              lr.flipH
                ? 'bg-white text-black shadow-sm'
                : 'bg-white/[0.08] text-[#E5E5E5] hover:bg-white/[0.14]'
            }`}
            aria-label="Lật ngang"
            title="Lật ngang"
          >
            <FlipHorizontal2 className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => onCommitLr({ flipV: !lr.flipV })}
            className={`flex h-11 items-center justify-center rounded-2xl transition-all active:scale-95 ${
              lr.flipV
                ? 'bg-white text-black shadow-sm'
                : 'bg-white/[0.08] text-[#E5E5E5] hover:bg-white/[0.14]'
            }`}
            aria-label="Lật dọc"
            title="Lật dọc"
          >
            <FlipVertical2 className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. HSL SUB-VIEW (clean single slider + 8 swatches + back button)
  // =========================================================================
  const hslModCount = getHslModifiedCount(lr);
  const activeBandMeta =
    ORDERED_HSL_BANDS.find((b) => b.id === activeHslBand) ??
    ORDERED_HSL_BANDS[0];
  const activeChannel = lr.hsl[activeHslBand] ?? { hue: 0, sat: 0, lum: 0 };
  const bandModified =
    Math.abs(activeChannel.hue) > 0.5 ||
    Math.abs(activeChannel.sat) > 0.5 ||
    Math.abs(activeChannel.lum) > 0.5;
  const activeHslMeta =
    HSL_PARAMS.find((p) => p.id === activeHslParam) ?? HSL_PARAMS[0];
  const activeHslValue = activeChannel[activeHslParam];

  const patchHslBand = (
    mode: 'preview' | 'commit',
    patch: Partial<HslChannelAdjustment>
  ) => {
    const nextHsl = {
      ...lr.hsl,
      [activeHslBand]: {
        ...activeChannel,
        ...patch,
      },
    };
    if (mode === 'preview') {
      onPreviewLr({ hsl: nextHsl });
    } else {
      onCommitLr({ hsl: nextHsl });
    }
  };

  if (hslOpen) {
    return (
      <div className="editor-panel-enter flex flex-col gap-2.5 pt-1">
        <LightroomSlider
          variant="large"
          label={`${activeBandMeta.label} · ${activeHslMeta.label}`}
          value={activeHslValue}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={formatSignedShort}
          onPreview={(v) => patchHslBand('preview', { [activeHslParam]: v })}
          onCommit={(v) => patchHslBand('commit', { [activeHslParam]: v })}
        />

        <div className="grid grid-cols-8 rounded-2xl bg-white/[0.04] px-1">
          {ORDERED_HSL_BANDS.map((band) => {
            const ch = lr.hsl[band.id];
            const edited =
              ch &&
              (Math.abs(ch.hue) > 0.5 ||
                Math.abs(ch.sat) > 0.5 ||
                Math.abs(ch.lum) > 0.5);
            const selected = activeHslBand === band.id;
            return (
              <button
                key={band.id}
                type="button"
                onClick={() => setActiveHslBand(band.id)}
                className="flex min-h-[44px] flex-col items-center justify-center gap-1 transition-transform active:scale-90"
                aria-label={band.label}
              >
                <span
                  className={`h-7 w-7 rounded-full transition-all ${
                    selected
                      ? 'scale-105 ring-2 ring-white ring-offset-2 ring-offset-[#141414]'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: band.swatch }}
                />
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    edited ? 'bg-[#E5A93C]' : 'bg-transparent'
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHslOpen(false)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white transition-all hover:bg-white/[0.14] active:scale-90"
            aria-label="Quay về dải chỉnh ảnh"
          >
            <ChevronLeft className="h-[18px] w-[18px]" />
          </button>

          <div className="grid flex-1 grid-cols-3 gap-1 rounded-full bg-white/[0.06] p-0.5">
            {HSL_PARAMS.map((hp) => {
              const selected = activeHslParam === hp.id;
              const modified = Math.abs(activeChannel[hp.id]) > 0.5;
              return (
                <button
                  key={hp.id}
                  type="button"
                  onClick={() => setActiveHslParam(hp.id)}
                  className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-full px-2 text-xs transition-all active:scale-95 ${
                    selected
                      ? 'bg-white font-semibold text-black shadow-sm'
                      : 'text-[#B8B8B8] hover:text-white'
                  }`}
                >
                  <span>{hp.label}</span>
                  {modified && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        selected ? 'bg-black' : 'bg-[#E5A93C]'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {bandModified && (
            <button
              type="button"
              onClick={() =>
                patchHslBand('commit', { hue: 0, sat: 0, lum: 0 })
              }
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[#D4D4D4] transition-colors hover:text-white active:scale-90"
              aria-label="Đặt lại màu này"
              title="Đặt lại màu này"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. APPLE PHOTOS FLAT DIAL STRIP (1-tap access to every adjustment)
  // =========================================================================
  const allParams = buildAllAdjustParams(lr, onPreviewLr, onCommitLr);
  const activeParam =
    allParams.find((p) => p.id === selectedParamId) ?? allParams[0];

  return (
    <div className="editor-panel-enter flex flex-col gap-2 pt-1">
      {/* Single Huge Precision Slider */}
      <LightroomSlider
        variant="large"
        label={activeParam.label}
        value={activeParam.value}
        min={activeParam.min}
        max={activeParam.max}
        step={activeParam.step}
        defaultValue={activeParam.defaultValue}
        gradient={activeParam.gradient}
        formatValue={activeParam.formatValue}
        onPreview={activeParam.onPreview}
        onCommit={activeParam.onCommit}
      />

      {/* Flat Horizontal Dial Strip */}
      <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory items-start gap-1.5 overflow-x-auto px-4 pb-1 pt-1">
        {/* Auto Light Quick Action */}
        <button
          type="button"
          disabled={!hasImage}
          onClick={onAutoLight}
          className="flex w-[64px] shrink-0 snap-start flex-col items-center gap-1.5 transition-transform active:scale-90 disabled:opacity-40"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.1] bg-[#E5A93C]/12 text-[#E5A93C]">
            <Wand2 className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <span className="w-full truncate text-center text-xs font-medium text-[#C4C4C4]">
            Tự động
          </span>
        </button>

        {/* B&W Quick Toggle */}
        <button
          type="button"
          onClick={() => onCommitLr({ bw: !lr.bw })}
          className="flex w-[64px] shrink-0 snap-start flex-col items-center gap-1.5 transition-transform active:scale-90"
        >
          <span
            className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all ${
              lr.bw
                ? 'border-white bg-white text-black'
                : 'border-white/[0.1] bg-white/[0.06] text-[#D4D4D4]'
            }`}
          >
            <span className="font-mono-tech text-xs font-semibold">B&amp;W</span>
          </span>
          <span
            className={`w-full truncate text-center text-xs ${
              lr.bw ? 'font-semibold text-white' : 'text-[#9A9A9A]'
            }`}
          >
            Đen trắng
          </span>
        </button>

        {/* HSL Mixer Entry Dial */}
        <button
          type="button"
          onClick={() => setHslOpen(true)}
          className="flex w-[64px] shrink-0 snap-start flex-col items-center gap-1.5 transition-transform active:scale-90"
        >
          <span
            className={`relative flex h-12 w-12 items-center justify-center rounded-full border transition-all ${
              hslModCount > 0
                ? 'border-[#E5A93C]/70 bg-white/[0.08] text-white'
                : 'border-white/[0.1] bg-white/[0.06] text-[#D4D4D4]'
            }`}
          >
            <Palette className="h-5 w-5" strokeWidth={1.8} />
            {hslModCount > 0 && (
              <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#E5A93C]" />
            )}
          </span>
          <span
            className={`w-full truncate text-center text-xs ${
              hslModCount > 0 ? 'font-medium text-white' : 'text-[#9A9A9A]'
            }`}
          >
            HSL
          </span>
        </button>

        {/* Divider */}
        <div
          className="my-2.5 h-7 w-px shrink-0 bg-white/[0.1]"
          aria-hidden="true"
        />

        {/* Every Adjustment Parameter as an Apple-style Progress Ring Dial */}
        {allParams.map((param) => {
          const Icon = param.icon;
          const selected = param.id === activeParam.id;
          return (
            <button
              key={param.id}
              type="button"
              onClick={() => setSelectedParamId(param.id)}
              className="flex w-[66px] shrink-0 snap-start flex-col items-center gap-1.5 rounded-2xl outline-none transition-transform focus-visible:ring-2 focus-visible:ring-white/40 active:scale-90"
            >
              <span
                className={`relative flex h-12 w-12 items-center justify-center rounded-full border transition-all ${
                  selected
                    ? 'border-white/90 bg-white/[0.14] text-white shadow-[0_0_0_1px_rgba(255,255,255,0.2)]'
                    : param.isModified
                      ? 'border-white/[0.08] bg-white/[0.08] text-white'
                      : 'border-white/[0.08] bg-white/[0.04] text-[#B8B8B8]'
                }`}
              >
                <DialProgressRing
                  value={param.value}
                  min={param.min}
                  max={param.max}
                  defaultValue={param.defaultValue}
                  selected={selected}
                />
                {param.isModified ? (
                  <span className="font-mono-tech text-xs font-medium tabular-nums">
                    {param.formatShort(param.value)}
                  </span>
                ) : (
                  <Icon className="h-[19px] w-[19px]" strokeWidth={1.75} />
                )}
              </span>
              <span
                className={`w-full truncate text-center text-xs ${
                  selected
                    ? 'font-semibold text-white'
                    : param.isModified
                      ? 'font-medium text-[#E5E5E5]'
                      : 'text-[#8A8A8A]'
                }`}
              >
                {param.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
