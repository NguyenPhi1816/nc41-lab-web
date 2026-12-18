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
  [EffectStrength.OFF]: { label: 'Off', code: 0 },
  [EffectStrength.WEAK]: { label: 'Weak', code: 1 },
  [EffectStrength.STRONG]: { label: 'Strong', code: 2 },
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
  [GrainMode.OFF]: { label: 'Off', code: 0 },
  [GrainMode.WEAK]: { label: 'Weak', code: 1 },
  [GrainMode.STRONG]: { label: 'Strong', code: 2 },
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
  [GrainSizeMode.SMALL]: { label: 'Small', code: 0 },
  [GrainSizeMode.LARGE]: { label: 'Large', code: 1 },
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
  [WhiteBalanceMode.AUTO]: { shortLabel: 'Auto', fullLabel: 'Auto', code: 0 },
  [WhiteBalanceMode.WHITE_PRIORITY]: {
    shortLabel: 'White',
    fullLabel: 'White Priority',
    code: 1,
  },
  [WhiteBalanceMode.AMBIANCE_PRIORITY]: {
    shortLabel: 'Amb.',
    fullLabel: 'Ambiance Priority',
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

export interface FilmParams {
  exposureEv: number; // -3.0 .. +3.0 EV (1/3 EV detents)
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
  lutStrength: number;
  lutExpectsSrgb: boolean;
  inputIsSrgb: boolean;
  showOriginal: boolean;
}

export const DEFAULT_FILM_PARAMS: FilmParams = {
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
};

export function createFilmParams(overrides?: Partial<FilmParams>): FilmParams {
  return {
    ...DEFAULT_FILM_PARAMS,
    ...overrides,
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
