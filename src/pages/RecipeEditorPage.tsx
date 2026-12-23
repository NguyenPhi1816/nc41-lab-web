import { Redo2, Undo2, X } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  SegmentedRow,
  SteppedRulerSlider,
  WbShiftPad,
} from '@/components/DarkroomControls';
import { FilmCanisterStrip } from '@/components/FilmCanister';
import { useDarkroomStore } from '@/store/useDarkroomStore';
import type { CustomRecipe } from '@/types/darkroom';
import {
  createFilmParams,
  DYNAMIC_RANGE_META,
  DYNAMIC_RANGE_MODES,
  EFFECT_STRENGTH_META,
  EFFECT_STRENGTH_OPTIONS,
  FILM_STOCK_META,
  FilmStockId,
  GRAIN_MODE_META,
  GRAIN_MODE_OPTIONS,
  GRAIN_SIZE_META,
  GRAIN_SIZE_OPTIONS,
  WHITE_BALANCE_META,
  WHITE_BALANCE_MODES,
  WhiteBalanceMode,
  type FilmParams,
} from '@/types/film';
import {
  applyRecipeToFilmParams,
  formatHalfStep,
  formatSignedInt,
  generateUuid,
} from '@/utils/formatters';

interface RecipeSnapshot {
  name: string;
  filmStock: FilmStockId;
  params: FilmParams;
}

interface RecipeHistoryState {
  past: RecipeSnapshot[];
  present: RecipeSnapshot;
  future: RecipeSnapshot[];
}

const MAX_UNDO_HISTORY = 50;

export function RecipeEditorPage() {
  const navigate = useNavigate();
  const recipes = useDarkroomStore((s) => s.recipes);
  const editingRecipeId = useDarkroomStore((s) => s.editingRecipeId);
  const setEditingRecipeId = useDarkroomStore((s) => s.setEditingRecipeId);
  const saveFullRecipe = useDarkroomStore((s) => s.saveFullRecipe);
  const showToast = useDarkroomStore((s) => s.showToast);

  const existingIdx = useMemo(
    () =>
      editingRecipeId ? recipes.findIndex((r) => r.id === editingRecipeId) : -1,
    [editingRecipeId, recipes]
  );
  const existingRecipe = existingIdx >= 0 ? recipes[existingIdx] : null;
  const slotNumber = existingIdx >= 0 ? existingIdx + 1 : recipes.length + 1;

  const [history, setHistory] = useState<RecipeHistoryState>(() => ({
    past: [],
    present: {
      name: existingRecipe?.name ?? '',
      filmStock: existingRecipe?.filmStock ?? FilmStockId.CLASSIC_NEG,
      params: existingRecipe
        ? applyRecipeToFilmParams(existingRecipe, createFilmParams())
        : createFilmParams(),
    },
    future: [],
  }));

  const { name, filmStock, params } = history.present;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  const commitSnapshot = useCallback(
    (updater: (curr: RecipeSnapshot) => RecipeSnapshot) => {
      setHistory((prev) => {
        const next = updater(prev.present);
        const nextPast = [...prev.past, prev.present];
        if (nextPast.length > MAX_UNDO_HISTORY) nextPast.shift();
        return {
          past: nextPast,
          present: next,
          future: [],
        };
      });
    },
    []
  );

  const handleParamsPatch = (patch: Partial<FilmParams>) => {
    commitSnapshot((curr) => ({
      ...curr,
      params: { ...curr.params, ...patch },
    }));
  };

  const handleUndo = () => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      return {
        past: prev.past.slice(0, -1),
        present: previous,
        future: [prev.present, ...prev.future],
      };
    });
  };

  const handleRedo = () => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const [next, ...rest] = prev.future;
      return {
        past: [...prev.past, prev.present],
        present: next,
        future: rest,
      };
    });
  };

  const handleClose = () => {
    setEditingRecipeId(null);
    navigate(-1);
  };

  const handleSave = async () => {
    const fallbackName = `${FILM_STOCK_META[filmStock].displayName} C${slotNumber}`;
    const saved: CustomRecipe = {
      id: existingRecipe?.id ?? generateUuid(),
      name: name.trim() || fallbackName,
      filmStock,
      includeExposure: false,
      exposureEv: 0,
      dynamicRange: params.dynamicRange,
      highlightTone: params.highlightTone,
      shadowTone: params.shadowTone,
      color: params.color,
      colorChromeEffect: params.colorChromeEffect,
      colorChromeBlue: params.colorChromeBlue,
      wbMode: params.wbMode,
      wbKelvin: params.wbKelvin,
      wbShiftRed: params.wbShiftRed,
      wbShiftBlue: params.wbShiftBlue,
      clarity: params.clarity,
      sharpness: params.sharpness,
      noiseReduction: params.noiseReduction,
      grain: params.grain,
      grainSize: params.grainSize,
      createdAt: existingRecipe?.createdAt ?? Date.now(),
    };
    const slot = await saveFullRecipe(saved, existingRecipe?.id ?? null);
    showToast(
      existingRecipe
        ? `Đã cập nhật C${slot} "${saved.name}"`
        : `Đã lưu vào C${slot} "${saved.name}"`
    );
    setEditingRecipeId(null);
    navigate(-1);
  };

  return (
    <div className="flex h-dvh flex-col bg-black">
      {/* Top Bar (matches RN DarkroomHeader) */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-[#262626] px-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleClose}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white active:bg-[#1A1A1A]"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
          <h1 className="text-[17px] font-semibold text-white">Công thức</h1>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canUndo}
            onClick={handleUndo}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white active:bg-[#1A1A1A] disabled:text-[#7A7A7A]"
            aria-label="Hoàn tác"
          >
            <Undo2 className="h-5 w-5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={handleRedo}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white active:bg-[#1A1A1A] disabled:text-[#7A7A7A]"
            aria-label="Làm lại"
          >
            <Redo2 className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            className="ml-1 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black active:opacity-85"
          >
            Lưu
          </button>
        </div>
      </header>

      {/* Scrollable Body */}
      <main className="min-h-0 flex-1 overflow-y-auto pb-10 pt-3.5">
        <div className="flex flex-col gap-4">
          {/* Name Input */}
          <div className="px-4">
            <div className="flex h-[46px] items-center rounded-2xl border border-[#262626] bg-[#121212] px-3.5">
              <input
                type="text"
                value={name}
                maxLength={32}
                onChange={(e) =>
                  commitSnapshot((curr) => ({ ...curr, name: e.target.value }))
                }
                placeholder={`${FILM_STOCK_META[filmStock].displayName} C${slotNumber}`}
                className="w-full bg-transparent text-sm font-medium text-white placeholder-[#7A7A7A] outline-none"
              />
            </div>
          </div>

          {/* Film Simulation Canister Strip */}
          <FilmCanisterStrip
            selectedStock={filmStock}
            onSelect={(stock) =>
              commitSnapshot((curr) => ({ ...curr, filmStock: stock }))
            }
            className="gap-3 px-4 py-1"
          />

          <div className="border-t border-[#262626]" />

          {/* Full X-Processor 5 Controls List */}
          <div className="flex flex-col gap-2 px-4">
            <SegmentedRow
              label="Dải tương phản"
              value={params.dynamicRange}
              options={DYNAMIC_RANGE_MODES.map((m) => ({
                value: m,
                label: DYNAMIC_RANGE_META[m].label,
              }))}
              onChange={(dynamicRange) => handleParamsPatch({ dynamicRange })}
            />
            <SteppedRulerSlider
              label="Vùng sáng"
              value={params.highlightTone}
              min={-2}
              max={4}
              step={0.5}
              formatValue={formatHalfStep}
              onCommit={(highlightTone) => handleParamsPatch({ highlightTone })}
            />
            <SteppedRulerSlider
              label="Vùng tối"
              value={params.shadowTone}
              min={-2}
              max={4}
              step={0.5}
              formatValue={formatHalfStep}
              onCommit={(shadowTone) => handleParamsPatch({ shadowTone })}
            />
            <SteppedRulerSlider
              label="Độ màu"
              value={params.color}
              min={-4}
              max={4}
              step={1}
              formatValue={formatSignedInt}
              onCommit={(color) => handleParamsPatch({ color })}
            />
            <SegmentedRow
              label="Hiệu ứng Chrome"
              value={params.colorChromeEffect}
              options={EFFECT_STRENGTH_OPTIONS.map((o) => ({
                value: o,
                label: EFFECT_STRENGTH_META[o].label,
              }))}
              onChange={(colorChromeEffect) =>
                handleParamsPatch({ colorChromeEffect })
              }
            />
            <SegmentedRow
              label="Hiệu ứng xanh"
              value={params.colorChromeBlue}
              options={EFFECT_STRENGTH_OPTIONS.map((o) => ({
                value: o,
                label: EFFECT_STRENGTH_META[o].label,
              }))}
              onChange={(colorChromeBlue) =>
                handleParamsPatch({ colorChromeBlue })
              }
            />
            <SegmentedRow
              label="Cân bằng trắng"
              value={params.wbMode}
              options={WHITE_BALANCE_MODES.map((m) => ({
                value: m,
                label: WHITE_BALANCE_META[m].shortLabel,
              }))}
              onChange={(wbMode) => handleParamsPatch({ wbMode })}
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
                onCommit={(wbKelvin) => handleParamsPatch({ wbKelvin })}
              />
            )}
            <WbShiftPad
              red={params.wbShiftRed}
              blue={params.wbShiftBlue}
              onChange={(wbShiftRed, wbShiftBlue) =>
                handleParamsPatch({ wbShiftRed, wbShiftBlue })
              }
            />
            <SteppedRulerSlider
              label="Độ trong (Clarity)"
              value={params.clarity}
              min={-5}
              max={5}
              step={1}
              formatValue={formatSignedInt}
              onCommit={(clarity) => handleParamsPatch({ clarity })}
            />
            <SteppedRulerSlider
              label="Độ nét"
              value={params.sharpness}
              min={-4}
              max={4}
              step={1}
              formatValue={formatSignedInt}
              onCommit={(sharpness) => handleParamsPatch({ sharpness })}
            />
            <SteppedRulerSlider
              label="Giảm nhiễu"
              value={params.noiseReduction}
              min={-4}
              max={4}
              step={1}
              formatValue={formatSignedInt}
              onCommit={(noiseReduction) =>
                handleParamsPatch({ noiseReduction })
              }
            />
            <SegmentedRow
              label="Hiệu ứng hạt"
              value={params.grain}
              options={GRAIN_MODE_OPTIONS.map((o) => ({
                value: o,
                label: GRAIN_MODE_META[o].label,
              }))}
              onChange={(grain) => handleParamsPatch({ grain })}
            />
            {params.grain !== 'OFF' && (
              <SegmentedRow
                label="Cỡ hạt"
                value={params.grainSize}
                options={GRAIN_SIZE_OPTIONS.map((o) => ({
                  value: o,
                  label: GRAIN_SIZE_META[o].label,
                }))}
                onChange={(grainSize) => handleParamsPatch({ grainSize })}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
