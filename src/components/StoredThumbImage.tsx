import { CloudOff, Image as ImageIcon, Loader2, RotateCw } from 'lucide-react';
import { useRef, useState } from 'react';

import {
  isWebRenderableImageFile,
  useDriveImageUrl,
} from '@/hooks/useDriveImageUrl';
import { useAuthStore } from '@/store/useAuthStore';
import { runWithServerReady } from '@/store/useBackendStore';

interface StoredThumbImageProps {
  storageKey: string;
  driveFileId?: string | null;
  contentPath?: string | null;
  originalDriveFileId?: string | null;
  originalContentPath?: string | null;
  originalFileName?: string | null;
  originalMimeType?: string | null;
  alt: string;
  className?: string;
  compact?: boolean;
}

export function StoredThumbImage({
  storageKey,
  driveFileId,
  contentPath,
  originalDriveFileId,
  originalContentPath,
  originalFileName,
  originalMimeType,
  alt,
  className = 'h-full w-full object-cover',
  compact = true,
}: StoredThumbImageProps) {
  const reconnectGoogleDrive = useAuthStore((s) => s.reconnectGoogleDrive);
  const isReconnectingDrive = useAuthStore((s) => s.isReconnectingDrive);

  // Always prefer JPEG/WebP thumbnail over original.
  // Only fall back to original if it is a web-renderable image (NEVER camera RAW like .RAF/.DNG/.ARW).
  const hasThumbnailSource = Boolean(
    (driveFileId && driveFileId.trim().length > 0) ||
      (contentPath && contentPath.trim().length > 0)
  );
  const canFallbackToOriginal =
    !hasThumbnailSource &&
    isWebRenderableImageFile(originalFileName, originalMimeType);

  const effectiveDriveFileId = hasThumbnailSource
    ? driveFileId
    : canFallbackToOriginal
      ? originalDriveFileId
      : null;
  const effectiveContentPath = hasThumbnailSource
    ? contentPath
    : canFallbackToOriginal
      ? originalContentPath
      : null;

  const { url, status, retry, invalidateAndRetry } = useDriveImageUrl(
    effectiveDriveFileId,
    effectiveContentPath,
    { storageKey }
  );

  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const autoRecoveredKeyRef = useRef<string | null>(null);
  const sourceIdentity = `${storageKey}|${effectiveDriveFileId ?? ''}|${effectiveContentPath ?? ''}`;
  const imgDecodeFailed = Boolean(url && failedUrl === url);

  const handleImgError = () => {
    // First failure for this source: evict any stale/corrupted blob cache and re-fetch once
    if (autoRecoveredKeyRef.current !== sourceIdentity) {
      autoRecoveredKeyRef.current = sourceIdentity;
      invalidateAndRetry();
      return;
    }
    setFailedUrl(url);
  };

  const handleRetryClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    autoRecoveredKeyRef.current = null;
    setFailedUrl(null);
    invalidateAndRetry();
  };

  const handleReconnectClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    void runWithServerReady(async () => {
      const ok = await reconnectGoogleDrive();
      if (ok) {
        autoRecoveredKeyRef.current = null;
        setFailedUrl(null);
        retry();
      }
    });
  };

  if (status === 'ready' && url && !imgDecodeFailed) {
    return (
      <img
        src={url}
        alt={alt}
        className={className}
        decoding="async"
        onError={handleImgError}
      />
    );
  }

  if (status === 'loading') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#151515] text-[#7A7A7A]">
        <div className="h-full w-full animate-pulse bg-[#1B1B1B] flex flex-col items-center justify-center gap-1.5">
          <Loader2 className="h-4 w-4 animate-spin opacity-70" />
          {!compact && (
            <span className="font-mono-tech text-[10px] opacity-60">
              Đang tải ảnh...
            </span>
          )}
        </div>
      </div>
    );
  }

  if (status === 'drive_disconnected') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#121212] p-3 text-center text-[#9A9A9A]">
        <CloudOff className={compact ? 'h-4 w-4 text-amber-400/80' : 'h-6 w-6 text-amber-400/80'} />
        <p className={compact ? 'text-[10px] leading-tight text-amber-200/85' : 'text-xs text-amber-200/90'}>
          {compact ? 'Drive đã ngắt' : 'Cần kết nối lại Google Drive để xem ảnh'}
        </p>
        <button
          type="button"
          disabled={isReconnectingDrive}
          onClick={handleReconnectClick}
          className={
            compact
              ? 'rounded-md bg-white/90 px-2 py-1 text-[10px] font-semibold text-black active:opacity-80 disabled:opacity-50'
              : 'rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black active:opacity-80 disabled:opacity-50'
          }
        >
          {isReconnectingDrive ? 'Đang nối...' : 'Kết nối lại Drive'}
        </button>
      </div>
    );
  }

  if (status === 'error' || imgDecodeFailed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#121212] p-3 text-center text-[#7A7A7A]">
        <ImageIcon className={compact ? 'h-4 w-4 opacity-60' : 'h-6 w-6 opacity-60'} />
        {!compact && (
          <p className="text-xs text-[#9A9A9A]">Không thể tải ảnh xem trước</p>
        )}
        <button
          type="button"
          onClick={handleRetryClick}
          className={
            compact
              ? 'inline-flex items-center gap-1 rounded-md border border-[#2E2E2E] bg-[#1C1C1C] px-2 py-1 text-[10px] font-medium text-white active:opacity-80'
              : 'inline-flex items-center gap-1.5 rounded-lg border border-[#2E2E2E] bg-[#1C1C1C] px-3 py-1.5 text-xs font-medium text-white active:opacity-80'
          }
        >
          <RotateCw className="h-3 w-3" />
          Thử lại
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#121212] p-2 text-center text-[#7A7A7A]">
      <ImageIcon className={compact ? 'h-5 w-5 opacity-45' : 'h-7 w-7 opacity-45'} />
      {!compact && (
        <span className="font-mono-tech text-[10px] opacity-60">
          Chưa có ảnh xem trước
        </span>
      )}
    </div>
  );
}
