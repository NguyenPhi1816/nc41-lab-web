import { create } from 'zustand';

import { nc41WebEngine } from '@/engine/nc41WebEngine';
import type { RetouchLayerBuffer } from '@/engine/retouchLayer.types';
import type { SubjectMaskBuffer } from '@/engine/subjectMask.types';
import {
  loadGooglePickerApi,
  openGoogleDrivePicker,
} from '@/services/googlePicker';
import {
  ApiError,
  filmParamsToApiParams,
  inferPhotoMimeType,
  isDriveAccessAvailable,
  mapApiPhotoToRecentEdit,
  mapApiRecipeToCustomRecipe,
  mapCustomRecipeToPayload,
  nc41ApiClient,
  photoEditHistoryToApiHistory,
} from '@/services/nc41ApiClient';
import {
  createRecipeFromParams,
  updateRecipeFromParams,
  webDarkroomStorage,
} from '@/storage/webDarkroomStorage';
import { useAuthStore } from '@/store/useAuthStore';
import {
  ensureServerReady,
  runWithServerReady,
} from '@/store/useBackendStore';
import type { DriveImportResponse } from '@/types/api';
import {
  PhotoSource,
  type CustomRecipe,
  type PhotoEditHistory,
  type RecentEdit,
} from '@/types/darkroom';
import {
  createFilmParams,
  DynamicRangeMode,
  FILM_STOCK_META,
  FilmStockId,
  type FilmParams,
  type LutEntry,
} from '@/types/film';
import {
  applyRecipeToFilmParams,
  generateUuid,
  getOfficialLutEntries,
} from '@/utils/formatters';
import { isRawFileName, RAW_UNSUPPORTED_MESSAGE } from '@/utils/rawFiles';
import {
  decodeRetouchLayerPngBlob,
  encodeRetouchLayerToPngBlob,
  retouchLayerStorageKey,
} from '@/utils/retouchLayerCodec';
import {
  decodeMaskPngBlob,
  encodeMaskToPngBlob,
  subjectMaskStorageKey,
} from '@/utils/subjectMaskCodec';
import {
  buildExportFilename,
  downloadBlob,
  shareOrDownloadFiles,
} from '@/utils/webFileIo';

export type HomeTab = 'DARKROOM' | 'RECIPES';

export interface SavedEditorBaseline {
  hasSavedVersion: boolean;
  filmStock: FilmStockId;
  lutAssetPath: string | null;
  lutExpectsSrgb: boolean;
  activeRecipeId: string | null;
  params: FilmParams;
}

export interface ActiveEditorSession {
  recentId: string | null;
  rawFileKey: string | null;
  displayName: string;
  exifText: string;
  megapixelsText: string;
  filmStock: FilmStockId;
  lutAssetPath: string | null;
  lutExpectsSrgb: boolean;
  activeRecipeId: string | null;
  params: FilmParams;
  zoomScale: number;
  panX: number;
  panY: number;
  isComparingToggle: boolean;
  hasImage: boolean;
  hasUnsavedThumbChanges: boolean;
  savedBaseline: SavedEditorBaseline | null;
  imageWidth: number;
  imageHeight: number;
}

export interface UploadProgressState {
  active: boolean;
  stage: string;
  percent: number;
}

export interface ExportProgressState {
  active: boolean;
  stage: string;
  percent: number;
}

export type DriveImportItemStep =
  | 'queued'
  | 'copying'
  | 'processing'
  | 'done'
  | 'error';

export interface DriveImportItem {
  id: string;
  sourceFileId: string;
  fileName: string;
  fileSizeBytes?: number;
  step: DriveImportItemStep;
  subStatus?: string;
  error?: string;
  errorCode?: number;
  importedMeta?: DriveImportResponse;
  createdPhotoId?: string;
  exifSummary?: string;
  megapixelsText?: string;
}

export interface DriveImportSessionState {
  open: boolean;
  minimized: boolean;
  isRunning: boolean;
  needsGoogleReauth: boolean;
  recipeToApply: CustomRecipe | null;
  openFirstInEditor: boolean;
  items: DriveImportItem[];
  lastCreatedPhotoId: string | null;
}

export interface PhotosPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export type DriveConfirmRequest =
  | {
      type: 'DELETE_PHOTOS';
      targets: RecentEdit[];
      onConfirmed?: () => void;
    }
  | {
      type: 'CLEAR_ALL_PHOTOS';
      count: number;
      sampleNames: string[];
      onConfirmed?: () => void;
    };

const DEFAULT_EDITOR_SESSION: ActiveEditorSession = {
  recentId: null,
  rawFileKey: null,
  displayName: 'photo.raf',
  exifText: 'NO IMAGE',
  megapixelsText: '24MP',
  filmStock: FilmStockId.CLASSIC_NEG,
  lutAssetPath: null,
  lutExpectsSrgb: true,
  activeRecipeId: null,
  params: createFilmParams({ recipeEnabled: false }),
  zoomScale: 1,
  panX: 0,
  panY: 0,
  isComparingToggle: false,
  hasImage: false,
  hasUnsavedThumbChanges: false,
  savedBaseline: null,
  imageWidth: 0,
  imageHeight: 0,
};

const LEGACY_GUEST_RECIPE_STORAGE_KEYS = [
  'nc41_guest_recipes',
  'nc41_recipes',
  'nc41_custom_recipes',
];

function readLegacyLocalStorageGuestRecipes(): CustomRecipe[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  const collected: CustomRecipe[] = [];
  const seenIds = new Set<string>();
  for (const key of LEGACY_GUEST_RECIPE_STORAGE_KEYS) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) continue;
      for (const item of parsed) {
        if (
          item &&
          typeof item === 'object' &&
          'name' in item &&
          'filmStock' in item
        ) {
          const rec = item as CustomRecipe;
          const id = rec.id || generateUuid();
          if (!seenIds.has(id)) {
            seenIds.add(id);
            collected.push({ ...rec, id });
          }
        }
      }
    } catch {
      // Ignore malformed legacy localStorage data
    }
  }
  return collected;
}

function clearLegacyLocalStorageGuestRecipes(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  for (const key of LEGACY_GUEST_RECIPE_STORAGE_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

interface DarkroomStoreState {
  initialized: boolean;
  recipes: CustomRecipe[];
  recentEdits: RecentEdit[];
  photosMeta: PhotosPaginationMeta;
  isSyncingCloud: boolean;
  isLoadingMorePhotos: boolean;
  uploadProgress: UploadProgressState | null;
  exportProgress: ExportProgressState | null;
  driveImport: DriveImportSessionState | null;
  pendingDriveConfirm: DriveConfirmRequest | null;
  officialLuts: LutEntry[];
  cacheSizeMb: number;
  busyMessage: string | null;
  toastMessage: string | null;
  toastVersion: number;
  activeHomeTab: HomeTab;
  pendingRecipeToApply: CustomRecipe | null;
  hasPreImageEdits: boolean;
  editingRecipeId: string | null;
  viewerPhotoId: string | null;
  viewerPhotoListIds: string[] | null;
  activeEditorSession: ActiveEditorSession;

  hydrate: () => Promise<void>;
  syncAfterLogin: (options?: { syncGuestRecipes?: boolean }) => Promise<void>;
  syncFromCloud: () => Promise<void>;
  loadMoreCloudPhotos: () => Promise<void>;
  resetToGuestView: () => Promise<void>;
  uploadLocalEditToCloud: (editId: string) => Promise<boolean>;

  setActiveHomeTab: (tab: HomeTab) => void;
  setPendingRecipeToApply: (recipe: CustomRecipe | null) => void;
  prepareEmptyEditor: (recipeToApply?: CustomRecipe | null) => void;
  setEditingRecipeId: (id: string | null) => void;
  setViewerTarget: (photoId: string | null, listIds?: string[] | null) => void;
  showToast: (message: string) => void;
  clearToast: () => void;

  // Drive confirmation modal controls
  requestDeleteRecentEdits: (
    targets: RecentEdit[],
    onConfirmed?: () => void
  ) => void;
  requestClearAllCloudPhotos: (onConfirmed?: () => void) => void;
  confirmPendingDriveAction: () => Promise<void>;
  cancelPendingDriveAction: () => Promise<void>;

  // Editor actions
  openFileInEditor: (
    file: File,
    recipeToApply?: CustomRecipe | null
  ) => Promise<boolean>;
  startGoogleDriveImport: (options?: {
    recipeToApply?: CustomRecipe | null;
    openFirstInEditor?: boolean;
  }) => Promise<boolean>;
  retryFailedDriveImports: () => Promise<void>;
  reauthAndResumeDriveImport: () => Promise<void>;
  setDriveImportMinimized: (minimized: boolean) => void;
  closeDriveImportSheet: () => void;
  openRecentInEditor: (
    edit: RecentEdit,
    recipeToApply?: CustomRecipe | null
  ) => Promise<boolean>;
  selectEditorFilm: (entry: LutEntry) => Promise<void>;
  applyRecipeToActiveEditor: (
    recipe: CustomRecipe
  ) => Promise<'applied' | 'prepared'>;
  applyEditorParams: (nextParams: FilmParams, markThumbDirty?: boolean) => void;
  setEditorActiveRecipeId: (recipeId: string | null) => void;
  previewEditorParams: (nextParams: FilmParams) => void;
  resetEditorParams: () => void;
  setEditorComparingToggle: (active: boolean) => void;
  setEditorViewport: (zoom: number, panX: number, panY: number) => void;
  previewEditorViewport: (
    zoom: number,
    panX: number,
    panY: number
  ) => { zoom: number; panX: number; panY: number };
  saveEditorProgress: (
    editHistory?: PhotoEditHistory | null
  ) => Promise<boolean>;
  discardEditorChanges: () => Promise<void>;
  leaveEditor: () => Promise<void>;
  exportEditorFullRes: (
    savedRecipeLabel?: string | null,
    quality?: number
  ) => Promise<void>;

  // Recipe actions
  saveOrUpdateRecipe: (options: {
    name: string;
    filmStock?: FilmStockId;
    params?: FilmParams;
    includeExposure: boolean;
    updateRecipeId?: string | null;
    linkToEditor?: boolean;
  }) => Promise<{ recipe: CustomRecipe; slotTag: string; updated: boolean }>;
  saveFullRecipe: (
    recipe: CustomRecipe,
    existingId?: string | null
  ) => Promise<number>;
  upsertSavedCustomRecipe: (recipe: CustomRecipe) => Promise<number>;
  renameRecipe: (recipeId: string, newName: string) => Promise<void>;
  duplicateRecipe: (recipe: CustomRecipe) => Promise<void>;
  deleteRecipe: (recipeId: string) => Promise<void>;
  saveRecipeFromViewerPhoto: (edit: RecentEdit, name: string) => Promise<void>;

  // Recent photo actions
  deleteRecentEdits: (targets: RecentEdit[]) => Promise<void>;
  shareRecentPhotos: (targets: RecentEdit[]) => Promise<void>;
  exportRecentPhotosBatch: (targets: RecentEdit[]) => Promise<void>;
  clearRecentCache: () => Promise<void>;
}

const viewerPreviewJobs = new Map<string, Promise<string | null>>();
let activeCloudSyncPromise: Promise<void> | null = null;

async function createFallbackRawThumbnail(
  fileName: string
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 540;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#121212';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#262626';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32);

    const ext = fileName.includes('.')
      ? fileName.slice(fileName.lastIndexOf('.') + 1).toUpperCase()
      : 'RAW';

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 28px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ext, canvas.width / 2, canvas.height / 2 - 14);

    ctx.fillStyle = '#8A8A8A';
    ctx.font = '500 14px monospace';
    const label =
      fileName.length > 32 ? `${fileName.slice(0, 29)}...` : fileName;
    ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 22);

    return await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.85);
    });
  } catch {
    return null;
  }
}

function extractBackendMessage(err: ApiError): string | null {
  if (err.details && typeof err.details === 'object') {
    const raw = (err.details as { message?: unknown }).message;
    if (Array.isArray(raw)) {
      const joined = raw
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim())
        .join('; ');
      if (joined) return joined;
    } else if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw.trim();
    }
  }
  const direct = err.message?.trim();
  if (direct && !/^HTTP\s+\d{3}(\s|$)/i.test(direct)) {
    return direct;
  }
  return null;
}

function formatDriveImportError(err: unknown): {
  code?: number;
  isAuthExpired: boolean;
  message: string;
} {
  if (err instanceof ApiError) {
    if (err.status === 400) {
      return {
        code: 400,
        isAuthExpired: false,
        message:
          extractBackendMessage(err) ||
          'Tệp không được hỗ trợ. Chỉ chấp nhận tệp ảnh RAW (.RAF, .DNG, .CR2, .CR3, .NEF, .ARW, .ORF, .RW2...).',
      };
    }
    if (err.status === 401 || err.isDriveAuthError) {
      return {
        code: 401,
        isAuthExpired: true,
        message:
          'Phiên Google Drive đã hết hạn. Vui lòng đăng nhập lại Google để làm mới phiên.',
      };
    }
    if (err.status === 403) {
      return {
        code: 403,
        isAuthExpired: false,
        message:
          'File bị chủ sở hữu tắt quyền sao chép hoặc không đủ quyền truy cập.',
      };
    }
    if (err.status === 413 || err.status === 507) {
      return {
        code: 413,
        isAuthExpired: false,
        message:
          'File vượt quá 250 MB hoặc Google Drive đã hết dung lượng trống.',
      };
    }
    return {
      code: err.status,
      isAuthExpired: false,
      message: err.message || `Nhập ảnh thất bại (HTTP ${err.status}).`,
    };
  }

  if (err instanceof Error) {
    return {
      isAuthExpired: false,
      message: err.message || 'Không thể xử lý ảnh này.',
    };
  }

  return {
    isAuthExpired: false,
    message: 'Nhập ảnh thất bại.',
  };
}

async function runDriveImportQueue(
  get: () => DarkroomStoreState,
  set: (
    partial:
      | Partial<DarkroomStoreState>
      | ((state: DarkroomStoreState) => Partial<DarkroomStoreState>)
  ) => void,
  deps: {
    resolveLutEntryForStock: (stock: FilmStockId) => LutEntry | null;
    refreshCacheSize: () => Promise<void>;
    showToast: (message: string) => void;
  }
): Promise<void> {
  const updateItem = (
    itemId: string,
    patch: Partial<DriveImportItem>
  ): void => {
    set((state) => {
      if (!state.driveImport) return {};
      return {
        driveImport: {
          ...state.driveImport,
          items: state.driveImport.items.map((item) =>
            item.id === itemId ? { ...item, ...patch } : item
          ),
        },
      };
    });
  };

  let createdCountInRun = 0;
  let failedCountInRun = 0;
  let pausedForReauth = false;
  let firstCreatedEdit: RecentEdit | null = null;

  try {
    const initialSession = get().driveImport;
    if (!initialSession) return;

    const targetIds = initialSession.items
      .filter((item) => item.step === 'queued')
      .map((item) => item.id);

    for (const itemId of targetIds) {
      const latestSession = get().driveImport;
      if (!latestSession) break;
      const item = latestSession.items.find((entry) => entry.id === itemId);
      if (!item || item.step !== 'queued') continue;

      try {
        if (!isDriveAccessAvailable()) {
          throw new ApiError(
            401,
            'Phiên Google Drive đã hết hạn. Vui lòng kết nối lại Google.',
            { isDriveAuthError: true }
          );
        }

        if (!isRawFileName(item.fileName)) {
          throw new ApiError(400, RAW_UNSUPPORTED_MESSAGE);
        }

        // Step 1: Copy original into NC41 Lab/originals (skip if already copied on retry)
        let imported = item.importedMeta;
        if (!imported) {
          updateItem(itemId, {
            step: 'copying',
            subStatus: 'Đang sao chép vào NC41 Lab/originals...',
            error: undefined,
            errorCode: undefined,
          });
          imported = await nc41ApiClient.importDriveFile({
            sourceFileId: item.sourceFileId,
            fileName: item.fileName,
          });
          updateItem(itemId, {
            importedMeta: imported,
            fileName: imported.fileName || item.fileName,
            fileSizeBytes: imported.fileSizeBytes ?? item.fileSizeBytes,
          });
        }

        // Step 2: Stream copy from backend, decode EXIF & render thumbnail
        updateItem(itemId, {
          step: 'processing',
          subStatus: 'Đang tải bản sao từ Drive...',
        });

        const blob = await nc41ApiClient.fetchDriveFileBlobByPath(
          imported.downloadPath,
          imported.driveFileId
        );

        const resolvedFileName = imported.fileName || item.fileName;
        const resolvedMimeType =
          imported.mimeType || inferPhotoMimeType(resolvedFileName, blob.type);
        const importedFile = new File([blob], resolvedFileName, {
          type: resolvedMimeType,
        });

        updateItem(itemId, {
          step: 'processing',
          subStatus: 'Đang đọc EXIF & tạo thumbnail...',
        });

        const recipeToApply = latestSession.recipeToApply;
        const targetStock =
          recipeToApply?.filmStock ?? FilmStockId.CLASSIC_NEG;
        const lutEntry = deps.resolveLutEntryForStock(targetStock);
        const lutAssetPath = lutEntry?.assetPath ?? null;

        let exifSummary = 'RAW';
        let megapixelsText = 'RAW';
        let finalParams: FilmParams = recipeToApply
          ? applyRecipeToFilmParams(recipeToApply, createFilmParams())
          : createFilmParams({ recipeEnabled: false });
        let thumbBlob: Blob | null = null;

        try {
          const processed = await nc41WebEngine.decodeAndRenderThumbnail({
            file: importedFile,
            fileName: resolvedFileName,
            lutAssetPath,
            maxEdge: 540,
            halfSize: true,
            resolveParams: ({ info, lutExpectsSrgb }) => {
              const autoDr =
                info.dynamicRange >= 350
                  ? DynamicRangeMode.DR400
                  : info.dynamicRange >= 180
                    ? DynamicRangeMode.DR200
                    : DynamicRangeMode.DR100;

              const baseWithWb = createFilmParams({
                recipeEnabled: false,
                dynamicRange: autoDr,
                wbWhiteR: info.wbWhiteR,
                wbWhiteG: info.wbWhiteG,
                wbWhiteB: info.wbWhiteB,
                wbAmbR: info.wbAmbR,
                wbAmbG: info.wbAmbG,
                wbAmbB: info.wbAmbB,
                lutExpectsSrgb,
                inputIsSrgb: Boolean(info.isSrgbSource),
              });

              return recipeToApply
                ? applyRecipeToFilmParams(recipeToApply, baseWithWb)
                : baseWithWb;
            },
          });

          exifSummary = processed.info.exifSummary || 'RAW';
          megapixelsText = processed.info.megapixelsText || '24MP';
          finalParams = processed.params;
          thumbBlob = processed.thumbBlob;
        } catch {
          // If neither WASM nor embedded preview could decode this RAW file,
          // still generate a clean fallback thumbnail and save the imported original.
          thumbBlob = await createFallbackRawThumbnail(resolvedFileName);
        }

        // Step 3: Upload thumbnail ONLY (original is already in NC41 Lab/originals)
        let thumbnailDriveFileId: string | null = null;
        let thumbnailMimeType: string | null = null;
        let thumbnailSizeBytes: number | null = null;

        if (thumbBlob) {
          updateItem(itemId, {
            step: 'processing',
            subStatus: 'Đang tải thumbnail lên Drive...',
          });
          const thumbMime = thumbBlob.type || 'image/jpeg';
          const thumbSession = await nc41ApiClient.createUploadSession({
            purpose: 'thumbnail',
            fileName: `thumb_${generateUuid()}.jpg`,
            mimeType: thumbMime,
            fileSizeBytes: thumbBlob.size,
          });
          const uploadedThumb = await nc41ApiClient.uploadBlobToDriveSession(
            thumbSession.uploadUrl,
            thumbBlob,
            thumbSession.mimeType || thumbMime
          );
          thumbnailDriveFileId = uploadedThumb.id;
          thumbnailMimeType = thumbMime;
          thumbnailSizeBytes = thumbBlob.size;
        }

        // Step 4: Save library record via POST /api/v1/photos
        updateItem(itemId, {
          step: 'processing',
          subStatus: 'Đang lưu vào thư viện...',
        });

        const created = await nc41ApiClient.createPhoto(
          {
            displayName: resolvedFileName,
            exifSummary,
            megapixelsText,
            filmStock: targetStock,
            params: filmParamsToApiParams(finalParams),
            activeRecipeId: recipeToApply?.id ?? null,
            source: PhotoSource.IMPORTED,
            originalDriveFileId: imported.driveFileId,
            originalFileName: resolvedFileName,
            originalMimeType: resolvedMimeType,
            originalSizeBytes:
              Number.isFinite(imported.fileSizeBytes) &&
              imported.fileSizeBytes > 0
                ? imported.fileSizeBytes
                : importedFile.size,
            thumbnailDriveFileId,
            thumbnailMimeType,
            thumbnailSizeBytes,
          },
          { requireDriveToken: true }
        );

        const rawFileKey = `raw_${created.id}_${resolvedFileName}`;
        const thumbnailKey = `thumb_${created.id}.jpg`;

        await webDarkroomStorage.saveBinaryFile(rawFileKey, importedFile);
        if (thumbBlob) {
          await webDarkroomStorage.saveBinaryFile(thumbnailKey, thumbBlob);
        }

        const mapped = mapApiPhotoToRecentEdit(created, {
          id: created.id,
          rawFileKey,
          thumbnailKey,
          displayName: resolvedFileName,
          exifSummary,
          megapixelsText,
          filmStock: targetStock,
          params: finalParams,
          activeRecipeId: recipeToApply?.id ?? null,
          source: PhotoSource.IMPORTED,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          syncedToCloud: true,
        });

        const nextList = [
          mapped,
          ...get().recentEdits.filter((e) => e.id !== mapped.id),
        ].sort((a, b) => b.updatedAt - a.updatedAt);

        set((state) => ({
          recentEdits: nextList,
          photosMeta: {
            ...state.photosMeta,
            total: Math.max(state.photosMeta.total + 1, nextList.length),
          },
          driveImport: state.driveImport
            ? {
                ...state.driveImport,
                lastCreatedPhotoId: mapped.id,
              }
            : null,
        }));
        await webDarkroomStorage.saveRecentEdits(nextList);

        if (!firstCreatedEdit) {
          firstCreatedEdit = mapped;
        }
        createdCountInRun += 1;

        updateItem(itemId, {
          step: 'done',
          subStatus: undefined,
          createdPhotoId: mapped.id,
          exifSummary,
          megapixelsText,
          error: undefined,
          errorCode: undefined,
        });
      } catch (err) {
        const parsed = formatDriveImportError(err);
        failedCountInRun += 1;
        updateItem(itemId, {
          step: 'error',
          subStatus: undefined,
          error: parsed.message,
          errorCode: parsed.code,
        });

        if (parsed.isAuthExpired) {
          pausedForReauth = true;
          // Handle 401 inline in DriveImportSheet without stacking duplicate modals
          useAuthStore.getState().dismissDriveReauth();
          set((state) => ({
            driveImport: state.driveImport
              ? {
                  ...state.driveImport,
                  open: true,
                  minimized: false,
                  needsGoogleReauth: true,
                }
              : null,
          }));
          break;
        }
      }
    }
  } finally {
    set((state) => ({
      driveImport: state.driveImport
        ? {
            ...state.driveImport,
            isRunning: false,
          }
        : null,
    }));

    if (createdCountInRun > 0) {
      await deps.refreshCacheSize();
      void useAuthStore.getState().refreshDriveQuota();
    }

    const finalState = get().driveImport;
    if (pausedForReauth) {
      deps.showToast('Phiên Google Drive đã hết hạn. Vui lòng đăng nhập lại.');
    } else if (createdCountInRun > 0 && failedCountInRun === 0) {
      deps.showToast(
        createdCountInRun === 1
          ? 'Đã import 1 ảnh từ Google Drive'
          : `Đã import ${createdCountInRun} ảnh từ Google Drive`
      );
      if (
        finalState?.openFirstInEditor &&
        finalState.items.length === 1 &&
        firstCreatedEdit
      ) {
        set({ driveImport: null });
        await get().openRecentInEditor(firstCreatedEdit);
      }
    } else if (createdCountInRun > 0 && failedCountInRun > 0) {
      deps.showToast(
        `Đã import ${createdCountInRun} ảnh, ${failedCountInRun} tệp bị lỗi`
      );
    } else if (failedCountInRun > 0) {
      deps.showToast('Không thể nhập tệp đã chọn từ Google Drive');
    }
  }
}

export const useDarkroomStore = create<DarkroomStoreState>((set, get) => {
  const showToast = (message: string) => {
    set((s) => ({
      toastMessage: message,
      toastVersion: s.toastVersion + 1,
    }));
  };

  const resolveLutEntryForStock = (stock: FilmStockId): LutEntry | null => {
    const luts = get().officialLuts;
    return luts.find((l) => l.stockId === stock) ?? luts[0] ?? null;
  };

  const refreshCacheSize = async () => {
    const cacheSizeMb = await webDarkroomStorage.estimateCacheSizeMb();
    set({ cacheSizeMb });
  };

  const isCloudSignedIn = () => useAuthStore.getState().isAuthenticated;

  const ensureLocalRawBlob = async (edit: RecentEdit): Promise<Blob | null> => {
    const cached = await webDarkroomStorage.loadBinaryFile(edit.rawFileKey);
    if (cached) return cached;

    if (!edit.originalDriveFileId || !isCloudSignedIn()) {
      return null;
    }

    if (!isDriveAccessAvailable()) {
      useAuthStore
        .getState()
        .triggerDriveReauth(
          'Cần kết nối lại Google Drive để tải ảnh gốc về chỉnh sửa/xuất ảnh.'
        );
      return null;
    }

    try {
      const { executed, result: blob } = await runWithServerReady(() =>
        nc41ApiClient.fetchDriveFileBlobByPath(
          edit.originalContentPath,
          edit.originalDriveFileId!
        )
      );
      if (!executed || !blob) {
        return null;
      }
      await webDarkroomStorage.saveBinaryFile(edit.rawFileKey, blob);
      await refreshCacheSize();
      return blob;
    } catch (err) {
      if (err instanceof ApiError && err.isDriveAuthError) {
        return null;
      }
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`Tải ảnh từ Drive thất bại: ${msg}`);
      return null;
    }
  };

  const upsertRecentEntry = async (entry: {
    id: string;
    rawFileKey: string;
    thumbnailKey: string;
    displayName: string;
    exifSummary: string;
    megapixelsText: string;
    filmStock: FilmStockId;
    filmParams: FilmParams;
    activeRecipeId: string | null;
    source: PhotoSource;
    createdAt?: number;
    originalDriveFileId?: string | null;
    originalFileName?: string | null;
    originalMimeType?: string | null;
    originalSizeBytes?: number | null;
    originalContentPath?: string | null;
    thumbnailDriveFileId?: string | null;
    thumbnailMimeType?: string | null;
    thumbnailSizeBytes?: number | null;
    thumbnailContentPath?: string | null;
    retouchDriveFileId?: string | null;
    retouchMimeType?: string | null;
    retouchSizeBytes?: number | null;
    retouchContentPath?: string | null;
    subjectMaskDriveFileId?: string | null;
    subjectMaskMimeType?: string | null;
    subjectMaskSizeBytes?: number | null;
    subjectMaskContentPath?: string | null;
    editHistory?: PhotoEditHistory | null;
    syncedToCloud?: boolean;
  }) => {
    const now = Date.now();
    const existing = get().recentEdits.find((e) => e.id === entry.id);
    const nextItem: RecentEdit = {
      id: entry.id,
      rawFileKey: entry.rawFileKey,
      thumbnailKey: entry.thumbnailKey,
      displayName: entry.displayName,
      exifSummary: entry.exifSummary,
      megapixelsText: entry.megapixelsText,
      filmStock: entry.filmStock,
      params: entry.filmParams,
      activeRecipeId: entry.activeRecipeId,
      source: entry.source,
      createdAt: entry.createdAt ?? existing?.createdAt ?? now,
      updatedAt: now,
      originalDriveFileId:
        entry.originalDriveFileId !== undefined
          ? entry.originalDriveFileId
          : existing?.originalDriveFileId ?? null,
      originalFileName:
        entry.originalFileName !== undefined
          ? entry.originalFileName
          : existing?.originalFileName ?? entry.displayName,
      originalMimeType:
        entry.originalMimeType !== undefined
          ? entry.originalMimeType
          : existing?.originalMimeType ?? null,
      originalSizeBytes:
        entry.originalSizeBytes !== undefined
          ? entry.originalSizeBytes
          : existing?.originalSizeBytes ?? null,
      originalContentPath:
        entry.originalContentPath !== undefined
          ? entry.originalContentPath
          : existing?.originalContentPath ?? null,
      thumbnailDriveFileId:
        entry.thumbnailDriveFileId !== undefined
          ? entry.thumbnailDriveFileId
          : existing?.thumbnailDriveFileId ?? null,
      thumbnailMimeType:
        entry.thumbnailMimeType !== undefined
          ? entry.thumbnailMimeType
          : existing?.thumbnailMimeType ?? null,
      thumbnailSizeBytes:
        entry.thumbnailSizeBytes !== undefined
          ? entry.thumbnailSizeBytes
          : existing?.thumbnailSizeBytes ?? null,
      thumbnailContentPath:
        entry.thumbnailContentPath !== undefined
          ? entry.thumbnailContentPath
          : existing?.thumbnailContentPath ?? null,
      retouchDriveFileId:
        entry.retouchDriveFileId !== undefined
          ? entry.retouchDriveFileId
          : existing?.retouchDriveFileId ?? null,
      retouchMimeType:
        entry.retouchMimeType !== undefined
          ? entry.retouchMimeType
          : existing?.retouchMimeType ?? null,
      retouchSizeBytes:
        entry.retouchSizeBytes !== undefined
          ? entry.retouchSizeBytes
          : existing?.retouchSizeBytes ?? null,
      retouchContentPath:
        entry.retouchContentPath !== undefined
          ? entry.retouchContentPath
          : existing?.retouchContentPath ?? null,
      subjectMaskDriveFileId:
        entry.subjectMaskDriveFileId !== undefined
          ? entry.subjectMaskDriveFileId
          : existing?.subjectMaskDriveFileId ?? null,
      subjectMaskMimeType:
        entry.subjectMaskMimeType !== undefined
          ? entry.subjectMaskMimeType
          : existing?.subjectMaskMimeType ?? null,
      subjectMaskSizeBytes:
        entry.subjectMaskSizeBytes !== undefined
          ? entry.subjectMaskSizeBytes
          : existing?.subjectMaskSizeBytes ?? null,
      subjectMaskContentPath:
        entry.subjectMaskContentPath !== undefined
          ? entry.subjectMaskContentPath
          : existing?.subjectMaskContentPath ?? null,
      editHistory:
        entry.editHistory !== undefined
          ? entry.editHistory
          : existing?.editHistory ?? null,
      syncedToCloud:
        entry.syncedToCloud !== undefined
          ? entry.syncedToCloud
          : existing?.syncedToCloud ?? false,
    };

    const nextList = [
      nextItem,
      ...get().recentEdits.filter((e) => e.id !== entry.id),
    ].sort((a, b) => b.updatedAt - a.updatedAt);

    set({ recentEdits: nextList });
    await webDarkroomStorage.saveRecentEdits(nextList);
    await refreshCacheSize();
    return nextItem;
  };

  const uploadNewPhotoToGoogleDrive = async (options: {
    localRecentId: string;
    rawFileKey: string;
    thumbnailKey: string;
    fileBlob: Blob;
    thumbBlob: Blob | null;
    displayName: string;
    exifSummary: string;
    megapixelsText: string;
    filmStock: FilmStockId;
    params: FilmParams;
    activeRecipeId: string | null;
    source: PhotoSource;
  }): Promise<RecentEdit | null> => {
    if (!isCloudSignedIn()) return null;
    if (!isDriveAccessAvailable()) {
      useAuthStore
        .getState()
        .triggerDriveReauth(
          'Ảnh đã được mở cục bộ. Kết nối lại Google Drive để sao lưu ảnh lên tài khoản của bạn.'
        );
      return null;
    }

    const ready = await ensureServerReady();
    if (!ready) return null;

    const originalMimeType = inferPhotoMimeType(
      options.displayName,
      options.fileBlob.type
    );
    const originalSizeBytes = options.fileBlob.size;

    try {
      // Step 1 & 2 (Original): Create upload session -> Resumable PUT to Drive
      set({
        uploadProgress: {
          active: true,
          stage: `Đang tải ${options.displayName} lên Google Drive...`,
          percent: 5,
        },
      });

      const originalSession = await nc41ApiClient.createUploadSession({
        purpose: 'original',
        fileName: options.displayName,
        mimeType: originalMimeType,
        fileSizeBytes: originalSizeBytes,
      });

      const uploadedOriginal = await nc41ApiClient.uploadBlobToDriveSession(
        originalSession.uploadUrl,
        options.fileBlob,
        originalSession.mimeType || originalMimeType,
        (pct) => {
          set({
            uploadProgress: {
              active: true,
              stage: `Đang tải ảnh gốc lên Drive (${pct}%)`,
              percent: Math.round(pct * 0.78),
            },
          });
        }
      );

      // Step 1 & 2 (Thumbnail): Upload JPEG thumbnail if rendered
      let thumbnailDriveFileId: string | null = null;
      let thumbnailMimeType: string | null = null;
      let thumbnailSizeBytes: number | null = null;

      if (options.thumbBlob) {
        set({
          uploadProgress: {
            active: true,
            stage: 'Đang tải thumbnail lên Google Drive...',
            percent: 82,
          },
        });
        const thumbName = `thumb_${options.localRecentId}.jpg`;
        const thumbMime = options.thumbBlob.type || 'image/jpeg';
        const thumbSession = await nc41ApiClient.createUploadSession({
          purpose: 'thumbnail',
          fileName: thumbName,
          mimeType: thumbMime,
          fileSizeBytes: options.thumbBlob.size,
        });
        const uploadedThumb = await nc41ApiClient.uploadBlobToDriveSession(
          thumbSession.uploadUrl,
          options.thumbBlob,
          thumbSession.mimeType || thumbMime,
          (pct) => {
            set({
              uploadProgress: {
                active: true,
                stage: 'Đang tải thumbnail lên Drive...',
                percent: 82 + Math.round(pct * 0.12),
              },
            });
          }
        );
        thumbnailDriveFileId = uploadedThumb.id;
        thumbnailMimeType = thumbMime;
        thumbnailSizeBytes = options.thumbBlob.size;
      }

      // Step 3: Save PhotoEdit metadata in Neon DB via POST /photos
      set({
        uploadProgress: {
          active: true,
          stage: 'Đang lưu thông số vào tài khoản...',
          percent: 96,
        },
      });

      const created = await nc41ApiClient.createPhoto({
        displayName: options.displayName,
        exifSummary: options.exifSummary,
        megapixelsText: options.megapixelsText,
        filmStock: options.filmStock,
        params: filmParamsToApiParams(options.params),
        activeRecipeId: options.activeRecipeId,
        source: options.source,
        originalDriveFileId: uploadedOriginal.id,
        originalFileName: options.displayName,
        originalMimeType,
        originalSizeBytes,
        thumbnailDriveFileId,
        thumbnailMimeType,
        thumbnailSizeBytes,
      });

      const serverThumbKey = `thumb_${created.id}.jpg`;
      if (options.thumbBlob && serverThumbKey !== options.thumbnailKey) {
        await webDarkroomStorage.saveBinaryFile(
          serverThumbKey,
          options.thumbBlob
        );
        await webDarkroomStorage.deleteBinaryFile(options.thumbnailKey);
      }

      const mapped = mapApiPhotoToRecentEdit(created, {
        ...get().recentEdits.find((e) => e.id === options.localRecentId)!,
        rawFileKey: options.rawFileKey,
        thumbnailKey: serverThumbKey,
      });

      const nextList = [
        mapped,
        ...get().recentEdits.filter(
          (e) => e.id !== options.localRecentId && e.id !== mapped.id
        ),
      ].sort((a, b) => b.updatedAt - a.updatedAt);

      set((state) => ({
        recentEdits: nextList,
        photosMeta: {
          ...state.photosMeta,
          total: Math.max(
            state.photosMeta.total + 1,
            nextList.filter((e) => e.syncedToCloud || e.originalDriveFileId)
              .length
          ),
        },
        activeEditorSession:
          state.activeEditorSession.recentId === options.localRecentId
            ? {
                ...state.activeEditorSession,
                recentId: mapped.id,
              }
            : state.activeEditorSession,
      }));
      await webDarkroomStorage.saveRecentEdits(nextList);
      await refreshCacheSize();
      void useAuthStore.getState().refreshDriveQuota();
      showToast('Đã đồng bộ ảnh lên Google Drive');
      return mapped;
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 413) {
          showToast('Google Drive đã đầy dung lượng. Ảnh chỉ được lưu cục bộ.');
        } else if (!err.isDriveAuthError) {
          showToast(`Đồng bộ Drive thất bại: ${err.message}`);
        }
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Đồng bộ Drive thất bại: ${msg}`);
      }
      return null;
    } finally {
      set({ uploadProgress: null });
    }
  };

  const openInternalIntoEditor = async (options: {
    recentId: string;
    rawFileKey: string;
    fileBlob: Blob;
    displayName: string;
    existingRecent?: RecentEdit | null;
    recipeToApply?: CustomRecipe | null;
    isNewImport?: boolean;
  }): Promise<boolean> => {
    set({ busyMessage: 'Đang giải mã ảnh RAW...' });
    try {
      const prevSession = get().activeEditorSession;
      const wasPreImageCustomized =
        !prevSession.hasImage && get().hasPreImageEdits;

      const decoded = await nc41WebEngine.loadRawIntoEditor(
        options.fileBlob,
        options.displayName,
        true
      );

      const targetStock =
        options.recipeToApply?.filmStock ??
        options.existingRecent?.filmStock ??
        prevSession.filmStock ??
        FilmStockId.CLASSIC_NEG;

      const lutEntry = resolveLutEntryForStock(targetStock);
      const lutAssetPath = lutEntry?.assetPath ?? null;
      const lutInfo = lutAssetPath
        ? await nc41WebEngine.setEditorLut(lutAssetPath)
        : await nc41WebEngine.setEditorLut(null);

      const autoDr =
        decoded.dynamicRange >= 350
          ? DynamicRangeMode.DR400
          : decoded.dynamicRange >= 180
            ? DynamicRangeMode.DR200
            : DynamicRangeMode.DR100;

      const lutExpectsSrgb = lutInfo ? !lutInfo.isLinearInputDefault : true;

      const baseWithWb = createFilmParams({
        recipeEnabled: false,
        dynamicRange: autoDr,
        wbWhiteR: decoded.wbWhiteR,
        wbWhiteG: decoded.wbWhiteG,
        wbWhiteB: decoded.wbWhiteB,
        wbAmbR: decoded.wbAmbR,
        wbAmbG: decoded.wbAmbG,
        wbAmbB: decoded.wbAmbB,
        lutExpectsSrgb,
        inputIsSrgb: Boolean(decoded.isSrgbSource),
      });

      let finalParams: FilmParams;
      if (options.recipeToApply) {
        finalParams = applyRecipeToFilmParams(
          options.recipeToApply,
          baseWithWb
        );
      } else if (options.existingRecent) {
        finalParams = createFilmParams({
          ...options.existingRecent.params,
          wbWhiteR: decoded.wbWhiteR,
          wbWhiteG: decoded.wbWhiteG,
          wbWhiteB: decoded.wbWhiteB,
          wbAmbR: decoded.wbAmbR,
          wbAmbG: decoded.wbAmbG,
          wbAmbB: decoded.wbAmbB,
          lutExpectsSrgb,
          inputIsSrgb: Boolean(decoded.isSrgbSource),
          showOriginal: false,
        });
      } else if (wasPreImageCustomized) {
        finalParams = createFilmParams({
          ...prevSession.params,
          wbWhiteR: decoded.wbWhiteR,
          wbWhiteG: decoded.wbWhiteG,
          wbWhiteB: decoded.wbWhiteB,
          wbAmbR: decoded.wbAmbR,
          wbAmbG: decoded.wbAmbG,
          wbAmbB: decoded.wbAmbB,
          lutExpectsSrgb,
          inputIsSrgb: Boolean(decoded.isSrgbSource),
          showOriginal: false,
        });
      } else {
        finalParams = baseWithWb;
      }

      nc41WebEngine.setEditorSubjectMask(null, 0, 0, null);
      nc41WebEngine.setEditorRetouchLayer(null, null);
      let restoredMask: SubjectMaskBuffer | null = null;
      let restoredRetouch: RetouchLayerBuffer | null = null;
      if (options.existingRecent && !options.recipeToApply) {
        let cachedMaskBlob = await webDarkroomStorage.loadBinaryFile(
          subjectMaskStorageKey(options.recentId)
        );
        if (
          !cachedMaskBlob &&
          options.existingRecent.subjectMaskDriveFileId &&
          isCloudSignedIn() &&
          isDriveAccessAvailable()
        ) {
          try {
            const downloadedMask = await nc41ApiClient.fetchDriveImageBlob(
              options.existingRecent.subjectMaskDriveFileId,
              options.existingRecent.subjectMaskContentPath
            );
            await webDarkroomStorage.saveBinaryFile(
              subjectMaskStorageKey(options.recentId),
              downloadedMask
            );
            cachedMaskBlob = downloadedMask;
          } catch {
            // Non-blocking: EditorPage can re-encode mask via AI if download fails
          }
        }
        if (cachedMaskBlob) {
          const decodedMask = await decodeMaskPngBlob(cachedMaskBlob);
          if (decodedMask) {
            restoredMask = {
              data: decodedMask.mask,
              width: decodedMask.width,
              height: decodedMask.height,
            };
            nc41WebEngine.setEditorSubjectMask(
              decodedMask.mask,
              decodedMask.width,
              decodedMask.height,
              cachedMaskBlob
            );
          }
        }
        let cachedRetouchBlob = await webDarkroomStorage.loadBinaryFile(
          retouchLayerStorageKey(options.recentId)
        );
        if (
          !cachedRetouchBlob &&
          options.existingRecent.retouchDriveFileId &&
          isCloudSignedIn() &&
          isDriveAccessAvailable()
        ) {
          try {
            const downloaded = await nc41ApiClient.fetchDriveImageBlob(
              options.existingRecent.retouchDriveFileId,
              options.existingRecent.retouchContentPath
            );
            await webDarkroomStorage.saveBinaryFile(
              retouchLayerStorageKey(options.recentId),
              downloaded
            );
            cachedRetouchBlob = downloaded;
          } catch {
            // Non-blocking: editor still opens with the original photo if Drive download fails
          }
        }
        if (cachedRetouchBlob) {
          const decodedRetouch =
            await decodeRetouchLayerPngBlob(cachedRetouchBlob);
          if (decodedRetouch) {
            restoredRetouch = decodedRetouch;
            nc41WebEngine.setEditorRetouchLayer(
              decodedRetouch,
              cachedRetouchBlob
            );
          }
        }
      }

      nc41WebEngine.updateEditorParams(finalParams);
      nc41WebEngine.setEditorViewport(1, 0, 0);

      const thumbnailKey = `thumb_${options.recentId}.jpg`;
      const existingThumb = options.existingRecent
        ? await webDarkroomStorage.loadBinaryFile(thumbnailKey)
        : null;
      const shouldRenderThumb =
        !existingThumb || Boolean(options.recipeToApply);

      let renderedThumbBlob: Blob | null = existingThumb;
      if (shouldRenderThumb) {
        try {
          const thumbBlob = await nc41WebEngine.renderThumbnail({
            file: options.fileBlob,
            fileName: options.displayName,
            lutAssetPath,
            params: finalParams,
            maxEdge: 540,
            halfSize: true,
            subjectMask: restoredMask,
            retouchLayer: restoredRetouch,
          });
          await webDarkroomStorage.saveBinaryFile(thumbnailKey, thumbBlob);
          renderedThumbBlob = thumbBlob;
        } catch {
          // Thumbnail rendering failure should not block opening editor
        }
      }

      const resolvedRecipeId = options.recipeToApply
        ? options.recipeToApply.id
        : options.existingRecent
          ? options.existingRecent.activeRecipeId ?? null
          : wasPreImageCustomized
            ? prevSession.activeRecipeId
            : null;

      const exifSummary = decoded.exifSummary || 'RAW';
      const megapixelsText = decoded.megapixelsText || '24MP';
      const source = options.existingRecent?.source ?? PhotoSource.IMPORTED;

      const originalParams = createFilmParams({
        ...baseWithWb,
        recipeEnabled: false,
      });

      const savedBaseline: SavedEditorBaseline = options.existingRecent
        ? {
            hasSavedVersion: true,
            filmStock: options.existingRecent.filmStock,
            lutAssetPath:
              resolveLutEntryForStock(options.existingRecent.filmStock)
                ?.assetPath ?? null,
            lutExpectsSrgb,
            activeRecipeId: options.existingRecent.activeRecipeId ?? null,
            params: createFilmParams({
              ...options.existingRecent.params,
              wbWhiteR: decoded.wbWhiteR,
              wbWhiteG: decoded.wbWhiteG,
              wbWhiteB: decoded.wbWhiteB,
              wbAmbR: decoded.wbAmbR,
              wbAmbG: decoded.wbAmbG,
              wbAmbB: decoded.wbAmbB,
              lutExpectsSrgb,
              inputIsSrgb: Boolean(decoded.isSrgbSource),
              showOriginal: false,
            }),
          }
        : {
            hasSavedVersion: false,
            filmStock: targetStock,
            lutAssetPath,
            lutExpectsSrgb,
            activeRecipeId: null,
            params: originalParams,
          };

      const startsWithUnsavedChanges = Boolean(
        options.recipeToApply || (!options.existingRecent && wasPreImageCustomized)
      );

      set({
        pendingRecipeToApply: null,
        hasPreImageEdits: false,
        activeEditorSession: {
          recentId: options.recentId,
          rawFileKey: options.rawFileKey,
          displayName: options.displayName,
          exifText: exifSummary,
          megapixelsText,
          filmStock: targetStock,
          lutAssetPath,
          lutExpectsSrgb,
          activeRecipeId: resolvedRecipeId,
          params: finalParams,
          zoomScale: 1,
          panX: 0,
          panY: 0,
          isComparingToggle: false,
          hasImage: true,
          hasUnsavedThumbChanges: startsWithUnsavedChanges,
          savedBaseline,
          imageWidth: decoded.width,
          imageHeight: decoded.height,
        },
      });

      if (!options.existingRecent || !startsWithUnsavedChanges) {
        await upsertRecentEntry({
          id: options.recentId,
          rawFileKey: options.rawFileKey,
          thumbnailKey,
          displayName: options.displayName,
          exifSummary,
          megapixelsText,
          filmStock: savedBaseline.hasSavedVersion
            ? savedBaseline.filmStock
            : targetStock,
          filmParams: savedBaseline.hasSavedVersion
            ? savedBaseline.params
            : originalParams,
          activeRecipeId: savedBaseline.activeRecipeId,
          source,
          createdAt: options.existingRecent?.createdAt,
        });
      }

      if (options.isNewImport && isCloudSignedIn()) {
        // Upload directly to Google Drive in background while user edits
        void uploadNewPhotoToGoogleDrive({
          localRecentId: options.recentId,
          rawFileKey: options.rawFileKey,
          thumbnailKey,
          fileBlob: options.fileBlob,
          thumbBlob: renderedThumbBlob,
          displayName: options.displayName,
          exifSummary,
          megapixelsText,
          filmStock: targetStock,
          params: finalParams,
          activeRecipeId: resolvedRecipeId,
          source,
        });
      }

      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`Mở ảnh thất bại: ${msg}`);
      return false;
    } finally {
      set({ busyMessage: null });
    }
  };

  const executeDeletePhotos = async (targets: RecentEdit[]) => {
    if (targets.length === 0) return;

    const cloudTargets = targets.filter(
      (t) => Boolean(t.syncedToCloud || t.originalDriveFileId) && isCloudSignedIn()
    );

    if (cloudTargets.length > 0 && !isDriveAccessAvailable()) {
      useAuthStore
        .getState()
        .triggerDriveReauth(
          'Cần kết nối lại Google Drive để xóa ảnh khỏi Google Drive.'
        );
      return;
    }

    set({
      busyMessage:
        cloudTargets.length > 0
          ? `Đang xóa ${targets.length} ảnh khỏi Google Drive...`
          : null,
    });

    try {
      const deletedIds = new Set<string>();
      for (const item of targets) {
        if (
          isCloudSignedIn() &&
          (item.syncedToCloud || item.originalDriveFileId)
        ) {
          await nc41ApiClient.deletePhoto(item.id, true);
        }
        await webDarkroomStorage.deleteBinaryFile(item.rawFileKey);
        await webDarkroomStorage.deleteBinaryFile(item.thumbnailKey);
        await webDarkroomStorage.deleteBinaryFile(
          subjectMaskStorageKey(item.id)
        );
        await webDarkroomStorage.deleteBinaryFile(
          retouchLayerStorageKey(item.id)
        );
        viewerPreviewJobs.delete(item.id);
        deletedIds.add(item.id);
      }

      const nextRecents = get().recentEdits.filter((e) => !deletedIds.has(e.id));
      await webDarkroomStorage.saveRecentEdits(nextRecents);
      set((state) => ({
        recentEdits: nextRecents,
        photosMeta: {
          ...state.photosMeta,
          total: Math.max(0, state.photosMeta.total - cloudTargets.length),
        },
      }));
      await refreshCacheSize();

      if (cloudTargets.length > 0) {
        void useAuthStore.getState().refreshDriveQuota();
      }

      showToast(
        deletedIds.size === 1
          ? cloudTargets.length > 0
            ? 'Đã xóa ảnh khỏi thư viện & Google Drive'
            : 'Đã xóa ảnh'
          : cloudTargets.length > 0
            ? `Đã xóa ${deletedIds.size} ảnh khỏi Google Drive`
            : `Đã xóa ${deletedIds.size} ảnh`
      );
    } catch (err) {
      if (!(err instanceof ApiError && err.isDriveAuthError)) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Xóa ảnh thất bại: ${msg}`);
      }
    } finally {
      set({ busyMessage: null });
    }
  };

  return {
    initialized: false,
    recipes: [],
    recentEdits: [],
    photosMeta: { page: 1, limit: 20, total: 0, totalPages: 1 },
    isSyncingCloud: false,
    isLoadingMorePhotos: false,
    uploadProgress: null,
    exportProgress: null,
    driveImport: null,
    pendingDriveConfirm: null,
    officialLuts: getOfficialLutEntries(),
    cacheSizeMb: 0,
    busyMessage: null,
    toastMessage: null,
    toastVersion: 0,
    activeHomeTab: 'DARKROOM',
    pendingRecipeToApply: null,
    hasPreImageEdits: false,
    editingRecipeId: null,
    viewerPhotoId: null,
    viewerPhotoListIds: null,
    activeEditorSession: DEFAULT_EDITOR_SESSION,

    hydrate: async () => {
      try {
        const [recipes, recentEdits, cacheSizeMb] = await Promise.all([
          webDarkroomStorage.loadRecipes(),
          webDarkroomStorage.loadRecentEdits(),
          webDarkroomStorage.estimateCacheSizeMb(),
        ]);
        const officialLuts = getOfficialLutEntries();
        const defaultLut =
          officialLuts.find((l) => l.stockId === FilmStockId.CLASSIC_NEG) ??
          officialLuts[0] ??
          null;

        set((state) => ({
          initialized: true,
          recipes,
          recentEdits: [...recentEdits].sort(
            (a, b) => b.updatedAt - a.updatedAt
          ),
          officialLuts,
          cacheSizeMb,
          activeEditorSession: state.activeEditorSession.hasImage
            ? state.activeEditorSession
            : {
                ...state.activeEditorSession,
                filmStock: defaultLut?.stockId ?? FilmStockId.CLASSIC_NEG,
                lutAssetPath: defaultLut?.assetPath ?? null,
              },
        }));
      } catch {
        set({ initialized: true });
      }
    },

    syncAfterLogin: async (options) => {
      if (!isCloudSignedIn()) return;
      const ready = await ensureServerReady();
      if (!ready) return;
      set({ isSyncingCloud: true });
      try {
        if (options?.syncGuestRecipes !== false) {
          const [idbRecipes, legacyRecipes] = await Promise.all([
            webDarkroomStorage.loadRecipes(),
            Promise.resolve(readLegacyLocalStorageGuestRecipes()),
          ]);
          const mergedGuestMap = new Map<string, CustomRecipe>();
          for (const rec of [...legacyRecipes, ...idbRecipes]) {
            mergedGuestMap.set(rec.id, rec);
          }
          const guestRecipes = Array.from(mergedGuestMap.values());
          if (guestRecipes.length > 0) {
            try {
              const syncRes = await nc41ApiClient.syncRecipes(
                guestRecipes
                  .slice(0, 100)
                  .map((r) => mapCustomRecipeToPayload(r, true))
              );
              clearLegacyLocalStorageGuestRecipes();
              if (syncRes.syncedCount > 0) {
                showToast(
                  `Đã đồng bộ ${syncRes.syncedCount} recipe từ chế độ khách`
                );
              }
            } catch {
              // Continue loading server recipes even if guest sync partially fails
            }
          }
        }
        await get().syncFromCloud();
      } finally {
        set({ isSyncingCloud: false });
      }
    },

    syncFromCloud: async () => {
      if (!isCloudSignedIn()) return;
      if (activeCloudSyncPromise) {
        return activeCloudSyncPromise;
      }
      const ready = await ensureServerReady();
      if (!ready) return;

      const task = (async () => {
        set({ isSyncingCloud: true });
        try {
          const [apiRecipes, photosRes] = await Promise.all([
            nc41ApiClient.getRecipes(),
            nc41ApiClient.getPhotos(1, 20),
          ]);

          const mappedRecipes = apiRecipes.map(mapApiRecipeToCustomRecipe);
          const existingLocalMap = new Map(
            get().recentEdits.map((e) => [e.id, e])
          );

          const staleCacheKeys: string[] = [];
          const mappedPhotos = photosRes.items.map((item) => {
            const local = existingLocalMap.get(item.id);
            const serverRetouchId = item.retouchDriveFileId ?? null;
            const localRetouchId = local?.retouchDriveFileId ?? null;
            if (local && serverRetouchId !== localRetouchId) {
              staleCacheKeys.push(retouchLayerStorageKey(item.id));
            }
            const serverMaskId = item.subjectMaskDriveFileId ?? null;
            const localMaskId = local?.subjectMaskDriveFileId ?? null;
            if (local && serverMaskId !== localMaskId) {
              staleCacheKeys.push(subjectMaskStorageKey(item.id));
            }
            return mapApiPhotoToRecentEdit(item, local);
          });
          if (staleCacheKeys.length > 0) {
            await Promise.all(
              staleCacheKeys.map((k) => webDarkroomStorage.deleteBinaryFile(k))
            );
          }

          // Preserve unsynced local-only photos so user doesn't lose in-progress work
          const serverPhotoIds = new Set(mappedPhotos.map((p) => p.id));
          const localUnsynced = get().recentEdits.filter(
            (e) =>
              !e.syncedToCloud &&
              !e.originalDriveFileId &&
              !serverPhotoIds.has(e.id)
          );

          const combinedPhotos = [...mappedPhotos, ...localUnsynced].sort(
            (a, b) => b.updatedAt - a.updatedAt
          );

          set({
            recipes: mappedRecipes,
            recentEdits: combinedPhotos,
            photosMeta: photosRes.meta,
          });

          await Promise.all([
            webDarkroomStorage.saveRecipes(mappedRecipes),
            webDarkroomStorage.saveRecentEdits(combinedPhotos),
          ]);
          await refreshCacheSize();
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) return;
          const msg = err instanceof Error ? err.message : String(err);
          showToast(`Đồng bộ dữ liệu thất bại: ${msg}`);
        } finally {
          set({ isSyncingCloud: false });
          activeCloudSyncPromise = null;
        }
      })();

      activeCloudSyncPromise = task;
      return task;
    },

    loadMoreCloudPhotos: async () => {
      if (!isCloudSignedIn() || get().isLoadingMorePhotos) return;
      const { page, totalPages } = get().photosMeta;
      if (page >= totalPages) return;

      await runWithServerReady(async () => {
        if (!isCloudSignedIn() || get().isLoadingMorePhotos) return;
        const currentMeta = get().photosMeta;
        if (currentMeta.page >= currentMeta.totalPages) return;

        set({ isLoadingMorePhotos: true });
        try {
          const nextPage = currentMeta.page + 1;
          const res = await nc41ApiClient.getPhotos(
            nextPage,
            currentMeta.limit
          );
          const existingMap = new Map(get().recentEdits.map((e) => [e.id, e]));
          const staleCacheKeys: string[] = [];
          const nextMapped = res.items.map((item) => {
            const local = existingMap.get(item.id);
            const serverRetouchId = item.retouchDriveFileId ?? null;
            const localRetouchId = local?.retouchDriveFileId ?? null;
            if (local && serverRetouchId !== localRetouchId) {
              staleCacheKeys.push(retouchLayerStorageKey(item.id));
            }
            const serverMaskId = item.subjectMaskDriveFileId ?? null;
            const localMaskId = local?.subjectMaskDriveFileId ?? null;
            if (local && serverMaskId !== localMaskId) {
              staleCacheKeys.push(subjectMaskStorageKey(item.id));
            }
            return mapApiPhotoToRecentEdit(item, local);
          });
          if (staleCacheKeys.length > 0) {
            await Promise.all(
              staleCacheKeys.map((k) => webDarkroomStorage.deleteBinaryFile(k))
            );
          }
          const mergedMap = new Map(get().recentEdits.map((e) => [e.id, e]));
          for (const item of nextMapped) {
            mergedMap.set(item.id, item);
          }
          const mergedList = Array.from(mergedMap.values()).sort(
            (a, b) => b.updatedAt - a.updatedAt
          );

          set({
            recentEdits: mergedList,
            photosMeta: res.meta,
          });
          await webDarkroomStorage.saveRecentEdits(mergedList);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          showToast(`Tải thêm ảnh thất bại: ${msg}`);
        } finally {
          set({ isLoadingMorePhotos: false });
        }
      });
    },

    resetToGuestView: async () => {
      // Remove cloud-synced records from view while keeping local-only items if any
      const localOnly = get().recentEdits.filter(
        (e) => !e.syncedToCloud && !e.originalDriveFileId
      );
      await webDarkroomStorage.saveRecentEdits(localOnly);
      set({
        recentEdits: localOnly,
        photosMeta: { page: 1, limit: 20, total: 0, totalPages: 1 },
        pendingDriveConfirm: null,
      });
      await refreshCacheSize();
    },

    uploadLocalEditToCloud: async (editId) => {
      if (!isCloudSignedIn()) return false;
      const target = get().recentEdits.find((e) => e.id === editId);
      if (!target || target.syncedToCloud) return false;

      const { executed, result } = await runWithServerReady(async () => {
        const latest = get().recentEdits.find((e) => e.id === editId);
        if (!latest || latest.syncedToCloud) return false;

        const rawBlob = await webDarkroomStorage.loadBinaryFile(
          latest.rawFileKey
        );
        if (!rawBlob) {
          showToast('Không tìm thấy file ảnh gốc trong bộ nhớ trình duyệt');
          return false;
        }
        const thumbBlob = await webDarkroomStorage.loadBinaryFile(
          latest.thumbnailKey
        );
        const res = await uploadNewPhotoToGoogleDrive({
          localRecentId: latest.id,
          rawFileKey: latest.rawFileKey,
          thumbnailKey: latest.thumbnailKey,
          fileBlob: rawBlob,
          thumbBlob,
          displayName: latest.displayName,
          exifSummary: latest.exifSummary,
          megapixelsText: latest.megapixelsText,
          filmStock: latest.filmStock,
          params: latest.params,
          activeRecipeId: latest.activeRecipeId,
          source: latest.source,
        });
        return Boolean(res);
      });

      return Boolean(executed && result);
    },

    setActiveHomeTab: (tab) => set({ activeHomeTab: tab }),
    setPendingRecipeToApply: (recipe) => set({ pendingRecipeToApply: recipe }),

    prepareEmptyEditor: (recipeToApply = null) => {
      const targetStock =
        recipeToApply?.filmStock ?? FilmStockId.CLASSIC_NEG;
      const defaultLut = resolveLutEntryForStock(targetStock);
      const initialParams = recipeToApply
        ? applyRecipeToFilmParams(recipeToApply, createFilmParams())
        : createFilmParams({ recipeEnabled: false });
      nc41WebEngine.setEditorViewport(1, 0, 0);
      set({
        pendingRecipeToApply: recipeToApply ?? null,
        hasPreImageEdits: false,
        activeEditorSession: {
          ...DEFAULT_EDITOR_SESSION,
          filmStock: targetStock,
          lutAssetPath: defaultLut?.assetPath ?? null,
          activeRecipeId: recipeToApply?.id ?? null,
          params: initialParams,
        },
      });
    },

    setEditingRecipeId: (id) => set({ editingRecipeId: id }),
    setViewerTarget: (photoId, listIds = null) =>
      set({ viewerPhotoId: photoId, viewerPhotoListIds: listIds }),
    showToast,
    clearToast: () => set({ toastMessage: null }),

    requestDeleteRecentEdits: (targets, onConfirmed) => {
      if (targets.length === 0) return;
      set({
        pendingDriveConfirm: {
          type: 'DELETE_PHOTOS',
          targets,
          onConfirmed,
        },
      });
    },

    requestClearAllCloudPhotos: (onConfirmed) => {
      const cloudPhotos = get().recentEdits.filter(
        (e) => e.syncedToCloud || e.originalDriveFileId
      );
      const totalCount = Math.max(get().photosMeta.total, cloudPhotos.length);
      set({
        pendingDriveConfirm: {
          type: 'CLEAR_ALL_PHOTOS',
          count: totalCount,
          sampleNames: cloudPhotos.slice(0, 5).map((p) => p.displayName),
          onConfirmed,
        },
      });
    },

    confirmPendingDriveAction: async () => {
      const pending = get().pendingDriveConfirm;
      if (!pending) return;
      set({ pendingDriveConfirm: null });

      if (pending.type === 'DELETE_PHOTOS') {
        const hasCloud =
          isCloudSignedIn() &&
          pending.targets.some((t) =>
            Boolean(t.syncedToCloud || t.originalDriveFileId)
          );
        if (hasCloud) {
          await runWithServerReady(async () => {
            await executeDeletePhotos(pending.targets);
            pending.onConfirmed?.();
          });
        } else {
          await executeDeletePhotos(pending.targets);
          pending.onConfirmed?.();
        }
        return;
      }

      if (pending.type === 'CLEAR_ALL_PHOTOS') {
        if (!isCloudSignedIn()) return;
        if (!isDriveAccessAvailable()) {
          useAuthStore
            .getState()
            .triggerDriveReauth(
              'Cần kết nối lại Google Drive để xóa toàn bộ thư viện ảnh.'
            );
          return;
        }
        await runWithServerReady(async () => {
          set({ busyMessage: 'Đang xóa toàn bộ ảnh trên Google Drive...' });
          try {
            const res = await nc41ApiClient.deleteAllPhotos(true);
            await webDarkroomStorage.clearAll();
            viewerPreviewJobs.clear();
            set({
              recentEdits: [],
              cacheSizeMb: 0,
              photosMeta: { page: 1, limit: 20, total: 0, totalPages: 1 },
            });
            void useAuthStore.getState().refreshDriveQuota();
            showToast(
              `Đã xóa ${res.deletedCount} ảnh khỏi thư viện & Google Drive`
            );
            pending.onConfirmed?.();
          } catch (err) {
            if (!(err instanceof ApiError && err.isDriveAuthError)) {
              const msg = err instanceof Error ? err.message : String(err);
              showToast(`Xóa thư viện thất bại: ${msg}`);
            }
          } finally {
            set({ busyMessage: null });
          }
        });
        return;
      }
    },

    cancelPendingDriveAction: async () => {
      set({ pendingDriveConfirm: null });
    },

    openFileInEditor: async (file, recipeToApply = null) => {
      if (!isRawFileName(file.name)) {
        showToast(RAW_UNSUPPORTED_MESSAGE);
        return false;
      }
      const recentId = generateUuid();
      const rawFileKey = `raw_${recentId}_${file.name}`;
      await webDarkroomStorage.saveBinaryFile(rawFileKey, file);
      return openInternalIntoEditor({
        recentId,
        rawFileKey,
        fileBlob: file,
        displayName: file.name,
        recipeToApply,
        isNewImport: true,
      });
    },

    startGoogleDriveImport: async (options) => {
      const existingImport = get().driveImport;
      if (existingImport?.isRunning) {
        set({
          driveImport: {
            ...existingImport,
            open: true,
            minimized: false,
          },
        });
        showToast('Đang có tiến trình nhập ảnh từ Google Drive.');
        return false;
      }

      const { executed, result } = await runWithServerReady(async () => {
        const authStore = useAuthStore.getState();
        const { accessToken, justSignedIn } =
          await authStore.ensureGoogleDriveAccessToken();

        if (!accessToken) {
          const authErr = useAuthStore.getState().authError;
          showToast(
            authErr ||
              'Vui lòng đăng nhập Google để nhập ảnh RAW từ Google Drive.'
          );
          return false;
        }

        if (justSignedIn) {
          void get().syncAfterLogin({ syncGuestRecipes: true });
        }

        let config;
        try {
          config = await useAuthStore.getState().fetchGoogleConfig();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          showToast(`Không thể tải cấu hình Google Picker: ${msg}`);
          return false;
        }

        const pickerAppId = config.pickerAppId?.trim();
        if (!pickerAppId) {
          showToast(
            'Backend chưa cấu hình pickerAppId cho Google Picker.'
          );
          return false;
        }

        set({ busyMessage: 'Đang mở Google Picker...' });
        try {
          await loadGooglePickerApi();
        } catch (err) {
          set({ busyMessage: null });
          const msg = err instanceof Error ? err.message : String(err);
          showToast(msg);
          return false;
        }
        set({ busyMessage: null });

        let pickedFiles;
        try {
          pickedFiles = await openGoogleDrivePicker({
            pickerAppId,
            accessToken,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          showToast(msg);
          return false;
        }

        if (!pickedFiles || pickedFiles.length === 0) {
          return false;
        }

        const rawPickedFiles = pickedFiles.filter((file) =>
          isRawFileName(file.name)
        );
        const skippedCount = pickedFiles.length - rawPickedFiles.length;
        if (rawPickedFiles.length === 0) {
          showToast(RAW_UNSUPPORTED_MESSAGE);
          return false;
        }
        if (skippedCount > 0) {
          showToast(
            `Đã bỏ qua ${skippedCount} tệp không hỗ trợ (chỉ nhận RAW/JPG)`
          );
        }

        const initialItems: DriveImportItem[] = rawPickedFiles.map((file) => ({
          id: `${file.id}_${generateUuid()}`,
          sourceFileId: file.id,
          fileName: file.name,
          fileSizeBytes: file.sizeBytes,
          step: 'queued',
        }));

        set({
          driveImport: {
            open: true,
            minimized: false,
            isRunning: true,
            needsGoogleReauth: false,
            recipeToApply: options?.recipeToApply ?? null,
            openFirstInEditor: Boolean(options?.openFirstInEditor),
            items: initialItems,
            lastCreatedPhotoId: null,
          },
        });

        await runDriveImportQueue(get, set, {
          resolveLutEntryForStock,
          refreshCacheSize,
          showToast,
        });

        return true;
      });

      return Boolean(executed && result);
    },

    retryFailedDriveImports: async () => {
      const current = get().driveImport;
      if (!current || current.isRunning) return;

      const hasPending = current.items.some(
        (item) => item.step === 'error' || item.step === 'queued'
      );
      if (!hasPending) return;

      const nextItems: DriveImportItem[] = current.items.map((item) =>
        item.step === 'error'
          ? {
              ...item,
              step: 'queued',
              subStatus: undefined,
              error: undefined,
              errorCode: undefined,
            }
          : item
      );

      set({
        driveImport: {
          ...current,
          open: true,
          minimized: false,
          isRunning: true,
          needsGoogleReauth: false,
          items: nextItems,
        },
      });

      await runWithServerReady(async () => {
        await runDriveImportQueue(get, set, {
          resolveLutEntryForStock,
          refreshCacheSize,
          showToast,
        });
      });
    },

    reauthAndResumeDriveImport: async () => {
      const current = get().driveImport;
      if (!current || current.isRunning) return;

      await runWithServerReady(async () => {
        const authStore = useAuthStore.getState();
        const ok = authStore.isAuthenticated
          ? await authStore.reconnectGoogleDrive()
          : await authStore.signInWithGoogle();
        if (!ok) {
          const authErr = useAuthStore.getState().authError;
          if (authErr) {
            showToast(authErr);
          }
          return;
        }
        showToast('Đã kết nối lại Google Drive');
        await get().retryFailedDriveImports();
      });
    },

    setDriveImportMinimized: (minimized) => {
      const current = get().driveImport;
      if (!current) return;
      set({
        driveImport: {
          ...current,
          minimized,
        },
      });
    },

    closeDriveImportSheet: () => {
      const current = get().driveImport;
      if (!current) return;
      if (current.isRunning) {
        set({
          driveImport: {
            ...current,
            minimized: true,
          },
        });
        return;
      }
      set({ driveImport: null });
    },

    openRecentInEditor: async (edit, recipeToApply = null) => {
      let fileBlob = await webDarkroomStorage.loadBinaryFile(edit.rawFileKey);
      if (!fileBlob && edit.originalDriveFileId && isCloudSignedIn()) {
        set({ busyMessage: 'Đang tải ảnh gốc từ Google Drive...' });
        try {
          fileBlob = await ensureLocalRawBlob(edit);
        } finally {
          set({ busyMessage: null });
        }
      }
      if (!fileBlob) {
        if (!edit.originalDriveFileId) {
          showToast('Không tìm thấy file ảnh RAW trong bộ nhớ trình duyệt');
        }
        return false;
      }
      return openInternalIntoEditor({
        recentId: edit.id,
        rawFileKey: edit.rawFileKey,
        fileBlob,
        displayName: edit.displayName,
        existingRecent: edit,
        recipeToApply,
        isNewImport: false,
      });
    },

    selectEditorFilm: async (entry) => {
      const snap = get().activeEditorSession;
      const lutInfo = entry.assetPath
        ? await nc41WebEngine.setEditorLut(entry.assetPath)
        : await nc41WebEngine.setEditorLut(null);
      const lutExpectsSrgb = lutInfo ? !lutInfo.isLinearInputDefault : true;
      const nextParams: FilmParams = {
        ...snap.params,
        lutExpectsSrgb,
      };
      if (snap.hasImage) {
        nc41WebEngine.updateEditorParams(nextParams);
      }

      set((s) => ({
        hasPreImageEdits: snap.hasImage ? s.hasPreImageEdits : true,
        activeEditorSession: {
          ...s.activeEditorSession,
          filmStock: entry.stockId,
          lutAssetPath: entry.assetPath || null,
          lutExpectsSrgb,
          activeRecipeId: null,
          params: nextParams,
          hasUnsavedThumbChanges: snap.hasImage
            ? true
            : s.activeEditorSession.hasUnsavedThumbChanges,
        },
      }));

      if (snap.hasImage && snap.recentId && snap.rawFileKey) {
        const existing = get().recentEdits.find((r) => r.id === snap.recentId);
        await upsertRecentEntry({
          id: snap.recentId,
          rawFileKey: snap.rawFileKey,
          thumbnailKey: existing?.thumbnailKey ?? `thumb_${snap.recentId}.jpg`,
          displayName: snap.displayName,
          exifSummary: snap.exifText,
          megapixelsText: snap.megapixelsText,
          filmStock: entry.stockId,
          filmParams: nextParams,
          activeRecipeId: null,
          source: existing?.source ?? PhotoSource.IMPORTED,
          createdAt: existing?.createdAt,
        });
      }
    },

    applyRecipeToActiveEditor: async (recipe) => {
      const snap = get().activeEditorSession;
      if (!snap.hasImage) {
        get().prepareEmptyEditor(recipe);
        return 'prepared';
      }

      const entry = resolveLutEntryForStock(recipe.filmStock);
      const lutInfo = entry?.assetPath
        ? await nc41WebEngine.setEditorLut(entry.assetPath)
        : await nc41WebEngine.setEditorLut(null);
      const lutExpectsSrgb = lutInfo ? !lutInfo.isLinearInputDefault : true;

      const nextParams = applyRecipeToFilmParams(recipe, {
        ...snap.params,
        lutExpectsSrgb,
      });
      nc41WebEngine.updateEditorParams(nextParams);

      const matchedLocalRecipe = get().recipes.find((r) => r.id === recipe.id);
      const nextActiveRecipeId = matchedLocalRecipe ? matchedLocalRecipe.id : null;

      set((s) => ({
        pendingRecipeToApply: null,
        activeEditorSession: {
          ...s.activeEditorSession,
          filmStock: recipe.filmStock,
          lutAssetPath: entry?.assetPath ?? null,
          lutExpectsSrgb,
          activeRecipeId: nextActiveRecipeId,
          params: nextParams,
          isComparingToggle: false,
          hasUnsavedThumbChanges: true,
        },
      }));

      if (snap.recentId && snap.rawFileKey) {
        const existing = get().recentEdits.find((r) => r.id === snap.recentId);
        await upsertRecentEntry({
          id: snap.recentId,
          rawFileKey: snap.rawFileKey,
          thumbnailKey: existing?.thumbnailKey ?? `thumb_${snap.recentId}.jpg`,
          displayName: snap.displayName,
          exifSummary: snap.exifText,
          megapixelsText: snap.megapixelsText,
          filmStock: recipe.filmStock,
          filmParams: nextParams,
          activeRecipeId: nextActiveRecipeId,
          source: existing?.source ?? PhotoSource.IMPORTED,
          createdAt: existing?.createdAt,
        });
      }
      return 'applied';
    },

    applyEditorParams: (nextParams, markThumbDirty = true) => {
      const snap = get().activeEditorSession;
      if (snap.hasImage) {
        nc41WebEngine.updateEditorParams(nextParams);
      }
      set((s) => ({
        hasPreImageEdits: snap.hasImage ? s.hasPreImageEdits : true,
        activeEditorSession: {
          ...s.activeEditorSession,
          params: nextParams,
          hasUnsavedThumbChanges:
            snap.hasImage && markThumbDirty
              ? true
              : s.activeEditorSession.hasUnsavedThumbChanges,
        },
      }));
    },

    setEditorActiveRecipeId: (recipeId) => {
      set((s) => ({
        activeEditorSession: {
          ...s.activeEditorSession,
          activeRecipeId: recipeId,
        },
      }));
    },

    previewEditorParams: (nextParams) => {
      if (get().activeEditorSession.hasImage) {
        nc41WebEngine.updateEditorParams(nextParams);
      }
    },

    resetEditorParams: () => {
      const snap = get().activeEditorSession;
      const resetParams = createFilmParams({
        recipeEnabled: false,
        wbWhiteR: snap.params.wbWhiteR,
        wbWhiteG: snap.params.wbWhiteG,
        wbWhiteB: snap.params.wbWhiteB,
        wbAmbR: snap.params.wbAmbR,
        wbAmbG: snap.params.wbAmbG,
        wbAmbB: snap.params.wbAmbB,
        lutExpectsSrgb: snap.lutExpectsSrgb,
        inputIsSrgb: snap.params.inputIsSrgb,
        showOriginal: false,
      });
      if (snap.hasImage) {
        nc41WebEngine.setEditorSubjectMask(null, 0, 0, null);
        nc41WebEngine.setEditorRetouchLayer(null, null);
        nc41WebEngine.updateEditorParams(resetParams);
      }
      set((s) => ({
        hasPreImageEdits: false,
        activeEditorSession: {
          ...s.activeEditorSession,
          activeRecipeId: null,
          params: resetParams,
          isComparingToggle: false,
          hasUnsavedThumbChanges: snap.hasImage,
        },
      }));
      showToast('Đã đặt lại thông số');
    },

    setEditorComparingToggle: (active) => {
      const snap = get().activeEditorSession;
      const nextParams: FilmParams = {
        ...snap.params,
        showOriginal: active,
      };
      if (snap.hasImage) {
        nc41WebEngine.updateEditorParams(nextParams);
      }
      set((s) => ({
        activeEditorSession: {
          ...s.activeEditorSession,
          isComparingToggle: active,
          params: nextParams,
        },
      }));
    },

    previewEditorViewport: (zoom, panX, panY) =>
      nc41WebEngine.setEditorViewport(zoom, panX, panY),

    setEditorViewport: (zoom, panX, panY) => {
      const clamped = nc41WebEngine.setEditorViewport(zoom, panX, panY);
      set((s) => ({
        activeEditorSession: {
          ...s.activeEditorSession,
          zoomScale: clamped.zoom,
          panX: clamped.panX,
          panY: clamped.panY,
        },
      }));
    },

    saveEditorProgress: async (editHistory) => {
      const snap = get().activeEditorSession;
      if (!snap.hasImage || !snap.recentId || !snap.rawFileKey) return false;

      const existing = get().recentEdits.find((r) => r.id === snap.recentId);
      const cleanParams: FilmParams = {
        ...snap.params,
        showOriginal: false,
      };
      const nextEditHistory =
        editHistory !== undefined
          ? editHistory
          : existing?.editHistory ?? null;
      const apiEditHistory = photoEditHistoryToApiHistory(nextEditHistory);

      const thumbnailKey = existing?.thumbnailKey ?? `thumb_${snap.recentId}.jpg`;
      const maskKey = subjectMaskStorageKey(snap.recentId);
      const activeMask = nc41WebEngine.getEditorSubjectMask();
      let maskPngToSync: Blob | null = null;
      if (activeMask) {
        let maskPng = nc41WebEngine.getEditorSubjectMaskPng();
        if (!maskPng) {
          maskPng = await encodeMaskToPngBlob(
            activeMask.data,
            activeMask.width,
            activeMask.height
          );
        }
        if (maskPng) {
          await webDarkroomStorage.saveBinaryFile(maskKey, maskPng);
          maskPngToSync = maskPng;
        }
      } else {
        await webDarkroomStorage.deleteBinaryFile(maskKey);
      }

      const retouchKey = retouchLayerStorageKey(snap.recentId);
      const activeRetouch = nc41WebEngine.getEditorRetouchLayer();
      let retouchPngToSync: Blob | null = null;
      if (activeRetouch) {
        let retouchPng = nc41WebEngine.getEditorRetouchLayerPng();
        if (!retouchPng) {
          retouchPng = await encodeRetouchLayerToPngBlob(activeRetouch);
        }
        if (retouchPng) {
          await webDarkroomStorage.saveBinaryFile(retouchKey, retouchPng);
          retouchPngToSync = retouchPng;
        }
      } else {
        await webDarkroomStorage.deleteBinaryFile(retouchKey);
      }

      let newThumbBlob: Blob | null = null;

      const fileBlob = await webDarkroomStorage.loadBinaryFile(snap.rawFileKey);
      if (fileBlob) {
        try {
          newThumbBlob = await nc41WebEngine.renderThumbnail({
            file: fileBlob,
            fileName: snap.displayName,
            lutAssetPath: snap.lutAssetPath,
            params: cleanParams,
            maxEdge: 540,
            halfSize: true,
            subjectMask: activeMask,
            retouchLayer: activeRetouch,
          });
          await webDarkroomStorage.saveBinaryFile(thumbnailKey, newThumbBlob);
        } catch {
          // ignore thumbnail error on save
        }
      }

      await upsertRecentEntry({
        id: snap.recentId,
        rawFileKey: snap.rawFileKey,
        thumbnailKey,
        displayName: snap.displayName,
        exifSummary: snap.exifText,
        megapixelsText: snap.megapixelsText,
        filmStock: snap.filmStock,
        filmParams: cleanParams,
        activeRecipeId: snap.activeRecipeId,
        source: existing?.source ?? PhotoSource.IMPORTED,
        createdAt: existing?.createdAt,
        editHistory: nextEditHistory,
      });

      const nextBaseline: SavedEditorBaseline = {
        hasSavedVersion: true,
        filmStock: snap.filmStock,
        lutAssetPath: snap.lutAssetPath,
        lutExpectsSrgb: snap.lutExpectsSrgb,
        activeRecipeId: snap.activeRecipeId,
        params: cleanParams,
      };

      set((s) => ({
        activeEditorSession: {
          ...s.activeEditorSession,
          hasUnsavedThumbChanges: false,
          savedBaseline: nextBaseline,
        },
      }));

      // Sync edited photo params & overwrite thumbnail on Drive by default without confirmation
      if (isCloudSignedIn() && existing?.syncedToCloud) {
        if (newThumbBlob && isDriveAccessAvailable()) {
          const isReplacing = Boolean(existing.thumbnailDriveFileId);
          let syncedToast: string | null = null;
          await runWithServerReady(async () => {
            set({
              uploadProgress: {
                active: true,
                stage: isReplacing
                  ? `Đang cập nhật thumbnail cho ${snap.displayName}...`
                  : `Đang tải thumbnail cho ${snap.displayName}...`,
                percent: 25,
              },
            });

            try {
              const thumbMime = newThumbBlob.type || 'image/jpeg';
              const session = await nc41ApiClient.createUploadSession({
                purpose: 'thumbnail',
                fileName: `thumb_${existing.id}_${Date.now()}.jpg`,
                mimeType: thumbMime,
                fileSizeBytes: newThumbBlob.size,
              });
              const uploaded = await nc41ApiClient.uploadBlobToDriveSession(
                session.uploadUrl,
                newThumbBlob,
                session.mimeType || thumbMime,
                (pct) => {
                  set({
                    uploadProgress: {
                      active: true,
                      stage: isReplacing
                        ? `Đang tải thumbnail mới lên Drive (${pct}%)`
                        : `Đang tải thumbnail lên Drive (${pct}%)`,
                      percent: 25 + Math.round(pct * 0.3),
                    },
                  });
                }
              );

              const layerWarnings: string[] = [];

              const retouchPatch: {
                retouchDriveFileId?: string | null;
                retouchMimeType?: string | null;
                retouchSizeBytes?: number;
              } = {};
              if (retouchPngToSync) {
                try {
                  set({
                    uploadProgress: {
                      active: true,
                      stage: 'Đang tải lớp xóa vật thể lên Drive (0%)',
                      percent: 55,
                    },
                  });
                  const retouchMime = retouchPngToSync.type || 'image/png';
                  const retouchSession =
                    await nc41ApiClient.createUploadSession({
                      purpose: 'retouch',
                      fileName: `retouch_${existing.id}_${Date.now()}.png`,
                      mimeType: retouchMime,
                      fileSizeBytes: retouchPngToSync.size,
                    });
                  const uploadedRetouch =
                    await nc41ApiClient.uploadBlobToDriveSession(
                      retouchSession.uploadUrl,
                      retouchPngToSync,
                      retouchSession.mimeType || retouchMime,
                      (pct) => {
                        set({
                          uploadProgress: {
                            active: true,
                            stage: `Đang tải lớp xóa vật thể lên Drive (${pct}%)`,
                            percent: 55 + Math.round(pct * 0.2),
                          },
                        });
                      }
                    );
                  retouchPatch.retouchDriveFileId = uploadedRetouch.id;
                  retouchPatch.retouchMimeType = retouchMime;
                  retouchPatch.retouchSizeBytes = retouchPngToSync.size;
                } catch (retouchErr) {
                  if (retouchErr instanceof ApiError && retouchErr.isDriveAuthError) {
                    throw retouchErr;
                  }
                  const detail =
                    retouchErr instanceof Error
                      ? retouchErr.message
                      : String(retouchErr);
                  console.warn('[saveEditorProgress] retouch sync failed:', detail);
                  layerWarnings.push(`lớp xóa vật thể (${detail})`);
                }
              } else if (existing.retouchDriveFileId) {
                retouchPatch.retouchDriveFileId = null;
                retouchPatch.retouchMimeType = null;
                retouchPatch.retouchSizeBytes = 0;
              }

              const subjectMaskPatch: {
                subjectMaskDriveFileId?: string | null;
                subjectMaskMimeType?: string | null;
                subjectMaskSizeBytes?: number;
              } = {};
              if (maskPngToSync) {
                try {
                  set({
                    uploadProgress: {
                      active: true,
                      stage: 'Đang tải mặt nạ chủ thể lên Drive (0%)',
                      percent: 75,
                    },
                  });
                  const maskMime = maskPngToSync.type || 'image/png';
                  const maskSession = await nc41ApiClient.createUploadSession({
                    purpose: 'subject_mask',
                    fileName: `subject_mask_${existing.id}_${Date.now()}.png`,
                    mimeType: maskMime,
                    fileSizeBytes: maskPngToSync.size,
                  });
                  const uploadedMask =
                    await nc41ApiClient.uploadBlobToDriveSession(
                      maskSession.uploadUrl,
                      maskPngToSync,
                      maskSession.mimeType || maskMime,
                      (pct) => {
                        set({
                          uploadProgress: {
                            active: true,
                            stage: `Đang tải mặt nạ chủ thể lên Drive (${pct}%)`,
                            percent: 75 + Math.round(pct * 0.15),
                          },
                        });
                      }
                    );
                  subjectMaskPatch.subjectMaskDriveFileId = uploadedMask.id;
                  subjectMaskPatch.subjectMaskMimeType = maskMime;
                  subjectMaskPatch.subjectMaskSizeBytes = maskPngToSync.size;
                } catch (maskErr) {
                  if (maskErr instanceof ApiError && maskErr.isDriveAuthError) {
                    throw maskErr;
                  }
                  const detail =
                    maskErr instanceof Error
                      ? maskErr.message
                      : String(maskErr);
                  console.warn('[saveEditorProgress] subject_mask sync failed:', detail);
                  layerWarnings.push(`mặt nạ chủ thể (${detail})`);
                }
              } else if (existing.subjectMaskDriveFileId) {
                subjectMaskPatch.subjectMaskDriveFileId = null;
                subjectMaskPatch.subjectMaskMimeType = null;
                subjectMaskPatch.subjectMaskSizeBytes = 0;
              }

              set({
                uploadProgress: {
                  active: true,
                  stage: 'Đang lưu thông tin chỉnh sửa...',
                  percent: 92,
                },
              });

              const baseUpdatePayload = {
                filmStock: snap.filmStock,
                params: filmParamsToApiParams(cleanParams),
                activeRecipeId: snap.activeRecipeId,
                thumbnailDriveFileId: uploaded.id,
                thumbnailMimeType: thumbMime,
                thumbnailSizeBytes: newThumbBlob.size,
                ...(isReplacing ? { confirmReplaceThumbnail: true } : {}),
              };

              let updated;
              try {
                updated = await nc41ApiClient.updatePhoto(existing.id, {
                  ...baseUpdatePayload,
                  ...retouchPatch,
                  ...subjectMaskPatch,
                  ...(apiEditHistory !== null
                    ? { editHistory: apiEditHistory }
                    : {}),
                });
              } catch (patchErr) {
                // Backward-compatibility if backend hasn't been migrated/restarted yet
                if (patchErr instanceof ApiError && patchErr.status === 400) {
                  updated = await nc41ApiClient.updatePhoto(
                    existing.id,
                    baseUpdatePayload
                  );
                  layerWarnings.push('metadata đồng bộ mới (hãy migrate/khởi động lại backend)');
                } else {
                  throw patchErr;
                }
              }

              const existingLocal =
                get().recentEdits.find((e) => e.id === existing.id) ?? existing;
              const mapped = mapApiPhotoToRecentEdit(updated, existingLocal);
              const nextList = [
                mapped,
                ...get().recentEdits.filter((e) => e.id !== mapped.id),
              ].sort((a, b) => b.updatedAt - a.updatedAt);

              set({
                recentEdits: nextList,
                uploadProgress: {
                  active: true,
                  stage: 'Hoàn tất',
                  percent: 100,
                },
              });
              await webDarkroomStorage.saveRecentEdits(nextList);
              void useAuthStore.getState().refreshDriveQuota();
              syncedToast =
                layerWarnings.length > 0
                  ? `Đã lưu thumbnail & thông số (chưa đồng bộ: ${layerWarnings.join(', ')})`
                  : isReplacing
                    ? 'Đã lưu tiến độ và cập nhật đầy đủ trên Google Drive'
                    : 'Đã lưu tiến độ chỉnh sửa';
            } catch (err) {
              try {
                const updatedMeta = await nc41ApiClient.updatePhoto(
                  existing.id,
                  {
                    filmStock: snap.filmStock,
                    params: filmParamsToApiParams(cleanParams),
                    activeRecipeId: snap.activeRecipeId,
                    ...(apiEditHistory !== null
                      ? { editHistory: apiEditHistory }
                      : {}),
                  }
                );
                const existingLocal =
                  get().recentEdits.find((e) => e.id === existing.id) ??
                  existing;
                const mapped = mapApiPhotoToRecentEdit(
                  updatedMeta,
                  existingLocal
                );
                const nextList = [
                  mapped,
                  ...get().recentEdits.filter((e) => e.id !== mapped.id),
                ].sort((a, b) => b.updatedAt - a.updatedAt);
                set({ recentEdits: nextList });
                await webDarkroomStorage.saveRecentEdits(nextList);
              } catch {
                syncedToast =
                  'Đã lưu cục bộ (chưa đồng bộ được lên máy chủ)';
              }
              if (!(err instanceof ApiError && err.isDriveAuthError)) {
                const msg = err instanceof Error ? err.message : String(err);
                syncedToast = `Đã lưu tiến độ (cập nhật thumbnail Drive thất bại: ${msg})`;
              }
            } finally {
              set({ uploadProgress: null });
            }
          });

          if (syncedToast) {
            showToast(syncedToast);
          } else {
            showToast('Đã lưu tiến độ chỉnh sửa');
          }
          return true;
        }

        if (newThumbBlob && existing.thumbnailDriveFileId) {
          useAuthStore
            .getState()
            .triggerDriveReauth(
              'Cần kết nối lại Google Drive để ghi đè thumbnail cũ.'
            );
        }

        try {
          const updatedMeta = await nc41ApiClient.updatePhoto(existing.id, {
            filmStock: snap.filmStock,
            params: filmParamsToApiParams(cleanParams),
            activeRecipeId: snap.activeRecipeId,
            ...(apiEditHistory !== null ? { editHistory: apiEditHistory } : {}),
          });
          const existingLocal =
            get().recentEdits.find((e) => e.id === existing.id) ?? existing;
          const mapped = mapApiPhotoToRecentEdit(updatedMeta, existingLocal);
          const nextList = [
            mapped,
            ...get().recentEdits.filter((e) => e.id !== mapped.id),
          ].sort((a, b) => b.updatedAt - a.updatedAt);
          set({ recentEdits: nextList });
          await webDarkroomStorage.saveRecentEdits(nextList);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          showToast(`Đã lưu cục bộ (chưa đồng bộ được lên máy chủ: ${msg})`);
          return true;
        }
      }

      showToast('Đã lưu tiến độ chỉnh sửa');
      return true;
    },

    discardEditorChanges: async () => {
      const snap = get().activeEditorSession;
      if (!snap.hasImage || !snap.recentId || !snap.rawFileKey) return;

      const baseline = snap.savedBaseline;
      if (!baseline) {
        set((s) => ({
          activeEditorSession: {
            ...s.activeEditorSession,
            hasUnsavedThumbChanges: false,
          },
        }));
        return;
      }

      if (baseline.lutAssetPath !== snap.lutAssetPath) {
        await nc41WebEngine.setEditorLut(baseline.lutAssetPath);
      }

      let revertedMask: SubjectMaskBuffer | null = null;
      const savedMaskBlob = await webDarkroomStorage.loadBinaryFile(
        subjectMaskStorageKey(snap.recentId)
      );
      if (savedMaskBlob) {
        const decodedMask = await decodeMaskPngBlob(savedMaskBlob);
        if (decodedMask) {
          revertedMask = {
            data: decodedMask.mask,
            width: decodedMask.width,
            height: decodedMask.height,
          };
          nc41WebEngine.setEditorSubjectMask(
            decodedMask.mask,
            decodedMask.width,
            decodedMask.height,
            savedMaskBlob
          );
        } else {
          nc41WebEngine.setEditorSubjectMask(null, 0, 0, null);
        }
      } else {
        nc41WebEngine.setEditorSubjectMask(null, 0, 0, null);
      }

      let revertedRetouch: RetouchLayerBuffer | null = null;
      const savedRetouchBlob = await webDarkroomStorage.loadBinaryFile(
        retouchLayerStorageKey(snap.recentId)
      );
      if (savedRetouchBlob) {
        const decodedRetouch =
          await decodeRetouchLayerPngBlob(savedRetouchBlob);
        if (decodedRetouch) {
          revertedRetouch = decodedRetouch;
          nc41WebEngine.setEditorRetouchLayer(decodedRetouch, savedRetouchBlob);
        } else {
          nc41WebEngine.setEditorRetouchLayer(null, null);
        }
      } else {
        nc41WebEngine.setEditorRetouchLayer(null, null);
      }

      nc41WebEngine.updateEditorParams(baseline.params);

      if (!baseline.hasSavedVersion) {
        const existing = get().recentEdits.find((r) => r.id === snap.recentId);
        const thumbnailKey =
          existing?.thumbnailKey ?? `thumb_${snap.recentId}.jpg`;
        const fileBlob = await webDarkroomStorage.loadBinaryFile(
          snap.rawFileKey
        );
        if (fileBlob) {
          try {
            const origThumb = await nc41WebEngine.renderThumbnail({
              file: fileBlob,
              fileName: snap.displayName,
              lutAssetPath: baseline.lutAssetPath,
              params: baseline.params,
              maxEdge: 540,
              halfSize: true,
              subjectMask: revertedMask,
              retouchLayer: revertedRetouch,
            });
            await webDarkroomStorage.saveBinaryFile(thumbnailKey, origThumb);
          } catch {
            // ignore thumbnail fallback error
          }
        }
        await upsertRecentEntry({
          id: snap.recentId,
          rawFileKey: snap.rawFileKey,
          thumbnailKey,
          displayName: snap.displayName,
          exifSummary: snap.exifText,
          megapixelsText: snap.megapixelsText,
          filmStock: baseline.filmStock,
          filmParams: baseline.params,
          activeRecipeId: null,
          source: existing?.source ?? PhotoSource.IMPORTED,
          createdAt: existing?.createdAt,
        });
      }

      set((s) => ({
        activeEditorSession: {
          ...s.activeEditorSession,
          filmStock: baseline.filmStock,
          lutAssetPath: baseline.lutAssetPath,
          lutExpectsSrgb: baseline.lutExpectsSrgb,
          activeRecipeId: baseline.activeRecipeId,
          params: baseline.params,
          hasUnsavedThumbChanges: false,
        },
      }));
    },

    leaveEditor: async () => {
      const snap = get().activeEditorSession;
      if (!snap.hasImage) return;
      if (snap.hasUnsavedThumbChanges) {
        await get().discardEditorChanges();
      }
    },

    exportEditorFullRes: async (savedRecipeLabel = null, quality = 1) => {
      const snap = get().activeEditorSession;
      if (!snap.hasImage || !snap.rawFileKey || get().exportProgress?.active) {
        return;
      }

      const existing = snap.recentId
        ? get().recentEdits.find((e) => e.id === snap.recentId)
        : null;

      let fileBlob = await webDarkroomStorage.loadBinaryFile(snap.rawFileKey);
      if (!fileBlob && existing) {
        set({
          exportProgress: {
            active: true,
            stage: 'Đang tải ảnh gốc từ Google Drive...',
            percent: 5,
          },
        });
        try {
          fileBlob = await ensureLocalRawBlob(existing);
        } catch (err) {
          set({ exportProgress: null });
          const msg = err instanceof Error ? err.message : String(err);
          showToast(`Tải ảnh gốc thất bại: ${msg}`);
          return;
        }
      }
      if (!fileBlob) {
        set({ exportProgress: null });
        showToast('RAW file missing from browser storage');
        return;
      }

      const label =
        savedRecipeLabel ??
        (snap.params.recipeEnabled === false
          ? 'Lightroom'
          : FILM_STOCK_META[snap.filmStock].displayName);
      let lastPercent = -1;
      const updateExportProgress = (stage: string, percent: number) => {
        const clamped = Math.max(0, Math.min(100, Math.round(percent)));
        if (clamped === lastPercent && get().exportProgress?.stage === stage) {
          return;
        }
        lastPercent = clamped;
        set({
          exportProgress: {
            active: true,
            stage,
            percent: clamped,
          },
        });
      };

      updateExportProgress('Đang giải mã ảnh gốc...', 12);
      try {
        const cleanParams: FilmParams = {
          ...snap.params,
          showOriginal: false,
        };
        const jpegBlob = await nc41WebEngine.exportJpeg({
          file: fileBlob,
          fileName: snap.displayName,
          lutAssetPath: snap.lutAssetPath,
          params: cleanParams,
          quality,
          onProgress: (stage, ratio) => {
            if (stage === 'decode') {
              updateExportProgress(
                'Đang giải mã ảnh gốc...',
                12 + ratio * 13
              );
            } else {
              updateExportProgress(
                'Đang xuất ảnh JPEG...',
                25 + ratio * 75
              );
            }
          },
        });
        const filename = buildExportFilename(snap.displayName, label);
        downloadBlob(jpegBlob, filename);
        showToast(`Đã xuất ${filename}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Xuất ảnh thất bại: ${msg}`);
      } finally {
        set({ exportProgress: null });
      }
    },

    saveOrUpdateRecipe: async (options) => {
      const snap = get().activeEditorSession;
      const filmStock = options.filmStock ?? snap.filmStock;
      const params = options.params ?? snap.params;
      const existingList = [...get().recipes];

      let saved: CustomRecipe;
      let slotIndex: number;
      let updated = false;

      if (options.updateRecipeId) {
        const idx = existingList.findIndex(
          (r) => r.id === options.updateRecipeId
        );
        if (idx >= 0) {
          saved = updateRecipeFromParams(existingList[idx], {
            name: options.name,
            filmStock,
            params,
            includeExposure: options.includeExposure,
          });
          if (isCloudSignedIn()) {
            const { executed, result: apiSaved } = await runWithServerReady(
              async () => {
                try {
                  return await nc41ApiClient.updateRecipe(
                    saved.id,
                    mapCustomRecipeToPayload(saved)
                  );
                } catch (err) {
                  const msg = err instanceof Error ? err.message : String(err);
                  showToast(`Lưu công thức lên máy chủ thất bại: ${msg}`);
                  return null;
                }
              }
            );
            if (executed && apiSaved) {
              saved = mapApiRecipeToCustomRecipe(apiSaved);
            }
          }
          existingList[idx] = saved;
          slotIndex = idx + 1;
          updated = true;
        } else {
          saved = createRecipeFromParams({
            name: options.name,
            filmStock,
            params,
            includeExposure: options.includeExposure,
          });
          if (isCloudSignedIn()) {
            const { executed, result: apiSaved } = await runWithServerReady(
              async () => {
                try {
                  return await nc41ApiClient.createRecipe(
                    mapCustomRecipeToPayload(saved)
                  );
                } catch (err) {
                  const msg = err instanceof Error ? err.message : String(err);
                  showToast(`Lưu công thức lên máy chủ thất bại: ${msg}`);
                  return null;
                }
              }
            );
            if (executed && apiSaved) {
              saved = mapApiRecipeToCustomRecipe(apiSaved);
            }
          }
          existingList.unshift(saved);
          slotIndex = 1;
        }
      } else {
        saved = createRecipeFromParams({
          name: options.name,
          filmStock,
          params,
          includeExposure: options.includeExposure,
        });
        if (isCloudSignedIn()) {
          const { executed, result: apiSaved } = await runWithServerReady(
            async () => {
              try {
                return await nc41ApiClient.createRecipe(
                  mapCustomRecipeToPayload(saved)
                );
              } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                showToast(`Lưu công thức lên máy chủ thất bại: ${msg}`);
                return null;
              }
            }
          );
          if (executed && apiSaved) {
            saved = mapApiRecipeToCustomRecipe(apiSaved);
          }
        }
        existingList.push(saved);
        slotIndex = existingList.length;
      }

      await webDarkroomStorage.saveRecipes(existingList);
      set((s) => ({
        recipes: existingList,
        activeEditorSession:
          options.linkToEditor !== false
            ? { ...s.activeEditorSession, activeRecipeId: saved.id }
            : s.activeEditorSession,
      }));

      const slotTag = `C${slotIndex}`;
      showToast(
        updated
          ? `Đã cập nhật ${slotTag} "${saved.name}"`
          : `Đã lưu vào ${slotTag} "${saved.name}"`
      );
      return { recipe: saved, slotTag, updated };
    },

    saveFullRecipe: async (recipe, existingId = null) => {
      const list = [...get().recipes];
      let finalRecipe = recipe;
      let slotNum: number;

      if (existingId) {
        const idx = list.findIndex((r) => r.id === existingId);
        if (idx >= 0) {
          if (isCloudSignedIn()) {
            const { executed, result: apiRes } = await runWithServerReady(
              async () => {
                try {
                  return await nc41ApiClient.updateRecipe(
                    existingId,
                    mapCustomRecipeToPayload(recipe)
                  );
                } catch (err) {
                  const msg = err instanceof Error ? err.message : String(err);
                  showToast(`Cập nhật máy chủ thất bại: ${msg}`);
                  return null;
                }
              }
            );
            if (executed && apiRes) {
              finalRecipe = mapApiRecipeToCustomRecipe(apiRes);
            }
          }
          list[idx] = finalRecipe;
          slotNum = idx + 1;
        } else {
          if (isCloudSignedIn()) {
            const { executed, result: apiRes } = await runWithServerReady(
              async () => {
                try {
                  return await nc41ApiClient.createRecipe(
                    mapCustomRecipeToPayload(recipe)
                  );
                } catch (err) {
                  const msg = err instanceof Error ? err.message : String(err);
                  showToast(`Lưu công thức lên máy chủ thất bại: ${msg}`);
                  return null;
                }
              }
            );
            if (executed && apiRes) {
              finalRecipe = mapApiRecipeToCustomRecipe(apiRes);
            }
          }
          list.push(finalRecipe);
          slotNum = list.length;
        }
      } else {
        if (isCloudSignedIn()) {
          const { executed, result: apiRes } = await runWithServerReady(
            async () => {
              try {
                return await nc41ApiClient.createRecipe(
                  mapCustomRecipeToPayload(recipe)
                );
              } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                showToast(`Lưu công thức lên máy chủ thất bại: ${msg}`);
                return null;
              }
            }
          );
          if (executed && apiRes) {
            finalRecipe = mapApiRecipeToCustomRecipe(apiRes);
          }
        }
        list.push(finalRecipe);
        slotNum = list.length;
      }
      await webDarkroomStorage.saveRecipes(list);
      set({ recipes: list });
      return slotNum;
    },

    upsertSavedCustomRecipe: async (recipe) => {
      const list = [...get().recipes];
      const existingIdx = list.findIndex((r) => r.id === recipe.id);
      let slotNum: number;
      if (existingIdx >= 0) {
        list[existingIdx] = recipe;
        slotNum = existingIdx + 1;
      } else {
        list.push(recipe);
        slotNum = list.length;
      }
      await webDarkroomStorage.saveRecipes(list);
      set({ recipes: list });
      return slotNum;
    },

    renameRecipe: async (recipeId, newName) => {
      const trimmed = newName.trim();
      if (!trimmed) return;
      const persistLocal = async () => {
        const next = get().recipes.map((r) =>
          r.id === recipeId ? { ...r, name: trimmed } : r
        );
        await webDarkroomStorage.saveRecipes(next);
        set({ recipes: next });
        showToast(`Đã đổi tên thành "${trimmed}"`);
      };

      if (isCloudSignedIn()) {
        await runWithServerReady(async () => {
          try {
            await nc41ApiClient.updateRecipe(recipeId, { name: trimmed });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            showToast(`Đổi tên thất bại: ${msg}`);
            return;
          }
          await persistLocal();
        });
        return;
      }

      await persistLocal();
    },

    duplicateRecipe: async (recipe) => {
      const executeDuplicate = async () => {
        let copy: CustomRecipe = {
          ...recipe,
          id: generateUuid(),
          name: `${recipe.name} (Bản sao)`,
          createdAt: Date.now(),
        };
        if (isCloudSignedIn()) {
          try {
            const apiRes = await nc41ApiClient.createRecipe(
              mapCustomRecipeToPayload(copy)
            );
            copy = mapApiRecipeToCustomRecipe(apiRes);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            showToast(`Nhân bản thất bại: ${msg}`);
            return;
          }
        }
        const next = [...get().recipes, copy];
        await webDarkroomStorage.saveRecipes(next);
        set({ recipes: next });
        showToast(`Đã lưu bản sao vào C${next.length}`);
      };

      if (isCloudSignedIn()) {
        await runWithServerReady(executeDuplicate);
        return;
      }
      await executeDuplicate();
    },

    deleteRecipe: async (recipeId) => {
      const executeDelete = async () => {
        if (isCloudSignedIn()) {
          try {
            await nc41ApiClient.deleteRecipe(recipeId);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            showToast(`Xóa công thức thất bại: ${msg}`);
            return;
          }
        }
        const next = get().recipes.filter((r) => r.id !== recipeId);
        await webDarkroomStorage.saveRecipes(next);
        set((s) => ({
          recipes: next,
          activeEditorSession:
            s.activeEditorSession.activeRecipeId === recipeId
              ? { ...s.activeEditorSession, activeRecipeId: null }
              : s.activeEditorSession,
        }));
        showToast('Đã xóa công thức');
      };

      if (isCloudSignedIn()) {
        await runWithServerReady(executeDelete);
        return;
      }
      await executeDelete();
    },

    saveRecipeFromViewerPhoto: async (edit, name) => {
      const executeSave = async () => {
        let recipe = createRecipeFromParams({
          name,
          filmStock: edit.filmStock,
          params: edit.params,
          includeExposure: Math.abs(edit.params.exposureEv) > 0.01,
        });
        if (isCloudSignedIn()) {
          try {
            const apiRes = await nc41ApiClient.createRecipe(
              mapCustomRecipeToPayload(recipe)
            );
            recipe = mapApiRecipeToCustomRecipe(apiRes);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            showToast(`Lưu công thức thất bại: ${msg}`);
            return;
          }
        }
        const next = [...get().recipes, recipe];
        await webDarkroomStorage.saveRecipes(next);
        set({ recipes: next });
        showToast(`Đã lưu vào C${next.length} "${recipe.name}"`);
      };

      if (isCloudSignedIn()) {
        await runWithServerReady(executeSave);
        return;
      }
      await executeSave();
    },

    deleteRecentEdits: executeDeletePhotos,

    shareRecentPhotos: async (targets) => {
      if (
        targets.length === 0 ||
        get().busyMessage ||
        get().exportProgress?.active
      ) {
        return;
      }
      const total = targets.length;
      let lastPercent = -1;
      const updateProgress = (stage: string, percent: number) => {
        const clamped = Math.max(0, Math.min(100, Math.round(percent)));
        if (clamped === lastPercent && get().exportProgress?.stage === stage) {
          return;
        }
        lastPercent = clamped;
        set({
          exportProgress: { active: true, stage, percent: clamped },
        });
      };
      updateProgress(
        total === 1 ? 'Đang chuẩn bị ảnh...' : `Đang xử lý 1/${total} ảnh...`,
        5
      );
      try {
        const files: File[] = [];
        for (let i = 0; i < total; i++) {
          const photo = targets[i];
          const prefix = total === 1 ? '' : `(${i + 1}/${total}) `;
          const base = (i / total) * 100;
          const span = 100 / total;
          updateProgress(`${prefix}Đang chuẩn bị ảnh...`, base + span * 0.08);
          const fileBlob = await ensureLocalRawBlob(photo);
          if (!fileBlob) continue;
          const lut = resolveLutEntryForStock(photo.filmStock);
          let photoMask: SubjectMaskBuffer | null = null;
          if (photo.id === get().activeEditorSession.recentId) {
            photoMask = nc41WebEngine.getEditorSubjectMask();
          } else {
            const cachedMaskBlob = await webDarkroomStorage.loadBinaryFile(
              subjectMaskStorageKey(photo.id)
            );
            if (cachedMaskBlob) {
              const decodedMask = await decodeMaskPngBlob(cachedMaskBlob);
              if (decodedMask) {
                photoMask = {
                  data: decodedMask.mask,
                  width: decodedMask.width,
                  height: decodedMask.height,
                };
              }
            }
          }
          const jpegBlob = await nc41WebEngine.exportJpeg({
            file: fileBlob,
            fileName: photo.displayName,
            lutAssetPath: lut?.assetPath ?? null,
            params: { ...photo.params, showOriginal: false },
            quality: 1,
            subjectMask: photoMask,
            onProgress: (stage, ratio) => {
              const localPct =
                stage === 'decode' ? 0.1 + ratio * 0.15 : 0.25 + ratio * 0.75;
              const label =
                stage === 'decode'
                  ? `${prefix}Đang giải mã ảnh gốc...`
                  : `${prefix}Đang xuất ảnh JPEG...`;
              updateProgress(label, base + span * localPct);
            },
          });
          const filename = buildExportFilename(
            photo.displayName,
            FILM_STOCK_META[photo.filmStock].displayName
          );
          files.push(new File([jpegBlob], filename, { type: 'image/jpeg' }));
        }

        if (files.length === 0) {
          showToast('Không thể chuẩn bị ảnh để chia sẻ');
          return;
        }
        const outcome = await shareOrDownloadFiles(files, 'NC41 Lab');
        if (outcome === 'downloaded') {
          showToast(`Đã tải xuống ${files.length} ảnh JPEG`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Chia sẻ thất bại: ${msg}`);
      } finally {
        set({ exportProgress: null });
      }
    },

    exportRecentPhotosBatch: async (targets) => {
      if (
        targets.length === 0 ||
        get().busyMessage ||
        get().exportProgress?.active
      ) {
        return;
      }
      const total = targets.length;
      let lastPercent = -1;
      const updateProgress = (stage: string, percent: number) => {
        const clamped = Math.max(0, Math.min(100, Math.round(percent)));
        if (clamped === lastPercent && get().exportProgress?.stage === stage) {
          return;
        }
        lastPercent = clamped;
        set({
          exportProgress: { active: true, stage, percent: clamped },
        });
      };
      updateProgress(
        total === 1
          ? 'Đang giải mã ảnh gốc...'
          : `Đang xuất 1/${total} ảnh...`,
        5
      );
      try {
        let exported = 0;
        for (let i = 0; i < total; i++) {
          const photo = targets[i];
          const prefix = total === 1 ? '' : `(${i + 1}/${total}) `;
          const base = (i / total) * 100;
          const span = 100 / total;
          updateProgress(`${prefix}Đang tải ảnh gốc...`, base + span * 0.08);
          const fileBlob = await ensureLocalRawBlob(photo);
          if (!fileBlob) continue;
          const lut = resolveLutEntryForStock(photo.filmStock);
          let photoMask: SubjectMaskBuffer | null = null;
          if (photo.id === get().activeEditorSession.recentId) {
            photoMask = nc41WebEngine.getEditorSubjectMask();
          } else {
            const cachedMaskBlob = await webDarkroomStorage.loadBinaryFile(
              subjectMaskStorageKey(photo.id)
            );
            if (cachedMaskBlob) {
              const decodedMask = await decodeMaskPngBlob(cachedMaskBlob);
              if (decodedMask) {
                photoMask = {
                  data: decodedMask.mask,
                  width: decodedMask.width,
                  height: decodedMask.height,
                };
              }
            }
          }
          const jpegBlob = await nc41WebEngine.exportJpeg({
            file: fileBlob,
            fileName: photo.displayName,
            lutAssetPath: lut?.assetPath ?? null,
            params: { ...photo.params, showOriginal: false },
            quality: 1,
            subjectMask: photoMask,
            onProgress: (stage, ratio) => {
              const localPct =
                stage === 'decode' ? 0.1 + ratio * 0.15 : 0.25 + ratio * 0.75;
              const label =
                stage === 'decode'
                  ? `${prefix}Đang giải mã ảnh gốc...`
                  : `${prefix}Đang xuất ảnh JPEG...`;
              updateProgress(label, base + span * localPct);
            },
          });
          const filename = buildExportFilename(
            photo.displayName,
            FILM_STOCK_META[photo.filmStock].displayName
          );
          downloadBlob(jpegBlob, filename);
          exported++;
        }
        showToast(`Đã xuất ${exported} ảnh`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Xuất ảnh thất bại: ${msg}`);
      } finally {
        set({ exportProgress: null });
      }
    },

    clearRecentCache: async () => {
      await webDarkroomStorage.clearAll();
      viewerPreviewJobs.clear();
      if (isCloudSignedIn()) {
        // Only local cache cleared; reload cloud photo metadata list
        set({ cacheSizeMb: 0 });
        await get().syncFromCloud();
        showToast('Đã dọn bộ nhớ đệm trình duyệt (ảnh Google Drive vẫn giữ)');
      } else {
        set({ recentEdits: [], cacheSizeMb: 0 });
        showToast('Đã xóa bộ nhớ đệm ảnh RAW');
      }
    },
  };
});
