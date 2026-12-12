import { Image as ImageIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import { webDarkroomStorage } from '@/storage/webDarkroomStorage';

interface StoredThumbImageProps {
  storageKey: string;
  alt: string;
  className?: string;
}

export function StoredThumbImage({
  storageKey,
  alt,
  className = 'h-full w-full object-cover',
}: StoredThumbImageProps) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    webDarkroomStorage.getObjectUrl(storageKey).then((url) => {
      if (active) setSrc(url);
    });
    return () => {
      active = false;
    };
  }, [storageKey]);

  if (!src) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#121212] text-[#7A7A7A]">
        <ImageIcon className="h-5 w-5 opacity-50" />
      </div>
    );
  }

  return <img src={src} alt={alt} className={className} loading="lazy" />;
}
