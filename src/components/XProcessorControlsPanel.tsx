import { FilmCanisterCard } from './FilmCanister';
import {
  SegmentedRow,
  SteppedRulerSlider,
  WbShiftPad,
} from './DarkroomControls';
import {
  DYNAMIC_RANGE_META,
  DYNAMIC_RANGE_MODES,
  EFFECT_STRENGTH_META,
  EFFECT_STRENGTH_OPTIONS,
  FilmStockId,
  GRAIN_MODE_META,
  GRAIN_MODE_OPTIONS,
  GRAIN_SIZE_META,
  GRAIN_SIZE_OPTIONS,
  ORDERED_FILM_STOCKS,
  WHITE_BALANCE_META,
  WHITE_BALANCE_MODES,
  WhiteBalanceMode,
  type FilmParams,
} from '@/types/film';
import { formatEv, formatHalfStep, formatSignedInt } from '@/utils/formatters';

export type ControlGroupTab = 'FILM' | 'TONE' | 'COLOR' | 'DETAIL';

interface XProcessorControlsPanelProps {
  activeTab: ControlGroupTab;
  filmStock: FilmStockId;
  params: FilmParams;
  onSelectFilmStock: (stockId: FilmStockId) => void;
  onPreviewParams?: (next: FilmParams) => void;
  onCommitParams: (next: FilmParams) => void;
}

export function XProcessorControlsPanel({
  activeTab,
  filmStock,
  params,
  onSelectFilmStock,
  onPreviewParams,
  onCommitParams,
}: XProcessorControlsPanelProps) {
  const preview = (patch: Partial<FilmParams>) => {
    const next = { ...params, ...patch };
    if (onPreviewParams) {
      onPreviewParams(next);
    } else {
      onCommitParams(next);
    }
  };

  const commit = (patch: Partial<FilmParams>) => {
    onCommitParams({ ...params, ...patch });
  };

  if (activeTab === 'FILM') {
    return (
      <div className="no-scrollbar flex gap-2.5 overflow-x-auto py-2">
        {ORDERED_FILM_STOCKS.map((stockId) => (
          <FilmCanisterCard
            key={stockId}
            stockId={stockId}
            selected={filmStock === stockId}
            onClick={() => onSelectFilmStock(stockId)}
          />
        ))}
      </div>
    );
  }

  if (activeTab === 'TONE') {
    return (
      <div className="flex flex-col gap-1">
        <SteppedRulerSlider
          label="Phơi sáng"
          value={params.exposureEv}
          min={-3}
          max={3}
          step={1 / 3}
          formatValue={formatEv}
          onPreview={(v) => preview({ exposureEv: v })}
          onCommit={(v) => commit({ exposureEv: v })}
        />
        <SegmentedRow
          label="Dải tương phản"
          value={params.dynamicRange}
          options={DYNAMIC_RANGE_MODES.map((m) => ({
            value: m,
            label: DYNAMIC_RANGE_META[m].label,
          }))}
          onChange={(dynamicRange) => commit({ dynamicRange })}
        />
        <SteppedRulerSlider
          label="Vùng sáng"
          value={params.highlightTone}
          min={-2}
          max={4}
          step={0.5}
          formatValue={formatHalfStep}
          onPreview={(v) => preview({ highlightTone: v })}
          onCommit={(v) => commit({ highlightTone: v })}
        />
        <SteppedRulerSlider
          label="Vùng tối"
          value={params.shadowTone}
          min={-2}
          max={4}
          step={0.5}
          formatValue={formatHalfStep}
          onPreview={(v) => preview({ shadowTone: v })}
          onCommit={(v) => commit({ shadowTone: v })}
        />
      </div>
    );
  }

  if (activeTab === 'COLOR') {
    return (
      <div className="flex flex-col gap-1">
        <SteppedRulerSlider
          label="Độ màu"
          value={params.color}
          min={-4}
          max={4}
          step={1}
          formatValue={formatSignedInt}
          onPreview={(v) => preview({ color: v })}
          onCommit={(v) => commit({ color: v })}
        />
        <SegmentedRow
          label="Hiệu ứng Chrome"
          value={params.colorChromeEffect}
          options={EFFECT_STRENGTH_OPTIONS.map((o) => ({
            value: o,
            label: EFFECT_STRENGTH_META[o].label,
          }))}
          onChange={(colorChromeEffect) => commit({ colorChromeEffect })}
        />
        <SegmentedRow
          label="Hiệu ứng xanh"
          value={params.colorChromeBlue}
          options={EFFECT_STRENGTH_OPTIONS.map((o) => ({
            value: o,
            label: EFFECT_STRENGTH_META[o].label,
          }))}
          onChange={(colorChromeBlue) => commit({ colorChromeBlue })}
        />
        <SegmentedRow
          label="Cân bằng trắng"
          value={params.wbMode}
          options={WHITE_BALANCE_MODES.map((m) => ({
            value: m,
            label: WHITE_BALANCE_META[m].shortLabel,
          }))}
          onChange={(wbMode) => commit({ wbMode })}
        />
        {params.wbMode === WhiteBalanceMode.KELVIN && (
          <SteppedRulerSlider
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
        <WbShiftPad
          red={params.wbShiftRed}
          blue={params.wbShiftBlue}
          onChange={(wbShiftRed, wbShiftBlue) =>
            commit({ wbShiftRed, wbShiftBlue })
          }
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <SteppedRulerSlider
        label="Độ trong (Clarity)"
        value={params.clarity}
        min={-5}
        max={5}
        step={1}
        formatValue={formatSignedInt}
        onPreview={(v) => preview({ clarity: v })}
        onCommit={(v) => commit({ clarity: v })}
      />
      <SteppedRulerSlider
        label="Độ nét"
        value={params.sharpness}
        min={-4}
        max={4}
        step={1}
        formatValue={formatSignedInt}
        onPreview={(v) => preview({ sharpness: v })}
        onCommit={(v) => commit({ sharpness: v })}
      />
      <SteppedRulerSlider
        label="Giảm nhiễu"
        value={params.noiseReduction}
        min={-4}
        max={4}
        step={1}
        formatValue={formatSignedInt}
        onPreview={(v) => preview({ noiseReduction: v })}
        onCommit={(v) => commit({ noiseReduction: v })}
      />
      <SegmentedRow
        label="Hiệu ứng hạt"
        value={params.grain}
        options={GRAIN_MODE_OPTIONS.map((o) => ({
          value: o,
          label: GRAIN_MODE_META[o].label,
        }))}
        onChange={(grain) => commit({ grain })}
      />
      {params.grain !== 'OFF' && (
        <SegmentedRow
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
