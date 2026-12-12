import { CloudOff, Image as ImageIcon, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import { nc41ApiClient } from '@/services/nc41ApiClient';
import { webDarkroomStorage } from '@/storage/webDarkroomStorage';
import { useAuthStore } from '@/store/useAuthStore';

interface StoredThumbImageProps {
  storageKey: string;
  driveFileId?: string | null;
  alt: string;
  className?: string;
}

export function StoredThumbImage({
  storageKey,
  driveFileId,
  alt,
  className = 'h-full w-full object-cover',
}: StoredThumbImageProps) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const hasDriveToken = useAuthStore((s) => s.hasDriveToken);

  const [src, setSrc] = useState<string | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(false);

  useEffect(() => {
    let active = true;
    let createdObjectUrl: string | null = null;
    const controller = new AbortController();

    const load = async () => {
      try {
        const localBlob = await webDarkroomStorage.loadBinaryFile(storageKey);
        if (localBlob) {
          if (!active) return;
          createdObjectUrl = URL.createObjectURL(localBlob);
          setSrc(createdObjectUrl);
          return;
        }

        if (driveFileId && isAuthenticated && hasDriveToken) {
          if (active) setLoadingRemote(true);
          const remoteBlob = await nc41ApiClient.fetchDriveFileBlob(
            driveFileId,
            controller.signal
          );
          if (!active) return;
          await webDarkroomStorage
            .saveBinaryFile(storageKey, remoteBlob)
            .catch(() => {});
          if (!active) return;
          createdObjectUrl = URL.createObjectURL(remoteBlob);
          setSrc(createdObjectUrl);
        } else if (active) {
          setSrc(null);
        }
      } catch {
        if (active) setSrc(null);
      } finally {
        if (active) setLoadingRemote(false);
      }
    };

    void load();

    return () => {
      active = false;
      controller.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [storageKey, driveFileId, isAuthenticated, hasDriveToken]);

  if (!src) {
    const waitingDrive = Boolean(
      driveFileId && isAuthenticated && !hasDriveToken
    );
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[#121212] text-[#7A7A7A]">
        {loadingRemote ? (
          <Loader2 className="h-4 w-4 animate-spin opacity-70" />
        ) : waitingDrive ? (
          <>
            <CloudOff className="h-4 w-4 opacity-60" />
            <span className="font-mono-tech text-[9px] opacity-60">DRIVE</span>
          </>
        ) : (
          <ImageIcon className="h-5 w-5 opacity-50" />
        )}
      </div>
    );
  }

  return <img src={src} alt={alt} className={className} loading="lazy" />;
}
