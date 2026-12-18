import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  ExternalLink,
  ImagePlus,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import { Link } from 'react-router-dom';

import { AdminBatchPreviewModal } from '@/components/AdminBatchPreviewModal';
import { AdminRecipeModal } from '@/components/AdminRecipeModal';
import { getFilmCanisterSrc } from '@/components/FilmCanister';
import { Nc41Logo } from '@/components/Nc41Logo';
import { RecipeToneBar } from '@/components/RecipeColorSwatch';
import { adminApiClient, readAdminToken } from '@/services/adminApiClient';
import { ApiError, resolvePublicAssetUrl } from '@/services/nc41ApiClient';
import {
  CommunityRecipeSource,
  CommunityRecipeStatus,
  type AdminCommunityRecipe,
  type AdminCommunityRecipesStats,
  type CommunityRecipeSort,
} from '@/types/api';
import {
  DYNAMIC_RANGE_META,
  FILM_STOCK_META,
  ORDERED_FILM_STOCKS,
  WHITE_BALANCE_META,
  WhiteBalanceMode,
  type FilmStockId,
} from '@/types/film';
import { formatHalfStep, formatSignedInt } from '@/utils/formatters';

const PAGE_LIMIT = 20;

const STATUS_META: Record<
  CommunityRecipeStatus,
  { label: string; className: string }
> = {
  [CommunityRecipeStatus.PUBLISHED]: {
    label: 'Published',
    className: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-300',
  },
  [CommunityRecipeStatus.PENDING]: {
    label: 'Pending',
    className: 'border-amber-500/30 bg-amber-500/12 text-amber-300',
  },
  [CommunityRecipeStatus.ARCHIVED]: {
    label: 'Archived',
    className: 'border-[#333333] bg-[#1C1C1C] text-[#9A9A9A]',
  },
};

export function AdminCommunityRecipesPage() {
  // Auth state
  const [checkingAuth, setCheckingAuth] = useState(() =>
    Boolean(readAdminToken())
  );
  const [adminUser, setAdminUser] = useState<{
    username: string;
    role: 'admin';
  } | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Filters & query
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<CommunityRecipeStatus | ''>(
    ''
  );
  const [sourceFilter, setSourceFilter] = useState('');
  const [filmStockFilter, setFilmStockFilter] = useState<FilmStockId | ''>('');
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<CommunityRecipeSort>('popular');
  const [page, setPage] = useState(1);

  // Data state
  const [items, setItems] = useState<AdminCommunityRecipe[]>([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 1,
  });
  const [stats, setStats] = useState<AdminCommunityRecipesStats>({
    total: 0,
    published: 0,
    pending: 0,
    archived: 0,
    featured: 0,
  });
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Row mutations & modals
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [batchPreviewOpen, setBatchPreviewOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] =
    useState<AdminCommunityRecipe | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<AdminCommunityRecipe | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Verify stored session token on mount
  useEffect(() => {
    if (!readAdminToken()) {
      return;
    }
    const controller = new AbortController();
    let active = true;

    void (async () => {
      try {
        const me = await adminApiClient.verifySession(controller.signal);
        if (active) setAdminUser(me);
      } catch {
        adminApiClient.logout();
        if (active) setAdminUser(null);
      } finally {
        if (active) setCheckingAuth(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Load recipes when authenticated
  useEffect(() => {
    if (!adminUser) return;
    const controller = new AbortController();
    let active = true;

    const load = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await adminApiClient.listCommunityRecipes(
          {
            q: debouncedQuery || undefined,
            status: statusFilter || undefined,
            source: sourceFilter || undefined,
            filmStock: filmStockFilter || undefined,
            featured: featuredOnly ? true : undefined,
            sort: sortBy,
            page,
            limit: PAGE_LIMIT,
          },
          controller.signal
        );
        if (!active) return;
        setItems(res.items);
        setMeta(res.meta);
        setStats(res.stats);
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          setAdminUser(null);
          return;
        }
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Không thể tải danh sách Community Recipes.'
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    adminUser,
    debouncedQuery,
    statusFilter,
    sourceFilter,
    filmStockFilter,
    featuredOnly,
    sortBy,
    page,
    reloadNonce,
  ]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (loggingIn) return;
    setLoggingIn(true);
    setLoginError(null);
    try {
      const res = await adminApiClient.login(username.trim(), password);
      setAdminUser(res.admin);
      setPassword('');
    } catch (err) {
      setLoginError(
        err instanceof ApiError && err.status === 401
          ? 'Sai tên đăng nhập hoặc mật khẩu admin.'
          : err instanceof Error
            ? err.message
            : 'Đăng nhập thất bại.'
      );
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    adminApiClient.logout();
    setAdminUser(null);
    setItems([]);
  };

  const handleToggleFeatured = async (recipe: AdminCommunityRecipe) => {
    if (busyId) return;
    setBusyId(recipe.id);
    try {
      const updated = await adminApiClient.updateCommunityRecipe(recipe.id, {
        featured: !recipe.featured,
      });
      setItems((prev) =>
        prev.map((item) => (item.id === recipe.id ? updated : item))
      );
      setStats((prev) => ({
        ...prev,
        featured: Math.max(0, prev.featured + (updated.featured ? 1 : -1)),
      }));
      showToast(
        updated.featured
          ? `Đã gắn Nổi bật cho "${updated.name}"`
          : `Đã bỏ Nổi bật cho "${updated.name}"`
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAdminUser(null);
        return;
      }
      showToast(err instanceof Error ? err.message : 'Cập nhật thất bại.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (recipe: AdminCommunityRecipe) => {
    if (busyId) return;
    const nextStatus =
      recipe.status === CommunityRecipeStatus.PUBLISHED
        ? CommunityRecipeStatus.ARCHIVED
        : CommunityRecipeStatus.PUBLISHED;

    setBusyId(recipe.id);
    try {
      const updated = await adminApiClient.updateCommunityRecipe(recipe.id, {
        status: nextStatus,
      });
      setItems((prev) =>
        prev.map((item) => (item.id === recipe.id ? updated : item))
      );
      setReloadNonce((n) => n + 1);
      showToast(
        nextStatus === CommunityRecipeStatus.PUBLISHED
          ? `Đã hiển thị "${updated.name}"`
          : `Đã ẩn "${updated.name}"`
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAdminUser(null);
        return;
      }
      showToast(err instanceof Error ? err.message : 'Cập nhật thất bại.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await adminApiClient.deleteCommunityRecipe(deleteTarget.id);
      const removedName = deleteTarget.name;
      setDeleteTarget(null);
      setReloadNonce((n) => n + 1);
      showToast(`Đã xóa "${removedName}"`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setDeleteTarget(null);
        setAdminUser(null);
        return;
      }
      showToast(err instanceof Error ? err.message : 'Xóa thất bại.');
    } finally {
      setDeleting(false);
    }
  };

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (debouncedQuery) count += 1;
    if (statusFilter) count += 1;
    if (sourceFilter) count += 1;
    if (filmStockFilter) count += 1;
    if (featuredOnly) count += 1;
    return count;
  }, [
    debouncedQuery,
    statusFilter,
    sourceFilter,
    filmStockFilter,
    featuredOnly,
  ]);

  const clearFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setStatusFilter('');
    setSourceFilter('');
    setFilmStockFilter('');
    setFeaturedOnly(false);
    setSortBy('popular');
    setPage(1);
  };

  if (checkingAuth) {
    return (
      <div className="flex min-h-dvh w-full items-center justify-center bg-black text-white">
        <div className="flex items-center gap-3 rounded-2xl border border-[#262626] bg-[#111111] px-5 py-3.5 text-sm text-[#B8B8B8]">
          <Loader2 className="h-4 w-4 animate-spin text-white" />
          Đang kiểm tra phiên đăng nhập Admin...
        </div>
      </div>
    );
  }

  if (!adminUser) {
    return (
      <div className="flex min-h-dvh w-full items-center justify-center bg-black px-4 text-white">
        <div className="w-full max-w-[380px] rounded-2xl border border-[#242424] bg-[#111111] p-6 shadow-2xl">
          <div className="mb-6 flex items-center gap-3">
            <Nc41Logo size="md" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold text-white">
                  NC41 Lab Admin
                </h1>
                <span className="font-mono-tech rounded border border-[#2E2E2E] bg-[#1A1A1A] px-1.5 py-0.5 text-xs text-[#C8C8C8]">
                  DESKTOP
                </span>
              </div>
              <p className="text-xs text-[#8A8A8A]">
                Quản lý kho công thức Community Recipes
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => void handleLogin(e)}
            className="flex flex-col gap-4"
          >
            {loginError && (
              <div className="rounded-xl border border-[#D93F3F]/40 bg-[#D93F3F]/10 px-3.5 py-2.5 text-xs text-[#FF8A8A]">
                {loginError}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="admin-username"
                className="text-xs font-medium text-[#A8A8A8]"
              >
                Tài khoản
              </label>
              <input
                id="admin-username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="h-10 rounded-xl border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-sm text-white placeholder-[#555555] outline-none focus:border-white"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="admin-password"
                className="text-xs font-medium text-[#A8A8A8]"
              >
                Mật khẩu
              </label>
              <input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="h-10 rounded-xl border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-sm text-white placeholder-[#555555] outline-none focus:border-white"
              />
            </div>

            <button
              type="submit"
              disabled={loggingIn}
              className="mt-1 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-black active:opacity-85 disabled:opacity-60"
            >
              {loggingIn && <Loader2 className="h-4 w-4 animate-spin" />}
              {loggingIn ? 'Đang đăng nhập...' : 'Đăng nhập'}
            </button>
          </form>

          <div className="mt-5 border-t border-[#202020] pt-4 text-center">
            <Link
              to="/community"
              className="text-xs text-[#8A8A8A] underline underline-offset-4 hover:text-white"
            >
              Quay về trang Community
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh w-full bg-black text-white">
      {/* Toast */}
      {toast && (
        <div className="pointer-events-none fixed right-6 top-16 z-50 rounded-xl border border-[#2E2E2E] bg-[#161616] px-4 py-2.5 text-xs font-medium text-white shadow-2xl">
          {toast}
        </div>
      )}

      {/* Top Desktop Header */}
      <header className="sticky top-0 z-30 border-b border-[#222222] bg-black/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-3">
            <Nc41Logo size="sm" />
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold tracking-tight text-white">
                NC41 Lab Admin
              </h1>
              <span className="font-mono-tech inline-flex items-center gap-1 rounded border border-[#2C2C2C] bg-[#141414] px-2 py-0.5 text-xs text-[#B8B8B8]">
                <Shield className="h-3 w-3 text-[#E5A93C]" />
                {adminUser.username}
              </span>
            </div>

            <Link
              to="/community"
              className="ml-3 hidden items-center gap-1 text-xs text-[#8A8A8A] hover:text-white sm:inline-flex"
            >
              Xem trang Community
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setBatchPreviewOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#2A2A2A] bg-[#141414] px-3.5 text-xs font-semibold text-white hover:bg-[#1E1E1E]"
            >
              <ImagePlus className="h-4 w-4" />
              Tạo ảnh Preview
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingRecipe(null);
                setModalOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-semibold text-black active:opacity-85"
            >
              <Plus className="h-4 w-4" />
              Thêm Recipe
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#2A2A2A] bg-[#141414] px-3 text-xs font-medium text-[#C8C8C8] hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              Đăng xuất
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-6 py-6">
        {/* KPI Strip */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-[#222222] bg-[#111111] p-4">
            <p className="text-xs text-[#8A8A8A]">Tổng công thức</p>
            <p className="mt-1 font-mono-tech text-2xl font-semibold tabular-nums text-white">
              {stats.total}
            </p>
          </div>
          <div className="rounded-2xl border border-[#222222] bg-[#111111] p-4">
            <p className="text-xs text-[#8A8A8A]">Đang hiển thị (Published)</p>
            <p className="mt-1 font-mono-tech text-2xl font-semibold tabular-nums text-emerald-300">
              {stats.published}
            </p>
          </div>
          <div className="rounded-2xl border border-[#222222] bg-[#111111] p-4">
            <p className="text-xs text-[#8A8A8A]">Nổi bật (Featured)</p>
            <p className="mt-1 font-mono-tech text-2xl font-semibold tabular-nums text-[#E5A93C]">
              {stats.featured}
            </p>
          </div>
          <div className="rounded-2xl border border-[#222222] bg-[#111111] p-4">
            <p className="text-xs text-[#8A8A8A]">Đã ẩn / Chờ duyệt</p>
            <p className="mt-1 font-mono-tech text-2xl font-semibold tabular-nums text-[#B8B8B8]">
              {stats.archived + stats.pending}
            </p>
          </div>
        </section>

        {/* Filter & Search Toolbar */}
        <section className="flex flex-col gap-3 rounded-2xl border border-[#222222] bg-[#111111] p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A7A7A]" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Tìm theo tên, tác giả, máy ảnh hoặc tag..."
                className="h-9 w-full rounded-xl border border-[#2A2A2A] bg-[#0A0A0A] pl-9 pr-8 text-xs text-white placeholder-[#666666] outline-none focus:border-white"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedQuery('');
                    setPage(1);
                  }}
                  className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-[#8A8A8A] hover:text-white"
                  aria-label="Xóa từ khóa"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Lọc trạng thái"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as CommunityRecipeStatus | '');
                setPage(1);
              }}
              className="h-9 rounded-xl border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-xs text-white outline-none focus:border-white"
            >
              <option value="">Tất cả trạng thái</option>
              <option value={CommunityRecipeStatus.PUBLISHED}>Published</option>
              <option value={CommunityRecipeStatus.PENDING}>Pending</option>
              <option value={CommunityRecipeStatus.ARCHIVED}>Archived</option>
            </select>

            <select
              aria-label="Lọc nguồn"
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-xl border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-xs text-white outline-none focus:border-white"
            >
              <option value="">Tất cả nguồn</option>
              <option value={CommunityRecipeSource.FUJIXWEEKLY}>
                Fujifilm X Weekly
              </option>
              <option value={CommunityRecipeSource.FUJISTYLE}>FUJISTYLE</option>
              <option value={CommunityRecipeSource.COMMUNITY}>
                NC41 Community
              </option>
            </select>

            <select
              aria-label="Lọc Film Simulation"
              value={filmStockFilter}
              onChange={(e) => {
                setFilmStockFilter(e.target.value as FilmStockId | '');
                setPage(1);
              }}
              className="h-9 rounded-xl border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-xs text-white outline-none focus:border-white"
            >
              <option value="">Tất cả Film Simulation</option>
              {ORDERED_FILM_STOCKS.map((stock) => (
                <option key={stock} value={stock}>
                  {FILM_STOCK_META[stock].displayName}
                </option>
              ))}
            </select>

            <select
              aria-label="Sắp xếp"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as CommunityRecipeSort);
                setPage(1);
              }}
              className="h-9 rounded-xl border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-xs text-white outline-none focus:border-white"
            >
              <option value="popular">Nổi bật & phổ biến</option>
              <option value="newest">Mới nhất</option>
              <option value="source_likes">Thích gốc nhiều nhất</option>
              <option value="name">Tên A–Z</option>
            </select>

            <button
              type="button"
              aria-pressed={featuredOnly}
              onClick={() => {
                setFeaturedOnly((prev) => !prev);
                setPage(1);
              }}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                featuredOnly
                  ? 'border-[#E5A93C] bg-[#E5A93C]/12 text-[#F4CA73]'
                  : 'border-[#2A2A2A] bg-[#0A0A0A] text-[#B8B8B8] hover:text-white'
              }`}
            >
              <Star
                className={`h-3.5 w-3.5 ${featuredOnly ? 'fill-[#E5A93C] text-[#E5A93C]' : ''}`}
              />
              Nổi bật
            </button>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#2A2A2A] bg-[#1A1A1A] px-3 text-xs font-medium text-white hover:bg-[#222222]"
              >
                <X className="h-3.5 w-3.5" />
                Xóa lọc
              </button>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => setReloadNonce((n) => n + 1)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-xs text-[#C8C8C8] hover:text-white disabled:opacity-50"
              aria-label="Làm mới"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              />
              Làm mới
            </button>
          </div>
        </section>

        {/* Data Table */}
        <section className="overflow-hidden rounded-2xl border border-[#222222] bg-[#111111]">
          {loadError ? (
            <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
              <p className="text-sm font-semibold text-white">
                Lỗi tải dữ liệu
              </p>
              <p className="text-xs text-[#8A8A8A]">{loadError}</p>
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black"
              >
                Thử lại
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#222222] bg-[#151515] text-xs font-medium text-[#8A8A8A]">
                    <th className="px-4 py-3">Công thức</th>
                    <th className="px-4 py-3">Thông số chính</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3 text-center">Nổi bật</th>
                    <th className="px-4 py-3 text-right">Lưu / Thích</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1E1E] text-sm">
                  {loading && items.length === 0 ? (
                    Array.from({ length: 6 }).map((_, idx) => (
                      <tr key={idx}>
                        <td colSpan={6} className="px-4 py-3.5">
                          <div className="h-9 animate-pulse rounded-lg bg-[#1A1A1A]" />
                        </td>
                      </tr>
                    ))
                  ) : items.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-14 text-center text-sm text-[#8A8A8A]"
                      >
                        Không có công thức nào phù hợp với bộ lọc hiện tại.
                      </td>
                    </tr>
                  ) : (
                    items.map((recipe) => {
                      const statusCfg = STATUS_META[recipe.status];
                      const wbLabel =
                        recipe.sourceWbLabel ||
                        (recipe.wbMode === WhiteBalanceMode.KELVIN
                          ? `${recipe.wbKelvin}K`
                          : WHITE_BALANCE_META[recipe.wbMode].shortLabel);
                      const drLabel =
                        recipe.sourceDynamicRangeLabel ||
                        DYNAMIC_RANGE_META[recipe.dynamicRange].label;
                      const isRowBusy = busyId === recipe.id;
                      const listPreviewSrc = resolvePublicAssetUrl(
                        recipe.previewThumbUrl ?? recipe.previewImageUrl
                      );

                      return (
                        <tr
                          key={recipe.id}
                          className="transition-colors hover:bg-[#161616]"
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              {listPreviewSrc ? (
                                <img
                                  src={listPreviewSrc}
                                  alt={recipe.name}
                                  loading="lazy"
                                  className="h-11 w-14 shrink-0 rounded-lg border border-[#262626] object-cover"
                                />
                              ) : (
                                <img
                                  src={getFilmCanisterSrc(recipe.filmStock)}
                                  alt={
                                    FILM_STOCK_META[recipe.filmStock]
                                      .displayName
                                  }
                                  className="h-8 w-[42px] shrink-0 object-contain"
                                />
                              )}
                              <div className="min-w-0 max-w-[280px]">
                                <p className="truncate font-semibold text-white">
                                  {recipe.name}
                                </p>
                                <p className="truncate text-xs text-[#8A8A8A]">
                                  {recipe.authorName} · {recipe.sourceName}
                                  {recipe.cameraModel
                                    ? ` · ${recipe.cameraModel}`
                                    : recipe.sensor
                                      ? ` · ${recipe.sensor}`
                                      : ''}
                                </p>
                                <div className="mt-1.5 w-36">
                                  <RecipeToneBar
                                    filmStock={recipe.filmStock}
                                    wbMode={recipe.wbMode}
                                    wbKelvin={recipe.wbKelvin}
                                    wbShiftRed={recipe.wbShiftRed}
                                    wbShiftBlue={recipe.wbShiftBlue}
                                    color={recipe.color}
                                    highlightTone={recipe.highlightTone}
                                    shadowTone={recipe.shadowTone}
                                    heightClass="h-1"
                                  />
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="px-4 py-3">
                            <p className="text-xs font-medium text-[#E5E5E5]">
                              {FILM_STOCK_META[recipe.filmStock].displayName}
                            </p>
                            <p className="font-mono-tech mt-0.5 text-xs tabular-nums text-[#8A8A8A]">
                              {wbLabel} · R{formatSignedInt(recipe.wbShiftRed)}{' '}
                              B{formatSignedInt(recipe.wbShiftBlue)} · {drLabel}{' '}
                              · H{formatHalfStep(recipe.highlightTone)}/S
                              {formatHalfStep(recipe.shadowTone)}
                            </p>
                          </td>

                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusCfg.className}`}
                            >
                              {statusCfg.label}
                            </span>
                          </td>

                          <td className="px-4 py-3 text-center">
                            <button
                              type="button"
                              disabled={isRowBusy}
                              onClick={() => void handleToggleFeatured(recipe)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#262626] bg-[#161616] text-[#8A8A8A] hover:border-[#444444] hover:text-white disabled:opacity-50"
                              aria-label={
                                recipe.featured
                                  ? 'Bỏ nổi bật'
                                  : 'Đánh dấu nổi bật'
                              }
                            >
                              <Star
                                className={`h-4 w-4 ${
                                  recipe.featured
                                    ? 'fill-[#E5A93C] text-[#E5A93C]'
                                    : ''
                                }`}
                              />
                            </button>
                          </td>

                          <td className="px-4 py-3 text-right font-mono-tech text-xs tabular-nums text-[#B8B8B8]">
                            <div>{recipe.saveCount} lưu</div>
                            <div className="text-[#7A7A7A]">
                              {recipe.sourceLikesCount} thích
                            </div>
                          </td>

                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => {
                                  setEditingRecipe(recipe);
                                  setModalOpen(true);
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#2A2A2A] bg-[#181818] px-2.5 text-xs font-medium text-white hover:bg-[#222222] disabled:opacity-50"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Sửa
                              </button>

                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => void handleToggleStatus(recipe)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#2A2A2A] bg-[#181818] px-2.5 text-xs font-medium text-[#C8C8C8] hover:bg-[#222222] hover:text-white disabled:opacity-50"
                                title={
                                  recipe.status ===
                                  CommunityRecipeStatus.PUBLISHED
                                    ? 'Ẩn khỏi Community'
                                    : 'Hiển thị lại'
                                }
                              >
                                {recipe.status ===
                                CommunityRecipeStatus.PUBLISHED ? (
                                  <>
                                    <Archive className="h-3.5 w-3.5" />
                                    Ẩn
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
                                    Hiện
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => setDeleteTarget(recipe)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D93F3F]/30 bg-[#D93F3F]/10 px-2.5 text-xs font-medium text-[#FF8A8A] hover:bg-[#D93F3F]/20 disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Xóa
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#222222] px-4 py-3 text-xs text-[#8A8A8A]">
            <span className="font-mono-tech tabular-nums">
              Trang {meta.page} / {meta.totalPages} · Tổng {meta.total} kết quả
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loading || page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#2A2A2A] bg-[#161616] px-3 text-xs font-medium text-white hover:bg-[#202020] disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Trước
              </button>
              <button
                type="button"
                disabled={loading || page >= meta.totalPages}
                onClick={() =>
                  setPage((p) => Math.min(meta.totalPages, p + 1))
                }
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#2A2A2A] bg-[#161616] px-3 text-xs font-medium text-white hover:bg-[#202020] disabled:opacity-40"
              >
                Sau
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Create / Edit Modal */}
      <AdminRecipeModal
        key={editingRecipe?.id ?? (modalOpen ? 'create' : 'closed')}
        open={modalOpen}
        recipe={editingRecipe}
        onClose={() => {
          setModalOpen(false);
          setEditingRecipe(null);
        }}
        onSaved={(saved, mode) => {
          setModalOpen(false);
          setEditingRecipe(null);
          setReloadNonce((n) => n + 1);
          showToast(
            mode === 'create'
              ? `Đã tạo "${saved.name}"`
              : `Đã cập nhật "${saved.name}"`
          );
        }}
      />

      {/* Batch Preview Generator Modal */}
      <AdminBatchPreviewModal
        open={batchPreviewOpen}
        onClose={() => setBatchPreviewOpen(false)}
        onCompleted={(uploadedCount) => {
          if (uploadedCount > 0) {
            setReloadNonce((n) => n + 1);
          }
        }}
        onAuthExpired={() => {
          setBatchPreviewOpen(false);
          adminApiClient.logout();
          setAdminUser(null);
        }}
      />

      {/* Explicit Delete Confirmation Dialog */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div
            className="absolute inset-0"
            onClick={() => {
              if (!deleting) setDeleteTarget(null);
            }}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Xác nhận xóa công thức"
            className="relative z-10 flex w-full max-w-[420px] flex-col gap-4 rounded-2xl border border-[#2A2A2A] bg-[#121212] p-5 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#FF7A7A]" />
              <div>
                <h2 className="text-base font-semibold text-white">
                  Xóa công thức Community?
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#A8A8A8]">
                  Bạn sắp xóa vĩnh viễn{' '}
                  <span className="font-semibold text-white">
                    &ldquo;{deleteTarget.name}&rdquo;
                  </span>{' '}
                  khỏi kho Community Recipes. Hành động này không thể hoàn tác.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-[#2A2A2A] bg-[#1A1A1A] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#D93F3F] px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
