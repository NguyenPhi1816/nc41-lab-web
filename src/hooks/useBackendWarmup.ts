import { useEffect } from 'react';

import { useBackendStore } from '@/store/useBackendStore';

/**
 * Triggers a fire-and-forget GET /api/v1/health warm-up immediately when the app boots.
 * Automatically aborts in-flight requests and retry timers on unmount via AbortController.
 */
export function useBackendWarmup(): void {
  const startWarmup = useBackendStore((s) => s.startWarmup);

  useEffect(() => {
    const controller = new AbortController();
    void startWarmup(controller.signal);

    return () => {
      controller.abort();
    };
  }, [startWarmup]);
}
