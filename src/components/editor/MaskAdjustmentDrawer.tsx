import {
  Circle,
  Contrast,
  Droplets,
  Focus,
  Haze,
  Moon,
  Palette,
  Sun,
  Sunrise,
  Thermometer,
  Triangle,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';

import { DialProgressRing } from './EditorAdjustmentPanels';
import { LightroomSlider } from './LightroomSlider';
import type { MaskEditorSubTab } from './editorToolUtils';
import type { LocalMaskAdjustments } from '@/types/localMask';
import { formatSignedInt } from '@/utils/formatters';

type MaskAdjustTab = Exclude<MaskEditorSubTab, 'MASK'>;

interface MaskAdjustmentDrawerProps {
  activeTab: MaskAdjustTab;
  adjustments: LocalMaskAdjustments;
  onPreview: (patch: Partial<LocalMaskAdjustments>) => void;
  onCommit: (patch: Partial<LocalMaskAdjustments>) => void;
}

type MaskParamDef = {
  id: keyof LocalMaskAdjustments;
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

const TEMP_GRADIENT =
  'linear-gradient(90deg, #3B82F6 0%, #93C5FD 32%, #E5E7EB 50%, #FCD34D 72%, #F97316 100%)';
const TINT_GRADIENT =
  'linear-gradient(90deg, #22C55E 0%, #86EFAC 32%, #E5E7EB 50%, #F0ABFC 72%, #EC4899 100%)';

const DEFAULT_SELECTED_BY_TAB: Record<MaskAdjustTab, keyof LocalMaskAdjustments> = {
  LIGHT: 'exposure',
  COLOR: 'temp',
  EFFECTS: 'clarity',
};

function formatEv(ev: number): string {
  const clean = Math.abs(ev) < 0.01 ? 0 : ev;
  const sign = clean > 0 ? '+' : clean < 0 ? '-' : '';
  return `${sign}${Math.abs(clean).toFixed(2)}`;
}

function formatEvShort(ev: number): string {
  const clean = Math.abs(ev) < 0.05 ? 0 : ev;
  const sign = clean > 0 ? '+' : clean < 0 ? '-' : '';
  return `${sign}${Math.abs(clean).toFixed(1)}`;
}

function formatSignedShort(v: number): string {
  return formatSignedInt(Math.round(v));
}

function formatIntShort(v: number): string {
  return `${Math.round(v)}`;
}

function buildMaskParamsForTab(
  activeTab: MaskAdjustTab,
  adj: LocalMaskAdjustments,
  onPreview: (patch: Partial<LocalMaskAdjustments>) => void,
  onCommit: (patch: Partial<LocalMaskAdjustments>) => void
): MaskParamDef[] {
  if (activeTab === 'LIGHT') {
    return [
      {
        id: 'exposure',
        label: 'Phơi sáng',
        icon: Sun,
        value: adj.exposure,
        min: -4,
        max: 4,
        step: 0.05,
        defaultValue: 0,
        formatValue: formatEv,
        formatShort: formatEvShort,
        isModified: Math.abs(adj.exposure) > 0.01,
        onPreview: (exposure) => onPreview({ exposure }),
        onCommit: (exposure) => onCommit({ exposure }),
      },
      {
        id: 'contrast',
        label: 'Tương phản',
        icon: Contrast,
        value: adj.contrast,
        min: -100,
        max: 100,
        step: 1,
        defaultValue: 0,
        formatValue: formatSignedShort,
        formatShort: formatSignedShort,
        isModified: Math.abs(adj.contrast) > 0.5,
        onPreview: (contrast) => onPreview({ contrast }),
        onCommit: (contrast) => onCommit({ contrast }),
      },
      {
        id: 'highlights',
        label: 'Vùng sáng',
        icon: Sunrise,
        value: adj.highlights,
        min: -100,
        max: 100,
        step: 1,
        defaultValue: 0,
        formatValue: formatSignedShort,
        formatShort: formatSignedShort,
        isModified: Math.abs(adj.highlights) > 0.5,
        onPreview: (highlights) => onPreview({ highlights }),
        onCommit: (highlights) => onCommit({ highlights }),
      },
      {
        id: 'shadows',
        label: 'Vùng tối',
        icon: Moon,
        value: adj.shadows,
        min: -100,
        max: 100,
        step: 1,
        defaultValue: 0,
        formatValue: formatSignedShort,
        formatShort: formatSignedShort,
        isModified: Math.abs(adj.shadows) > 0.5,
        onPreview: (shadows) => onPreview({ shadows }),
        onCommit: (shadows) => onCommit({ shadows }),
      },
      {
        id: 'whites',
        label: 'Điểm trắng',
        icon: Circle,
        value: adj.whites,
        min: -100,
        max: 100,
        step: 1,
        defaultValue: 0,
        formatValue: formatSignedShort,
        formatShort: formatSignedShort,
        isModified: Math.abs(adj.whites) > 0.5,
        onPreview: (whites) => onPreview({ whites }),
        onCommit: (whites) => onCommit({ whites }),
      },
      {
        id: 'blacks',
        label: 'Điểm đen',
        icon: Zap,
        value: adj.blacks,
        min: -100,
        max: 100,
        step: 1,
        defaultValue: 0,
        formatValue: formatSignedShort,
        formatShort: formatSignedShort,
        isModified: Math.abs(adj.blacks) > 0.5,
        onPreview: (blacks) => onPreview({ blacks }),
        onCommit: (blacks) => onCommit({ blacks }),
      },
    ];
  }

  if (activeTab === 'COLOR') {
    return [
      {
        id: 'temp',
        label: 'Nhiệt độ',
        icon: Thermometer,
        value: adj.temp,
        min: -100,
        max: 100,
        step: 1,
        defaultValue: 0,
        gradient: TEMP_GRADIENT,
        formatValue: formatSignedShort,
        formatShort: formatSignedShort,
        isModified: Math.abs(adj.temp) > 0.5,
        onPreview: (temp) => onPreview({ temp }),
        onCommit: (temp) => onCommit({ temp }),
      },
      {
        id: 'tint',
        label: 'Sắc thái',
        icon: Droplets,
        value: adj.tint,
        min: -100,
        max: 100,
        step: 1,
        defaultValue: 0,
        gradient: TINT_GRADIENT,
        formatValue: formatSignedShort,
        formatShort: formatSignedShort,
        isModified: Math.abs(adj.tint) > 0.5,
        onPreview: (tint) => onPreview({ tint }),
        onCommit: (tint) => onCommit({ tint }),
      },
      {
        id: 'saturation',
        label: 'Bão hòa',
        icon: Palette,
        value: adj.saturation,
        min: -100,
        max: 100,
        step: 1,
        defaultValue: 0,
        formatValue: formatSignedShort,
        formatShort: formatSignedShort,
        isModified: Math.abs(adj.saturation) > 0.5,
        onPreview: (saturation) => onPreview({ saturation }),
        onCommit: (saturation) => onCommit({ saturation }),
      },
    ];
  }

  return [
    {
      id: 'clarity',
      label: 'Độ trong',
      icon: Focus,
      value: adj.clarity,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(adj.clarity) > 0.5,
      onPreview: (clarity) => onPreview({ clarity }),
      onCommit: (clarity) => onCommit({ clarity }),
    },
    {
      id: 'dehaze',
      label: 'Khử sương',
      icon: Haze,
      value: adj.dehaze,
      min: -100,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatSignedShort,
      formatShort: formatSignedShort,
      isModified: Math.abs(adj.dehaze) > 0.5,
      onPreview: (dehaze) => onPreview({ dehaze }),
      onCommit: (dehaze) => onCommit({ dehaze }),
    },
    {
      id: 'sharpness',
      label: 'Làm nét',
      icon: Triangle,
      value: adj.sharpness,
      min: 0,
      max: 100,
      step: 1,
      defaultValue: 0,
      formatValue: formatIntShort,
      formatShort: formatIntShort,
      isModified: adj.sharpness > 0.5,
      onPreview: (sharpness) => onPreview({ sharpness }),
      onCommit: (sharpness) => onCommit({ sharpness }),
    },
  ];
}

export function MaskAdjustmentDrawer({
  activeTab,
  adjustments,
  onPreview,
  onCommit,
}: MaskAdjustmentDrawerProps) {
  const [selectedByTab, setSelectedByTab] = useState<
    Record<MaskAdjustTab, keyof LocalMaskAdjustments>
  >(DEFAULT_SELECTED_BY_TAB);

  const params = buildMaskParamsForTab(
    activeTab,
    adjustments,
    onPreview,
    onCommit
  );
  const selectedId = selectedByTab[activeTab];
  const activeParam =
    params.find((p) => p.id === selectedId) ?? params[0];

  return (
    <div className="editor-panel-enter flex flex-col gap-2 pt-1">
      {/* Single Huge Precision Slider matching the main Adjust tab */}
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

      {/* Flat Horizontal Dial Strip matching the main Adjust tab */}
      <div
        className={`no-scrollbar -mx-4 flex snap-x snap-mandatory items-start gap-2 overflow-x-auto px-4 pb-1 pt-1 ${
          params.length <= 4 ? 'justify-center' : ''
        }`}
      >
        {params.map((param) => {
          const Icon = param.icon;
          const selected = param.id === activeParam.id;
          return (
            <button
              key={param.id}
              type="button"
              onClick={() =>
                setSelectedByTab((prev) => ({
                  ...prev,
                  [activeTab]: param.id,
                }))
              }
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
