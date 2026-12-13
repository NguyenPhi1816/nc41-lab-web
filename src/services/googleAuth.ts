import type { GoogleAuthConfigResponse } from '@/types/api';

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClientError {
  type?: string;
  message?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: {
    prompt?: '' | 'none' | 'consent' | 'select_account';
    hint?: string;
  }) => void;
}

interface GoogleOAuth2Namespace {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    prompt?: '' | 'none' | 'consent' | 'select_account';
    hint?: string;
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (error: GoogleTokenClientError) => void;
  }) => GoogleTokenClient;
  revoke?: (token: string, done?: () => void) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleOAuth2Namespace;
      };
    };
  }
}

const GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
let gsiLoadPromise: Promise<void> | null = null;

export function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(
      new Error('Google Sign-In is only available in the browser.')
    );
  }
  if (window.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve();
  }
  if (gsiLoadPromise) {
    return gsiLoadPromise;
  }

  gsiLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GSI_SCRIPT_SRC}"]`
    );
    if (existing) {
      if (window.google?.accounts?.oauth2?.initTokenClient) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gsiLoadPromise = null;
          reject(new Error('Không thể tải Google Identity Services.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.oauth2?.initTokenClient) {
        resolve();
      } else {
        gsiLoadPromise = null;
        reject(new Error('Google Identity Services không khả dụng.'));
      }
    };
    script.onerror = () => {
      gsiLoadPromise = null;
      reject(new Error('Không thể tải Google Identity Services.'));
    };
    document.head.appendChild(script);
  });

  return gsiLoadPromise;
}

export interface GoogleTokenResult {
  accessToken: string;
  expiresInSec: number;
}

export async function requestGoogleAccessToken(
  config: GoogleAuthConfigResponse,
  options?: {
    prompt?: '' | 'consent' | 'select_account';
    loginHint?: string;
  }
): Promise<GoogleTokenResult> {
  if (!config.clientId) {
    throw new Error('Backend chưa cấu hình Google OAuth clientId.');
  }

  await loadGoogleIdentityScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new Error('Google Identity Services chưa sẵn sàng.');
  }

  const fallbackScopes = [
    'openid',
    'email',
    'profile',
    'https://www.googleapis.com/auth/drive.file',
  ];
  const configuredScopes =
    Array.isArray(config.scopes) && config.scopes.length > 0
      ? config.scopes.filter(
          (scope): scope is string =>
            typeof scope === 'string' && scope.trim().length > 0
        )
      : fallbackScopes;
  const scopeSet = new Set(
    configuredScopes.length > 0 ? configuredScopes : fallbackScopes
  );

  return new Promise<GoogleTokenResult>((resolve, reject) => {
    let settled = false;
    const finishResolve = (res: GoogleTokenResult) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const client = oauth2.initTokenClient({
      client_id: config.clientId,
      scope: Array.from(scopeSet).join(' '),
      hint: options?.loginHint,
      callback: (response) => {
        if (response.error) {
          finishReject(
            new Error(
              response.error_description ||
                `Google Sign-In thất bại (${response.error})`
            )
          );
          return;
        }
        if (!response.access_token) {
          finishReject(new Error('Không nhận được Google access token.'));
          return;
        }
        const expiresRaw = Number(response.expires_in);
        const expiresInSec =
          Number.isFinite(expiresRaw) && expiresRaw > 0 ? expiresRaw : 3500;
        finishResolve({
          accessToken: response.access_token,
          expiresInSec,
        });
      },
      error_callback: (err) => {
        if (err.type === 'popup_closed') {
          finishReject(new Error('Bạn đã đóng cửa sổ đăng nhập Google.'));
          return;
        }
        if (err.type === 'popup_failed_to_open') {
          finishReject(
            new Error(
              'Trình duyệt đã chặn popup Google Sign-In. Vui lòng cho phép popup.'
            )
          );
          return;
        }
        finishReject(
          new Error(err.message || 'Không thể mở cửa sổ xác thực Google.')
        );
      },
    });

    client.requestAccessToken({
      prompt: options?.prompt ?? 'consent',
      hint: options?.loginHint,
    });
  });
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
