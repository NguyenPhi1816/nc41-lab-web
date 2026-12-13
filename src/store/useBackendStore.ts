import { create } from 'zustand';

import {
  fetchBackendHealthOnce,
  HEALTH_REQUEST_TIMEOUT_MS,
  warmUpBackendHealth,
} from '@/services/backendHealth';
import type { HealthResponse } from '@/types/api';

export type BackendStatus = 'waking' | 'ready' | 'offline';

export interface BackendConnectionNotice {
  phase: 'waking' | 'offline';
  message: string;
  canRetry: boolean;
}

export interface RunWithServerReadyOptions {
  wakingMessage?: string;
  offlineMessage?: string;
}

export interface RunWithServerReadyResult<T> {
  executed: boolean;
  result?: T;
}

interface BackendStoreState {
  status: BackendStatus;
  health: HealthResponse | null;
  retryCount: number;
  notice: BackendConnectionNotice | null;

  startWarmup: (signal?: AbortSignal) => Promise<boolean>;
  ensureServerReady: () => Promise<boolean>;
  runWithServerReady: <T>(
    action: () => Promise<T> | T,
    options?: RunWithServerReadyOptions
  ) => Promise<RunWithServerReadyResult<T>>;
  retryPendingAction: () => Promise<void>;
  dismissNotice: () => void;
}

const DEFAULT_WAKING_MESSAGE =
  'Đang kết nối máy chủ, vui lòng chờ giây lát...';
const DEFAULT_OFFLINE_MESSAGE =
  'Không thể kết nối máy chủ. Vui lòng thử lại.';

let activeCheckPromise: Promise<boolean> | null = null;
let activeCheckSignal: AbortSignal | undefined;
let activeCheckId = 0;
let activeMountSignal: AbortSignal | undefined;
let activeWaiterCount = 0;
let pendingRetryCallback: (() => Promise<void>) | null = null;

export const useBackendStore = create<BackendStoreState>((set, get) => {
  const runWarmupSequence = (signal?: AbortSignal): Promise<boolean> => {
    if (get().status === 'ready') {
      return Promise.resolve(true);
    }

    if (activeCheckPromise && !activeCheckSignal?.aborted) {
      return activeCheckPromise;
    }

    const checkId = ++activeCheckId;
    activeCheckSignal = signal;
    if (signal) {
      activeMountSignal = signal;
    }

    set({ status: 'waking', retryCount: 0 });

    const job = (async (): Promise<boolean> => {
      try {
        const result = await warmUpBackendHealth({
          signal,
          onRetryScheduled: (retryNumber) => {
            if (activeCheckId === checkId) {
              set({ retryCount: retryNumber });
            }
          },
        });

        if (activeCheckId !== checkId) {
          return get().status === 'ready';
        }

        if (result.ok) {
          set((state) => ({
            status: 'ready',
            health: result.health,
            retryCount: 0,
            notice: state.notice?.phase === 'waking' ? null : state.notice,
          }));
          return true;
        }

        if (result.aborted) {
          return false;
        }

        set({ status: 'offline' });
        return false;
      } finally {
        if (activeCheckId === checkId) {
          activeCheckPromise = null;
          activeCheckSignal = undefined;
        }
      }
    })();

    activeCheckPromise = job;
    return job;
  };

  const runSingleRecheck = (): Promise<boolean> => {
    if (get().status === 'ready') {
      return Promise.resolve(true);
    }

    if (activeCheckPromise && !activeCheckSignal?.aborted) {
      return activeCheckPromise;
    }

    const checkId = ++activeCheckId;
    const signal =
      activeMountSignal && !activeMountSignal.aborted
        ? activeMountSignal
        : undefined;
    activeCheckSignal = signal;

    set({ status: 'waking', retryCount: 0 });

    const job = (async (): Promise<boolean> => {
      try {
        const health = await fetchBackendHealthOnce(
          signal,
          HEALTH_REQUEST_TIMEOUT_MS
        );

        if (activeCheckId !== checkId) {
          return get().status === 'ready';
        }

        set((state) => ({
          status: 'ready',
          health,
          retryCount: 0,
          notice: state.notice?.phase === 'waking' ? null : state.notice,
        }));
        return true;
      } catch {
        if (activeCheckId !== checkId) {
          return get().status === 'ready';
        }

        if (signal?.aborted) {
          return false;
        }

        set({ status: 'offline' });
        return false;
      } finally {
        if (activeCheckId === checkId) {
          activeCheckPromise = null;
          activeCheckSignal = undefined;
        }
      }
    })();

    activeCheckPromise = job;
    return job;
  };

  return {
    status: 'waking',
    health: null,
    retryCount: 0,
    notice: null,

    startWarmup: (signal) => runWarmupSequence(signal),

    ensureServerReady: async () => {
      const { status } = get();
      if (status === 'ready') {
        return true;
      }

      if (status === 'waking') {
        if (activeCheckPromise && !activeCheckSignal?.aborted) {
          return activeCheckPromise;
        }
        return runWarmupSequence(
          activeMountSignal && !activeMountSignal.aborted
            ? activeMountSignal
            : undefined
        );
      }

      // status === 'offline': call GET /api/v1/health once more
      return runSingleRecheck();
    },

    runWithServerReady: async (action, options) => {
      if (get().status === 'ready') {
        const result = await action();
        return { executed: true, result };
      }

      const wakingMessage = options?.wakingMessage ?? DEFAULT_WAKING_MESSAGE;
      const offlineMessage =
        options?.offlineMessage ?? DEFAULT_OFFLINE_MESSAGE;

      pendingRetryCallback = async () => {
        await get().runWithServerReady(action, options);
      };

      activeWaiterCount += 1;
      set({
        notice: {
          phase: 'waking',
          message: wakingMessage,
          canRetry: false,
        },
      });

      let ready = false;
      try {
        ready = await get().ensureServerReady();
      } finally {
        activeWaiterCount = Math.max(0, activeWaiterCount - 1);
      }

      if (ready) {
        pendingRetryCallback = null;
        if (activeWaiterCount === 0) {
          set({ notice: null });
        }
        const result = await action();
        return { executed: true, result };
      }

      set({
        notice: {
          phase: 'offline',
          message: offlineMessage,
          canRetry: true,
        },
      });
      return { executed: false };
    },

    retryPendingAction: async () => {
      const retryFn = pendingRetryCallback;
      if (retryFn) {
        await retryFn();
        return;
      }

      set({
        notice: {
          phase: 'waking',
          message: DEFAULT_WAKING_MESSAGE,
          canRetry: false,
        },
      });

      const ready = await get().ensureServerReady();
      if (ready) {
        set({ notice: null });
      } else {
        set({
          notice: {
            phase: 'offline',
            message: DEFAULT_OFFLINE_MESSAGE,
            canRetry: true,
          },
        });
      }
    },

    dismissNotice: () => {
      pendingRetryCallback = null;
      set({ notice: null });
    },
  };
});

export function ensureServerReady(): Promise<boolean> {
  return useBackendStore.getState().ensureServerReady();
}

export function runWithServerReady<T>(
  action: () => Promise<T> | T,
  options?: RunWithServerReadyOptions
): Promise<RunWithServerReadyResult<T>> {
  return useBackendStore.getState().runWithServerReady(action, options);
}
