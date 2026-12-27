import type { LocalMaskLayer } from './localMask';

// =========================================================================
// 1. Film Simulation & Shader Pipeline Types (ported from Nc41Engine.types.ts)
// =========================================================================

export const DynamicRangeMode = {
  DR100: 'DR100',
  DR200: 'DR200',
  DR400: 'DR400',
} as const;
export type DynamicRangeMode =
  (typeof DynamicRangeMode)[keyof typeof DynamicRangeMode];

export const DYNAMIC_RANGE_META: Record<
  DynamicRangeMode,
  { label: string; code: number }
> = {
  [DynamicRangeMode.DR100]: { label: 'DR100', code: 0 },
  [DynamicRangeMode.DR200]: { label: 'DR200', code: 1 },
  [DynamicRangeMode.DR400]: { label: 'DR400', code: 2 },
};

export const DYNAMIC_RANGE_MODES: readonly DynamicRangeMode[] = [
  DynamicRangeMode.DR100,
  DynamicRangeMode.DR200,
  DynamicRangeMode.DR400,
];

export const EffectStrength = {
  OFF: 'OFF',
  WEAK: 'WEAK',
  STRONG: 'STRONG',
} as const;
export type EffectStrength =
  (typeof EffectStrength)[keyof typeof EffectStrength];

export const EFFECT_STRENGTH_META: Record<
  EffectStrength,
  { label: string; code: number }
> = {
  [EffectStrength.OFF]: { label: 'Tắt', code: 0 },
  [EffectStrength.WEAK]: { label: 'Nhẹ', code: 1 },
  [EffectStrength.STRONG]: { label: 'Mạnh', code: 2 },
};

export const EFFECT_STRENGTH_OPTIONS: readonly EffectStrength[] = [
  EffectStrength.OFF,
  EffectStrength.WEAK,
  EffectStrength.STRONG,
];

export const GrainMode = {
  OFF: 'OFF',
  WEAK: 'WEAK',
  STRONG: 'STRONG',
} as const;
export type GrainMode = (typeof GrainMode)[keyof typeof GrainMode];

export const GRAIN_MODE_META: Record<
  GrainMode,
  { label: string; code: number }
> = {
  [GrainMode.OFF]: { label: 'Tắt', code: 0 },
  [GrainMode.WEAK]: { label: 'Nhẹ', code: 1 },
  [GrainMode.STRONG]: { label: 'Mạnh', code: 2 },
};

export const GRAIN_MODE_OPTIONS: readonly GrainMode[] = [
  GrainMode.OFF,
  GrainMode.WEAK,
  GrainMode.STRONG,
];

export const GrainSizeMode = {
  SMALL: 'SMALL',
  LARGE: 'LARGE',
} as const;
export type GrainSizeMode = (typeof GrainSizeMode)[keyof typeof GrainSizeMode];

export const GRAIN_SIZE_META: Record<
  GrainSizeMode,
  { label: string; code: number }
> = {
  [GrainSizeMode.SMALL]: { label: 'Nhỏ', code: 0 },
  [GrainSizeMode.LARGE]: { label: 'Lớn', code: 1 },
};

export const GRAIN_SIZE_OPTIONS: readonly GrainSizeMode[] = [
  GrainSizeMode.SMALL,
  GrainSizeMode.LARGE,
];

export const WhiteBalanceMode = {
  AUTO: 'AUTO',
  WHITE_PRIORITY: 'WHITE_PRIORITY',
  AMBIANCE_PRIORITY: 'AMBIANCE_PRIORITY',
  KELVIN: 'KELVIN',
} as const;
export type WhiteBalanceMode =
  (typeof WhiteBalanceMode)[keyof typeof WhiteBalanceMode];

export const WHITE_BALANCE_META: Record<
  WhiteBalanceMode,
  { shortLabel: string; fullLabel: string; code: number }
> = {
  [WhiteBalanceMode.AUTO]: {
    shortLabel: 'Tự động',
    fullLabel: 'Tự động',
    code: 0,
  },
  [WhiteBalanceMode.WHITE_PRIORITY]: {
    shortLabel: 'Trắng',
    fullLabel: 'Ưu tiên trắng',
    code: 1,
  },
  [WhiteBalanceMode.AMBIANCE_PRIORITY]: {
    shortLabel: 'Màu ấm',
    fullLabel: 'Ưu tiên màu ấm',
    code: 2,
  },
  [WhiteBalanceMode.KELVIN]: {
    shortLabel: 'Kelvin',
    fullLabel: 'Kelvin',
    code: 3,
  },
};

export const WHITE_BALANCE_MODES: readonly WhiteBalanceMode[] = [
  WhiteBalanceMode.AUTO,
  WhiteBalanceMode.WHITE_PRIORITY,
  WhiteBalanceMode.AMBIANCE_PRIORITY,
  WhiteBalanceMode.KELVIN,
];

export const CropAspectRatio = {
  ORIGINAL: 'ORIGINAL',
  FREE: 'FREE',
  SQUARE: '1:1',
  PORTRAIT_4_5: '4:5',
  LANDSCAPE_3_2: '3:2',
  PORTRAIT_2_3: '2:3',
  WIDE_16_9: '16:9',
  VERTICAL_9_16: '9:16',
} as const;
export type CropAspectRatio =
  (typeof CropAspectRatio)[keyof typeof CropAspectRatio];

export const CROP_ASPECT_OPTIONS: readonly {
  value: CropAspectRatio;
  label: string;
  ratio: number | null;
}[] = [
  { value: CropAspectRatio.ORIGINAL, label: 'Gốc', ratio: null },
  { value: CropAspectRatio.FREE, label: 'Tự do', ratio: null },
  { value: CropAspectRatio.SQUARE, label: '1:1', ratio: 1 },
  { value: CropAspectRatio.PORTRAIT_4_5, label: '4:5', ratio: 4 / 5 },
  { value: CropAspectRatio.LANDSCAPE_3_2, label: '3:2', ratio: 3 / 2 },
  { value: CropAspectRatio.PORTRAIT_2_3, label: '2:3', ratio: 2 / 3 },
  { value: CropAspectRatio.WIDE_16_9, label: '16:9', ratio: 16 / 9 },
  { value: CropAspectRatio.VERTICAL_9_16, label: '9:16', ratio: 9 / 16 },
];

export function getCropAspectNumericRatio(
  aspect: CropAspectRatio | undefined
): number | null {
  const found = CROP_ASPECT_OPTIONS.find((opt) => opt.value === aspect);
  return found ? found.ratio : null;
}

export interface NormalizedCropRect {
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
}

export function clampNormalizedCropRect(rect: NormalizedCropRect): NormalizedCropRect {
  const minSize = 0.08;
  const cropW = Math.max(minSize, Math.min(1, Number.isFinite(rect.cropW) ? rect.cropW : 1));
  const cropH = Math.max(minSize, Math.min(1, Number.isFinite(rect.cropH) ? rect.cropH : 1));
  const cropX = Math.max(0, Math.min(1 - cropW, Number.isFinite(rect.cropX) ? rect.cropX : 0));
  const cropY = Math.max(0, Math.min(1 - cropH, Number.isFinite(rect.cropY) ? rect.cropY : 0));
  return { cropX, cropY, cropW, cropH };
}

export function computeCropRectForAspect(
  orientedWidth: number,
  orientedHeight: number,
  aspect: CropAspectRatio,
  current?: NormalizedCropRect
): NormalizedCropRect {
  if (aspect === CropAspectRatio.ORIGINAL) {
    return { cropX: 0, cropY: 0, cropW: 1, cropH: 1 };
  }
  if (aspect === CropAspectRatio.FREE) {
    return current
      ? clampNormalizedCropRect(current)
      : { cropX: 0, cropY: 0, cropW: 1, cropH: 1 };
  }

  const targetRatio = getCropAspectNumericRatio(aspect);
  const orientedAspect =
    Math.max(1, orientedWidth) / Math.max(1, orientedHeight);
  if (!targetRatio || targetRatio <= 0) {
    return { cropX: 0, cropY: 0, cropW: 1, cropH: 1 };
  }

  let cropW = 1;
  let cropH = 1;
  if (orientedAspect > targetRatio) {
    cropW = targetRatio / orientedAspect;
    cropH = 1;
  } else {
    cropW = 1;
    cropH = orientedAspect / targetRatio;
  }

  const centerX = current ? current.cropX + current.cropW * 0.5 : 0.5;
  const centerY = current ? current.cropY + current.cropH * 0.5 : 0.5;
  return clampNormalizedCropRect({
    cropX: centerX - cropW * 0.5,
    cropY: centerY - cropH * 0.5,
    cropW,
    cropH,
  });
}

export interface HistogramData {
  r: number[];
  g: number[];
  b: number[];
  luma: number[];
}

export const HslColorBand = {
  RED: 'red',
  ORANGE: 'orange',
  YELLOW: 'yellow',
  GREEN: 'green',
  AQUA: 'aqua',
  BLUE: 'blue',
  PURPLE: 'purple',
  MAGENTA: 'magenta',
} as const;
export type HslColorBand = (typeof HslColorBand)[keyof typeof HslColorBand];

export const ORDERED_HSL_BANDS: readonly {
  id: HslColorBand;
  label: string;
  swatch: string;
}[] = [
  { id: HslColorBand.RED, label: 'Đỏ', swatch: '#EF4444' },
  { id: HslColorBand.ORANGE, label: 'Cam', swatch: '#F97316' },
  { id: HslColorBand.YELLOW, label: 'Vàng', swatch: '#EAB308' },
  { id: HslColorBand.GREEN, label: 'Lục', swatch: '#22C55E' },
  { id: HslColorBand.AQUA, label: 'Lam nhạt', swatch: '#06B6D4' },
  { id: HslColorBand.BLUE, label: 'Xanh dương', swatch: '#3B82F6' },
  { id: HslColorBand.PURPLE, label: 'Tím', swatch: '#8B5CF6' },
  { id: HslColorBand.MAGENTA, label: 'Hồng', swatch: '#EC4899' },
];

export interface HslChannelAdjustment {
  hue: number; // -100 .. +100
  sat: number; // -100 .. +100
  lum: number; // -100 .. +100
}

export type HslAdjustments = Record<HslColorBand, HslChannelAdjustment>;

export function createDefaultHslAdjustments(): HslAdjustments {
  return {
    red: { hue: 0, sat: 0, lum: 0 },
    orange: { hue: 0, sat: 0, lum: 0 },
    yellow: { hue: 0, sat: 0, lum: 0 },
    green: { hue: 0, sat: 0, lum: 0 },
    aqua: { hue: 0, sat: 0, lum: 0 },
    blue: { hue: 0, sat: 0, lum: 0 },
    purple: { hue: 0, sat: 0, lum: 0 },
    magenta: { hue: 0, sat: 0, lum: 0 },
  };
}

/**
 * Pure Lightroom photo-editing adjustments (completely separate from Fujifilm recipe parameters).
 */
export interface LightroomAdjustments {
  // Light
  exposure: number; // -5.0 .. +5.0 EV
  contrast: number; // -100 .. +100
  highlights: number; // -100 .. +100 (Lightroom polarity: negative recovers brights)
  shadows: number; // -100 .. +100 (Lightroom polarity: positive lifts darks)
  whites: number; // -100 .. +100
  blacks: number; // -100 .. +100
  // Color
  temp: number; // -100 .. +100 (cool blue .. warm amber)
  tint: number; // -100 .. +100 (green .. magenta)
  vibrance: number; // -100 .. +100
  saturation: number; // -100 .. +100
  bw: boolean; // Black & White conversion
  hsl: HslAdjustments;
  // Effects
  texture: number; // -100 .. +100
  clarity: number; // -100 .. +100
  dehaze: number; // -100 .. +100
  vignette: number; // -100 .. +100
  fade: number; // 0 .. 100
  grain: number; // 0 .. 100
  grainSize: number; // 0 .. 100 (default 35)
  // Detail
  sharpening: number; // 0 .. 150
  noiseReduction: number; // 0 .. 100
  colorNoiseReduction: number; // 0 .. 100
  // Crop & Geometry
  rotation: number; // 0 | 90 | 180 | 270
  straighten: number; // -45 .. +45 degrees
  flipH: boolean;
  flipV: boolean;
  cropAspect: CropAspectRatio;
  cropX: number; // 0 .. 1 normalized left in oriented frame
  cropY: number; // 0 .. 1 normalized top in oriented frame
  cropW: number; // (0.08 .. 1] normalized width in oriented frame
  cropH: number; // (0.08 .. 1] normalized height in oriented frame
}

export function createDefaultLightroomAdjustments(
  overrides?: Partial<LightroomAdjustments>
): LightroomAdjustments {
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
    rotation: 0,
    straighten: 0,
    flipH: false,
    flipV: false,
    cropAspect: CropAspectRatio.ORIGINAL,
    cropX: 0,
    cropY: 0,
    cropW: 1,
    cropH: 1,
    ...overrides,
    hsl: overrides?.hsl
      ? {
          ...createDefaultHslAdjustments(),
          ...overrides.hsl,
        }
      : createDefaultHslAdjustments(),
  };
}

export interface SavedSubjectPoint {
  x: number;
  y: number;
  label: 0 | 1;
}

export interface FilmParams {
  // Stage 1: Recipe / Color Look parameters (Fujifilm X-Processor 5)
  recipeEnabled: boolean;
  exposureEv: number; // -3.0 .. +3.0 EV (recipe exposure)
  dynamicRange: DynamicRangeMode;
  highlightTone: number; // -2.0 .. +4.0 (0.5 step, Fuji polarity)
  shadowTone: number; // -2.0 .. +4.0 (0.5 step, Fuji polarity)
  color: number; // -4 .. +4 (Vibrance / Fuji Color)
  colorChromeEffect: EffectStrength;
  colorChromeBlue: EffectStrength;
  wbMode: WhiteBalanceMode;
  wbKelvin: number; // 2500K .. 10000K (100K step)
  wbShiftRed: number; // -9 .. +9
  wbShiftBlue: number; // -9 .. +9
  wbWhiteR: number;
  wbWhiteG: number;
  wbWhiteB: number;
  wbAmbR: number;
  wbAmbG: number;
  wbAmbB: number;
  clarity: number; // -5 .. +5
  sharpness: number; // -4 .. +4
  noiseReduction: number; // -4 .. +4
  grain: GrainMode;
  grainSize: GrainSizeMode;
  lutStrength: number; // 0.0 .. 1.0 (Preset / Recipe Amount)
  lutExpectsSrgb: boolean;
  inputIsSrgb: boolean;
  showOriginal: boolean;
  // Stage 2: Independent Lightroom photo-editing adjustments
  lightroom: LightroomAdjustments;
  // Stage 3: Lightroom-style multi-layer local masks (up to 8 independent masks)
  masks?: LocalMaskLayer[];
  // Legacy subject/background exposure fields (kept for backward compatibility with old saved photos)
  subjectExposureEv?: number; // -2.0 .. +2.0 EV
  backgroundExposureEv?: number; // -2.0 .. +2.0 EV
  subjectPoints?: SavedSubjectPoint[];
  subjectAutoMask?: boolean;
}

export const DEFAULT_FILM_PARAMS: FilmParams = {
  recipeEnabled: true,
  exposureEv: 0.0,
  dynamicRange: DynamicRangeMode.DR100,
  highlightTone: 0.0,
  shadowTone: 0.0,
  color: 0.0,
  colorChromeEffect: EffectStrength.OFF,
  colorChromeBlue: EffectStrength.OFF,
  wbMode: WhiteBalanceMode.AUTO,
  wbKelvin: 5500,
  wbShiftRed: 0,
  wbShiftBlue: 0,
  wbWhiteR: 1.0,
  wbWhiteG: 1.0,
  wbWhiteB: 1.0,
  wbAmbR: 1.0,
  wbAmbG: 1.0,
  wbAmbB: 1.0,
  clarity: 0.0,
  sharpness: 0.0,
  noiseReduction: 0.0,
  grain: GrainMode.OFF,
  grainSize: GrainSizeMode.SMALL,
  lutStrength: 1.0,
  lutExpectsSrgb: true,
  inputIsSrgb: false,
  showOriginal: false,
  lightroom: createDefaultLightroomAdjustments(),
};

export function createFilmParams(overrides?: Partial<FilmParams>): FilmParams {
  return {
    ...DEFAULT_FILM_PARAMS,
    ...overrides,
    lightroom: createDefaultLightroomAdjustments(overrides?.lightroom),
  };
}

// =========================================================================
// 2. Fujifilm Film Stocks & 3D LUT Entries
// =========================================================================

export const FilmStockId = {
  PROVIA: 'PROVIA',
  VELVIA: 'VELVIA',
  ASTIA: 'ASTIA',
  CLASSIC_CHROME: 'CLASSIC_CHROME',
  CLASSIC_NEG: 'CLASSIC_NEG',
  NOSTALGIC_NEG: 'NOSTALGIC_NEG',
  REALA_ACE: 'REALA_ACE',
  ETERNA: 'ETERNA',
  PRO_NEG_HI: 'PRO_NEG_HI',
  PRO_NEG_STD: 'PRO_NEG_STD',
  BLEACH_BYPASS: 'BLEACH_BYPASS',
} as const;
export type FilmStockId = (typeof FilmStockId)[keyof typeof FilmStockId];

export interface FilmStockMeta {
  displayName: string;
  canisterTitle: string;
  canisterCode: string;
  lutFileName: string;
  canisterAssetName: string;
  sortOrder: number;
}

export const FILM_STOCK_META: Record<FilmStockId, FilmStockMeta> = {
  [FilmStockId.PROVIA]: {
    displayName: 'Provia',
    canisterTitle: 'PROVIA',
    canisterCode: '100F',
    lutFileName: 'provia_provia_sRGB.cube',
    canisterAssetName: 'film_provia.png',
    sortOrder: 0,
  },
  [FilmStockId.VELVIA]: {
    displayName: 'Velvia',
    canisterTitle: 'VELVIA',
    canisterCode: 'RVP 50',
    lutFileName: 'velvia_sRGB.cube',
    canisterAssetName: 'film_velvia.png',
    sortOrder: 1,
  },
  [FilmStockId.ASTIA]: {
    displayName: 'Astia',
    canisterTitle: 'ASTIA',
    canisterCode: '100F',
    lutFileName: 'astia_sRGB.cube',
    canisterAssetName: 'film_astia.png',
    sortOrder: 2,
  },
  [FilmStockId.CLASSIC_CHROME]: {
    displayName: 'Classic Chrome',
    canisterTitle: 'CHROME',
    canisterCode: 'CC 400',
    lutFileName: 'classic chrome_sRGB.cube',
    canisterAssetName: 'film_classic_chrome.png',
    sortOrder: 3,
  },
  [FilmStockId.CLASSIC_NEG]: {
    displayName: 'Classic Neg.',
    canisterTitle: 'C.NEG',
    canisterCode: '135-36',
    lutFileName: 'classic neg_sRGB.cube',
    canisterAssetName: 'film_classic_neg.png',
    sortOrder: 4,
  },
  [FilmStockId.NOSTALGIC_NEG]: {
    displayName: 'Nostalgic Neg.',
    canisterTitle: 'N.NEG',
    canisterCode: '160S',
    lutFileName: 'nostalgic neg_sRGB.cube',
    canisterAssetName: 'film_nostalgic_neg.png',
    sortOrder: 5,
  },
  [FilmStockId.REALA_ACE]: {
    displayName: 'Reala Ace',
    canisterTitle: 'REALA',
    canisterCode: 'ACE',
    lutFileName: 'reala ace_sRGB.cube',
    canisterAssetName: 'film_reala_ace.png',
    sortOrder: 6,
  },
  [FilmStockId.ETERNA]: {
    displayName: 'Eterna',
    canisterTitle: 'ETERNA',
    canisterCode: '250D',
    lutFileName: 'eterna_sRGB.cube',
    canisterAssetName: 'film_eterna.png',
    sortOrder: 7,
  },
  [FilmStockId.PRO_NEG_HI]: {
    displayName: 'Pro Neg. Hi',
    canisterTitle: 'PRO HI',
    canisterCode: '160H',
    lutFileName: 'pro neg hi_sRGB.cube',
    canisterAssetName: 'film_pro_neg_hi.png',
    sortOrder: 8,
  },
  [FilmStockId.PRO_NEG_STD]: {
    displayName: 'Pro Neg. Std',
    canisterTitle: 'PRO STD',
    canisterCode: '160NS',
    lutFileName: 'pro neg std_sRGB.cube',
    canisterAssetName: 'film_pro_neg_std.png',
    sortOrder: 9,
  },
  [FilmStockId.BLEACH_BYPASS]: {
    displayName: 'Bleach Bypass',
    canisterTitle: 'BLEACH',
    canisterCode: 'ET-BB',
    lutFileName: 'bleach bypass_sRGB.cube',
    canisterAssetName: 'film_bleach_bypass.png',
    sortOrder: 10,
  },
};

export const ORDERED_FILM_STOCKS: readonly FilmStockId[] = (
  Object.keys(FILM_STOCK_META) as FilmStockId[]
).sort((a, b) => FILM_STOCK_META[a].sortOrder - FILM_STOCK_META[b].sortOrder);

export interface LutEntry {
  stockId: FilmStockId;
  displayName: string;
  assetPath: string;
}

export interface CubeLutInfo {
  name: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  isLinearInputDefault: boolean;
}

export interface RawDecodeInfo {
  handle: string;
  width: number;
  height: number;
  cameraModel: string;
  iso: number;
  shutter: number;
  aperture: number;
  focalLength: number;
  dynamicRange: number;
  wbWhiteR: number;
  wbWhiteG: number;
  wbWhiteB: number;
  wbAmbR: number;
  wbAmbG: number;
  wbAmbB: number;
  exifSummary: string;
  megapixelsText: string;
  isSrgbSource?: boolean;
}

export interface EditorViewport {
  zoom: number;
  panX: number;
  panY: number;
}
