import { openDB, type IDBPDatabase } from 'idb';

import type { IDarkroomWebStorage } from './darkroomStorage.interface';
import type { CustomRecipe, RecentEdit } from '@/types/darkroom';
import type { FilmParams, FilmStockId } from '@/types/film';
import { generateUuid } from '@/utils/formatters';

const DB_NAME = 'nc41_darkroom_db';
const DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_FILES = 'files';
const KEY_RECIPES = 'recipes';
const KEY_RECENTS = 'recent_edits';
const OPFS_DIR_NAME = 'nc41_files';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META);
        }
        if (!db.objectStoreNames.contains(STORE_FILES)) {
          db.createObjectStore(STORE_FILES);
        }
      },
    });
  }
  return dbPromise;
}

function supportsOpfsCreateWritable(): boolean {
  try {
    if (typeof FileSystemFileHandle === 'undefined') return false;
    return typeof FileSystemFileHandle.prototype?.createWritable === 'function';
  } catch {
    return false;
  }
}

async function getOpfsDir(): Promise<FileSystemDirectoryHandle | null> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.getDirectory !== 'function'
  ) {
    return null;
  }
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OPFS_DIR_NAME, { create: true });
  } catch {
    return null;
  }
}

const objectUrlCache = new Map<string, string>();
type BinaryStorageChangeListener = (key: string | null) => void;
const binaryStorageChangeListeners = new Set<BinaryStorageChangeListener>();

export function subscribeBinaryStorageChanges(
  listener: BinaryStorageChangeListener
): () => void {
  binaryStorageChangeListeners.add(listener);
  return () => {
    binaryStorageChangeListeners.delete(listener);
  };
}

function notifyBinaryStorageChange(key: string | null): void {
  for (const listener of binaryStorageChangeListeners) {
    try {
      listener(key);
    } catch {
      // ignore listener errors
    }
  }
}

class WebDarkroomStorage implements IDarkroomWebStorage {
  async loadRecipes(): Promise<CustomRecipe[]> {
    const db = await getDb();
    const list = (await db.get(STORE_META, KEY_RECIPES)) as
      | CustomRecipe[]
      | undefined;
    return Array.isArray(list) ? list : [];
  }

  async saveRecipes(recipes: CustomRecipe[]): Promise<void> {
    const db = await getDb();
    await db.put(STORE_META, recipes, KEY_RECIPES);
  }

  async loadRecentEdits(): Promise<RecentEdit[]> {
    const db = await getDb();
    const list = (await db.get(STORE_META, KEY_RECENTS)) as
      | RecentEdit[]
      | undefined;
    return Array.isArray(list) ? list : [];
  }

  async saveRecentEdits(edits: RecentEdit[]): Promise<void> {
    const db = await getDb();
    await db.put(STORE_META, edits, KEY_RECENTS);
  }

  async saveBinaryFile(key: string, blob: Blob): Promise<void> {
    if (!blob || blob.size === 0) {
      return;
    }

    const prevUrl = objectUrlCache.get(key);
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
      objectUrlCache.delete(key);
    }

    const opfsDir = await getOpfsDir();
    if (opfsDir && supportsOpfsCreateWritable()) {
      try {
        const fileHandle = await opfsDir.getFileHandle(key, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        notifyBinaryStorageChange(key);
        return;
      } catch {
        // Clean up any partial/0-byte OPFS entry before falling back to IndexedDB
        await opfsDir.removeEntry(key).catch(() => {});
      }
    } else if (opfsDir) {
      // On iOS Safari/Chrome WebKit, createWritable is unsupported on the main thread.
      // Remove any stale 0-byte OPFS entry so loadBinaryFile always reads IndexedDB.
      await opfsDir.removeEntry(key).catch(() => {});
    }

    const db = await getDb();
    await db.put(STORE_FILES, blob, key);
    notifyBinaryStorageChange(key);
  }

  async loadBinaryFile(key: string): Promise<Blob | null> {
    const opfsDir = await getOpfsDir();
    if (opfsDir) {
      try {
        const fileHandle = await opfsDir.getFileHandle(key);
        const file = await fileHandle.getFile();
        if (file && file.size > 0) {
          return file;
        }
        // Evict stale 0-byte OPFS entry (e.g. left by iOS WebKit when createWritable threw)
        await opfsDir.removeEntry(key).catch(() => {});
      } catch {
        // Check IndexedDB fallback
      }
    }

    const db = await getDb();
    const blob = (await db.get(STORE_FILES, key)) as Blob | undefined;
    if (blob && blob.size > 0) {
      return blob;
    }
    return null;
  }

  async getObjectUrl(key: string): Promise<string | null> {
    const cached = objectUrlCache.get(key);
    if (cached) return cached;

    const blob = await this.loadBinaryFile(key);
    if (!blob) return null;

    const url = URL.createObjectURL(blob);
    objectUrlCache.set(key, url);
    return url;
  }

  async deleteBinaryFile(key: string): Promise<void> {
    const prevUrl = objectUrlCache.get(key);
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
      objectUrlCache.delete(key);
    }

    const opfsDir = await getOpfsDir();
    if (opfsDir) {
      try {
        await opfsDir.removeEntry(key);
      } catch {
        // ignore if missing
      }
    }

    const db = await getDb();
    await db.delete(STORE_FILES, key);
    notifyBinaryStorageChange(key);
  }

  async estimateCacheSizeMb(): Promise<number> {
    let totalBytes = 0;
    const opfsDir = await getOpfsDir();
    if (opfsDir) {
      try {
        const entries = (
          opfsDir as unknown as {
            values(): AsyncIterable<FileSystemHandle>;
          }
        ).values();
        for await (const handle of entries) {
          if (handle.kind === 'file') {
            const file = await (handle as FileSystemFileHandle).getFile();
            totalBytes += file.size;
          }
        }
      } catch {
        // ignore
      }
    }

    const db = await getDb();
    const keys = await db.getAllKeys(STORE_FILES);
    for (const k of keys) {
      const val = (await db.get(STORE_FILES, k)) as Blob | undefined;
      if (val) totalBytes += val.size;
    }

    return Math.round((totalBytes / (1024 * 1024)) * 10) / 10;
  }

  async clearAll(): Promise<void> {
    for (const url of objectUrlCache.values()) {
      URL.revokeObjectURL(url);
    }
    objectUrlCache.clear();

    const opfsDir = await getOpfsDir();
    if (opfsDir) {
      try {
        const keys: string[] = [];
        const entries = (
          opfsDir as unknown as {
            keys(): AsyncIterable<string>;
          }
        ).keys();
        for await (const name of entries) {
          keys.push(name);
        }
        await Promise.all(
          keys.map((name) => opfsDir.removeEntry(name).catch(() => {}))
        );
      } catch {
        // ignore
      }
    }

    const db = await getDb();
    await db.clear(STORE_FILES);
    await db.put(STORE_META, [], KEY_RECENTS);
    notifyBinaryStorageChange(null);
  }
}

export const webDarkroomStorage = new WebDarkroomStorage();

export function createRecipeFromParams(options: {
  name: string;
  filmStock: FilmStockId;
  params: FilmParams;
  includeExposure: boolean;
}): CustomRecipe {
  return {
    id: generateUuid(),
    name: options.name.trim() || 'Untitled Recipe',
    filmStock: options.filmStock,
    includeExposure: options.includeExposure,
    exposureEv: options.params.exposureEv,
    dynamicRange: options.params.dynamicRange,
    highlightTone: options.params.highlightTone,
    shadowTone: options.params.shadowTone,
    color: options.params.color,
    colorChromeEffect: options.params.colorChromeEffect,
    colorChromeBlue: options.params.colorChromeBlue,
    wbMode: options.params.wbMode,
    wbKelvin: options.params.wbKelvin,
    wbShiftRed: options.params.wbShiftRed,
    wbShiftBlue: options.params.wbShiftBlue,
    clarity: options.params.clarity,
    sharpness: options.params.sharpness,
    noiseReduction: options.params.noiseReduction,
    grain: options.params.grain,
    grainSize: options.params.grainSize,
    createdAt: Date.now(),
  };
}

export function updateRecipeFromParams(
  existing: CustomRecipe,
  options: {
    name: string;
    filmStock: FilmStockId;
    params: FilmParams;
    includeExposure: boolean;
  }
): CustomRecipe {
  return {
    ...existing,
    name: options.name.trim() || existing.name,
    filmStock: options.filmStock,
    includeExposure: options.includeExposure,
    exposureEv: options.params.exposureEv,
    dynamicRange: options.params.dynamicRange,
    highlightTone: options.params.highlightTone,
    shadowTone: options.params.shadowTone,
    color: options.params.color,
    colorChromeEffect: options.params.colorChromeEffect,
    colorChromeBlue: options.params.colorChromeBlue,
    wbMode: options.params.wbMode,
    wbKelvin: options.params.wbKelvin,
    wbShiftRed: options.params.wbShiftRed,
    wbShiftBlue: options.params.wbShiftBlue,
    clarity: options.params.clarity,
    sharpness: options.params.sharpness,
    noiseReduction: options.params.noiseReduction,
    grain: options.params.grain,
    grainSize: options.params.grainSize,
  };
}
