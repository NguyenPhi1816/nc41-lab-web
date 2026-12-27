import type {
  ApiCommunityRecipe,
  ApiEditHistorySnapshot,
  ApiPhotoEdit,
  ApiPhotoEditHistory,
  ApiPhotoParams,
  ApiRecipe,
  AuthSessionResponse,
  AuthUser,
  CommunityRecipeFacetItem,
  CommunityRecipeFiltersResponse,
  CommunityRecipesListQuery,
  CommunityRecipesListResponse,
  CreateCommunityRecipeRequest,
  CreatePhotoRequest,
  DisconnectDriveResponse,
  DriveFoldersResponse,
  DriveImportRequest,
  DriveImportResponse,
  DriveQuotaResponse,
  DriveTokenResponse,
  GoogleAuthConfigResponse,
  HealthResponse,
  PhotosListResponse,
  PublishFromCustomRecipeRequest,
  RecipePayload,
  RecipesSyncResponse,
  SaveCommunityRecipeResponse,
  UpdatePhotoRequest,
  UploadSessionRequest,
  UploadSessionResponse,
  VisionDecodeRequest,
  VisionDecodeResponse,
  VisionEncodeOptions,
  VisionEncodeResponse,
  VisionInpaintOptions,
  VisionInpaintResponse,
  VisionWarmupResponse,
} from '@/types/api';
import {
  PhotoSource,
  type CustomRecipe,
  type EditorHistorySnapshot,
  type PhotoEditHistory,
  type RecentEdit,
} from '@/types/darkroom';
import {
  createDefaultHslAdjustments,
  createDefaultLightroomAdjustments,
  createFilmParams,
  CropAspectRatio,
  clampNormalizedCropRect,
  DynamicRangeMode,
  EffectStrength,
  FILM_STOCK_META,
  FilmStockId,
  GrainMode,
  GrainSizeMode,
  ORDERED_HSL_BANDS,
  WhiteBalanceMode,
  type FilmParams,
  type HslAdjustments,
} from '@/types/film';

const DEFAULT_API_BASE_URL = 'http://localhost:3000/api/v1';

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  const raw =
    typeof configured === 'string' && configured.trim().length > 0
      ? configured.trim()
      : DEFAULT_API_BASE_URL;
  return raw.replace(/\/+$/, '');
}

/**
 * Safely resolves an API path (whether prefixed with `/api/v1/...` or relative like `/photos`)
 * against `VITE_API_BASE_URL`, avoiding duplicated `/api/v1/api/v1/...` segments.
 */
export function resolveApiUrl(path: string): string {
  const trimmed = path.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  const base = getApiBaseUrl();
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;

  if (normalizedPath === '/api/v1' || normalizedPath.startsWith('/api/v1/')) {
    if (base.endsWith('/api/v1')) {
      return `${base}${normalizedPath.slice('/api/v1'.length)}`;
    }
    try {
      const apiOrigin = new URL(base).origin;
      return new URL(normalizedPath, apiOrigin).toString();
    } catch {
      return `${base}${normalizedPath}`;
    }
  }

  return `${base}${normalizedPath}`;
}

export function resolvePublicAssetUrl(
  pathOrUrl: string | null | undefined
): string | null {
  if (typeof pathOrUrl !== 'string') return null;
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  try {
    const apiOrigin = new URL(getApiBaseUrl()).origin;
    return new URL(normalized, apiOrigin).toString();
  } catch {
    return normalized;
  }
}

const NON_WEB_RAW_MIME_SUBSTRINGS = [
  'fuji',
  'raf',
  'dng',
  'canon',
  'cr2',
  'cr3',
  'nikon',
  'nef',
  'sony',
  'arw',
  'olympus',
  'orf',
  'panasonic',
  'rw2',
  'dcraw',
  'raw',
  'tiff',
];

export function isWebRenderableImageContentType(
  contentType: string | null | undefined
): boolean {
  if (!contentType) return false;
  const clean = contentType.split(';')[0].trim().toLowerCase();
  if (!clean.startsWith('image/')) return false;
  if (clean === 'image/svg+xml') return false;
  return !NON_WEB_RAW_MIME_SUBSTRINGS.some((token) => clean.includes(token));
}

export class ApiError extends Error {
  readonly status: number;
  readonly isDriveAuthError: boolean;
  readonly details?: unknown;

  constructor(
    status: number,
    message: string,
    options?: { isDriveAuthError?: boolean; details?: unknown }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.isDriveAuthError = Boolean(options?.isDriveAuthError);
    this.details = options?.details;
  }
}

// =========================================================================
// Token Store (accessToken & googleAccessToken strictly in RAM;
// refreshToken persisted in localStorage as iOS third-party cookie fallback)
// =========================================================================

const REFRESH_TOKEN_STORAGE_KEY = 'nc41_refresh_token';

function normalizeToken(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function readStoredRefreshToken(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return normalizeToken(window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY));
  } catch {
    return null;
  }
}

function writeStoredRefreshToken(token: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    const normalized = normalizeToken(token);
    if (normalized) {
      window.localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors (e.g. Safari Private Mode or restricted storage)
  }
}

export function clearStoredRefreshToken(): void {
  writeStoredRefreshToken(null);
}

interface TokenMemoryState {
  accessToken: string | null;
  refreshToken: string | null;
  googleAccessToken: string | null;
  googleTokenExpiresAt: number | null;
  serverDriveConnected: boolean;
}

const tokenMemory: TokenMemoryState = {
  accessToken: null,
  refreshToken: null,
  googleAccessToken: null,
  googleTokenExpiresAt: null,
  serverDriveConnected: false,
};

interface AuthClientHooks {
  onSessionRefreshed?: (session: AuthSessionResponse) => void;
  onSessionExpired?: () => void;
  onDriveAuthRequired?: (reason: string) => void;
}

let clientHooks: AuthClientHooks = {};
let inflightRefreshPromise: Promise<AuthSessionResponse | null> | null = null;

export function registerApiClientHooks(hooks: AuthClientHooks): void {
  clientHooks = hooks;
}

export function setInMemoryAuthTokens(params: {
  accessToken: string | null;
  refreshToken?: string | null;
}): void {
  tokenMemory.accessToken = params.accessToken;
  if (params.refreshToken !== undefined) {
    const normalizedRefresh = normalizeToken(params.refreshToken);
    tokenMemory.refreshToken = normalizedRefresh;
    writeStoredRefreshToken(normalizedRefresh);
  }
}

export function setServerDriveConnected(connected: boolean): void {
  tokenMemory.serverDriveConnected = Boolean(connected);
}

export function isServerDriveConnected(): boolean {
  return tokenMemory.serverDriveConnected;
}

export function setInMemoryGoogleToken(
  token: string | null,
  expiresInSecOrAt: number | string = 3500
): void {
  if (!token) {
    tokenMemory.googleAccessToken = null;
    tokenMemory.googleTokenExpiresAt = null;
    return;
  }

  let expiresAtMs: number;
  if (typeof expiresInSecOrAt === 'string') {
    const parsed = Date.parse(expiresInSecOrAt);
    expiresAtMs =
      Number.isFinite(parsed) && parsed > Date.now()
        ? parsed
        : Date.now() + 3500 * 1000;
  } else {
    const sec =
      Number.isFinite(expiresInSecOrAt) && expiresInSecOrAt > 0
        ? expiresInSecOrAt
        : 3500;
    expiresAtMs = Date.now() + sec * 1000;
  }

  tokenMemory.googleAccessToken = token;
  tokenMemory.googleTokenExpiresAt = expiresAtMs;
}

export function clearAllInMemoryTokens(): void {
  tokenMemory.accessToken = null;
  tokenMemory.refreshToken = null;
  tokenMemory.googleAccessToken = null;
  tokenMemory.googleTokenExpiresAt = null;
  tokenMemory.serverDriveConnected = false;
  clearStoredRefreshToken();
}

export function getInMemoryAccessToken(): string | null {
  return tokenMemory.accessToken;
}

export function getFreshInMemoryGoogleToken(
  minRemainingMs = 120_000
): string | null {
  if (!tokenMemory.googleAccessToken) return null;
  if (
    tokenMemory.googleTokenExpiresAt &&
    Date.now() + minRemainingMs >= tokenMemory.googleTokenExpiresAt
  ) {
    if (Date.now() >= tokenMemory.googleTokenExpiresAt) {
      tokenMemory.googleAccessToken = null;
      tokenMemory.googleTokenExpiresAt = null;
    }
    return null;
  }
  return tokenMemory.googleAccessToken;
}

export function getInMemoryGoogleToken(): string | null {
  return getFreshInMemoryGoogleToken(60_000);
}

export function hasActiveGoogleDriveToken(): boolean {
  return Boolean(getInMemoryGoogleToken());
}

export function isDriveAccessAvailable(): boolean {
  return Boolean(tokenMemory.serverDriveConnected || getInMemoryGoogleToken());
}

// =========================================================================
// Core Fetch Wrapper with Automatic JWT Refresh & Drive Token Detection
// =========================================================================

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  requireDriveToken?: boolean;
  includeDriveTokenIfPresent?: boolean;
  isDriveEndpoint?: boolean;
  responseType?: 'json' | 'blob';
  expectWebImage?: boolean;
  signal?: AbortSignal;
}

async function parseErrorPayload(res: Response): Promise<{
  message: string;
  details?: unknown;
}> {
  const text = await res.text().catch(() => '');
  if (!text) {
    return { message: `HTTP ${res.status} ${res.statusText}`.trim() };
  }
  try {
    const parsed = JSON.parse(text) as {
      message?: string | string[];
      error?: string;
    };
    const msg = Array.isArray(parsed.message)
      ? parsed.message.join('; ')
      : parsed.message || parsed.error || text;
    return { message: msg, details: parsed };
  } catch {
    return { message: text };
  }
}

function looksLikeDriveTokenMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('google') ||
    lower.includes('drive') ||
    lower.includes('x-google-access-token') ||
    lower.includes('refresh token') ||
    lower.includes('revoked') ||
    lower.includes('thu hồi')
  );
}

export async function refreshAuthSession(): Promise<AuthSessionResponse | null> {
  if (inflightRefreshPromise) {
    return inflightRefreshPromise;
  }

  inflightRefreshPromise = (async () => {
    try {
      const storedRefreshToken =
        readStoredRefreshToken() ?? normalizeToken(tokenMemory.refreshToken);
      const body: { refreshToken?: string; useCookie: boolean } =
        storedRefreshToken
          ? { refreshToken: storedRefreshToken, useCookie: true }
          : { useCookie: true };

      const res = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      if (res.status === 401) {
        clearAllInMemoryTokens();
        clientHooks.onSessionExpired?.();
        return null;
      }

      if (!res.ok) {
        tokenMemory.accessToken = null;
        return null;
      }

      const data = (await res.json()) as AuthSessionResponse;
      if (!data?.accessToken || !data?.user) {
        return null;
      }

      const rotatedRefreshToken =
        normalizeToken(data.refreshToken) ?? storedRefreshToken;
      setInMemoryAuthTokens({
        accessToken: data.accessToken,
        refreshToken: rotatedRefreshToken,
      });
      if (typeof data.user.driveConnected === 'boolean') {
        setServerDriveConnected(data.user.driveConnected);
      }
      clientHooks.onSessionRefreshed?.(data);
      return data;
    } catch {
      return null;
    } finally {
      inflightRefreshPromise = null;
    }
  })();

  return inflightRefreshPromise;
}

async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
  hasRetriedJwt = false
): Promise<T> {
  const {
    method = 'GET',
    body,
    auth = true,
    requireDriveToken = false,
    includeDriveTokenIfPresent = false,
    isDriveEndpoint = false,
    responseType = 'json',
    expectWebImage = false,
    signal,
  } = options;

  const isDriveRoute =
    requireDriveToken || includeDriveTokenIfPresent || isDriveEndpoint;

  const headers: Record<string, string> = {};
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  if (auth) {
    const jwt = getInMemoryAccessToken();
    if (!jwt) {
      if (!hasRetriedJwt) {
        const refreshed = await refreshAuthSession();
        if (refreshed?.accessToken) {
          return apiRequest<T>(path, options, true);
        }
      }
      clientHooks.onSessionExpired?.();
      throw new ApiError(401, 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    }
    headers['Authorization'] = `Bearer ${jwt}`;
  }

  // When backend manages offline Drive tokens (user.driveConnected === true),
  // omit X-Google-Access-Token so the backend uses its encrypted refresh token automatically.
  const googleToken = getInMemoryGoogleToken();
  if (requireDriveToken) {
    if (!tokenMemory.serverDriveConnected) {
      if (!googleToken) {
        const reason =
          'Kết nối Google Drive đã hết hạn hoặc chưa được cấp quyền.';
        clientHooks.onDriveAuthRequired?.(reason);
        throw new ApiError(401, reason, { isDriveAuthError: true });
      }
      headers['X-Google-Access-Token'] = googleToken;
    }
  } else if (
    includeDriveTokenIfPresent &&
    !tokenMemory.serverDriveConnected &&
    googleToken
  ) {
    headers['X-Google-Access-Token'] = googleToken;
  }

  const url = resolveApiUrl(path);
  const res = await fetch(url, {
    method,
    credentials: 'include',
    headers,
    body:
      body !== undefined
        ? isFormData
          ? body
          : JSON.stringify(body)
        : undefined,
    signal,
  });

  if (res.status === 401 && auth) {
    const errPayload = await parseErrorPayload(res);

    // If the error is explicitly about Google Drive token/connection, don't kill the app JWT session
    if (isDriveRoute && looksLikeDriveTokenMessage(errPayload.message)) {
      setInMemoryGoogleToken(null);
      setServerDriveConnected(false);
      const reason =
        'Kết nối Google Drive đã hết hạn hoặc đã bị thu hồi. Vui lòng kết nối lại Google để tiếp tục.';
      clientHooks.onDriveAuthRequired?.(errPayload.message || reason);
      throw new ApiError(401, errPayload.message || reason, {
        isDriveAuthError: true,
        details: errPayload.details,
      });
    }

    // Try refreshing JWT once
    if (!hasRetriedJwt) {
      const refreshed = await refreshAuthSession();
      if (refreshed?.accessToken) {
        return apiRequest<T>(path, options, true);
      }
      clientHooks.onSessionExpired?.();
      throw new ApiError(
        401,
        errPayload.message || 'Phiên đăng nhập đã hết hạn.',
        { details: errPayload.details }
      );
    }

    // After JWT refresh succeeded, a second 401 on a Drive-enabled route indicates Drive token expiry/revocation
    if (isDriveRoute) {
      setInMemoryGoogleToken(null);
      setServerDriveConnected(false);
      const reason =
        'Kết nối Google Drive đã hết hạn hoặc đã bị thu hồi. Vui lòng kết nối lại Google.';
      clientHooks.onDriveAuthRequired?.(errPayload.message || reason);
      throw new ApiError(401, errPayload.message || reason, {
        isDriveAuthError: true,
        details: errPayload.details,
      });
    }

    clientHooks.onSessionExpired?.();
    throw new ApiError(401, errPayload.message || 'Chưa xác thực.', {
      details: errPayload.details,
    });
  }

  if (!res.ok) {
    const errPayload = await parseErrorPayload(res);
    throw new ApiError(res.status, errPayload.message, {
      details: errPayload.details,
    });
  }

  if (responseType === 'blob') {
    const rawContentType = res.headers.get('content-type');
    const cleanContentType = rawContentType
      ? rawContentType.split(';')[0].trim().toLowerCase()
      : '';

    if (expectWebImage && !isWebRenderableImageContentType(cleanContentType)) {
      throw new ApiError(
        415,
        `Phản hồi không phải ảnh hợp lệ (${cleanContentType || 'unknown'}).`
      );
    }

    const blob = await res.blob();
    if (blob.size === 0) {
      throw new ApiError(502, 'Tệp tải về từ Google Drive bị rỗng.');
    }

    if (
      expectWebImage &&
      cleanContentType.startsWith('image/') &&
      (!blob.type || blob.type === 'application/octet-stream')
    ) {
      return new Blob([blob], { type: cleanContentType }) as unknown as T;
    }

    return blob as unknown as T;
  }

  if (res.status === 204) {
    return undefined as unknown as T;
  }

  return (await res.json()) as T;
}

// =========================================================================
// Direct Resumable Upload to Google Drive URL
// =========================================================================

function assertTrustedDriveUploadUrl(uploadUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(uploadUrl);
  } catch {
    throw new Error('URL upload Google Drive không hợp lệ.');
  }
  const host = parsed.hostname.toLowerCase();
  const isGoogleApiHost =
    parsed.protocol === 'https:' &&
    (host === 'www.googleapis.com' ||
      host === 'upload.googleapis.com' ||
      host.endsWith('.googleapis.com'));

  if (!isGoogleApiHost) {
    throw new Error('Upload URL không thuộc tên miền Google APIs hợp lệ.');
  }
}

export async function uploadBlobToDriveSession(
  uploadUrl: string,
  blob: Blob,
  mimeType: string,
  onProgress?: (percent: number) => void
): Promise<{ id: string }> {
  assertTrustedDriveUploadUrl(uploadUrl);

  return new Promise<{ id: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.timeout = 45_000;
    xhr.setRequestHeader(
      'Content-Type',
      mimeType || blob.type || 'application/octet-stream'
    );

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0 && onProgress) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}') as {
            id?: string;
          };
          if (!parsed.id) {
            reject(
              new Error('Google Drive không trả về file ID sau khi tải lên.')
            );
            return;
          }
          onProgress?.(100);
          resolve({ id: parsed.id });
        } catch {
          reject(new Error('Phản hồi từ Google Drive không hợp lệ.'));
        }
        return;
      }

      if (xhr.status === 401) {
        setInMemoryGoogleToken(null);
        const reason =
          'Phiên upload Google Drive đã hết hạn. Vui lòng kết nối lại Google.';
        clientHooks.onDriveAuthRequired?.(reason);
        reject(new ApiError(401, reason, { isDriveAuthError: true }));
        return;
      }

      if (xhr.status === 403 || xhr.status === 413 || xhr.status === 507) {
        reject(
          new ApiError(
            xhr.status,
            'Google Drive không đủ dung lượng hoặc bị từ chối quyền ghi.'
          )
        );
        return;
      }

      reject(
        new ApiError(
          xhr.status || 500,
          `Upload lên Google Drive thất bại (HTTP ${xhr.status}).`
        )
      );
    };

    xhr.onerror = () => {
      reject(
        new Error('Lỗi mạng khi tải file lên Google Drive. Vui lòng thử lại.')
      );
    };

    xhr.ontimeout = () => {
      reject(
        new Error(
          'Quá thời gian chờ khi tải file lên Google Drive. Vui lòng thử lại.'
        )
      );
    };

    xhr.send(blob);
  });
}

// =========================================================================
// Data Mappers (Frontend <-> Backend)
// =========================================================================

function parseTimestamp(val: string | number | undefined): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

function toNumber(val: number | string | null | undefined, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

export function mapApiRecipeToCustomRecipe(item: ApiRecipe): CustomRecipe {
  return {
    id: item.id,
    name: item.name,
    filmStock: item.filmStock,
    includeExposure: Boolean(item.includeExposure),
    exposureEv: toNumber(item.exposureEv, 0),
    dynamicRange: item.dynamicRange ?? DynamicRangeMode.DR100,
    highlightTone: toNumber(item.highlightTone, 0),
    shadowTone: toNumber(item.shadowTone, 0),
    color: toNumber(item.color, 0),
    colorChromeEffect: item.colorChromeEffect ?? EffectStrength.OFF,
    colorChromeBlue: item.colorChromeBlue ?? EffectStrength.OFF,
    wbMode: item.wbMode ?? WhiteBalanceMode.AUTO,
    wbKelvin: Math.round(toNumber(item.wbKelvin, 5500)),
    wbShiftRed: Math.round(toNumber(item.wbShiftRed, 0)),
    wbShiftBlue: Math.round(toNumber(item.wbShiftBlue, 0)),
    clarity: toNumber(item.clarity, 0),
    sharpness: toNumber(item.sharpness, 0),
    noiseReduction: toNumber(item.noiseReduction, 0),
    grain: item.grain ?? GrainMode.OFF,
    grainSize: item.grainSize ?? GrainSizeMode.SMALL,
    createdAt: parseTimestamp(item.createdAt),
  };
}

export function mapCustomRecipeToPayload(
  recipe: CustomRecipe,
  includeId = false
): RecipePayload {
  const payload: RecipePayload = {
    name: recipe.name,
    filmStock: recipe.filmStock,
    includeExposure: recipe.includeExposure,
    exposureEv: recipe.exposureEv,
    dynamicRange: recipe.dynamicRange,
    highlightTone: recipe.highlightTone,
    shadowTone: recipe.shadowTone,
    color: recipe.color,
    colorChromeEffect: recipe.colorChromeEffect,
    colorChromeBlue: recipe.colorChromeBlue,
    wbMode: recipe.wbMode,
    wbKelvin: Math.round(recipe.wbKelvin),
    wbShiftRed: Math.round(recipe.wbShiftRed),
    wbShiftBlue: Math.round(recipe.wbShiftBlue),
    clarity: recipe.clarity,
    sharpness: recipe.sharpness,
    noiseReduction: recipe.noiseReduction,
    grain: recipe.grain,
    grainSize: recipe.grainSize,
  };
  if (includeId && recipe.id) {
    payload.id = recipe.id;
  }
  return payload;
}

const VALID_FILM_STOCKS = new Set<string>(Object.values(FilmStockId));
const VALID_DR_MODES = new Set<string>(Object.values(DynamicRangeMode));
const VALID_EFFECTS = new Set<string>(Object.values(EffectStrength));
const VALID_WB_MODES = new Set<string>(Object.values(WhiteBalanceMode));
const VALID_GRAIN_MODES = new Set<string>(Object.values(GrainMode));
const VALID_GRAIN_SIZES = new Set<string>(Object.values(GrainSizeMode));
const VALID_CROP_ASPECTS = new Set<string>(Object.values(CropAspectRatio));

function coerceEnum<T extends string>(
  raw: unknown,
  validSet: Set<string>,
  fallback: T
): T {
  if (typeof raw === 'string' && validSet.has(raw)) {
    return raw as T;
  }
  return fallback;
}

function normalizeNullableString(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeFacetArray(raw: unknown): CommunityRecipeFacetItem[] {
  if (!Array.isArray(raw)) return [];
  const items: CommunityRecipeFacetItem[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      const value = entry.trim();
      if (value) items.push({ value, count: 0 });
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const valueRaw =
      obj.value ?? obj.key ?? obj.name ?? obj.source ?? obj.tag ?? obj.id;
    if (typeof valueRaw !== 'string' || !valueRaw.trim()) continue;
    const labelRaw = typeof obj.label === 'string' ? obj.label.trim() : undefined;
    const count = toNumber(obj.count as number | string | undefined, 0);
    items.push({
      value: valueRaw.trim(),
      label: labelRaw || undefined,
      count,
    });
  }
  return items;
}

export function normalizeCommunityRecipe(
  rawInput: unknown
): ApiCommunityRecipe {
  const raw = (rawInput && typeof rawInput === 'object'
    ? rawInput
    : {}) as Record<string, unknown>;

  const source =
    normalizeNullableString(raw.source) ?? 'COMMUNITY';
  const defaultSourceName =
    source === 'FUJIXWEEKLY'
      ? 'Fujifilm X Weekly'
      : source === 'FUJISTYLE'
        ? 'FUJISTYLE'
        : 'Cộng đồng NC41';

  const rawTags = Array.isArray(raw.tags)
    ? raw.tags
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.trim())
        .filter(Boolean)
    : [];

  return {
    id: String(raw.id ?? ''),
    slug: String(raw.slug ?? raw.id ?? ''),
    name: normalizeNullableString(raw.name) ?? 'Untitled Recipe',
    summary: normalizeNullableString(raw.summary),
    source,
    sourceName: normalizeNullableString(raw.sourceName) ?? defaultSourceName,
    sourceUrl: normalizeNullableString(raw.sourceUrl),
    authorName: normalizeNullableString(raw.authorName) ?? 'NC41 Photographer',
    submittedByUserId: normalizeNullableString(raw.submittedByUserId),
    sensor: normalizeNullableString(raw.sensor),
    cameraModel: normalizeNullableString(raw.cameraModel),
    lighting: normalizeNullableString(raw.lighting),
    tags: rawTags,
    featured: Boolean(raw.featured ?? raw.isFeatured),
    saveCount: Math.max(0, Math.round(toNumber(raw.saveCount as number | string | undefined, 0))),
    sourceLikesCount: Math.max(
      0,
      Math.round(toNumber(raw.sourceLikesCount as number | string | undefined, 0))
    ),
    filmStock: coerceEnum(raw.filmStock, VALID_FILM_STOCKS, FilmStockId.CLASSIC_NEG),
    includeExposure: Boolean(raw.includeExposure),
    exposureEv: toNumber(raw.exposureEv as number | string | undefined, 0),
    dynamicRange: coerceEnum(raw.dynamicRange, VALID_DR_MODES, DynamicRangeMode.DR100),
    highlightTone: toNumber(raw.highlightTone as number | string | undefined, 0),
    shadowTone: toNumber(raw.shadowTone as number | string | undefined, 0),
    color: toNumber(raw.color as number | string | undefined, 0),
    colorChromeEffect: coerceEnum(
      raw.colorChromeEffect,
      VALID_EFFECTS,
      EffectStrength.OFF
    ),
    colorChromeBlue: coerceEnum(
      raw.colorChromeBlue,
      VALID_EFFECTS,
      EffectStrength.OFF
    ),
    wbMode: coerceEnum(raw.wbMode, VALID_WB_MODES, WhiteBalanceMode.AUTO),
    wbKelvin: Math.round(toNumber(raw.wbKelvin as number | string | undefined, 5500)),
    wbShiftRed: Math.round(toNumber(raw.wbShiftRed as number | string | undefined, 0)),
    wbShiftBlue: Math.round(toNumber(raw.wbShiftBlue as number | string | undefined, 0)),
    clarity: toNumber(raw.clarity as number | string | undefined, 0),
    sharpness: toNumber(raw.sharpness as number | string | undefined, 0),
    noiseReduction: toNumber(raw.noiseReduction as number | string | undefined, 0),
    grain: coerceEnum(raw.grain, VALID_GRAIN_MODES, GrainMode.OFF),
    grainSize: coerceEnum(raw.grainSize, VALID_GRAIN_SIZES, GrainSizeMode.SMALL),
    sourceWbLabel: normalizeNullableString(raw.sourceWbLabel),
    sourceDynamicRangeLabel: normalizeNullableString(raw.sourceDynamicRangeLabel),
    sourceExposureNote: normalizeNullableString(raw.sourceExposureNote),
    sourceIsoNote: normalizeNullableString(raw.sourceIsoNote),
    previewImageUrl: normalizeNullableString(raw.previewImageUrl),
    previewThumbUrl: normalizeNullableString(raw.previewThumbUrl),
    createdAt: (raw.createdAt as string | number | undefined) ?? Date.now(),
    updatedAt: raw.updatedAt as string | number | undefined,
  };
}

export function mapCommunityRecipeToCustomRecipe(
  recipe: ApiCommunityRecipe
): CustomRecipe {
  return {
    id: `community_${recipe.id}`,
    name: recipe.name,
    filmStock: recipe.filmStock,
    includeExposure: recipe.includeExposure,
    exposureEv: recipe.exposureEv,
    dynamicRange: recipe.dynamicRange,
    highlightTone: recipe.highlightTone,
    shadowTone: recipe.shadowTone,
    color: recipe.color,
    colorChromeEffect: recipe.colorChromeEffect,
    colorChromeBlue: recipe.colorChromeBlue,
    wbMode: recipe.wbMode,
    wbKelvin: recipe.wbKelvin,
    wbShiftRed: recipe.wbShiftRed,
    wbShiftBlue: recipe.wbShiftBlue,
    clarity: recipe.clarity,
    sharpness: recipe.sharpness,
    noiseReduction: recipe.noiseReduction,
    grain: recipe.grain,
    grainSize: recipe.grainSize,
    createdAt: parseTimestamp(recipe.createdAt),
  };
}

export function filmParamsToApiParams(params: FilmParams): ApiPhotoParams {
  const lr = params.lightroom ?? createDefaultLightroomAdjustments();
  const lrHsl: Record<string, string> = {};
  for (const band of ORDERED_HSL_BANDS) {
    const ch = lr.hsl[band.id];
    if (
      ch &&
      (Math.abs(ch.hue) > 0.5 ||
        Math.abs(ch.sat) > 0.5 ||
        Math.abs(ch.lum) > 0.5)
    ) {
      lrHsl[band.id] = `${Math.round(ch.hue)},${Math.round(ch.sat)},${Math.round(ch.lum)}`;
    }
  }

  return {
    exposure: params.exposureEv,
    dynamicRange: params.dynamicRange,
    tone: {
      highlight: params.highlightTone,
      shadow: params.shadowTone,
      recipeEnabled: params.recipeEnabled !== false,
      lrLight: {
        exposure: lr.exposure,
        contrast: lr.contrast,
        highlights: lr.highlights,
        shadows: lr.shadows,
        whites: lr.whites,
        blacks: lr.blacks,
      },
      lrColor: {
        temp: lr.temp,
        tint: lr.tint,
        vibrance: lr.vibrance,
        saturation: lr.saturation,
        bw: lr.bw,
      },
      ...(Object.keys(lrHsl).length > 0 ? { lrHsl } : {}),
      lrEffects: {
        texture: lr.texture,
        clarity: lr.clarity,
        dehaze: lr.dehaze,
        vignette: lr.vignette,
        fade: lr.fade,
        grain: lr.grain,
        grainSize: lr.grainSize,
      },
      lrDetail: {
        sharpening: lr.sharpening,
        noiseReduction: lr.noiseReduction,
        colorNoiseReduction: lr.colorNoiseReduction,
      },
      lrCrop: {
        rotation: lr.rotation,
        straighten: lr.straighten,
        flipH: lr.flipH,
        flipV: lr.flipV,
        aspect: lr.cropAspect,
        cropX: lr.cropX,
        cropY: lr.cropY,
        cropW: lr.cropW,
        cropH: lr.cropH,
      },
    },
    color: params.color,
    colorChromeEffect: params.colorChromeEffect,
    colorChromeBlue: params.colorChromeBlue,
    wb: {
      mode: params.wbMode,
      kelvin: Math.round(params.wbKelvin),
      shiftRed: Math.round(params.wbShiftRed),
      shiftBlue: Math.round(params.wbShiftBlue),
    },
    wbWhiteR: params.wbWhiteR,
    wbWhiteG: params.wbWhiteG,
    wbWhiteB: params.wbWhiteB,
    wbAmbR: params.wbAmbR,
    wbAmbG: params.wbAmbG,
    wbAmbB: params.wbAmbB,
    clarity: params.clarity,
    sharpness: params.sharpness,
    noiseReduction: params.noiseReduction,
    grain: params.grain,
    grainSize: params.grainSize,
    lutStrength: params.lutStrength,
    lutExpectsSrgb: params.lutExpectsSrgb,
    ...(typeof params.subjectExposureEv === 'number' &&
    Number.isFinite(params.subjectExposureEv)
      ? {
          subjectExposureEv: Math.max(-2, Math.min(2, params.subjectExposureEv)),
        }
      : {}),
    ...(typeof params.backgroundExposureEv === 'number' &&
    Number.isFinite(params.backgroundExposureEv)
      ? {
          backgroundExposureEv: Math.max(
            -2,
            Math.min(2, params.backgroundExposureEv)
          ),
        }
      : {}),
    ...(Array.isArray(params.subjectPoints) && params.subjectPoints.length > 0
      ? {
          subjectPoints: params.subjectPoints
            .filter(
              (pt) =>
                pt &&
                Number.isFinite(pt.x) &&
                Number.isFinite(pt.y) &&
                (pt.label === 0 || pt.label === 1)
            )
            .slice(0, 32)
            .map((pt) => ({
              x: Math.max(0, Math.min(1, pt.x)),
              y: Math.max(0, Math.min(1, pt.y)),
              label: pt.label,
            })),
        }
      : {}),
    ...(typeof params.subjectAutoMask === 'boolean'
      ? { subjectAutoMask: params.subjectAutoMask }
      : {}),
  };
}

export function apiParamsToFilmParams(
  raw: Record<string, unknown> | null | undefined
): FilmParams {
  if (!raw || typeof raw !== 'object') {
    return createFilmParams();
  }
  const tone =
    raw.tone && typeof raw.tone === 'object'
      ? (raw.tone as Record<string, unknown>)
      : null;
  const wb =
    raw.wb && typeof raw.wb === 'object'
      ? (raw.wb as Record<string, unknown>)
      : null;

  const lrLight =
    tone?.lrLight && typeof tone.lrLight === 'object'
      ? (tone.lrLight as Record<string, unknown>)
      : null;
  const lrColor =
    tone?.lrColor && typeof tone.lrColor === 'object'
      ? (tone.lrColor as Record<string, unknown>)
      : null;
  const lrHslRaw =
    tone?.lrHsl && typeof tone.lrHsl === 'object'
      ? (tone.lrHsl as Record<string, unknown>)
      : null;
  const lrEffects =
    tone?.lrEffects && typeof tone.lrEffects === 'object'
      ? (tone.lrEffects as Record<string, unknown>)
      : null;
  const lrDetail =
    tone?.lrDetail && typeof tone.lrDetail === 'object'
      ? (tone.lrDetail as Record<string, unknown>)
      : null;
  const lrCrop =
    tone?.lrCrop && typeof tone.lrCrop === 'object'
      ? (tone.lrCrop as Record<string, unknown>)
      : null;

  const hsl: HslAdjustments = createDefaultHslAdjustments();
  if (lrHslRaw) {
    for (const band of ORDERED_HSL_BANDS) {
      const encoded = lrHslRaw[band.id];
      if (typeof encoded === 'string') {
        const [hStr, sStr, lStr] = encoded.split(',');
        hsl[band.id] = {
          hue: toNumber(hStr, 0),
          sat: toNumber(sStr, 0),
          lum: toNumber(lStr, 0),
        };
      }
    }
  }

  return createFilmParams({
    recipeEnabled:
      typeof tone?.recipeEnabled === 'boolean' ? tone.recipeEnabled : true,
    exposureEv: toNumber(
      (raw.exposure ?? raw.exposureEv) as number | string | undefined,
      0
    ),
    dynamicRange:
      (raw.dynamicRange as DynamicRangeMode | undefined) ??
      DynamicRangeMode.DR100,
    highlightTone: toNumber(
      (tone?.highlight ?? raw.highlightTone) as number | string | undefined,
      0
    ),
    shadowTone: toNumber(
      (tone?.shadow ?? raw.shadowTone) as number | string | undefined,
      0
    ),
    lightroom: createDefaultLightroomAdjustments({
      exposure: toNumber(lrLight?.exposure as number | string | undefined, 0),
      contrast: toNumber(
        (lrLight?.contrast ?? tone?.contrast) as number | string | undefined,
        0
      ),
      highlights: toNumber(
        lrLight?.highlights as number | string | undefined,
        0
      ),
      shadows: toNumber(lrLight?.shadows as number | string | undefined, 0),
      whites: toNumber(
        (lrLight?.whites ?? tone?.whites) as number | string | undefined,
        0
      ),
      blacks: toNumber(
        (lrLight?.blacks ?? tone?.blacks) as number | string | undefined,
        0
      ),
      temp: toNumber(lrColor?.temp as number | string | undefined, 0),
      tint: toNumber(lrColor?.tint as number | string | undefined, 0),
      vibrance: toNumber(lrColor?.vibrance as number | string | undefined, 0),
      saturation: toNumber(
        (lrColor?.saturation ?? tone?.saturation) as
          | number
          | string
          | undefined,
        0
      ),
      bw: Boolean(lrColor?.bw),
      hsl,
      texture: toNumber(lrEffects?.texture as number | string | undefined, 0),
      clarity: toNumber(lrEffects?.clarity as number | string | undefined, 0),
      dehaze: toNumber(
        (lrEffects?.dehaze ?? tone?.dehaze) as number | string | undefined,
        0
      ),
      vignette: toNumber(
        (lrEffects?.vignette ?? tone?.vignette) as number | string | undefined,
        0
      ),
      fade: toNumber(
        (lrEffects?.fade ?? tone?.fade) as number | string | undefined,
        0
      ),
      grain: toNumber(lrEffects?.grain as number | string | undefined, 0),
      grainSize: toNumber(
        lrEffects?.grainSize as number | string | undefined,
        35
      ),
      sharpening: toNumber(
        lrDetail?.sharpening as number | string | undefined,
        0
      ),
      noiseReduction: toNumber(
        lrDetail?.noiseReduction as number | string | undefined,
        0
      ),
      colorNoiseReduction: toNumber(
        lrDetail?.colorNoiseReduction as number | string | undefined,
        0
      ),
      rotation: Math.round(
        toNumber(
          (lrCrop?.rotation ?? tone?.rotation) as number | string | undefined,
          0
        )
      ),
      straighten: toNumber(
        lrCrop?.straighten as number | string | undefined,
        0
      ),
      flipH: Boolean(lrCrop?.flipH ?? tone?.flipH),
      flipV: Boolean(lrCrop?.flipV ?? tone?.flipV),
      cropAspect: coerceEnum(
        lrCrop?.aspect ?? tone?.cropAspect,
        VALID_CROP_ASPECTS,
        CropAspectRatio.ORIGINAL
      ),
      ...clampNormalizedCropRect({
        cropX: toNumber(lrCrop?.cropX as number | string | undefined, 0),
        cropY: toNumber(lrCrop?.cropY as number | string | undefined, 0),
        cropW: toNumber(lrCrop?.cropW as number | string | undefined, 1),
        cropH: toNumber(lrCrop?.cropH as number | string | undefined, 1),
      }),
    }),
    color: toNumber(raw.color as number | string | undefined, 0),
    colorChromeEffect:
      (raw.colorChromeEffect as EffectStrength | undefined) ??
      EffectStrength.OFF,
    colorChromeBlue:
      (raw.colorChromeBlue as EffectStrength | undefined) ?? EffectStrength.OFF,
    wbMode:
      ((wb?.mode ?? raw.wbMode) as WhiteBalanceMode | undefined) ??
      WhiteBalanceMode.AUTO,
    wbKelvin: Math.round(
      toNumber(
        (wb?.kelvin ?? raw.wbKelvin) as number | string | undefined,
        5500
      )
    ),
    wbShiftRed: Math.round(
      toNumber(
        (wb?.shiftRed ?? raw.wbShiftRed) as number | string | undefined,
        0
      )
    ),
    wbShiftBlue: Math.round(
      toNumber(
        (wb?.shiftBlue ?? raw.wbShiftBlue) as number | string | undefined,
        0
      )
    ),
    wbWhiteR: toNumber(raw.wbWhiteR as number | string | undefined, 1),
    wbWhiteG: toNumber(raw.wbWhiteG as number | string | undefined, 1),
    wbWhiteB: toNumber(raw.wbWhiteB as number | string | undefined, 1),
    wbAmbR: toNumber(raw.wbAmbR as number | string | undefined, 1),
    wbAmbG: toNumber(raw.wbAmbG as number | string | undefined, 1),
    wbAmbB: toNumber(raw.wbAmbB as number | string | undefined, 1),
    clarity: toNumber(raw.clarity as number | string | undefined, 0),
    sharpness: toNumber(raw.sharpness as number | string | undefined, 0),
    noiseReduction: toNumber(
      raw.noiseReduction as number | string | undefined,
      0
    ),
    grain: (raw.grain as GrainMode | undefined) ?? GrainMode.OFF,
    grainSize:
      (raw.grainSize as GrainSizeMode | undefined) ?? GrainSizeMode.SMALL,
    lutStrength: toNumber(raw.lutStrength as number | string | undefined, 1),
    lutExpectsSrgb:
      typeof raw.lutExpectsSrgb === 'boolean' ? raw.lutExpectsSrgb : true,
    subjectExposureEv: Math.max(
      -2,
      Math.min(
        2,
        toNumber(raw.subjectExposureEv as number | string | undefined, 0)
      )
    ),
    backgroundExposureEv: Math.max(
      -2,
      Math.min(
        2,
        toNumber(raw.backgroundExposureEv as number | string | undefined, 0)
      )
    ),
    subjectPoints: Array.isArray(raw.subjectPoints)
      ? raw.subjectPoints
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const rec = item as Record<string, unknown>;
            const x = toNumber(rec.x as number | string | undefined, NaN);
            const y = toNumber(rec.y as number | string | undefined, NaN);
            const label = Number(rec.label);
            if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
            if (label !== 0 && label !== 1) return null;
            return {
              x: Math.max(0, Math.min(1, x)),
              y: Math.max(0, Math.min(1, y)),
              label: label as 0 | 1,
            };
          })
          .filter(
            (pt): pt is { x: number; y: number; label: 0 | 1 } => pt !== null
          )
          .slice(0, 32)
      : undefined,
    subjectAutoMask:
      typeof raw.subjectAutoMask === 'boolean'
        ? raw.subjectAutoMask
        : undefined,
    showOriginal: false,
  });
}

export function photoEditHistoryToApiHistory(
  history: PhotoEditHistory | null | undefined,
  maxSteps = 20
): ApiPhotoEditHistory | null {
  if (!history) return null;
  const encode = (snap: EditorHistorySnapshot): ApiEditHistorySnapshot => ({
    filmStock: snap.filmStock,
    params: filmParamsToApiParams(snap.params),
    activeRecipeId: snap.activeRecipeId ?? null,
    activeCommunityRecipe: snap.activeCommunityRecipe ?? null,
  });
  return {
    past: history.past.slice(-maxSteps).map(encode),
    future: history.future.slice(0, maxSteps).map(encode),
  };
}

export function apiHistoryToPhotoEditHistory(
  raw: unknown,
  maxSteps = 20
): PhotoEditHistory | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const decodeList = (arr: unknown): EditorHistorySnapshot[] => {
    if (!Array.isArray(arr)) return [];
    const out: EditorHistorySnapshot[] = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      const stock = entry.filmStock as FilmStockId | undefined;
      if (!stock || !FILM_STOCK_META[stock]) continue;
      const comm =
        entry.activeCommunityRecipe &&
        typeof entry.activeCommunityRecipe === 'object'
          ? (entry.activeCommunityRecipe as Record<string, unknown>)
          : null;
      out.push({
        filmStock: stock,
        params: apiParamsToFilmParams(
          entry.params && typeof entry.params === 'object'
            ? (entry.params as Record<string, unknown>)
            : null
        ),
        activeRecipeId:
          typeof entry.activeRecipeId === 'string'
            ? entry.activeRecipeId
            : null,
        activeCommunityRecipe:
          comm && typeof comm.id === 'string' && typeof comm.name === 'string'
            ? { id: comm.id, name: comm.name }
            : null,
      });
    }
    return out;
  };
  return {
    past: decodeList(rec.past).slice(-maxSteps),
    future: decodeList(rec.future).slice(0, maxSteps),
  };
}

export function mapApiPhotoToRecentEdit(
  item: ApiPhotoEdit,
  existingLocal?: RecentEdit | null
): RecentEdit {
  const safeName = item.originalFileName || item.displayName || 'photo.raf';
  return {
    id: item.id,
    rawFileKey: existingLocal?.rawFileKey ?? `raw_${item.id}_${safeName}`,
    thumbnailKey: existingLocal?.thumbnailKey ?? `thumb_${item.id}.jpg`,
    displayName: item.displayName,
    exifSummary: item.exifSummary || 'RAW',
    megapixelsText: item.megapixelsText || '24MP',
    filmStock: item.filmStock ?? FilmStockId.CLASSIC_NEG,
    params: apiParamsToFilmParams(item.params),
    activeRecipeId: item.activeRecipeId ?? null,
    source: item.source ?? PhotoSource.IMPORTED,
    createdAt: parseTimestamp(item.createdAt),
    updatedAt: parseTimestamp(item.updatedAt),
    originalDriveFileId: item.originalDriveFileId,
    originalFileName: item.originalFileName,
    originalMimeType: item.originalMimeType,
    originalSizeBytes: toNumber(item.originalSizeBytes, 0),
    originalContentPath: item.originalContentPath,
    thumbnailDriveFileId: item.thumbnailDriveFileId,
    thumbnailMimeType: item.thumbnailMimeType,
    thumbnailSizeBytes:
      item.thumbnailSizeBytes != null
        ? toNumber(item.thumbnailSizeBytes, 0)
        : null,
    thumbnailContentPath: item.thumbnailContentPath,
    retouchDriveFileId: item.retouchDriveFileId ?? null,
    retouchMimeType: item.retouchMimeType ?? null,
    retouchSizeBytes:
      item.retouchSizeBytes != null
        ? toNumber(item.retouchSizeBytes, 0)
        : null,
    retouchContentPath: item.retouchContentPath ?? null,
    subjectMaskDriveFileId: item.subjectMaskDriveFileId ?? null,
    subjectMaskMimeType: item.subjectMaskMimeType ?? null,
    subjectMaskSizeBytes:
      item.subjectMaskSizeBytes != null
        ? toNumber(item.subjectMaskSizeBytes, 0)
        : null,
    subjectMaskContentPath: item.subjectMaskContentPath ?? null,
    editHistory:
      item.editHistory !== undefined
        ? apiHistoryToPhotoEditHistory(item.editHistory)
        : existingLocal?.editHistory ?? null,
    syncedToCloud: true,
  };
}

export function inferPhotoMimeType(fileName: string, fallbackType?: string): string {
  if (fallbackType && fallbackType.trim().length > 0) {
    return fallbackType;
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.raf')) return 'image/x-fuji-raf';
  if (lower.endsWith('.dng')) return 'image/x-adobe-dng';
  if (lower.endsWith('.cr2')) return 'image/x-canon-cr2';
  if (lower.endsWith('.cr3')) return 'image/x-canon-cr3';
  if (lower.endsWith('.nef')) return 'image/x-nikon-nef';
  if (lower.endsWith('.arw')) return 'image/x-sony-arw';
  if (lower.endsWith('.orf')) return 'image/x-olympus-orf';
  if (lower.endsWith('.rw2')) return 'image/x-panasonic-rw2';
  return 'application/octet-stream';
}

// =========================================================================
// Endpoint Client Functions
// =========================================================================

export const nc41ApiClient = {
  // Health (simple GET without custom headers or credentials to avoid preflight)
  async checkHealth(signal?: AbortSignal): Promise<HealthResponse> {
    const url = resolveApiUrl('/api/v1/health');
    const res = await fetch(url, {
      method: 'GET',
      signal,
    });
    if (res.status !== 200) {
      throw new ApiError(
        res.status,
        `Health check failed with HTTP ${res.status}`
      );
    }
    return (await res.json()) as HealthResponse;
  },

  // Auth
  getGoogleAuthConfig(): Promise<GoogleAuthConfigResponse> {
    return apiRequest<GoogleAuthConfigResponse>('/auth/google/config', {
      auth: false,
    });
  },

  loginWithGoogle(
    googleAccessToken: string,
    useCookie = true
  ): Promise<AuthSessionResponse> {
    return apiRequest<AuthSessionResponse>('/auth/google', {
      method: 'POST',
      auth: false,
      body: { googleAccessToken, useCookie },
    });
  },

  loginWithGoogleCode(
    authorizationCode: string,
    useCookie = true
  ): Promise<AuthSessionResponse> {
    return apiRequest<AuthSessionResponse>('/auth/google', {
      method: 'POST',
      auth: false,
      body: { authorizationCode, useCookie },
    });
  },

  getDriveAccessToken(): Promise<DriveTokenResponse> {
    return apiRequest<DriveTokenResponse>('/auth/google/drive-token', {
      method: 'GET',
      auth: true,
      isDriveEndpoint: true,
    });
  },

  disconnectGoogleDrive(): Promise<DisconnectDriveResponse> {
    return apiRequest<DisconnectDriveResponse>('/auth/google/disconnect', {
      method: 'POST',
      auth: true,
    });
  },

  refresh: refreshAuthSession,

  async logout(): Promise<{ success: boolean }> {
    const storedRefreshToken =
      readStoredRefreshToken() ?? normalizeToken(tokenMemory.refreshToken);
    const body: { refreshToken?: string } = storedRefreshToken
      ? { refreshToken: storedRefreshToken }
      : {};
    try {
      return await apiRequest<{ success: boolean }>('/auth/logout', {
        method: 'POST',
        auth: false,
        body,
      });
    } finally {
      clearAllInMemoryTokens();
    }
  },

  getMe(): Promise<AuthUser> {
    return apiRequest<AuthUser>('/auth/me', { auth: true });
  },

  updateMe(body: {
    displayName?: string;
    avatarUrl?: string | null;
  }): Promise<AuthUser> {
    return apiRequest<AuthUser>('/auth/me', {
      method: 'PATCH',
      auth: true,
      body,
    });
  },

  // Media / Google Drive
  ensureDriveFolders(): Promise<DriveFoldersResponse> {
    return apiRequest<DriveFoldersResponse>('/media/drive/ensure-folders', {
      method: 'POST',
      auth: true,
      requireDriveToken: true,
    });
  },

  getDriveQuota(): Promise<DriveQuotaResponse> {
    return apiRequest<DriveQuotaResponse>('/media/drive/quota', {
      method: 'GET',
      auth: true,
      requireDriveToken: true,
    });
  },

  createUploadSession(
    body: UploadSessionRequest
  ): Promise<UploadSessionResponse> {
    return apiRequest<UploadSessionResponse>('/media/upload-session', {
      method: 'POST',
      auth: true,
      requireDriveToken: true,
      body,
    });
  },

  importDriveFile(body: DriveImportRequest): Promise<DriveImportResponse> {
    return apiRequest<DriveImportResponse>('/media/drive/import', {
      method: 'POST',
      auth: true,
      requireDriveToken: true,
      body,
    });
  },

  fetchDriveFileBlob(fileId: string, signal?: AbortSignal): Promise<Blob> {
    return apiRequest<Blob>(
      `/api/v1/media/drive/files/${encodeURIComponent(fileId)}`,
      {
        method: 'GET',
        auth: true,
        requireDriveToken: true,
        responseType: 'blob',
        signal,
      }
    );
  },

  fetchDriveFileBlobByPath(
    downloadPath: string | null | undefined,
    fallbackFileId: string,
    signal?: AbortSignal
  ): Promise<Blob> {
    const trimmed = typeof downloadPath === 'string' ? downloadPath.trim() : '';
    const targetPath =
      trimmed.startsWith('/') && !trimmed.startsWith('//')
        ? trimmed
        : `/api/v1/media/drive/files/${encodeURIComponent(fallbackFileId)}`;
    return apiRequest<Blob>(targetPath, {
      method: 'GET',
      auth: true,
      requireDriveToken: true,
      responseType: 'blob',
      signal,
    });
  },

  fetchDriveImageBlob(
    driveFileId: string | null | undefined,
    contentPath?: string | null,
    signal?: AbortSignal
  ): Promise<Blob> {
    const trimmedPath =
      typeof contentPath === 'string' ? contentPath.trim() : '';
    let targetPath: string | null = null;
    if (trimmedPath.startsWith('/') && !trimmedPath.startsWith('//')) {
      targetPath = trimmedPath;
    } else if (driveFileId && driveFileId.trim().length > 0) {
      targetPath = `/api/v1/media/drive/files/${encodeURIComponent(driveFileId.trim())}`;
    }

    if (!targetPath) {
      return Promise.reject(
        new ApiError(400, 'Thiếu thông tin tệp ảnh Google Drive.')
      );
    }

    return apiRequest<Blob>(targetPath, {
      method: 'GET',
      auth: true,
      requireDriveToken: true,
      responseType: 'blob',
      expectWebImage: true,
      signal,
    });
  },

  uploadBlobToDriveSession,

  // Custom Recipes
  getRecipes(): Promise<ApiRecipe[]> {
    return apiRequest<ApiRecipe[]>('/recipes', { auth: true });
  },

  createRecipe(payload: RecipePayload): Promise<ApiRecipe> {
    return apiRequest<ApiRecipe>('/recipes', {
      method: 'POST',
      auth: true,
      body: payload,
    });
  },

  syncRecipes(recipes: RecipePayload[]): Promise<RecipesSyncResponse> {
    return apiRequest<RecipesSyncResponse>('/recipes/sync', {
      method: 'POST',
      auth: true,
      body: { recipes: recipes.slice(0, 100) },
    });
  },

  updateRecipe(
    id: string,
    payload: Partial<RecipePayload>
  ): Promise<ApiRecipe> {
    return apiRequest<ApiRecipe>(`/recipes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      auth: true,
      body: payload,
    });
  },

  deleteRecipe(id: string): Promise<{ deleted: boolean; id: string }> {
    return apiRequest<{ deleted: boolean; id: string }>(
      `/recipes/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        auth: true,
      }
    );
  },

  // Photos / Recent Edits
  getPhotos(page = 1, limit = 20): Promise<PhotosListResponse> {
    const query = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    return apiRequest<PhotosListResponse>(`/photos?${query.toString()}`, {
      auth: true,
    });
  },

  getPhoto(id: string): Promise<ApiPhotoEdit> {
    return apiRequest<ApiPhotoEdit>(`/photos/${encodeURIComponent(id)}`, {
      auth: true,
    });
  },

  createPhoto(
    payload: CreatePhotoRequest,
    options?: { requireDriveToken?: boolean }
  ): Promise<ApiPhotoEdit> {
    return apiRequest<ApiPhotoEdit>('/photos', {
      method: 'POST',
      auth: true,
      requireDriveToken: Boolean(options?.requireDriveToken),
      includeDriveTokenIfPresent: true,
      body: payload,
    });
  },

  updatePhoto(
    id: string,
    payload: UpdatePhotoRequest
  ): Promise<ApiPhotoEdit> {
    const involvesDriveFileChange =
      payload.thumbnailDriveFileId !== undefined ||
      payload.retouchDriveFileId !== undefined ||
      payload.subjectMaskDriveFileId !== undefined ||
      Boolean(payload.confirmReplaceThumbnail);
    return apiRequest<ApiPhotoEdit>(`/photos/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      auth: true,
      requireDriveToken: involvesDriveFileChange,
      includeDriveTokenIfPresent: true,
      body: payload,
    });
  },

  deletePhoto(
    id: string,
    confirm: true
  ): Promise<{ deleted: boolean; id: string }> {
    return apiRequest<{ deleted: boolean; id: string }>(
      `/photos/${encodeURIComponent(id)}?confirm=${String(confirm)}`,
      {
        method: 'DELETE',
        auth: true,
        requireDriveToken: true,
      }
    );
  },

  deleteAllPhotos(confirm: true): Promise<{ deletedCount: number }> {
    return apiRequest<{ deletedCount: number }>(
      `/photos?confirm=${String(confirm)}`,
      {
        method: 'DELETE',
        auth: true,
        requireDriveToken: true,
      }
    );
  },

  // Community Recipes
  async getCommunityRecipeFilters(
    signal?: AbortSignal
  ): Promise<CommunityRecipeFiltersResponse> {
    const raw = await apiRequest<Record<string, unknown>>(
      '/community-recipes/filters',
      {
        auth: false,
        signal,
      }
    );
    return {
      sources: normalizeFacetArray(raw?.sources),
      filmStocks: normalizeFacetArray(raw?.filmStocks),
      sensors: normalizeFacetArray(raw?.sensors),
      lightings: normalizeFacetArray(raw?.lightings ?? raw?.lighting),
      tags: normalizeFacetArray(raw?.tags),
    };
  },

  async getCommunityRecipes(
    query: CommunityRecipesListQuery = {},
    signal?: AbortSignal
  ): Promise<CommunityRecipesListResponse> {
    const params = new URLSearchParams();
    if (query.q && query.q.trim()) params.set('q', query.q.trim());
    if (query.source && query.source.trim()) params.set('source', query.source.trim());
    if (query.filmStock) params.set('filmStock', query.filmStock);
    if (query.sensor && query.sensor.trim()) params.set('sensor', query.sensor.trim());
    if (query.lighting && query.lighting.trim()) {
      params.set('lighting', query.lighting.trim());
    }
    if (query.tag && query.tag.trim()) params.set('tag', query.tag.trim());
    if (query.sort) params.set('sort', query.sort);
    if (query.featured) params.set('featured', 'true');
    params.set('page', String(query.page ?? 1));
    params.set('limit', String(query.limit ?? 18));

    const qs = params.toString();
    const raw = await apiRequest<Record<string, unknown>>(
      `/community-recipes${qs ? `?${qs}` : ''}`,
      {
        auth: false,
        signal,
      }
    );

    const rawItems = Array.isArray(raw?.items)
      ? raw.items
      : Array.isArray(raw?.data)
        ? raw.data
        : [];
    const items = rawItems.map(normalizeCommunityRecipe);
    const rawMeta = raw?.pagination ?? raw?.meta;
    const metaObj = (rawMeta && typeof rawMeta === 'object'
      ? rawMeta
      : {}) as Record<string, unknown>;
    const page = Math.max(
      1,
      Math.round(toNumber(metaObj.page as number | string | undefined, query.page ?? 1))
    );
    const limit = Math.max(
      1,
      Math.round(toNumber(metaObj.limit as number | string | undefined, query.limit ?? 18))
    );
    const total = Math.max(
      items.length,
      Math.round(
        toNumber(
          (metaObj.total ?? raw?.total) as number | string | undefined,
          items.length
        )
      )
    );
    const totalPages = Math.max(
      1,
      Math.round(
        toNumber(
          metaObj.totalPages as number | string | undefined,
          Math.ceil(total / limit)
        )
      )
    );

    return {
      items,
      meta: { page, limit, total, totalPages },
    };
  },

  async getCommunityRecipeDetail(
    idOrSlug: string,
    signal?: AbortSignal
  ): Promise<ApiCommunityRecipe> {
    const raw = await apiRequest<unknown>(
      `/community-recipes/${encodeURIComponent(idOrSlug)}`,
      {
        auth: false,
        signal,
      }
    );
    return normalizeCommunityRecipe(raw);
  },

  async getSavedCommunityRecipeIds(signal?: AbortSignal): Promise<string[]> {
    const raw = await apiRequest<unknown>('/community-recipes/me/saved-ids', {
      auth: true,
      signal,
    });
    if (Array.isArray(raw)) {
      return raw.filter((v): v is string => typeof v === 'string');
    }
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      const list = obj.savedIds ?? obj.ids ?? obj.items ?? obj.communityRecipeIds;
      if (Array.isArray(list)) {
        return list.filter((v): v is string => typeof v === 'string');
      }
    }
    return [];
  },

  async saveCommunityRecipe(
    idOrSlug: string,
    options?: { name?: string }
  ): Promise<SaveCommunityRecipeResponse> {
    const trimmedName = options?.name?.trim();
    const raw = await apiRequest<Record<string, unknown>>(
      `/community-recipes/${encodeURIComponent(idOrSlug)}/save`,
      {
        method: 'POST',
        auth: true,
        body: trimmedName ? { name: trimmedName } : {},
      }
    );

    const recipeObj = (raw?.recipe ??
      raw?.customRecipe ??
      raw?.savedRecipe ??
      raw) as ApiRecipe;
    const communityObj = (raw?.communityRecipe &&
    typeof raw.communityRecipe === 'object'
      ? raw.communityRecipe
      : null) as Record<string, unknown> | null;

    const saveCountRaw =
      raw?.saveCount ?? communityObj?.saveCount;
    const saveCount =
      saveCountRaw !== undefined
        ? Math.max(0, Math.round(toNumber(saveCountRaw as number | string, 0)))
        : undefined;

    return {
      recipe: recipeObj,
      saveCount,
      communityRecipeId:
        typeof raw?.communityRecipeId === 'string'
          ? raw.communityRecipeId
          : typeof communityObj?.id === 'string'
            ? communityObj.id
            : undefined,
    };
  },

  async publishFromCustomRecipe(
    customRecipeId: string,
    payload: PublishFromCustomRecipeRequest
  ): Promise<ApiCommunityRecipe> {
    const raw = await apiRequest<unknown>(
      `/community-recipes/publish-from-custom/${encodeURIComponent(customRecipeId)}`,
      {
        method: 'POST',
        auth: true,
        body: payload,
      }
    );
    return normalizeCommunityRecipe(raw);
  },

  async createCommunityRecipe(
    payload: CreateCommunityRecipeRequest
  ): Promise<ApiCommunityRecipe> {
    const raw = await apiRequest<unknown>('/community-recipes', {
      method: 'POST',
      auth: true,
      body: payload,
    });
    return normalizeCommunityRecipe(raw);
  },

  async deleteCommunityRecipe(
    id: string
  ): Promise<{ deleted: boolean; id: string }> {
    return apiRequest<{ deleted: boolean; id: string }>(
      `/community-recipes/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        auth: true,
      }
    );
  },

  // Vision (Modal.com BiRefNet + SAM 2.1 subject mask AI)
  async warmupVision(signal?: AbortSignal): Promise<VisionWarmupResponse> {
    return apiRequest<VisionWarmupResponse>('/vision/warmup', {
      method: 'POST',
      auth: false,
      signal,
    });
  },

  async warmupFluxFill(signal?: AbortSignal): Promise<VisionWarmupResponse> {
    return apiRequest<VisionWarmupResponse>('/vision/inpaint/warmup', {
      method: 'POST',
      auth: false,
      signal,
    });
  },

  async encodeSubjectMask(
    fileBlob: Blob,
    options?: VisionEncodeOptions,
    signal?: AbortSignal
  ): Promise<VisionEncodeResponse> {
    const formData = new FormData();
    const ext =
      fileBlob.type === 'image/png'
        ? 'png'
        : fileBlob.type === 'image/webp'
          ? 'webp'
          : 'jpg';
    formData.append('file', fileBlob, `subject.${ext}`);
    if (options && Object.keys(options).length > 0) {
      formData.append('options', JSON.stringify(options));
    }
    return apiRequest<VisionEncodeResponse>('/vision/subject-mask/encode', {
      method: 'POST',
      auth: false,
      body: formData,
      signal,
    });
  },

  async decodeSubjectMask(
    payload: VisionDecodeRequest,
    signal?: AbortSignal
  ): Promise<VisionDecodeResponse> {
    return apiRequest<VisionDecodeResponse>('/vision/subject-mask/decode', {
      method: 'POST',
      auth: false,
      body: payload,
      signal,
    });
  },

  async inpaintObject(
    imageBlob: Blob,
    maskBlob: Blob,
    options?: VisionInpaintOptions,
    signal?: AbortSignal
  ): Promise<VisionInpaintResponse> {
    const formData = new FormData();
    const imgExt =
      imageBlob.type === 'image/png'
        ? 'png'
        : imageBlob.type === 'image/webp'
          ? 'webp'
          : 'jpg';
    formData.append('image', imageBlob, `source.${imgExt}`);
    formData.append('mask', maskBlob, 'mask.png');
    if (options && Object.keys(options).length > 0) {
      formData.append('options', JSON.stringify(options));
    }
    return apiRequest<VisionInpaintResponse>('/vision/inpaint', {
      method: 'POST',
      auth: false,
      body: formData,
      signal,
    });
  },
};
