import type {
  DynamicRangeMode,
  EffectStrength,
  FilmParams,
  FilmStockId,
  GrainMode,
  GrainSizeMode,
  WhiteBalanceMode,
} from './film';

export interface CustomRecipe {
  id: string;
  name: string;
  filmStock: FilmStockId;
  includeExposure: boolean;
  exposureEv: number;
  dynamicRange: DynamicRangeMode;
  highlightTone: number;
  shadowTone: number;
  color: number;
  colorChromeEffect: EffectStrength;
  colorChromeBlue: EffectStrength;
  wbMode: WhiteBalanceMode;
  wbKelvin: number;
  wbShiftRed: number;
  wbShiftBlue: number;
  clarity: number;
  sharpness: number;
  noiseReduction: number;
  grain: GrainMode;
  grainSize: GrainSizeMode;
  createdAt: number;
}

export const PhotoSource = {
  CAMERA: 'CAMERA',
  IMPORTED: 'IMPORTED',
} as const;
export type PhotoSource = (typeof PhotoSource)[keyof typeof PhotoSource];

export interface RecentEdit {
  id: string;
  rawFileKey: string;
  thumbnailKey: string;
  displayName: string;
  exifSummary: string;
  megapixelsText: string;
  filmStock: FilmStockId;
  params: FilmParams;
  activeRecipeId: string | null;
  source: PhotoSource;
  createdAt: number;
  updatedAt: number;
}
