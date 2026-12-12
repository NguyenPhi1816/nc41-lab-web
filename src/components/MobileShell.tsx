import type { ReactNode } from 'react';

interface MobileShellProps {
  children: ReactNode;
}

/**
 * Mobile-first Darkroom viewport container.
 * Full-screen on mobile; centered 480px frame on larger screens until Phase 6 Desktop UI.
 */
export function MobileShell({ children }: MobileShellProps) {
  return (
    <div className="min-h-dvh w-full bg-black flex justify-center">
      <div className="relative flex min-h-dvh w-full max-w-[480px] flex-col bg-black sm:border-x sm:border-[#262626]">
        {children}
      </div>
    </div>
  );
}
