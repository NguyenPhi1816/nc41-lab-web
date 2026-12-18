import {
  ApiError,
  normalizeCommunityRecipe,
  resolveApiUrl,
} from '@/services/nc41ApiClient';
import {
  CommunityRecipeStatus,
  type AdminCommunityRecipe,
  type AdminCommunityRecipesQuery,
  type AdminCommunityRecipesResponse,
  type AdminCreateCommunityRecipeRequest,
  type AdminLoginResponse,
  type AdminUpdateCommunityRecipeRequest,
} from '@/types/api';

const ADMIN_TOKEN_STORAGE_KEY = 'nc41_admin_access_token';
const VALID_STATUSES = new Set<string>(Object.values(CommunityRecipeStatus));

export function readAdminToken(): string | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function writeAdminToken(token: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (token && token.trim()) {
      window.sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, token.trim());
    } else {
      window.sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function normalizeAdminCommunityRecipe(rawInput: unknown): AdminCommunityRecipe {
  const base = normalizeCommunityRecipe(rawInput);
  const raw = (rawInput && typeof rawInput === 'object'
    ? rawInput
    : {}) as Record<string, unknown>;
  const rawStatus =
    typeof raw.status === 'string' && VALID_STATUSES.has(raw.status)
      ? (raw.status as CommunityRecipeStatus)
      : CommunityRecipeStatus.PUBLISHED;

  return {
    ...base,
    status: rawStatus,
  };
}

function toSafeCount(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
}

async function adminRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    auth?: boolean;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const { method = 'GET', body, auth = true, signal } = options;
  const headers: Record<string, string> = {};

  if (auth) {
    const token = readAdminToken();
    if (!token) {
      throw new ApiError(401, 'Phiên đăng nhập Admin đã hết hạn.');
    }
    headers.Authorization = `Bearer ${token}`;
  }

  let encodedBody: string | undefined;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    encodedBody = JSON.stringify(body);
  }

  const res = await fetch(resolveApiUrl(path), {
    method,
    headers,
    body: encodedBody,
    signal,
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const errJson = (await res.json()) as {
        message?: string | string[];
      };
      if (Array.isArray(errJson?.message)) {
        message = errJson.message.join(', ');
      } else if (typeof errJson?.message === 'string' && errJson.message) {
        message = errJson.message;
      }
    } catch {
      // Fallback to HTTP status message
    }
    if (res.status === 401 && auth) {
      writeAdminToken(null);
    }
    throw new ApiError(res.status, message);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const adminApiClient = {
  async login(username: string, password: string): Promise<AdminLoginResponse> {
    const data = await adminRequest<AdminLoginResponse>('/admin/login', {
      method: 'POST',
      auth: false,
      body: { username, password },
    });
    if (data?.accessToken) {
      writeAdminToken(data.accessToken);
    }
    return data;
  },

  verifySession(
    signal?: AbortSignal
  ): Promise<{ username: string; role: 'admin' }> {
    return adminRequest<{ username: string; role: 'admin' }>('/admin/me', {
      auth: true,
      signal,
    });
  },

  logout(): void {
    writeAdminToken(null);
  },

  async listCommunityRecipes(
    query: AdminCommunityRecipesQuery = {},
    signal?: AbortSignal
  ): Promise<AdminCommunityRecipesResponse> {
    const params = new URLSearchParams();
    if (query.q && query.q.trim()) params.set('q', query.q.trim());
    if (query.source && query.source.trim()) {
      params.set('source', query.source.trim());
    }
    if (query.filmStock) params.set('filmStock', query.filmStock);
    if (query.status) params.set('status', query.status);
    if (query.featured !== undefined) {
      params.set('featured', String(query.featured));
    }
    if (query.sort) params.set('sort', query.sort);
    params.set('page', String(query.page ?? 1));
    params.set('limit', String(query.limit ?? 20));

    const qs = params.toString();
    const raw = await adminRequest<Record<string, unknown>>(
      `/admin/community-recipes${qs ? `?${qs}` : ''}`,
      { auth: true, signal }
    );

    const rawItems = Array.isArray(raw?.items) ? raw.items : [];
    const items = rawItems.map(normalizeAdminCommunityRecipe);

    const pageObj = ((raw?.pagination ?? raw?.meta ?? {}) as Record<
      string,
      unknown
    >);
    const page = Math.max(1, toSafeCount(pageObj.page, query.page ?? 1));
    const limit = Math.max(1, toSafeCount(pageObj.limit, query.limit ?? 20));
    const total = toSafeCount(pageObj.total, items.length);
    const totalPages = Math.max(
      1,
      toSafeCount(pageObj.totalPages, Math.ceil(total / limit))
    );

    const statsObj = ((raw?.stats ?? {}) as Record<string, unknown>);

    return {
      items,
      meta: { page, limit, total, totalPages },
      stats: {
        total: toSafeCount(statsObj.total, total),
        published: toSafeCount(statsObj.published, 0),
        pending: toSafeCount(statsObj.pending, 0),
        archived: toSafeCount(statsObj.archived, 0),
        featured: toSafeCount(statsObj.featured, 0),
      },
    };
  },

  async createCommunityRecipe(
    payload: AdminCreateCommunityRecipeRequest
  ): Promise<AdminCommunityRecipe> {
    const raw = await adminRequest<unknown>('/admin/community-recipes', {
      method: 'POST',
      auth: true,
      body: payload,
    });
    return normalizeAdminCommunityRecipe(raw);
  },

  async updateCommunityRecipe(
    id: string,
    payload: AdminUpdateCommunityRecipeRequest
  ): Promise<AdminCommunityRecipe> {
    const raw = await adminRequest<unknown>(
      `/admin/community-recipes/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        auth: true,
        body: payload,
      }
    );
    return normalizeAdminCommunityRecipe(raw);
  },

  deleteCommunityRecipe(
    id: string
  ): Promise<{ deleted: true; id: string }> {
    return adminRequest<{ deleted: true; id: string }>(
      `/admin/community-recipes/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        auth: true,
      }
    );
  },

  async uploadCommunityRecipePreview(
    id: string,
    fullBlob: Blob,
    thumbBlob?: Blob,
    fileName = 'preview.jpg'
  ): Promise<{
    id: string;
    previewImageUrl: string;
    previewThumbUrl: string | null;
  }> {
    const token = readAdminToken();
    if (!token) {
      throw new ApiError(401, 'Phiên đăng nhập Admin đã hết hạn.');
    }

    const formData = new FormData();
    formData.append('file', fullBlob, fileName);
    if (thumbBlob) {
      const thumbName = fileName.replace(/\.([^.]+)$/, '-thumb.$1');
      formData.append('thumb', thumbBlob, thumbName);
    }

    const res = await fetch(
      resolveApiUrl(`/admin/community-recipes/${encodeURIComponent(id)}/preview`),
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      }
    );

    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try {
        const errJson = (await res.json()) as { message?: string | string[] };
        if (Array.isArray(errJson?.message)) {
          message = errJson.message.join(', ');
        } else if (typeof errJson?.message === 'string' && errJson.message) {
          message = errJson.message;
        }
      } catch {
        // Ignore parse error
      }
      if (res.status === 401) {
        writeAdminToken(null);
      }
      throw new ApiError(res.status, message);
    }

    return (await res.json()) as {
      id: string;
      previewImageUrl: string;
      previewThumbUrl: string | null;
    };
  },
};
