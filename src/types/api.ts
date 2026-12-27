import type {
  CropAspectRatio,
  DynamicRangeMode,
  EffectStrength,
  FilmStockId,
  GrainMode,
  GrainSizeMode,
  WhiteBalanceMode,
} from './film';
import type { PhotoSource } from './darkroom';

export interface HealthResponse {
  status: string;
  database: string;
  timestamp: string;
}

export interface GoogleAuthConfigResponse {
  clientId: string;
  pickerAppId?: string;
  scopes: string[];
  driveRootFolderName: string;
  supportsOfflineDrive?: boolean;
}

export interface DriveTokenResponse {
  accessToken: string;
  expiresAt: string;
  expiresInSeconds: number;
}

export interface DisconnectDriveResponse {
  disconnected?: boolean;
  driveConnected?: boolean;
  user?: AuthUser;
}

export interface DriveImportRequest {
  sourceFileId: string;
  fileName?: string;
}

export interface DriveImportResponse {
  driveFileId: string;
  sourceFileId: string;
  folderId: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  downloadPath: string;
}

export interface AuthUser {
  id: string;
  googleId: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  driveRootFolderId: string | null;
  driveOriginalsFolderId: string | null;
  driveThumbnailsFolderId: string | null;
  driveConnected?: boolean;
  storageUsedBytes: number | string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSessionResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken?: string;
}

export interface DriveFoldersResponse {
  rootFolderId: string;
  originalsFolderId: string;
  thumbnailsFolderId: string;
}

export interface DriveQuotaResponse {
  limitBytes: number | string | null;
  usageBytes: number | string;
  usageInDriveBytes: number | string;
  usageInDriveTrashBytes: number | string;
  unlimited: boolean;
  nc41UsedBytes: number | string;
}

export type UploadPurpose =
  | 'original'
  | 'thumbnail'
  | 'retouch'
  | 'subject_mask';

export interface UploadSessionRequest {
  purpose: UploadPurpose;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
}

export interface UploadSessionResponse {
  uploadUrl: string;
  folderId: string;
  purpose: UploadPurpose;
  fileName: string;
  mimeType: string;
}

export interface RecipePayload {
  id?: string;
  name: string;
  filmStock: FilmStockId;
  includeExposure?: boolean;
  exposureEv?: number;
  dynamicRange?: DynamicRangeMode;
  highlightTone?: number;
  shadowTone?: number;
  color?: number;
  colorChromeEffect?: EffectStrength;
  colorChromeBlue?: EffectStrength;
  wbMode?: WhiteBalanceMode;
  wbKelvin?: number;
  wbShiftRed?: number;
  wbShiftBlue?: number;
  clarity?: number;
  sharpness?: number;
  noiseReduction?: number;
  grain?: GrainMode;
  grainSize?: GrainSizeMode;
}

export interface ApiRecipe {
  id: string;
  userId?: string;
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
  createdAt: string | number;
  updatedAt?: string | number;
}

export interface RecipesSyncResponse {
  syncedCount: number;
  recipes: ApiRecipe[];
}

export interface ApiPhotoParams {
  exposure: number;
  dynamicRange?: DynamicRangeMode;
  tone: {
    highlight: number;
    shadow: number;
    recipeEnabled?: boolean;
    lrLight?: Record<string, number>;
    lrColor?: Record<string, number | boolean>;
    lrHsl?: Record<string, string>;
    lrEffects?: Record<string, number>;
    lrDetail?: Record<string, number>;
    lrCrop?: Record<string, number | boolean | CropAspectRatio>;
  };
  color: number;
  colorChromeEffect?: EffectStrength;
  colorChromeBlue?: EffectStrength;
  wb: {
    mode: WhiteBalanceMode;
    kelvin: number;
    shiftRed: number;
    shiftBlue: number;
  };
  wbWhiteR: number;
  wbWhiteG: number;
  wbWhiteB: number;
  wbAmbR: number;
  wbAmbG: number;
  wbAmbB: number;
  clarity: number;
  sharpness: number;
  noiseReduction: number;
  grain: GrainMode;
  grainSize: GrainSizeMode;
  lutStrength: number;
  lutExpectsSrgb: boolean;
  subjectExposureEv?: number;
  backgroundExposureEv?: number;
  subjectPoints?: Array<{ x: number; y: number; label: 0 | 1 }>;
  subjectAutoMask?: boolean;
}

export interface ApiEditHistorySnapshot {
  filmStock: FilmStockId;
  params: ApiPhotoParams;
  activeRecipeId: string | null;
  activeCommunityRecipe: { id: string; name: string } | null;
}

export interface ApiPhotoEditHistory {
  past: ApiEditHistorySnapshot[];
  future: ApiEditHistorySnapshot[];
}

export interface ApiPhotoEdit {
  id: string;
  userId: string;
  displayName: string;
  exifSummary: string;
  megapixelsText: string;
  filmStock: FilmStockId;
  params: Record<string, unknown>;
  activeRecipeId: string | null;
  source: PhotoSource;
  originalDriveFileId: string;
  originalFileName: string;
  originalMimeType: string;
  originalSizeBytes: number | string;
  originalContentPath: string;
  thumbnailDriveFileId: string | null;
  thumbnailMimeType: string | null;
  thumbnailSizeBytes: number | string | null;
  thumbnailContentPath: string | null;
  retouchDriveFileId?: string | null;
  retouchMimeType?: string | null;
  retouchSizeBytes?: number | string | null;
  retouchContentPath?: string | null;
  subjectMaskDriveFileId?: string | null;
  subjectMaskMimeType?: string | null;
  subjectMaskSizeBytes?: number | string | null;
  subjectMaskContentPath?: string | null;
  editHistory?: ApiPhotoEditHistory | null;
  createdAt: string | number;
  updatedAt: string | number;
}

export interface PhotosListResponse {
  items: ApiPhotoEdit[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface CreatePhotoRequest {
  displayName: string;
  exifSummary: string;
  megapixelsText: string;
  filmStock: FilmStockId;
  params: ApiPhotoParams;
  activeRecipeId: string | null;
  source: PhotoSource;
  originalDriveFileId: string;
  originalFileName: string;
  originalMimeType: string;
  originalSizeBytes: number;
  thumbnailDriveFileId?: string | null;
  thumbnailMimeType?: string | null;
  thumbnailSizeBytes?: number | null;
  retouchDriveFileId?: string | null;
  retouchMimeType?: string | null;
  retouchSizeBytes?: number | null;
  subjectMaskDriveFileId?: string | null;
  subjectMaskMimeType?: string | null;
  subjectMaskSizeBytes?: number | null;
}

export interface UpdatePhotoRequest {
  displayName?: string;
  filmStock?: FilmStockId;
  params?: ApiPhotoParams;
  activeRecipeId?: string | null;
  thumbnailDriveFileId?: string | null;
  thumbnailMimeType?: string | null;
  thumbnailSizeBytes?: number | null;
  confirmReplaceThumbnail?: boolean;
  retouchDriveFileId?: string | null;
  retouchMimeType?: string | null;
  retouchSizeBytes?: number | null;
  subjectMaskDriveFileId?: string | null;
  subjectMaskMimeType?: string | null;
  subjectMaskSizeBytes?: number | null;
  editHistory?: ApiPhotoEditHistory | null;
}

// =========================================================================
// Community Recipes API Types
// =========================================================================

export const CommunityRecipeSource = {
  FUJIXWEEKLY: 'FUJIXWEEKLY',
  FUJISTYLE: 'FUJISTYLE',
  COMMUNITY: 'COMMUNITY',
} as const;
export type CommunityRecipeSource =
  (typeof CommunityRecipeSource)[keyof typeof CommunityRecipeSource];

export type CommunityRecipeSort =
  | 'popular'
  | 'source_likes'
  | 'newest'
  | 'name';

export interface CommunityRecipeFacetItem {
  value: string;
  label?: string;
  count: number;
}

export interface CommunityRecipeFiltersResponse {
  sources: CommunityRecipeFacetItem[];
  filmStocks: CommunityRecipeFacetItem[];
  sensors: CommunityRecipeFacetItem[];
  lightings: CommunityRecipeFacetItem[];
  tags: CommunityRecipeFacetItem[];
}

export interface ApiCommunityRecipe {
  id: string;
  slug: string;
  name: string;
  summary: string | null;
  source: CommunityRecipeSource | string;
  sourceName: string;
  sourceUrl: string | null;
  authorName: string;
  submittedByUserId: string | null;
  sensor: string | null;
  cameraModel: string | null;
  lighting: string | null;
  tags: string[];
  featured: boolean;
  saveCount: number;
  sourceLikesCount: number;

  // Fujifilm simulation parameters (compatible with CustomRecipe)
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

  // Original camera notes (e.g. WB preset converted to Kelvin)
  sourceWbLabel: string | null;
  sourceDynamicRangeLabel: string | null;
  sourceExposureNote: string | null;
  sourceIsoNote: string | null;
  previewImageUrl: string | null;
  previewThumbUrl: string | null;

  createdAt: string | number;
  updatedAt?: string | number;
}

export interface CommunityRecipesListQuery {
  q?: string;
  source?: string;
  filmStock?: FilmStockId | '';
  sensor?: string;
  lighting?: string;
  tag?: string;
  sort?: CommunityRecipeSort;
  featured?: boolean;
  page?: number;
  limit?: number;
}

export interface CommunityRecipesListResponse {
  items: ApiCommunityRecipe[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface SaveCommunityRecipeResponse {
  recipe: ApiRecipe;
  saveCount?: number;
  communityRecipeId?: string;
}

export interface PublishFromCustomRecipeRequest {
  name?: string;
  summary?: string;
  sensor?: string;
  cameraModel?: string;
  lighting?: string;
  tags?: string[];
  authorName?: string;
  sourceWbLabel?: string;
  sourceDynamicRangeLabel?: string;
  sourceExposureNote?: string;
  sourceIsoNote?: string;
}

export interface CreateCommunityRecipeRequest extends RecipePayload {
  summary?: string;
  sensor?: string;
  cameraModel?: string;
  lighting?: string;
  tags?: string[];
  authorName?: string;
  sourceWbLabel?: string;
  sourceDynamicRangeLabel?: string;
  sourceExposureNote?: string;
  sourceIsoNote?: string;
}

// =========================================================================
// Admin Community Recipes API Types
// =========================================================================

export const CommunityRecipeStatus = {
  PUBLISHED: 'PUBLISHED',
  PENDING: 'PENDING',
  ARCHIVED: 'ARCHIVED',
} as const;
export type CommunityRecipeStatus =
  (typeof CommunityRecipeStatus)[keyof typeof CommunityRecipeStatus];

export interface AdminCommunityRecipe extends ApiCommunityRecipe {
  status: CommunityRecipeStatus;
  slug: string;
}

export interface AdminLoginResponse {
  accessToken: string;
  expiresInSeconds: number;
  admin: {
    username: string;
    role: 'admin';
  };
}

export interface AdminCommunityRecipesQuery extends CommunityRecipesListQuery {
  status?: CommunityRecipeStatus | '';
}

export interface AdminCommunityRecipesStats {
  total: number;
  published: number;
  pending: number;
  archived: number;
  featured: number;
}

export interface AdminCommunityRecipesResponse {
  items: AdminCommunityRecipe[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  stats: AdminCommunityRecipesStats;
}

export interface AdminCreateCommunityRecipeRequest
  extends CreateCommunityRecipeRequest {
  source?: CommunityRecipeSource;
  sourceName?: string;
  sourceUrl?: string;
  status?: CommunityRecipeStatus;
  featured?: boolean;
  sourceLikesCount?: number;
}

export type AdminUpdateCommunityRecipeRequest =
  Partial<AdminCreateCommunityRecipeRequest>;

// =========================================================================
// Vision (Modal.com BiRefNet + SAM 2.1 Subject Mask AI)
// =========================================================================

export interface VisionBoundingBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VisionWarmupResponse {
  ok: boolean;
  status: string;
}

export interface VisionEncodeOptions {
  restorePoints?: Array<{ x: number; y: number; label: 0 | 1 }>;
  useAutoMaskBase?: boolean;
  preferWholeObject?: boolean;
}

export interface VisionEncodeResponse {
  embeddingId: string;
  width: number;
  height: number;
  maskPngBase64: string;
  score: number;
  bbox: VisionBoundingBox | null;
  encodeMs: number;
  decodeMs: number;
  usedAutoMask: boolean;
}

export interface VisionDecodeRequest {
  embeddingId: string;
  points: Array<{ x: number; y: number; label: 0 | 1 }>;
  preferWholeObject?: boolean;
  useAutoMaskBase?: boolean;
}

export interface VisionDecodeResponse {
  embeddingId: string;
  width: number;
  height: number;
  maskPngBase64: string;
  score: number;
  bbox: VisionBoundingBox | null;
  decodeMs: number;
  usedAutoMask: boolean;
}

export type VisionInpaintMode = 'fast' | 'generative';

export interface VisionInpaintOptions {
  mode?: VisionInpaintMode;
  dilatePx?: number;
  featherPx?: number;
  prompt?: string;
}

export interface VisionInpaintResponse {
  x: number;
  y: number;
  width: number;
  height: number;
  imageWidth: number;
  imageHeight: number;
  patchPngBase64: string;
  inpaintMs: number;
}

