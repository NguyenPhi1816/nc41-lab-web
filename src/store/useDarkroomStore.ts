import { create } from 'zustand';

import { nc41WebEngine } from '@/engine/nc41WebEngine';
import {
  createRecipeFromParams,
  updateRecipeFromParams,
  webDarkroomStorage,
} from '@/storage/webDarkroomStorage';
import { PhotoSource, type CustomRecipe, type RecentEdit } from '@/types/darkroom';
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
import {
  buildExportFilename,
  downloadBlob,
  shareOrDownloadFiles,
} from '@/utils/webFileIo';

export type HomeTab = 'DARKROOM' | 'RECIPES';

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
}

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
  params: createFilmParams(),
  zoomScale: 1,
  panX: 0,
  panY: 0,
  isComparingToggle: false,
  hasImage: false,
  hasUnsavedThumbChanges: false,
};

interface DarkroomStoreState {
  initialized: boolean;
  recipes: CustomRecipe[];
  recentEdits: RecentEdit[];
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
  setActiveHomeTab: (tab: HomeTab) => void;
  setPendingRecipeToApply: (recipe: CustomRecipe | null) => void;
  prepareEmptyEditor: (recipeToApply?: CustomRecipe | null) => void;
  setEditingRecipeId: (id: string | null) => void;
  setViewerTarget: (photoId: string | null, listIds?: string[] | null) => void;
  showToast: (message: string) => void;
  clearToast: () => void;

  // Editor actions
  openFileInEditor: (
    file: File,
    recipeToApply?: CustomRecipe | null
  ) => Promise<boolean>;
  openRecentInEditor: (
    edit: RecentEdit,
    recipeToApply?: CustomRecipe | null
  ) => Promise<boolean>;
  selectEditorFilm: (entry: LutEntry) => Promise<void>;
  applyEditorParams: (nextParams: FilmParams, markThumbDirty?: boolean) => void;
  previewEditorParams: (nextParams: FilmParams) => void;
  resetEditorParams: () => void;
  setEditorComparingToggle: (active: boolean) => void;
  setEditorViewport: (zoom: number, panX: number, panY: number) => void;
  previewEditorViewport: (
    zoom: number,
    panX: number,
    panY: number
  ) => { zoom: number; panX: number; panY: number };
  leaveEditor: () => Promise<void>;
  exportEditorFullRes: (savedRecipeLabel?: string | null) => Promise<void>;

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
    };

    const nextList = [
      nextItem,
      ...get().recentEdits.filter((e) => e.id !== entry.id),
    ].sort((a, b) => b.updatedAt - a.updatedAt);

    set({ recentEdits: nextList });
    await webDarkroomStorage.saveRecentEdits(nextList);
    await refreshCacheSize();
  };

  const openInternalIntoEditor = async (options: {
    recentId: string;
    rawFileKey: string;
    fileBlob: Blob;
    displayName: string;
    existingRecent?: RecentEdit | null;
    recipeToApply?: CustomRecipe | null;
  }): Promise<boolean> => {
    set({ busyMessage: 'Decoding RAW...' });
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
        dynamicRange: autoDr,
        wbWhiteR: decoded.wbWhiteR,
        wbWhiteG: decoded.wbWhiteG,
        wbWhiteB: decoded.wbWhiteB,
        wbAmbR: decoded.wbAmbR,
        wbAmbG: decoded.wbAmbG,
        wbAmbB: decoded.wbAmbB,
        lutExpectsSrgb,
      });

      let finalParams: FilmParams;
      if (options.recipeToApply) {
        finalParams = applyRecipeToFilmParams(
          options.recipeToApply,
          baseWithWb
        );
      } else if (options.existingRecent) {
        finalParams = {
          ...options.existingRecent.params,
          wbWhiteR: decoded.wbWhiteR,
          wbWhiteG: decoded.wbWhiteG,
          wbWhiteB: decoded.wbWhiteB,
          wbAmbR: decoded.wbAmbR,
          wbAmbG: decoded.wbAmbG,
          wbAmbB: decoded.wbAmbB,
          lutExpectsSrgb,
          showOriginal: false,
        };
      } else if (wasPreImageCustomized) {
        finalParams = {
          ...prevSession.params,
          wbWhiteR: decoded.wbWhiteR,
          wbWhiteG: decoded.wbWhiteG,
          wbWhiteB: decoded.wbWhiteB,
          wbAmbR: decoded.wbAmbR,
          wbAmbG: decoded.wbAmbG,
          wbAmbB: decoded.wbAmbB,
          lutExpectsSrgb,
          showOriginal: false,
        };
      } else {
        finalParams = baseWithWb;
      }

      nc41WebEngine.updateEditorParams(finalParams);
      nc41WebEngine.setEditorViewport(1, 0, 0);

      const thumbnailKey = `thumb_${options.recentId}.jpg`;
      const existingThumb = options.existingRecent
        ? await webDarkroomStorage.loadBinaryFile(thumbnailKey)
        : null;
      const shouldRenderThumb =
        !existingThumb || Boolean(options.recipeToApply);

      if (shouldRenderThumb) {
        try {
          const thumbBlob = await nc41WebEngine.renderThumbnail({
            file: options.fileBlob,
            fileName: options.displayName,
            lutAssetPath,
            params: finalParams,
            maxEdge: 540,
            halfSize: true,
          });
          await webDarkroomStorage.saveBinaryFile(thumbnailKey, thumbBlob);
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

      set({
        pendingRecipeToApply: null,
        hasPreImageEdits: false,
        activeEditorSession: {
          recentId: options.recentId,
          rawFileKey: options.rawFileKey,
          displayName: options.displayName,
          exifText: decoded.exifSummary || 'RAW',
          megapixelsText: decoded.megapixelsText || '24MP',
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
          hasUnsavedThumbChanges: false,
        },
      });

      await upsertRecentEntry({
        id: options.recentId,
        rawFileKey: options.rawFileKey,
        thumbnailKey,
        displayName: options.displayName,
        exifSummary: decoded.exifSummary || 'RAW',
        megapixelsText: decoded.megapixelsText || '24MP',
        filmStock: targetStock,
        filmParams: finalParams,
        activeRecipeId: resolvedRecipeId,
        source: options.existingRecent?.source ?? PhotoSource.IMPORTED,
        createdAt: options.existingRecent?.createdAt,
      });

      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`Open failed: ${msg}`);
      return false;
    } finally {
      set({ busyMessage: null });
    }
  };

  return {
    initialized: false,
    recipes: [],
    recentEdits: [],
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
          recentEdits: [...recentEdits].sort((a, b) => b.updatedAt - a.updatedAt),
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

    setActiveHomeTab: (tab) => set({ activeHomeTab: tab }),
    setPendingRecipeToApply: (recipe) => set({ pendingRecipeToApply: recipe }),

    prepareEmptyEditor: (recipeToApply = null) => {
      const targetStock =
        recipeToApply?.filmStock ?? FilmStockId.CLASSIC_NEG;
      const defaultLut = resolveLutEntryForStock(targetStock);
      const initialParams = recipeToApply
        ? applyRecipeToFilmParams(recipeToApply, createFilmParams())
        : createFilmParams();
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

    openFileInEditor: async (file, recipeToApply = null) => {
      const recentId = generateUuid();
      const rawFileKey = `raw_${recentId}_${file.name}`;
      await webDarkroomStorage.saveBinaryFile(rawFileKey, file);
      return openInternalIntoEditor({
        recentId,
        rawFileKey,
        fileBlob: file,
        displayName: file.name,
        recipeToApply,
      });
    },

    openRecentInEditor: async (edit, recipeToApply = null) => {
      const fileBlob = await webDarkroomStorage.loadBinaryFile(edit.rawFileKey);
      if (!fileBlob) {
        showToast('RAW file missing from browser storage');
        return false;
      }
      return openInternalIntoEditor({
        recentId: edit.id,
        rawFileKey: edit.rawFileKey,
        fileBlob,
        displayName: edit.displayName,
        existingRecent: edit,
        recipeToApply,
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
          thumbnailKey: `thumb_${snap.recentId}.jpg`,
          displayName: snap.displayName,
          exifSummary: snap.exifText,
          megapixelsText: snap.megapixelsText,
          filmStock: entry.stockId,
          filmParams: nextParams,
          activeRecipeId: snap.activeRecipeId,
          source: existing?.source ?? PhotoSource.IMPORTED,
          createdAt: existing?.createdAt,
        });
      }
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

    previewEditorParams: (nextParams) => {
      if (get().activeEditorSession.hasImage) {
        nc41WebEngine.updateEditorParams(nextParams);
      }
    },

    resetEditorParams: () => {
      const snap = get().activeEditorSession;
      const resetParams = createFilmParams({
        wbWhiteR: snap.params.wbWhiteR,
        wbWhiteG: snap.params.wbWhiteG,
        wbWhiteB: snap.params.wbWhiteB,
        wbAmbR: snap.params.wbAmbR,
        wbAmbG: snap.params.wbAmbG,
        wbAmbB: snap.params.wbAmbB,
        lutExpectsSrgb: snap.lutExpectsSrgb,
        showOriginal: false,
      });
      if (snap.hasImage) {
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
      showToast('Parameters reset');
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

    leaveEditor: async () => {
      const snap = get().activeEditorSession;
      if (!snap.hasImage || !snap.recentId || !snap.rawFileKey) return;

      const existing = get().recentEdits.find((r) => r.id === snap.recentId);
      const cleanParams: FilmParams = {
        ...snap.params,
        showOriginal: false,
      };

      if (snap.hasUnsavedThumbChanges) {
        const fileBlob = await webDarkroomStorage.loadBinaryFile(
          snap.rawFileKey
        );
        if (fileBlob) {
          try {
            const thumbBlob = await nc41WebEngine.renderThumbnail({
              file: fileBlob,
              fileName: snap.displayName,
              lutAssetPath: snap.lutAssetPath,
              params: cleanParams,
              maxEdge: 540,
              halfSize: true,
            });
            await webDarkroomStorage.saveBinaryFile(
              `thumb_${snap.recentId}.jpg`,
              thumbBlob
            );
          } catch {
            // ignore thumbnail error on leave
          }
        }
      }

      await upsertRecentEntry({
        id: snap.recentId,
        rawFileKey: snap.rawFileKey,
        thumbnailKey: `thumb_${snap.recentId}.jpg`,
        displayName: snap.displayName,
        exifSummary: snap.exifText,
        megapixelsText: snap.megapixelsText,
        filmStock: snap.filmStock,
        filmParams: cleanParams,
        activeRecipeId: snap.activeRecipeId,
        source: existing?.source ?? PhotoSource.IMPORTED,
        createdAt: existing?.createdAt,
      });

      set((s) => ({
        activeEditorSession: {
          ...s.activeEditorSession,
          hasUnsavedThumbChanges: false,
        },
      }));
    },

    exportEditorFullRes: async (savedRecipeLabel = null) => {
      const snap = get().activeEditorSession;
      if (!snap.hasImage || !snap.rawFileKey) return;

      const fileBlob = await webDarkroomStorage.loadBinaryFile(snap.rawFileKey);
      if (!fileBlob) {
        showToast('RAW file missing from browser storage');
        return;
      }

      const label = savedRecipeLabel ?? FILM_STOCK_META[snap.filmStock].displayName;
      set({ busyMessage: 'Developing Full-Res JPEG...' });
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
          quality: 0.94,
        });
        const filename = buildExportFilename(snap.displayName, label);
        downloadBlob(jpegBlob, filename);
        showToast(`Exported ${filename}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Export failed: ${msg}`);
      } finally {
        set({ busyMessage: null });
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
          existingList.push(saved);
          slotIndex = existingList.length;
        }
      } else {
        saved = createRecipeFromParams({
          name: options.name,
          filmStock,
          params,
          includeExposure: options.includeExposure,
        });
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
          ? `Updated ${slotTag} "${saved.name}"`
          : `Saved to ${slotTag} "${saved.name}"`
      );
      return { recipe: saved, slotTag, updated };
    },

    saveFullRecipe: async (recipe, existingId = null) => {
      const list = [...get().recipes];
      let slotNum: number;
      if (existingId) {
        const idx = list.findIndex((r) => r.id === existingId);
        if (idx >= 0) {
          list[idx] = recipe;
          slotNum = idx + 1;
        } else {
          list.push(recipe);
          slotNum = list.length;
        }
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
      const next = get().recipes.map((r) =>
        r.id === recipeId ? { ...r, name: trimmed } : r
      );
      await webDarkroomStorage.saveRecipes(next);
      set({ recipes: next });
      showToast(`Renamed to "${trimmed}"`);
    },

    duplicateRecipe: async (recipe) => {
      const copy: CustomRecipe = {
        ...recipe,
        id: generateUuid(),
        name: `${recipe.name} Copy`,
        createdAt: Date.now(),
      };
      const next = [...get().recipes, copy];
      await webDarkroomStorage.saveRecipes(next);
      set({ recipes: next });
      showToast(`Saved copy to C${next.length}`);
    },

    deleteRecipe: async (recipeId) => {
      const next = get().recipes.filter((r) => r.id !== recipeId);
      await webDarkroomStorage.saveRecipes(next);
      set((s) => ({
        recipes: next,
        activeEditorSession:
          s.activeEditorSession.activeRecipeId === recipeId
            ? { ...s.activeEditorSession, activeRecipeId: null }
            : s.activeEditorSession,
      }));
      showToast('Recipe deleted');
    },

    saveRecipeFromViewerPhoto: async (edit, name) => {
      const recipe = createRecipeFromParams({
        name,
        filmStock: edit.filmStock,
        params: edit.params,
        includeExposure: Math.abs(edit.params.exposureEv) > 0.01,
      });
      const next = [...get().recipes, recipe];
      await webDarkroomStorage.saveRecipes(next);
      set({ recipes: next });
      showToast(`Saved to C${next.length} "${recipe.name}"`);
    },

    deleteRecentEdits: async (targets) => {
      if (targets.length === 0) return;
      const targetIds = new Set(targets.map((t) => t.id));

      for (const item of targets) {
        await webDarkroomStorage.deleteBinaryFile(item.rawFileKey);
        await webDarkroomStorage.deleteBinaryFile(item.thumbnailKey);
        viewerPreviewJobs.delete(item.id);
      }

      const nextRecents = get().recentEdits.filter((e) => !targetIds.has(e.id));
      await webDarkroomStorage.saveRecentEdits(nextRecents);
      set({ recentEdits: nextRecents });
      await refreshCacheSize();
      showToast(
        targets.length === 1
          ? 'Photo deleted'
          : `Deleted ${targets.length} photos`
      );
    },

    shareRecentPhotos: async (targets) => {
      if (targets.length === 0 || get().busyMessage) return;
      set({
        busyMessage:
          targets.length === 1
            ? 'Preparing photo...'
            : `Developing ${targets.length} photos...`,
      });
      try {
        const files: File[] = [];
        for (const photo of targets) {
          const fileBlob = await webDarkroomStorage.loadBinaryFile(
            photo.rawFileKey
          );
          if (!fileBlob) continue;
          const lut = resolveLutEntryForStock(photo.filmStock);
          const jpegBlob = await nc41WebEngine.exportJpeg({
            file: fileBlob,
            fileName: photo.displayName,
            lutAssetPath: lut?.assetPath ?? null,
            params: { ...photo.params, showOriginal: false },
            quality: 0.92,
          });
          const filename = buildExportFilename(
            photo.displayName,
            FILM_STOCK_META[photo.filmStock].displayName
          );
          files.push(new File([jpegBlob], filename, { type: 'image/jpeg' }));
        }

        if (files.length === 0) {
          showToast('No photos could be prepared');
          return;
        }
        const outcome = await shareOrDownloadFiles(files, 'NC41 Lab');
        if (outcome === 'downloaded') {
          showToast(`Downloaded ${files.length} JPEG(s)`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Share failed: ${msg}`);
      } finally {
        set({ busyMessage: null });
      }
    },

    exportRecentPhotosBatch: async (targets) => {
      if (targets.length === 0 || get().busyMessage) return;
      set({
        busyMessage:
          targets.length === 1
            ? 'Developing Full-Res JPEG...'
            : `Exporting ${targets.length} photos...`,
      });
      try {
        let exported = 0;
        for (const photo of targets) {
          const fileBlob = await webDarkroomStorage.loadBinaryFile(
            photo.rawFileKey
          );
          if (!fileBlob) continue;
          const lut = resolveLutEntryForStock(photo.filmStock);
          const jpegBlob = await nc41WebEngine.exportJpeg({
            file: fileBlob,
            fileName: photo.displayName,
            lutAssetPath: lut?.assetPath ?? null,
            params: { ...photo.params, showOriginal: false },
            quality: 0.94,
          });
          const filename = buildExportFilename(
            photo.displayName,
            FILM_STOCK_META[photo.filmStock].displayName
          );
          downloadBlob(jpegBlob, filename);
          exported++;
        }
        showToast(`Exported ${exported} photo(s)`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Export failed: ${msg}`);
      } finally {
        set({ busyMessage: null });
      }
    },

    clearRecentCache: async () => {
      await webDarkroomStorage.clearAll();
      viewerPreviewJobs.clear();
      set({ recentEdits: [], cacheSizeMb: 0 });
      showToast('Recent RAW cache cleared');
    },
  };
});
