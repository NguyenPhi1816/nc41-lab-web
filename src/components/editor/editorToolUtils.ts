import {
  CropAspectRatio,
  DEFAULT_FILM_PARAMS,
  DynamicRangeMode,
  EffectStrength,
  GrainMode,
  ORDERED_HSL_BANDS,
  WhiteBalanceMode,
  createDefaultHslAdjustments,
  createDefaultLightroomAdjustments,
  type FilmParams,
  type HistogramData,
  type LightroomAdjustments,
} from '@/types/film';

export type EditorToolTab =
  | 'PRESETS'
  | 'LIGHT'
  | 'COLOR'
  | 'EFFECTS'
  | 'DETAIL'
  | 'SUBJECT'
  | 'SKIN'
  | 'REMOVE'
  | 'CROP';

export type EditorToolGroupId =
  | 'FILTERS'
  | 'ADJUST'
  | 'MASK'
  | 'SKIN'
  | 'REMOVE'
  | 'CROP';

export type AdjustSubToolTab = 'LIGHT' | 'COLOR' | 'EFFECTS' | 'DETAIL';
export type MaskEditorSubTab = 'LIGHT' | 'COLOR' | 'EFFECTS' | 'MASK';

export const ADJUST_SUB_TOOLS: readonly {
  id: AdjustSubToolTab;
  label: string;
}[] = [
  { id: 'LIGHT', label: 'Sáng' },
  { id: 'COLOR', label: 'Sắc độ' },
  { id: 'EFFECTS', label: 'Hiệu ứng' },
  { id: 'DETAIL', label: 'Chi tiết' },
];

export const MASK_SUB_TABS: readonly {
  id: Exclude<MaskEditorSubTab, 'MASK'>;
  label: string;
}[] = [
  { id: 'LIGHT', label: 'Ánh sáng' },
  { id: 'COLOR', label: 'Màu sắc' },
  { id: 'EFFECTS', label: 'Hiệu ứng' },
];

export function getGroupForTool(tool: EditorToolTab): EditorToolGroupId {
  switch (tool) {
    case 'PRESETS':
      return 'FILTERS';
    case 'LIGHT':
    case 'COLOR':
    case 'EFFECTS':
    case 'DETAIL':
      return 'ADJUST';
    case 'SUBJECT':
      return 'MASK';
    case 'SKIN':
      return 'SKIN';
    case 'REMOVE':
      return 'REMOVE';
    case 'CROP':
      return 'CROP';
  }
}

export function getGroupModifiedCount(
  group: EditorToolGroupId,
  params: FilmParams,
  hasRemovalEdits: boolean
): number {
  switch (group) {
    case 'FILTERS':
      return getToolModifiedCount('PRESETS', params);
    case 'ADJUST':
      return (
        getToolModifiedCount('LIGHT', params) +
        getToolModifiedCount('COLOR', params) +
        getToolModifiedCount('EFFECTS', params) +
        getToolModifiedCount('DETAIL', params)
      );
    case 'MASK':
      return getToolModifiedCount('SUBJECT', params);
    case 'SKIN':
      return 0;
    case 'REMOVE':
      return hasRemovalEdits ? 1 : 0;
    case 'CROP':
      return getToolModifiedCount('CROP', params);
  }
}

export function getLightroom(params: FilmParams): LightroomAdjustments {
  return params.lightroom ?? createDefaultLightroomAdjustments();
}

export function getHslModifiedCount(lr: LightroomAdjustments): number {
  let count = 0;
  for (const band of ORDERED_HSL_BANDS) {
    const ch = lr.hsl[band.id];
    if (
      ch &&
      (Math.abs(ch.hue) > 0.5 ||
        Math.abs(ch.sat) > 0.5 ||
        Math.abs(ch.lum) > 0.5)
    ) {
      count += 1;
    }
  }
  return count;
}

export function getToolModifiedCount(
  tool: EditorToolTab,
  params: FilmParams
): number {
  const lr = getLightroom(params);
  switch (tool) {
    case 'PRESETS':
      return params.recipeEnabled !== false &&
        (params.lutStrength ?? 1) > 0.001
        ? 1
        : 0;
    case 'LIGHT': {
      let c = 0;
      if (Math.abs(lr.exposure) > 0.01) c++;
      if (Math.abs(lr.contrast) > 0.5) c++;
      if (Math.abs(lr.highlights) > 0.5) c++;
      if (Math.abs(lr.shadows) > 0.5) c++;
      if (Math.abs(lr.whites) > 0.5) c++;
      if (Math.abs(lr.blacks) > 0.5) c++;
      return c;
    }
    case 'COLOR': {
      let c = 0;
      if (Math.abs(lr.temp) > 0.5) c++;
      if (Math.abs(lr.tint) > 0.5) c++;
      if (Math.abs(lr.vibrance) > 0.5) c++;
      if (Math.abs(lr.saturation) > 0.5) c++;
      if (lr.bw) c++;
      c += getHslModifiedCount(lr);
      return c;
    }
    case 'EFFECTS': {
      let c = 0;
      if (Math.abs(lr.texture) > 0.5) c++;
      if (Math.abs(lr.clarity) > 0.5) c++;
      if (Math.abs(lr.dehaze) > 0.5) c++;
      if (Math.abs(lr.vignette) > 0.5) c++;
      if (lr.fade > 0.5) c++;
      if (lr.grain > 0.5) c++;
      return c;
    }
    case 'DETAIL': {
      let c = 0;
      if (lr.sharpening > 0.5) c++;
      if (lr.noiseReduction > 0.5) c++;
      if (lr.colorNoiseReduction > 0.5) c++;
      return c;
    }
    case 'CROP': {
      let c = 0;
      if (lr.cropAspect !== CropAspectRatio.ORIGINAL) c++;
      if (
        (lr.cropW ?? 1) < 0.995 ||
        (lr.cropH ?? 1) < 0.995 ||
        (lr.cropX ?? 0) > 0.005 ||
        (lr.cropY ?? 0) > 0.005
      ) {
        c++;
      }
      if (lr.rotation !== 0) c++;
      if (Math.abs(lr.straighten) > 0.1) c++;
      if (lr.flipH) c++;
      if (lr.flipV) c++;
      return c;
    }
    case 'SUBJECT': {
      let c = 0;
      if (Array.isArray(params.masks)) {
        c += params.masks.filter(
          (m) => m.enabled && m.components.length > 0
        ).length;
      }
      if (Math.abs(params.subjectExposureEv ?? 0) > 0.01) c++;
      if (Math.abs(params.backgroundExposureEv ?? 0) > 0.01) c++;
      return c;
    }
    case 'SKIN':
    case 'REMOVE':
      return 0;
  }
}

export function getLightroomResetPatchForTool(
  tool: Exclude<EditorToolTab, 'PRESETS' | 'SUBJECT' | 'SKIN' | 'REMOVE'>
): Partial<LightroomAdjustments> {
  switch (tool) {
    case 'LIGHT':
      return {
        exposure: 0,
        contrast: 0,
        highlights: 0,
        shadows: 0,
        whites: 0,
        blacks: 0,
      };
    case 'COLOR':
      return {
        temp: 0,
        tint: 0,
        vibrance: 0,
        saturation: 0,
        bw: false,
        hsl: createDefaultHslAdjustments(),
      };
    case 'EFFECTS':
      return {
        texture: 0,
        clarity: 0,
        dehaze: 0,
        vignette: 0,
        fade: 0,
        grain: 0,
        grainSize: 35,
      };
    case 'DETAIL':
      return {
        sharpening: 0,
        noiseReduction: 0,
        colorNoiseReduction: 0,
      };
    case 'CROP':
      return {
        rotation: 0,
        straighten: 0,
        flipH: false,
        flipV: false,
        cropAspect: CropAspectRatio.ORIGINAL,
        cropX: 0,
        cropY: 0,
        cropW: 1,
        cropH: 1,
      };
  }
}

export function getAllAdjustResetPatch(): Partial<LightroomAdjustments> {
  return {
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    temp: 0,
    tint: 0,
    vibrance: 0,
    saturation: 0,
    bw: false,
    hsl: createDefaultHslAdjustments(),
    texture: 0,
    clarity: 0,
    dehaze: 0,
    vignette: 0,
    fade: 0,
    grain: 0,
    grainSize: 35,
    sharpening: 0,
    noiseReduction: 0,
    colorNoiseReduction: 0,
  };
}

export function hasCustomRecipeTweaks(params: FilmParams): boolean {
  return (
    Math.abs(params.exposureEv) > 0.01 ||
    params.dynamicRange !== DynamicRangeMode.DR100 ||
    Math.abs(params.highlightTone) > 0.01 ||
    Math.abs(params.shadowTone) > 0.01 ||
    Math.abs(params.color) > 0.01 ||
    params.colorChromeEffect !== EffectStrength.OFF ||
    params.colorChromeBlue !== EffectStrength.OFF ||
    params.wbMode !== WhiteBalanceMode.AUTO ||
    params.wbShiftRed !== 0 ||
    params.wbShiftBlue !== 0 ||
    Math.abs(params.clarity) > 0.01 ||
    Math.abs(params.sharpness) > 0.01 ||
    Math.abs(params.noiseReduction) > 0.01 ||
    params.grain !== GrainMode.OFF
  );
}

export function buildResetCustomRecipeParams(params: FilmParams): FilmParams {
  return {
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
  };
}

export function getAdjustModifiedCount(params: FilmParams): number {
  return (
    getToolModifiedCount('LIGHT', params) +
    getToolModifiedCount('COLOR', params) +
    getToolModifiedCount('EFFECTS', params) +
    getToolModifiedCount('DETAIL', params)
  );
}

/**
 * Computes balanced Lightroom Auto Light values from a live luminance histogram.
 */
export function computeAutoLightAdjustments(
  hist: HistogramData | null,
  current: LightroomAdjustments
): Partial<LightroomAdjustments> {
  if (!hist || hist.luma.length === 0) {
    return {
      exposure: 0,
      contrast: 10,
      highlights: -15,
      shadows: 18,
      whites: 8,
      blacks: -6,
    };
  }

  const bins = hist.luma;
  const n = bins.length;
  let total = 0;
  let weightedSum = 0;
  for (let i = 0; i < n; i++) {
    total += bins[i];
    weightedSum += bins[i] * (i / (n - 1));
  }
  if (total <= 0) {
    return { contrast: 10, highlights: -10, shadows: 15 };
  }

  const meanLuma = weightedSum / total;
  let acc = 0;
  let p05 = 0;
  let p95 = 1;
  let foundLow = false;
  for (let i = 0; i < n; i++) {
    acc += bins[i];
    const frac = acc / total;
    if (!foundLow && frac >= 0.05) {
      p05 = i / (n - 1);
      foundLow = true;
    }
    if (frac >= 0.95) {
      p95 = i / (n - 1);
      break;
    }
  }

  const clamp = (v: number, lo: number, hi: number) =>
    Math.min(Math.max(v, lo), hi);

  // Target balanced mid-gray ~ 0.48
  const exposureDelta = clamp((0.48 - meanLuma) * 1.45, -1.2, 1.2);
  const nextExposure =
    Math.round(clamp(current.exposure + exposureDelta, -2.0, 2.0) * 20) / 20;

  // Dynamic spread determines contrast / whites / blacks
  const spread = p95 - p05;
  const contrast = Math.round(clamp((0.78 - spread) * 55 + 8, -15, 32));
  const highlights = Math.round(
    p95 > 0.86 ? clamp(-(p95 - 0.82) * 180, -45, -8) : -8
  );
  const shadows = Math.round(
    p05 < 0.14 ? clamp((0.18 - p05) * 170, 8, 42) : 10
  );
  const whites = Math.round(p95 < 0.88 ? clamp((0.92 - p95) * 80, 0, 24) : -6);
  const blacks = Math.round(p05 > 0.08 ? clamp(-(p05 - 0.04) * 90, -24, 0) : 4);

  return {
    exposure: nextExposure,
    contrast,
    highlights,
    shadows,
    whites,
    blacks,
  };
}
