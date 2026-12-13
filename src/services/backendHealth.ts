import { getApiBaseUrl } from '@/services/nc41ApiClient';
import type { HealthResponse } from '@/types/api';

export const HEALTH_REQUEST_TIMEOUT_MS = 20_000;
export const HEALTH_RETRY_DELAYS_MS = [
  3_000,
  5_000,
  8_000,
  12_000,
  15_000,
] as const;

export function getHealthEndpointUrl(): string {
  const base = getApiBaseUrl();
  if (base.endsWith('/api/v1')) {
    return `${base}/health`;
  }
  return `${base}/api/v1/health`;
}

function createAbortError(message = 'Aborted'): DOMException {
  return new DOMException(message, 'AbortError');
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timerId);
      reject(createAbortError());
    };

    const timerId = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isValidHealthResponse(data: unknown): data is HealthResponse {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Record<string, unknown>;
  return (
    candidate.status === 'ok' &&
    candidate.database === 'connected' &&
    typeof candidate.timestamp === 'string' &&
    candidate.timestamp.length > 0
  );
}

/**
 * Sends a single CORS-safelisted GET request to `${API_BASE_URL}/api/v1/health`
 * without Authorization or custom headers (to avoid unnecessary preflight).
 * Enforces a per-request timeout (default 20s) and cancels cleanly via AbortSignal.
 */
export async function fetchBackendHealthOnce(
  externalSignal?: AbortSignal,
  timeoutMs = HEALTH_REQUEST_TIMEOUT_MS
): Promise<HealthResponse> {
  if (externalSignal?.aborted) {
    throw createAbortError();
  }

  const requestController = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    requestController.abort(externalSignal?.reason);
  };

  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    requestController.abort(
      new DOMException('Health check timeout', 'TimeoutError')
    );
  }, timeoutMs);

  try {
    // Simple GET request: intentionally no headers and no credentials
    // so the browser does not issue a CORS OPTIONS preflight.
    const res = await fetch(getHealthEndpointUrl(), {
      method: 'GET',
      signal: requestController.signal,
    });

    if (res.status !== 200) {
      throw new Error(`Backend health check returned HTTP ${res.status}`);
    }

    const payload: unknown = await res.json();
    if (!isValidHealthResponse(payload)) {
      throw new Error('Backend health check returned unhealthy payload');
    }

    return payload;
  } catch (err) {
    if (externalSignal?.aborted) {
      throw createAbortError();
    }
    if (timedOut) {
      throw new Error('Backend health check timed out');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export type WarmupHealthResult =
  | { ok: true; health: HealthResponse }
  | { ok: false; aborted: boolean };

/**
 * Calls GET /api/v1/health and retries up to 5 times with increasing backoff
 * (3s -> 5s -> 8s -> 12s -> 15s) on HTTP 503, timeout, or network error.
 */
export async function warmUpBackendHealth(options?: {
  signal?: AbortSignal;
  onRetryScheduled?: (retryNumber: number, delayMs: number) => void;
}): Promise<WarmupHealthResult> {
  const signal = options?.signal;

  for (let attempt = 0; attempt <= HEALTH_RETRY_DELAYS_MS.length; attempt += 1) {
    if (signal?.aborted) {
      return { ok: false, aborted: true };
    }

    try {
      const health = await fetchBackendHealthOnce(
        signal,
        HEALTH_REQUEST_TIMEOUT_MS
      );
      return { ok: true, health };
    } catch {
      if (signal?.aborted) {
        return { ok: false, aborted: true };
      }

      if (attempt < HEALTH_RETRY_DELAYS_MS.length) {
        const delayMs = HEALTH_RETRY_DELAYS_MS[attempt];
        options?.onRetryScheduled?.(attempt + 1, delayMs);
        try {
          await waitWithAbort(delayMs, signal);
        } catch {
          return { ok: false, aborted: true };
        }
      }
    }
  }

  return { ok: false, aborted: false };
}
