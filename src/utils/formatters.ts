import type { CustomRecipe, RecentEdit } from '@/types/darkroom';
import {
  createDefaultLightroomAdjustments,
  DYNAMIC_RANGE_META,
  EFFECT_STRENGTH_META,
  FILM_STOCK_META,
  FilmStockId,
  GRAIN_MODE_META,
  GrainMode,
  GrainSizeMode,
  ORDERED_HSL_BANDS,
  WhiteBalanceMode,
  type FilmParams,
  type LutEntry,
} from '@/types/film';

export function generateUuid(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function formatEv(ev: number): string {
  const clean = Math.abs(ev) < 0.05 ? 0 : ev;
  const sign = clean >= 0 ? '+' : '-';
  return `${sign}${Math.abs(clean).toFixed(1)}`;
}

export function formatHalfStep(v: number): string {
  const rounded = Math.round(v * 2) / 2;
  if (Math.abs(rounded) < 0.05) return '0';
  const sign = rounded > 0 ? '+' : '-';
  const absV = Math.abs(rounded);
  return Number.isInteger(absV) || Math.abs(absV - Math.round(absV)) < 0.05
    ? `${sign}${Math.round(absV)}`
    : `${sign}${absV.toFixed(1)}`;
}

export function formatSignedInt(v: number): string {
  if (v > 0) return `+${v}`;
  if (v < 0) return `${v}`;
  return '0';
}

function signedInt(v: number): string {
  const clean = Math.trunc(v) === 0 ? 0 : Math.trunc(v);
  return clean > 0 ? `+${clean}` : `${clean}`;
}

function formatHalfSpaced(v: number): string {
  const snapped = Math.round(v * 2) / 2;
  if (Math.abs(snapped) < 0.01) return '0.0';
  const sign = snapped > 0 ? '+' : '-';
  return `${sign}${Math.abs(snapped).toFixed(1)}`;
}

function formatHalfCompact(v: number): string {
  const snapped = Math.round(v * 2) / 2;
  if (Math.abs(snapped) < 0.01) return '0';
  const rounded = Math.round(snapped);
  const isWhole = Math.abs(snapped - rounded) < 0.01;
  if (isWhole) return signedInt(rounded);
  const sign = snapped > 0 ? '+' : '-';
  return `${sign}${Math.abs(snapped).toFixed(1)}`;
}

export function applyRecipeToFilmParams(
  recipe: CustomRecipe,
  current: FilmParams
): FilmParams {
  return {
    ...current,
    recipeEnabled: true,
    exposureEv: recipe.includeExposure ? recipe.exposureEv : 0,
    dynamicRange: recipe.dynamicRange,
    highlightTone: recipe.highlightTone,
    shadowTone: recipe.shadowTone,
    lutStrength: 1.0,
    color: recipe.color,
    colorChromeEffect: recipe.colorChromeEffect,
    colorChromeBlue: recipe.colorChromeBlue,
    wbMode: recipe.wbMode,
    wbKelvin: recipe.wbKelvin,
    wbShiftRed: recipe.wbShiftRed,
    wbShiftBlue: recipe.wbShiftBlue,
    clarity: recipe.clarity,
    sharpness: recipe.sharpness,
    noiseReduction: recipe.noiseReduction,
    grain: recipe.grain,
    grainSize: recipe.grainSize,
    showOriginal: false,
    // Keep independent Lightroom photo adjustments completely intact!
    lightroom: current.lightroom ?? createDefaultLightroomAdjustments(),
  };
}

export function shortSummary(recipe: CustomRecipe): string {
  const parts: string[] = [];
  if (recipe.wbMode === WhiteBalanceMode.KELVIN) {
    parts.push(`${recipe.wbKelvin}K`);
  } else {
    parts.push(DYNAMIC_RANGE_META[recipe.dynamicRange].label);
    if (recipe.wbMode === WhiteBalanceMode.WHITE_PRIORITY) {
      parts.push('W.P');
    } else if (recipe.wbMode === WhiteBalanceMode.AMBIANCE_PRIORITY) {
      parts.push('A.P');
    }
  }

  if (recipe.wbShiftRed !== 0 || recipe.wbShiftBlue !== 0) {
    parts.push(
      `R${signedInt(recipe.wbShiftRed)} B${signedInt(recipe.wbShiftBlue)}`
    );
  }
  if (Math.round(recipe.clarity) !== 0 && parts.length < 3) {
    parts.push(`CL${signedInt(Math.round(recipe.clarity))}`);
  }
  if (Math.abs(recipe.highlightTone) > 0.01 && parts.length < 3) {
    parts.push(`H${formatHalfCompact(recipe.highlightTone)}`);
  }
  if (Math.abs(recipe.shadowTone) > 0.01 && parts.length < 3) {
    parts.push(`S${formatHalfCompact(recipe.shadowTone)}`);
  }
  if (recipe.colorChromeEffect !== 'OFF' && parts.length < 3) {
    parts.push(`CC ${EFFECT_STRENGTH_META[recipe.colorChromeEffect].label}`);
  }
  if (recipe.grain !== GrainMode.OFF && parts.length < 3) {
    const sz = recipe.grainSize === GrainSizeMode.LARGE ? 'L' : 'S';
    parts.push(`GR ${sz}`);
  }
  if (parts.length < 2) {
    parts.push(
      `H${formatHalfCompact(recipe.highlightTone)} S${formatHalfCompact(recipe.shadowTone)}`
    );
  }
  return parts.slice(0, 3).join(' · ');
}

export function specLine1(recipe: CustomRecipe): string {
  return [
    DYNAMIC_RANGE_META[recipe.dynamicRange].label,
    `H ${formatHalfSpaced(recipe.highlightTone)}`,
    `S ${formatHalfSpaced(recipe.shadowTone)}`,
    `Color ${signedInt(Math.round(recipe.color))}`,
    `CC ${EFFECT_STRENGTH_META[recipe.colorChromeEffect].label}`,
    `Blue ${EFFECT_STRENGTH_META[recipe.colorChromeBlue].label}`,
  ].join(' · ');
}

export function specLine2(recipe: CustomRecipe): string {
  let wbStr: string;
  switch (recipe.wbMode) {
    case WhiteBalanceMode.AUTO:
      wbStr = 'WB Auto';
      break;
    case WhiteBalanceMode.WHITE_PRIORITY:
      wbStr = 'WB White';
      break;
    case WhiteBalanceMode.AMBIANCE_PRIORITY:
      wbStr = 'WB Amb.';
      break;
    case WhiteBalanceMode.KELVIN:
      wbStr = `WB ${recipe.wbKelvin}K`;
      break;
  }

  const grainStr =
    recipe.grain === GrainMode.OFF
      ? 'Grain Off'
      : `Grain ${GRAIN_MODE_META[recipe.grain].label} / ${recipe.grainSize === GrainSizeMode.LARGE ? 'L' : 'S'}`;

  const detailParts: string[] = [
    wbStr,
    `R ${signedInt(recipe.wbShiftRed)} B ${signedInt(recipe.wbShiftBlue)}`,
    `CL ${signedInt(Math.round(recipe.clarity))}`,
  ];
  if (Math.round(recipe.sharpness) !== 0) {
    detailParts.push(`Sharp ${signedInt(Math.round(recipe.sharpness))}`);
  } else {
    detailParts.push(`NR ${signedInt(Math.round(recipe.noiseReduction))}`);
  }
  detailParts.push(grainStr);
  if (recipe.includeExposure) {
    detailParts.push(`EV ${formatEv(recipe.exposureEv)}`);
  }
  return detailParts.join(' · ');
}

export function buildViewerTechLine(
  edit: RecentEdit,
  recipes: CustomRecipe[]
): string {
  const recipeIdx = edit.activeRecipeId
    ? recipes.findIndex((r) => r.id === edit.activeRecipeId)
    : -1;
  const recipe = recipeIdx >= 0 ? recipes[recipeIdx] : null;
  const parts: string[] = [];
  if (recipe) {
    parts.push(recipe.name);
    parts.push(`C${recipeIdx + 1}`);
  } else {
    parts.push(FILM_STOCK_META[edit.filmStock].displayName);
  }
  parts.push(DYNAMIC_RANGE_META[edit.params.dynamicRange].label);
  if (edit.params.wbShiftRed !== 0 || edit.params.wbShiftBlue !== 0) {
    const r =
      edit.params.wbShiftRed > 0
        ? `+${edit.params.wbShiftRed}`
        : `${edit.params.wbShiftRed}`;
    const b =
      edit.params.wbShiftBlue > 0
        ? `+${edit.params.wbShiftBlue}`
        : `${edit.params.wbShiftBlue}`;
    parts.push(`R${r} B${b}`);
  }
  return parts.join(' · ');
}

export function groupPhotosByDateLabel(
  photos: RecentEdit[]
): { label: string; items: RecentEdit[] }[] {
  if (photos.length === 0) return [];

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yestKey = `${yesterday.getFullYear()}-${yesterday.getMonth()}-${yesterday.getDate()}`;

  const months = [
    'JAN',
    'FEB',
    'MAR',
    'APR',
    'MAY',
    'JUN',
    'JUL',
    'AUG',
    'SEP',
    'OCT',
    'NOV',
    'DEC',
  ];

  const grouped = new Map<string, RecentEdit[]>();
  for (const item of photos) {
    const d = new Date(item.createdAt);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    let label: string;
    if (key === todayKey) {
      label = 'TODAY';
    } else if (key === yestKey) {
      label = 'YESTERDAY';
    } else {
      label = `${months[d.getMonth()]} ${d.getFullYear()}`;
    }
    const bucket = grouped.get(label);
    if (bucket) {
      bucket.push(item);
    } else {
      grouped.set(label, [item]);
    }
  }

  return Array.from(grouped.entries()).map(([label, items]) => ({
    label,
    items,
  }));
}

export function paramsChangedComparedTo(a: FilmParams, b: FilmParams): boolean {
  const lrA = a.lightroom ?? createDefaultLightroomAdjustments();
  const lrB = b.lightroom ?? createDefaultLightroomAdjustments();

  const hslDiff = ORDERED_HSL_BANDS.some((band) => {
    const chA = lrA.hsl[band.id];
    const chB = lrB.hsl[band.id];
    return (
      Math.abs((chA?.hue ?? 0) - (chB?.hue ?? 0)) > 0.01 ||
      Math.abs((chA?.sat ?? 0) - (chB?.sat ?? 0)) > 0.01 ||
      Math.abs((chA?.lum ?? 0) - (chB?.lum ?? 0)) > 0.01
    );
  });

  return (
    (a.recipeEnabled !== false) !== (b.recipeEnabled !== false) ||
    Math.abs(a.exposureEv - b.exposureEv) > 0.001 ||
    a.dynamicRange !== b.dynamicRange ||
    Math.abs(a.highlightTone - b.highlightTone) > 0.001 ||
    Math.abs(a.shadowTone - b.shadowTone) > 0.001 ||
    Math.abs((a.lutStrength ?? 1) - (b.lutStrength ?? 1)) > 0.001 ||
    Math.abs(a.color - b.color) > 0.001 ||
    a.colorChromeEffect !== b.colorChromeEffect ||
    a.colorChromeBlue !== b.colorChromeBlue ||
    a.wbMode !== b.wbMode ||
    a.wbKelvin !== b.wbKelvin ||
    a.wbShiftRed !== b.wbShiftRed ||
    a.wbShiftBlue !== b.wbShiftBlue ||
    Math.abs(a.clarity - b.clarity) > 0.001 ||
    Math.abs(a.sharpness - b.sharpness) > 0.001 ||
    Math.abs(a.noiseReduction - b.noiseReduction) > 0.001 ||
    a.grain !== b.grain ||
    a.grainSize !== b.grainSize ||
    Math.abs(lrA.exposure - lrB.exposure) > 0.001 ||
    Math.abs(lrA.contrast - lrB.contrast) > 0.01 ||
    Math.abs(lrA.highlights - lrB.highlights) > 0.01 ||
    Math.abs(lrA.shadows - lrB.shadows) > 0.01 ||
    Math.abs(lrA.whites - lrB.whites) > 0.01 ||
    Math.abs(lrA.blacks - lrB.blacks) > 0.01 ||
    Math.abs(lrA.temp - lrB.temp) > 0.01 ||
    Math.abs(lrA.tint - lrB.tint) > 0.01 ||
    Math.abs(lrA.vibrance - lrB.vibrance) > 0.01 ||
    Math.abs(lrA.saturation - lrB.saturation) > 0.01 ||
    lrA.bw !== lrB.bw ||
    hslDiff ||
    Math.abs(lrA.texture - lrB.texture) > 0.01 ||
    Math.abs(lrA.clarity - lrB.clarity) > 0.01 ||
    Math.abs(lrA.dehaze - lrB.dehaze) > 0.01 ||
    Math.abs(lrA.vignette - lrB.vignette) > 0.01 ||
    Math.abs(lrA.fade - lrB.fade) > 0.01 ||
    Math.abs(lrA.grain - lrB.grain) > 0.01 ||
    Math.abs(lrA.grainSize - lrB.grainSize) > 0.01 ||
    Math.abs(lrA.sharpening - lrB.sharpening) > 0.01 ||
    Math.abs(lrA.noiseReduction - lrB.noiseReduction) > 0.01 ||
    Math.abs(lrA.colorNoiseReduction - lrB.colorNoiseReduction) > 0.01 ||
    lrA.rotation !== lrB.rotation ||
    Math.abs(lrA.straighten - lrB.straighten) > 0.01 ||
    lrA.flipH !== lrB.flipH ||
    lrA.flipV !== lrB.flipV ||
    lrA.cropAspect !== lrB.cropAspect ||
    Math.abs((lrA.cropX ?? 0) - (lrB.cropX ?? 0)) > 0.001 ||
    Math.abs((lrA.cropY ?? 0) - (lrB.cropY ?? 0)) > 0.001 ||
    Math.abs((lrA.cropW ?? 1) - (lrB.cropW ?? 1)) > 0.001 ||
    Math.abs((lrA.cropH ?? 1) - (lrB.cropH ?? 1)) > 0.001
  );
}

export function getOfficialLutEntries(): LutEntry[] {
  return (Object.keys(FILM_STOCK_META) as FilmStockId[])
    .sort((a, b) => FILM_STOCK_META[a].sortOrder - FILM_STOCK_META[b].sortOrder)
    .map((stockId) => ({
      stockId,
      displayName: FILM_STOCK_META[stockId].displayName,
      assetPath: `/luts/${encodeURIComponent(FILM_STOCK_META[stockId].lutFileName)}`,
    }));
}
