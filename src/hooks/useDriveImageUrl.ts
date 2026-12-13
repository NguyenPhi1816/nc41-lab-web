import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, nc41ApiClient } from '@/services/nc41ApiClient';
import {
  subscribeBinaryStorageChanges,
  webDarkroomStorage,
} from '@/storage/webDarkroomStorage';
import { useAuthStore } from '@/store/useAuthStore';
import { useBackendStore } from '@/store/useBackendStore';

export type DriveImageLoadStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'error'
  | 'drive_disconnected';

export interface UseDriveImageUrlOptions {
  storageKey?: string | null;
  enabled?: boolean;
}

export interface UseDriveImageUrlResult {
  url: string | null;
  status: DriveImageLoadStatus;
  error: string | null;
  retry: () => void;
  invalidateAndRetry: () => void;
}

const RAW_FILE_EXTENSIONS = [
  '.raf',
  '.dng',
  '.arw',
  '.cr2',
  '.cr3',
  '.nef',
  '.nrw',
  '.orf',
  '.rw2',
  '.pef',
  '.srw',
  '.raw',
  '.3fr',
  '.iiq',
  '.x3f',
  '.gpr',
  '.tif',
  '.tiff',
];

const WEB_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'];

const WEB_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
]);

export function isRawImageFile(
  fileName?: string | null,
  mimeType?: string | null
): boolean {
  const lowerName = (fileName ?? '').trim().toLowerCase();
  if (
    lowerName &&
    RAW_FILE_EXTENSIONS.some((ext) => lowerName.endsWith(ext))
  ) {
    return true;
  }
  const lowerMime = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  if (!lowerMime) return false;
  if (lowerMime === 'application/octet-stream') {
    return !WEB_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  }
  return (
    lowerMime.includes('raw') ||
    lowerMime.includes('raf') ||
    lowerMime.includes('dng') ||
    lowerMime.includes('arw') ||
    lowerMime.includes('cr2') ||
    lowerMime.includes('cr3') ||
    lowerMime.includes('nef') ||
    lowerMime.includes('orf') ||
    lowerMime.includes('rw2') ||
    lowerMime.includes('fuji') ||
    lowerMime.includes('tiff')
  );
}

export function isWebRenderableImageFile(
  fileName?: string | null,
  mimeType?: string | null
): boolean {
  if (isRawImageFile(fileName, mimeType)) {
    return false;
  }
  const lowerMime = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  if (lowerMime && WEB_IMAGE_MIMES.has(lowerMime)) {
    return true;
  }
  const lowerName = (fileName ?? '').trim().toLowerCase();
  return WEB_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
}

/**
 * Inspects the leading magic bytes of a Blob to ensure it is a browser-renderable
 * image (JPEG/PNG/WebP/GIF/AVIF/BMP) rather than JSON, HTML, empty bytes, or camera RAW.
 */
export async function detectWebImageMimeFromBytes(
  blob: Blob
): Promise<string | null> {
  if (!blob || blob.size < 12) return null;
  try {
    const buffer = await blob.slice(0, 16).arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 12) return null;

    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return 'image/png';
    }
    // GIF: GIF87a / GIF89a
    if (
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38
    ) {
      return 'image/gif';
    }
    // WebP: RIFF....WEBP
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'image/webp';
    }
    // BMP: BM
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
      return 'image/bmp';
    }
    // ISO BMFF (AVIF / HEIF): ....ftyp(avif|avis|heic|heix|mif1)
    if (
      bytes[4] === 0x66 &&
      bytes[5] === 0x74 &&
      bytes[6] === 0x79 &&
      bytes[7] === 0x70
    ) {
      const brand = String.fromCharCode(
        bytes[8],
        bytes[9],
        bytes[10],
        bytes[11]
      ).toLowerCase();
      if (brand === 'avif' || brand === 'avis') {
        return 'image/avif';
      }
      if (brand === 'heic' || brand === 'heix' || brand === 'mif1') {
        return 'image/heic';
      }
    }

    return null;
  } catch {
    return null;
  }
}

async function normalizeWebImageBlob(blob: Blob): Promise<Blob | null> {
  const detectedMime = await detectWebImageMimeFromBytes(blob);
  if (!detectedMime) {
    return null;
  }
  const currentType = (blob.type || '').split(';')[0].trim().toLowerCase();
  if (currentType === detectedMime) {
    return blob;
  }
  // Ensure iOS WebKit always gets an explicit image/* MIME type on blob: URLs
  return new Blob([blob], { type: detectedMime });
}

// =========================================================================
// Shared Ref-Counted Object URL Pool & Bounded In-Memory Blob Cache
// =========================================================================

interface ObjectUrlEntry {
  url: string;
  refCount: number;
  revokeTimer: ReturnType<typeof setTimeout> | null;
}

const MAX_MEMORY_BLOB_CACHE = 80;
const REVOKE_GRACE_MS = 5000;

const objectUrlPool = new Map<string, ObjectUrlEntry>();
const memoryBlobCache = new Map<string, Blob>();
const inflightFetches = new Map<string, Promise<Blob>>();
const storageKeyToCacheKeys = new Map<string, Set<string>>();
const internalStorageWrites = new Set<string>();
const storageChangeSubscribers = new Map<string, Set<() => void>>();

function rememberMemoryBlob(cacheKey: string, blob: Blob): void {
  if (memoryBlobCache.has(cacheKey)) {
    memoryBlobCache.delete(cacheKey);
  }
  memoryBlobCache.set(cacheKey, blob);
  while (memoryBlobCache.size > MAX_MEMORY_BLOB_CACHE) {
    const oldestKey = memoryBlobCache.keys().next().value;
    if (!oldestKey) break;
    memoryBlobCache.delete(oldestKey);
  }
}

function linkStorageKey(storageKey: string | null | undefined, cacheKey: string): void {
  if (!storageKey) return;
  let set = storageKeyToCacheKeys.get(storageKey);
  if (!set) {
    set = new Set();
    storageKeyToCacheKeys.set(storageKey, set);
  }
  set.add(cacheKey);
}

function acquireObjectUrl(cacheKey: string, blob?: Blob): string | null {
  const existing = objectUrlPool.get(cacheKey);
  if (existing) {
    if (existing.revokeTimer) {
      clearTimeout(existing.revokeTimer);
      existing.revokeTimer = null;
    }
    existing.refCount += 1;
    return existing.url;
  }

  const sourceBlob = blob ?? memoryBlobCache.get(cacheKey);
  if (!sourceBlob) {
    return null;
  }

  const url = URL.createObjectURL(sourceBlob);
  objectUrlPool.set(cacheKey, {
    url,
    refCount: 1,
    revokeTimer: null,
  });
  return url;
}

function releaseObjectUrl(cacheKey: string): void {
  const existing = objectUrlPool.get(cacheKey);
  if (!existing) return;

  existing.refCount = Math.max(0, existing.refCount - 1);
  if (existing.refCount > 0) return;

  if (existing.revokeTimer) {
    clearTimeout(existing.revokeTimer);
  }
  existing.revokeTimer = setTimeout(() => {
    const current = objectUrlPool.get(cacheKey);
    if (current && current.refCount <= 0) {
      URL.revokeObjectURL(current.url);
      objectUrlPool.delete(cacheKey);
    }
  }, REVOKE_GRACE_MS);
}

export function invalidateDriveImageCache(cacheKey: string): void {
  memoryBlobCache.delete(cacheKey);
  const existing = objectUrlPool.get(cacheKey);
  if (existing) {
    if (existing.revokeTimer) {
      clearTimeout(existing.revokeTimer);
    }
    objectUrlPool.delete(cacheKey);
    // Delay revocation slightly so any unmounting/transitioning <img> on iOS WebKit
    // never flashes a broken frame while React swaps src.
    setTimeout(() => {
      URL.revokeObjectURL(existing.url);
    }, 1000);
  }
}

function clearAllDriveImageCaches(): void {
  memoryBlobCache.clear();
  for (const [key, entry] of objectUrlPool.entries()) {
    if (entry.revokeTimer) {
      clearTimeout(entry.revokeTimer);
    }
    objectUrlPool.delete(key);
    setTimeout(() => {
      URL.revokeObjectURL(entry.url);
    }, 1000);
  }
  storageKeyToCacheKeys.clear();
}

subscribeBinaryStorageChanges((changedKey) => {
  if (changedKey === null) {
    clearAllDriveImageCaches();
    for (const listeners of storageChangeSubscribers.values()) {
      for (const fn of listeners) fn();
    }
    return;
  }

  if (internalStorageWrites.has(changedKey)) {
    return;
  }

  const linkedKeys = storageKeyToCacheKeys.get(changedKey);
  if (linkedKeys) {
    for (const cacheKey of linkedKeys) {
      invalidateDriveImageCache(cacheKey);
    }
  }
  invalidateDriveImageCache(`local:${changedKey}`);

  const listeners = storageChangeSubscribers.get(changedKey);
  if (listeners) {
    for (const fn of listeners) fn();
  }
});

function buildCacheKey(
  driveFileId: string | null | undefined,
  contentPath: string | null | undefined,
  storageKey: string | null | undefined
): string | null {
  const cleanDriveId = driveFileId?.trim() || null;
  const cleanPath = contentPath?.trim() || null;
  const cleanStorage = storageKey?.trim() || null;

  if (cleanDriveId) return `drive:${cleanDriveId}`;
  if (cleanPath) return `path:${cleanPath}`;
  if (cleanStorage) return `local:${cleanStorage}`;
  return null;
}

function getIndexedDbCacheKey(
  storageKey: string | null | undefined,
  driveFileId: string | null | undefined
): string | null {
  const cleanStorage = storageKey?.trim();
  if (cleanStorage) return cleanStorage;
  const cleanDriveId = driveFileId?.trim();
  if (cleanDriveId) return `drive_thumb_${cleanDriveId}.jpg`;
  return null;
}

async function fetchValidatedDriveImageDeduped(
  cacheKey: string,
  driveFileId: string | null | undefined,
  contentPath: string | null | undefined
): Promise<Blob> {
  const existing = inflightFetches.get(cacheKey);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    const rawBlob = await nc41ApiClient.fetchDriveImageBlob(
      driveFileId,
      contentPath
    );
    const normalized = await normalizeWebImageBlob(rawBlob);
    if (!normalized) {
      throw new ApiError(
        415,
        'Dữ liệu ảnh tải từ Google Drive không đúng định dạng hình ảnh.'
      );
    }
    return normalized;
  })();

  inflightFetches.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    if (inflightFetches.get(cacheKey) === promise) {
      inflightFetches.delete(cacheKey);
    }
  }
}

export function useDriveImageUrl(
  driveFileId: string | null | undefined,
  contentPath?: string | null,
  options?: UseDriveImageUrlOptions
): UseDriveImageUrlResult {
  const storageKey = options?.storageKey ?? null;
  const enabled = options?.enabled ?? true;

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isRestoringSession = useAuthStore((s) => s.isRestoringSession);
  const hasDriveToken = useAuthStore((s) => s.hasDriveToken);
  const userDriveConnected = useAuthStore((s) => Boolean(s.user?.driveConnected));
  const backendStatus = useBackendStore((s) => s.status);

  const cacheKey = enabled
    ? buildCacheKey(driveFileId, contentPath, storageKey)
    : null;
  const idbKey = getIndexedDbCacheKey(storageKey, driveFileId);
  const hasRemoteSource = Boolean(
    (driveFileId && driveFileId.trim().length > 0) ||
      (contentPath && contentPath.trim().length > 0)
  );
  const driveAvailable = userDriveConnected || hasDriveToken;

  const [resolved, setResolved] = useState<{
    forKey: string | null;
    url: string | null;
    status: DriveImageLoadStatus;
    error: string | null;
  }>({
    forKey: null,
    url: null,
    status: 'idle',
    error: null,
  });
  const [reloadNonce, setReloadNonce] = useState(0);

  const acquiredKeyRef = useRef<string | null>(null);

  // Re-run automatically when an external edit overwrites this storageKey in IndexedDB
  useEffect(() => {
    if (!storageKey) return;
    let listeners = storageChangeSubscribers.get(storageKey);
    if (!listeners) {
      listeners = new Set();
      storageChangeSubscribers.set(storageKey, listeners);
    }
    const onExternalChange = () => {
      setReloadNonce((n) => n + 1);
    };
    listeners.add(onExternalChange);
    return () => {
      listeners?.delete(onExternalChange);
      if (listeners && listeners.size === 0) {
        storageChangeSubscribers.delete(storageKey);
      }
    };
  }, [storageKey]);

  const retry = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  const invalidateAndRetry = useCallback(() => {
    if (cacheKey) {
      invalidateDriveImageCache(cacheKey);
    }
    if (idbKey) {
      void webDarkroomStorage.deleteBinaryFile(idbKey).catch(() => {});
    }
    setResolved({
      forKey: cacheKey,
      url: null,
      status: cacheKey ? 'loading' : 'idle',
      error: null,
    });
    setReloadNonce((n) => n + 1);
  }, [cacheKey, idbKey]);

  useEffect(() => {
    let active = true;

    const releasePrevious = () => {
      if (acquiredKeyRef.current) {
        releaseObjectUrl(acquiredKeyRef.current);
        acquiredKeyRef.current = null;
      }
    };

    if (!enabled || !cacheKey) {
      releasePrevious();
      return;
    }

    linkStorageKey(storageKey, cacheKey);

    const setReadyWithBlob = (validBlob?: Blob) => {
      if (!active) return;
      if (validBlob) {
        rememberMemoryBlob(cacheKey, validBlob);
      }
      let activeUrl: string | null = null;
      if (acquiredKeyRef.current !== cacheKey) {
        releasePrevious();
        activeUrl = acquireObjectUrl(cacheKey, validBlob);
        if (!activeUrl) {
          setResolved({
            forKey: cacheKey,
            url: null,
            status: 'error',
            error: 'Không thể khởi tạo ảnh xem trước.',
          });
          return;
        }
        acquiredKeyRef.current = cacheKey;
      } else {
        activeUrl = objectUrlPool.get(cacheKey)?.url ?? null;
      }
      setResolved({
        forKey: cacheKey,
        url: activeUrl,
        status: activeUrl ? 'ready' : 'error',
        error: activeUrl ? null : 'Không thể khởi tạo ảnh xem trước.',
      });
    };

    const load = async () => {
      // Fast path: reuse live ref-counted object URL or in-memory Blob immediately
      if (objectUrlPool.has(cacheKey) || memoryBlobCache.has(cacheKey)) {
        setReadyWithBlob();
        return;
      }

      setResolved((prev) =>
        prev.forKey === cacheKey && prev.status === 'loading'
          ? prev
          : { forKey: cacheKey, url: null, status: 'loading', error: null }
      );

      try {
        // 1. Check IndexedDB / local binary cache first (instant after reload)
        if (idbKey) {
          const localBlob = await webDarkroomStorage.loadBinaryFile(idbKey);
          if (!active) return;
          if (localBlob) {
            const validLocalBlob = await normalizeWebImageBlob(localBlob);
            if (!active) return;
            if (validLocalBlob) {
              setReadyWithBlob(validLocalBlob);
              return;
            }
            // Cached blob was corrupted / non-image (e.g. legacy JSON error or 0-byte file)
            await webDarkroomStorage.deleteBinaryFile(idbKey).catch(() => {});
          }
        }

        // 2. If no remote Drive source, finish cleanly without broken <img>
        if (!hasRemoteSource) {
          if (!active) return;
          setResolved({
            forKey: cacheKey,
            url: null,
            status: 'idle',
            error: null,
          });
          return;
        }

        // 3. Wait silently while backend wakes up or startup session restores
        if (isRestoringSession || backendStatus === 'waking') {
          if (!active) return;
          setResolved({
            forKey: cacheKey,
            url: null,
            status: 'loading',
            error: null,
          });
          return;
        }

        if (!isAuthenticated) {
          if (!active) return;
          setResolved({
            forKey: cacheKey,
            url: null,
            status: 'idle',
            error: null,
          });
          return;
        }

        if (!driveAvailable) {
          if (!active) return;
          setResolved({
            forKey: cacheKey,
            url: null,
            status: 'drive_disconnected',
            error: null,
          });
          return;
        }

        if (backendStatus === 'offline') {
          if (!active) return;
          setResolved({
            forKey: cacheKey,
            url: null,
            status: 'error',
            error: 'Không thể kết nối máy chủ.',
          });
          return;
        }

        // 4. Authenticated fetch from Drive proxy (deduplicated + JWT auto-refresh on 401)
        const remoteBlob = await fetchValidatedDriveImageDeduped(
          cacheKey,
          driveFileId,
          contentPath
        );
        if (!active) return;

        // Persist valid thumbnail Blob into IndexedDB for instant display on next reload
        if (idbKey) {
          internalStorageWrites.add(idbKey);
          try {
            await webDarkroomStorage.saveBinaryFile(idbKey, remoteBlob);
          } catch {
            // Non-blocking: still display in-memory blob even if IndexedDB quota is full
          } finally {
            internalStorageWrites.delete(idbKey);
          }
        }
        if (!active) return;

        setReadyWithBlob(remoteBlob);
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.isDriveAuthError) {
          setResolved({
            forKey: cacheKey,
            url: null,
            status: 'drive_disconnected',
            error: err.message,
          });
          return;
        }
        setResolved({
          forKey: cacheKey,
          url: null,
          status: 'error',
          error:
            err instanceof Error
              ? err.message
              : 'Không thể tải ảnh từ Google Drive.',
        });
      }
    };

    void load();

    return () => {
      active = false;
      releasePrevious();
    };
  }, [
    enabled,
    cacheKey,
    idbKey,
    storageKey,
    driveFileId,
    contentPath,
    hasRemoteSource,
    isAuthenticated,
    isRestoringSession,
    driveAvailable,
    backendStatus,
    reloadNonce,
  ]);

  if (!enabled || !cacheKey) {
    return {
      url: null,
      status: 'idle',
      error: null,
      retry,
      invalidateAndRetry,
    };
  }

  const isCurrent = resolved.forKey === cacheKey;
  return {
    url: isCurrent ? resolved.url : null,
    status: isCurrent ? resolved.status : 'loading',
    error: isCurrent ? resolved.error : null,
    retry,
    invalidateAndRetry,
  };
}
