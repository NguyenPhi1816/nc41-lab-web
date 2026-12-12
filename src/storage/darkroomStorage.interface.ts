import type { CustomRecipe, RecentEdit } from '@/types/darkroom';

/**
 * Abstraction for Web Darkroom persistence (implemented in Phase 4 with OPFS + IndexedDB).
 */
export interface IDarkroomWebStorage {
  loadRecipes(): Promise<CustomRecipe[]>;
  saveRecipes(recipes: CustomRecipe[]): Promise<void>;
  loadRecentEdits(): Promise<RecentEdit[]>;
  saveRecentEdits(edits: RecentEdit[]): Promise<void>;
  saveBinaryFile(key: string, blob: Blob): Promise<void>;
  loadBinaryFile(key: string): Promise<Blob | null>;
  deleteBinaryFile(key: string): Promise<void>;
  clearAll(): Promise<void>;
}
