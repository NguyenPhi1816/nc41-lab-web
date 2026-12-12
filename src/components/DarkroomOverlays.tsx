import { Loader2 } from 'lucide-react';
import { useEffect } from 'react';

import { useDarkroomStore } from '@/store/useDarkroomStore';

export function DarkroomOverlays() {
  const busyMessage = useDarkroomStore((s) => s.busyMessage);
  const toastMessage = useDarkroomStore((s) => s.toastMessage);
  const toastVersion = useDarkroomStore((s) => s.toastVersion);
  const clearToast = useDarkroomStore((s) => s.clearToast);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => {
      clearToast();
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [toastMessage, toastVersion, clearToast]);

  return (
    <>
      {busyMessage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs">
          <div className="flex items-center gap-3 rounded-2xl border border-[#262626] bg-[#141414] px-5 py-3.5 shadow-2xl">
            <Loader2 className="h-4 w-4 animate-spin text-white" />
            <span className="font-mono-tech text-xs tracking-wide text-white">
              {busyMessage}
            </span>
          </div>
        </div>
      )}

      {toastMessage && (
        <div className="pointer-events-none fixed inset-x-0 top-14 z-50 flex justify-center px-4">
          <div className="max-w-[420px] rounded-full border border-[#2A2A2A] bg-[#1A1A1A] px-4 py-2 text-center shadow-xl">
            <span className="font-mono-tech text-xs text-white">
              {toastMessage}
            </span>
          </div>
        </div>
      )}
    </>
  );
}
