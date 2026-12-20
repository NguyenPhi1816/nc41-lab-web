import { RotateCcw } from 'lucide-react';
import { useState } from 'react';

import { LightroomSlider } from './LightroomSlider';
import { SegmentedRow, WbShiftPad } from '@/components/DarkroomControls';
import { FilmCanisterCard } from '@/components/FilmCanister';
import {
  DEFAULT_FILM_PARAMS,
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

type CustomColorSubTab = 'FILM' | 'TONE' | 'COLOR' | 'DETAIL';

const CUSTOM_SUB_TABS: { id: CustomColorSubTab; label: string }[] = [
  { id: 'FILM', label: 'Film' },
  { id: 'TONE', label: 'Tông' },
  { id: 'COLOR', label: 'Màu' },
  { id: 'DETAIL', label: 'Chi tiết' },
];

interface CustomColorRecipePanelProps {
  filmStock: FilmStockId;
  params: FilmParams;
  onSelectFilmStock: (stockId: FilmStockId) => void;
  onPreviewParams: (next: FilmParams) => void;
  onCommitParams: (next: FilmParams) => void;
}

export function CustomColorRecipePanel({
  filmStock,
  params,
  onSelectFilmStock,
  onPreviewParams,
  onCommitParams,
}: CustomColorRecipePanelProps) {
  const [group, setGroup] = useState<CustomColorSubTab>('FILM');

  const preview = (patch: Partial<FilmParams>) => {
    onPreviewParams({ ...params, recipeEnabled: true, ...patch });
  };

  const commit = (patch: Partial<FilmParams>) => {
    onCommitParams({ ...params, recipeEnabled: true, ...patch });
  };

  const toneModified =
    Math.abs(params.exposureEv) > 0.01 ||
    params.dynamicRange !== DynamicRangeMode.DR100 ||
    Math.abs(params.highlightTone) > 0.01 ||
    Math.abs(params.shadowTone) > 0.01;

  const colorModified =
    Math.abs(params.color) > 0.01 ||
    params.colorChromeEffect !== EffectStrength.OFF ||
    params.colorChromeBlue !== EffectStrength.OFF ||
    params.wbMode !== WhiteBalanceMode.AUTO ||
    params.wbShiftRed !== 0 ||
    params.wbShiftBlue !== 0;

  const detailModified =
    Math.abs(params.clarity) > 0.01 ||
    Math.abs(params.sharpness) > 0.01 ||
    Math.abs(params.noiseReduction) > 0.01 ||
    params.grain !== GrainMode.OFF;

  const hasAnyCustomTweaks = toneModified || colorModified || detailModified;

  const handleResetCustomTweaks = () => {
    onCommitParams({
      ...DEFAULT_FILM_PARAMS,
      recipeEnabled: params.recipeEnabled,
      lutStrength: params.lutStrength,
      wbWhiteR: params.wbWhiteR,
      wbWhiteG: params.wbWhiteG,
      wbWhiteB: params.wbWhiteB,
      wbAmbR: params.wbAmbR,
      wbAmbG: params.wbAmbG,
      wbAmbB: params.wbAmbB,
      lutExpectsSrgb: params.lutExpectsSrgb,
      inputIsSrgb: params.inputIsSrgb,
      showOriginal: params.showOriginal,
      lightroom: params.lightroom,
    });
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Compact Group Pills + Quick Reset */}
      <div className="flex items-center justify-between gap-2">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
          {CUSTOM_SUB_TABS.map((tab) => {
            const active = group === tab.id;
            const modified =
              (tab.id === 'TONE' && toneModified) ||
              (tab.id === 'COLOR' && colorModified) ||
              (tab.id === 'DETAIL' && detailModified);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setGroup(tab.id)}
                className={`relative flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all active:scale-95 ${
                  active
                    ? 'bg-white text-black'
                    : 'bg-white/[0.07] text-[#A3A3A3] hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                {modified && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      active ? 'bg-black' : 'bg-[#E5A93C]'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {hasAnyCustomTweaks && (
          <button
            type="button"
            onClick={handleResetCustomTweaks}
            className="flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs text-[#9A9A9A] transition-colors hover:text-white active:scale-95"
            aria-label="Đặt lại tùy chỉnh màu"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Đặt lại</span>
          </button>
        )}
      </div>

      {/* Group Content */}
      <div className="max-h-[176px] overflow-y-auto pr-0.5">
        {group === 'FILM' && (
          <div className="no-scrollbar flex snap-x snap-mandatory gap-2.5 overflow-x-auto pb-1 pt-0.5">
            {ORDERED_FILM_STOCKS.map((stockId) => (
              <div key={stockId} className="snap-start">
                <FilmCanisterCard
                  stockId={stockId}
                  selected={params.recipeEnabled !== false && filmStock === stockId}
                  onClick={() => onSelectFilmStock(stockId)}
                />
              </div>
            ))}
          </div>
        )}

        {group === 'TONE' && (
          <div className="flex flex-col gap-1">
            <LightroomSlider
              compact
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
            <SegmentedRow
              label="Dynamic Range"
              value={params.dynamicRange}
              options={DYNAMIC_RANGE_MODES.map((m) => ({
                value: m,
                label: DYNAMIC_RANGE_META[m].label,
              }))}
              onChange={(dynamicRange) => commit({ dynamicRange })}
            />
            <LightroomSlider
              compact
              label="Highlight Tone"
              value={params.highlightTone}
              min={-2}
              max={4}
              step={0.5}
              defaultValue={0}
              formatValue={formatHalfStep}
              onPreview={(v) => preview({ highlightTone: v })}
              onCommit={(v) => commit({ highlightTone: v })}
            />
            <LightroomSlider
              compact
              label="Shadow Tone"
              value={params.shadowTone}
              min={-2}
              max={4}
              step={0.5}
              defaultValue={0}
              formatValue={formatHalfStep}
              onPreview={(v) => preview({ shadowTone: v })}
              onCommit={(v) => commit({ shadowTone: v })}
            />
          </div>
        )}

        {group === 'COLOR' && (
          <div className="flex flex-col gap-1">
            <LightroomSlider
              compact
              label="Độ màu (Color)"
              value={params.color}
              min={-4}
              max={4}
              step={1}
              defaultValue={0}
              formatValue={formatSignedInt}
              onPreview={(v) => preview({ color: v })}
              onCommit={(v) => commit({ color: v })}
            />
            <SegmentedRow
              label="Color Chrome"
              value={params.colorChromeEffect}
              options={EFFECT_STRENGTH_OPTIONS.map((o) => ({
                value: o,
                label: EFFECT_STRENGTH_META[o].label,
              }))}
              onChange={(colorChromeEffect) => commit({ colorChromeEffect })}
            />
            <SegmentedRow
              label="FX Blue"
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
              <LightroomSlider
                compact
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
        )}

        {group === 'DETAIL' && (
          <div className="flex flex-col gap-1">
            <LightroomSlider
              compact
              label="Clarity"
              value={params.clarity}
              min={-5}
              max={5}
              step={1}
              defaultValue={0}
              formatValue={formatSignedInt}
              onPreview={(v) => preview({ clarity: v })}
              onCommit={(v) => commit({ clarity: v })}
            />
            <LightroomSlider
              compact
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
            <LightroomSlider
              compact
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
            <SegmentedRow
              label="Hạt film (Grain)"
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
        )}
      </div>
    </div>
  );
}
