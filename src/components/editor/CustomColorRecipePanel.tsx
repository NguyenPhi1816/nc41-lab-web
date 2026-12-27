import {
  Crosshair,
  Droplets,
  Film,
  Focus,
  Gauge,
  Moon,
  Palette,
  Sparkles,
  Sun,
  Sunrise,
  Thermometer,
  Triangle,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';

import { DialProgressRing } from './EditorAdjustmentPanels';
import { LightroomSlider } from './LightroomSlider';
import { FilmCanisterCard } from '@/components/FilmCanister';
import {
  DYNAMIC_RANGE_META,
  DYNAMIC_RANGE_MODES,
  DynamicRangeMode,
  EFFECT_STRENGTH_META,
  EFFECT_STRENGTH_OPTIONS,
  EffectStrength,
  FilmStockId,
  GRAIN_MODE_META,
  GRAIN_MODE_OPTIONS,
  GRAIN_SIZE_META,
  GRAIN_SIZE_OPTIONS,
  GrainMode,
  ORDERED_FILM_STOCKS,
  WHITE_BALANCE_META,
  WHITE_BALANCE_MODES,
  WhiteBalanceMode,
  type FilmParams,
} from '@/types/film';
import { formatEv, formatHalfStep, formatSignedInt } from '@/utils/formatters';

type RecipeDialId =
  | 'FILM'
  | 'EXPOSURE'
  | 'DR'
  | 'HIGHLIGHT'
  | 'SHADOW'
  | 'COLOR'
  | 'CHROME'
  | 'CHROME_BLUE'
  | 'WB'
  | 'WB_SHIFT'
  | 'CLARITY'
  | 'SHARPNESS'
  | 'NR'
  | 'GRAIN';

interface RecipeDialDef {
  id: RecipeDialId;
  label: string;
  icon: LucideIcon;
  isModified: boolean;
  shortValue?: string;
  ring?: { value: number; min: number; max: number; defaultValue: number };
}

interface CustomColorRecipePanelProps {
  filmStock: FilmStockId;
  params: FilmParams;
  onSelectFilmStock: (stockId: FilmStockId) => void;
  onPreviewParams: (next: FilmParams) => void;
  onCommitParams: (next: FilmParams) => void;
}

function PillOptionRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-col gap-2 py-1">
      <span className="px-1 text-sm text-[#B8B8B8]">{label}</span>
      <div className="grid auto-cols-fr grid-flow-col gap-1.5 rounded-2xl bg-white/[0.06] p-1">
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              className={`flex min-h-[42px] items-center justify-center rounded-xl px-2 text-xs transition-all active:scale-95 ${
                active
                  ? 'bg-white font-semibold text-black shadow-sm'
                  : 'text-[#B8B8B8] hover:text-white'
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

export function CustomColorRecipePanel({
  filmStock,
  params,
  onSelectFilmStock,
  onPreviewParams,
  onCommitParams,
}: CustomColorRecipePanelProps) {
  const [activeDial, setActiveDial] = useState<RecipeDialId>('FILM');

  const preview = (patch: Partial<FilmParams>) => {
    onPreviewParams({ ...params, recipeEnabled: true, ...patch });
  };

  const commit = (patch: Partial<FilmParams>) => {
    onCommitParams({ ...params, recipeEnabled: true, ...patch });
  };

  const wbModified = params.wbMode !== WhiteBalanceMode.AUTO;
  const wbShiftModified = params.wbShiftRed !== 0 || params.wbShiftBlue !== 0;

  const dials: RecipeDialDef[] = [
    {
      id: 'FILM',
      label: 'Phim',
      icon: Film,
      isModified: false,
    },
    {
      id: 'EXPOSURE',
      label: 'Phơi sáng',
      icon: Sun,
      isModified: Math.abs(params.exposureEv) > 0.01,
      shortValue: formatEv(params.exposureEv),
      ring: { value: params.exposureEv, min: -3, max: 3, defaultValue: 0 },
    },
    {
      id: 'DR',
      label: 'Dải sáng',
      icon: Gauge,
      isModified: params.dynamicRange !== DynamicRangeMode.DR100,
      shortValue: DYNAMIC_RANGE_META[params.dynamicRange].label.replace('DR', ''),
    },
    {
      id: 'HIGHLIGHT',
      label: 'Vùng sáng',
      icon: Sunrise,
      isModified: Math.abs(params.highlightTone) > 0.01,
      shortValue: formatHalfStep(params.highlightTone),
      ring: { value: params.highlightTone, min: -2, max: 4, defaultValue: 0 },
    },
    {
      id: 'SHADOW',
      label: 'Vùng tối',
      icon: Moon,
      isModified: Math.abs(params.shadowTone) > 0.01,
      shortValue: formatHalfStep(params.shadowTone),
      ring: { value: params.shadowTone, min: -2, max: 4, defaultValue: 0 },
    },
    {
      id: 'COLOR',
      label: 'Độ màu',
      icon: Palette,
      isModified: Math.abs(params.color) > 0.01,
      shortValue: formatSignedInt(params.color),
      ring: { value: params.color, min: -4, max: 4, defaultValue: 0 },
    },
    {
      id: 'CHROME',
      label: 'Chrome',
      icon: Sparkles,
      isModified: params.colorChromeEffect !== EffectStrength.OFF,
      shortValue: EFFECT_STRENGTH_META[params.colorChromeEffect].label,
    },
    {
      id: 'CHROME_BLUE',
      label: 'Xanh',
      icon: Droplets,
      isModified: params.colorChromeBlue !== EffectStrength.OFF,
      shortValue: EFFECT_STRENGTH_META[params.colorChromeBlue].label,
    },
    {
      id: 'WB',
      label: 'WB',
      icon: Thermometer,
      isModified: wbModified,
      shortValue:
        params.wbMode === WhiteBalanceMode.KELVIN
          ? `${Math.round(params.wbKelvin / 100) / 10}K`
          : WHITE_BALANCE_META[params.wbMode].shortLabel,
    },
    {
      id: 'WB_SHIFT',
      label: 'WB Shift',
      icon: Crosshair,
      isModified: wbShiftModified,
    },
    {
      id: 'CLARITY',
      label: 'Độ trong',
      icon: Focus,
      isModified: Math.abs(params.clarity) > 0.01,
      shortValue: formatSignedInt(params.clarity),
      ring: { value: params.clarity, min: -5, max: 5, defaultValue: 0 },
    },
    {
      id: 'SHARPNESS',
      label: 'Độ nét',
      icon: Triangle,
      isModified: Math.abs(params.sharpness) > 0.01,
      shortValue: formatSignedInt(params.sharpness),
      ring: { value: params.sharpness, min: -4, max: 4, defaultValue: 0 },
    },
    {
      id: 'NR',
      label: 'Giảm nhiễu',
      icon: Waves,
      isModified: Math.abs(params.noiseReduction) > 0.01,
      shortValue: formatSignedInt(params.noiseReduction),
      ring: { value: params.noiseReduction, min: -4, max: 4, defaultValue: 0 },
    },
    {
      id: 'GRAIN',
      label: 'Hạt film',
      icon: Sparkles,
      isModified: params.grain !== GrainMode.OFF,
      shortValue: GRAIN_MODE_META[params.grain].label,
    },
  ];

  const renderActiveControl = () => {
    switch (activeDial) {
      case 'FILM':
        return (
          <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 pb-1 pt-1">
            {ORDERED_FILM_STOCKS.map((stockId) => (
              <div key={stockId} className="snap-start">
                <FilmCanisterCard
                  stockId={stockId}
                  selected={
                    params.recipeEnabled !== false && filmStock === stockId
                  }
                  onClick={() => onSelectFilmStock(stockId)}
                />
              </div>
            ))}
          </div>
        );
      case 'EXPOSURE':
        return (
          <LightroomSlider
            variant="large"
            label="Phơi sáng"
            value={params.exposureEv}
            min={-3}
            max={3}
            step={1 / 3}
            defaultValue={0}
            formatValue={formatEv}
            onPreview={(v) => preview({ exposureEv: v })}
            onCommit={(v) => commit({ exposureEv: v })}
          />
        );
      case 'DR':
        return (
          <PillOptionRow
            label="Dải tương phản"
            value={params.dynamicRange}
            options={DYNAMIC_RANGE_MODES.map((m) => ({
              value: m,
              label: DYNAMIC_RANGE_META[m].label,
            }))}
            onChange={(dynamicRange) => commit({ dynamicRange })}
          />
        );
      case 'HIGHLIGHT':
        return (
          <LightroomSlider
            variant="large"
            label="Vùng sáng"
            value={params.highlightTone}
            min={-2}
            max={4}
            step={0.5}
            defaultValue={0}
            formatValue={formatHalfStep}
            onPreview={(v) => preview({ highlightTone: v })}
            onCommit={(v) => commit({ highlightTone: v })}
          />
        );
      case 'SHADOW':
        return (
          <LightroomSlider
            variant="large"
            label="Vùng tối"
            value={params.shadowTone}
            min={-2}
            max={4}
            step={0.5}
            defaultValue={0}
            formatValue={formatHalfStep}
            onPreview={(v) => preview({ shadowTone: v })}
            onCommit={(v) => commit({ shadowTone: v })}
          />
        );
      case 'COLOR':
        return (
          <LightroomSlider
            variant="large"
            label="Độ màu"
            value={params.color}
            min={-4}
            max={4}
            step={1}
            defaultValue={0}
            formatValue={formatSignedInt}
            onPreview={(v) => preview({ color: v })}
            onCommit={(v) => commit({ color: v })}
          />
        );
      case 'CHROME':
        return (
          <PillOptionRow
            label="Hiệu ứng Chrome"
            value={params.colorChromeEffect}
            options={EFFECT_STRENGTH_OPTIONS.map((o) => ({
              value: o,
              label: EFFECT_STRENGTH_META[o].label,
            }))}
            onChange={(colorChromeEffect) => commit({ colorChromeEffect })}
          />
        );
      case 'CHROME_BLUE':
        return (
          <PillOptionRow
            label="Hiệu ứng xanh"
            value={params.colorChromeBlue}
            options={EFFECT_STRENGTH_OPTIONS.map((o) => ({
              value: o,
              label: EFFECT_STRENGTH_META[o].label,
            }))}
            onChange={(colorChromeBlue) => commit({ colorChromeBlue })}
          />
        );
      case 'WB':
        return (
          <div className="flex flex-col gap-2">
            <PillOptionRow
              label="Cân bằng trắng"
              value={params.wbMode}
              options={WHITE_BALANCE_MODES.map((m) => ({
                value: m,
                label: WHITE_BALANCE_META[m].shortLabel,
              }))}
              onChange={(wbMode) => commit({ wbMode })}
            />
            {params.wbMode === WhiteBalanceMode.KELVIN && (
              <LightroomSlider
                variant="large"
                label="Nhiệt độ màu"
                value={params.wbKelvin}
                min={2500}
                max={10000}
                step={100}
                defaultValue={5500}
                formatValue={(v) => `${Math.round(v)}K`}
                onPreview={(v) => preview({ wbKelvin: v })}
                onCommit={(v) => commit({ wbKelvin: v })}
              />
            )}
          </div>
        );
      case 'WB_SHIFT':
        return (
          <div className="flex flex-col gap-1">
            <LightroomSlider
              variant="large"
              label="Red (R)"
              value={params.wbShiftRed}
              min={-9}
              max={9}
              step={1}
              defaultValue={0}
              gradient="linear-gradient(90deg, #10B981 0%, #6EE7B7 30%, #E5E7EB 50%, #FDA4AF 70%, #EF4444 100%)"
              formatValue={(v) => `R${formatSignedInt(Math.round(v))}`}
              onPreview={(v) => preview({ wbShiftRed: Math.round(v) })}
              onCommit={(v) => commit({ wbShiftRed: Math.round(v) })}
            />
            <LightroomSlider
              variant="large"
              label="Blue (B)"
              value={params.wbShiftBlue}
              min={-9}
              max={9}
              step={1}
              defaultValue={0}
              gradient="linear-gradient(90deg, #F59E0B 0%, #FCD34D 30%, #E5E7EB 50%, #93C5FD 70%, #3B82F6 100%)"
              formatValue={(v) => `B${formatSignedInt(Math.round(v))}`}
              onPreview={(v) => preview({ wbShiftBlue: Math.round(v) })}
              onCommit={(v) => commit({ wbShiftBlue: Math.round(v) })}
            />
          </div>
        );
      case 'CLARITY':
        return (
          <LightroomSlider
            variant="large"
            label="Độ trong (Clarity)"
            value={params.clarity}
            min={-5}
            max={5}
            step={1}
            defaultValue={0}
            formatValue={formatSignedInt}
            onPreview={(v) => preview({ clarity: v })}
            onCommit={(v) => commit({ clarity: v })}
          />
        );
      case 'SHARPNESS':
        return (
          <LightroomSlider
            variant="large"
            label="Độ nét"
            value={params.sharpness}
            min={-4}
            max={4}
            step={1}
            defaultValue={0}
            formatValue={formatSignedInt}
            onPreview={(v) => preview({ sharpness: v })}
            onCommit={(v) => commit({ sharpness: v })}
          />
        );
      case 'NR':
        return (
          <LightroomSlider
            variant="large"
            label="Giảm nhiễu"
            value={params.noiseReduction}
            min={-4}
            max={4}
            step={1}
            defaultValue={0}
            formatValue={formatSignedInt}
            onPreview={(v) => preview({ noiseReduction: v })}
            onCommit={(v) => commit({ noiseReduction: v })}
          />
        );
      case 'GRAIN':
        return (
          <div className="flex flex-col gap-2">
            <PillOptionRow
              label="Hạt film"
              value={params.grain}
              options={GRAIN_MODE_OPTIONS.map((o) => ({
                value: o,
                label: GRAIN_MODE_META[o].label,
              }))}
              onChange={(grain) => commit({ grain })}
            />
            {params.grain !== GrainMode.OFF && (
              <PillOptionRow
                label="Cỡ hạt"
                value={params.grainSize}
                options={GRAIN_SIZE_OPTIONS.map((o) => ({
                  value: o,
                  label: GRAIN_SIZE_META[o].label,
                }))}
                onChange={(grainSize) => commit({ grainSize })}
              />
            )}
          </div>
        );
    }
  };

  return (
    <div className="editor-panel-enter flex flex-col gap-2 pt-1">
      {/* Single Active Control (Zero Vertical Scroll on Sliders or WB Shift Pad!) */}
      <div className="min-h-[82px] flex flex-col justify-center">
        {renderActiveControl()}
      </div>

      {/* Flat Horizontal Progress-Ring Dial Strip (identical format to Adjust) */}
      <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory items-start gap-1.5 overflow-x-auto px-4 pb-1 pt-1">
        {dials.map((dial) => {
          const Icon = dial.icon;
          const selected = activeDial === dial.id;
          return (
            <button
              key={dial.id}
              type="button"
              onClick={() => setActiveDial(dial.id)}
              className="flex w-[66px] shrink-0 snap-start flex-col items-center gap-1.5 rounded-2xl outline-none transition-transform focus-visible:ring-2 focus-visible:ring-white/40 active:scale-90"
            >
              <span
                className={`relative flex h-12 w-12 items-center justify-center rounded-full border transition-all ${
                  selected
                    ? 'border-white/90 bg-white/[0.14] text-white shadow-[0_0_0_1px_rgba(255,255,255,0.2)]'
                    : dial.isModified
                      ? 'border-[#E5A93C]/50 bg-white/[0.08] text-white'
                      : 'border-white/[0.08] bg-white/[0.04] text-[#B8B8B8]'
                }`}
              >
                {dial.ring && (
                  <DialProgressRing
                    value={dial.ring.value}
                    min={dial.ring.min}
                    max={dial.ring.max}
                    defaultValue={dial.ring.defaultValue}
                    selected={selected}
                  />
                )}
                {dial.isModified && dial.shortValue ? (
                  <span className="font-mono-tech max-w-[40px] truncate text-xs font-medium tabular-nums">
                    {dial.shortValue}
                  </span>
                ) : (
                  <Icon className="h-[19px] w-[19px]" strokeWidth={1.75} />
                )}
                {dial.isModified && !dial.shortValue && (
                  <span
                    className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#E5A93C]"
                    aria-hidden="true"
                  />
                )}
              </span>
              <span
                className={`w-full truncate text-center text-xs ${
                  selected
                    ? 'font-semibold text-white'
                    : dial.isModified
                      ? 'font-medium text-[#E5E5E5]'
                      : 'text-[#8A8A8A]'
                }`}
              >
                {dial.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
