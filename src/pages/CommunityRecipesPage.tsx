import {
  ArrowLeft,
  ChevronDown,
  Filter,
  Loader2,
  Plus,
  RotateCw,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import {
  CommunityRecipeCard,
  CommunityRecipeCardSkeleton,
} from '@/components/CommunityRecipeCard';
import { CommunityRecipeDetailSheet } from '@/components/CommunityRecipeDetailSheet';
import { CommunityRecipePublishModal } from '@/components/CommunityRecipePublishModal';
import { DarkroomOverlays } from '@/components/DarkroomOverlays';
import { Nc41Logo } from '@/components/Nc41Logo';
import {
  ApiError,
  mapApiRecipeToCustomRecipe,
  mapCommunityRecipeToCustomRecipe,
  nc41ApiClient,
} from '@/services/nc41ApiClient';
import { useAuthStore } from '@/store/useAuthStore';
import { useBackendStore } from '@/store/useBackendStore';
import { useDarkroomStore } from '@/store/useDarkroomStore';
import {
  CommunityRecipeSource,
  type ApiCommunityRecipe,
  type CommunityRecipeFiltersResponse,
  type CommunityRecipeSort,
} from '@/types/api';
import {
  FILM_STOCK_META,
  ORDERED_FILM_STOCKS,
  type FilmStockId,
} from '@/types/film';

const SOURCE_TABS: { value: string; label: string }[] = [
  { value: '', label: 'Tất cả' },
  { value: CommunityRecipeSource.FUJIXWEEKLY, label: 'Fujifilm X Weekly' },
  { value: CommunityRecipeSource.FUJISTYLE, label: 'FUJISTYLE' },
  { value: CommunityRecipeSource.COMMUNITY, label: 'Cộng đồng NC41' },
];

const SORT_OPTIONS: { value: CommunityRecipeSort; label: string }[] = [
  { value: 'popular', label: 'Nổi bật & phổ biến' },
  { value: 'source_likes', label: 'Yêu thích trên nguồn gốc' },
  { value: 'newest', label: 'Mới nhất' },
  { value: 'name', label: 'Tên A–Z' },
];

const DEFAULT_SENSORS = ['X-Trans V', 'X-Trans IV', 'X-Trans III'];
const DEFAULT_LIGHTINGS = [
  'Daylight',
  'Golden Hour',
  'Overcast',
  'Night',
  'All-Day',
];

const PAGE_LIMIT = 18;
const EMPTY_SAVED_IDS = new Set<string>();

export function CommunityRecipesPage() {
  const navigate = useNavigate();

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const setAccountSheetOpen = useAuthStore((s) => s.setAccountSheetOpen);
  const backendStatus = useBackendStore((s) => s.status);
  const runWithServerReady = useBackendStore((s) => s.runWithServerReady);

  const activeEditorSession = useDarkroomStore((s) => s.activeEditorSession);
  const recentEdits = useDarkroomStore((s) => s.recentEdits);
  const applyRecipeToActiveEditor = useDarkroomStore(
    (s) => s.applyRecipeToActiveEditor
  );
  const openRecentInEditor = useDarkroomStore((s) => s.openRecentInEditor);
  const upsertSavedCustomRecipe = useDarkroomStore(
    (s) => s.upsertSavedCustomRecipe
  );
  const setActiveHomeTab = useDarkroomStore((s) => s.setActiveHomeTab);
  const showToast = useDarkroomStore((s) => s.showToast);

  // Filter & query state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedSource, setSelectedSource] = useState('');
  const [selectedFilmStock, setSelectedFilmStock] = useState<FilmStockId | ''>(
    ''
  );
  const [selectedSensor, setSelectedSensor] = useState('');
  const [selectedLighting, setSelectedLighting] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [sortBy, setSortBy] = useState<CommunityRecipeSort>('popular');
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  // Data state
  const [facets, setFacets] = useState<CommunityRecipeFiltersResponse | null>(
    null
  );
  const [items, setItems] = useState<ApiCommunityRecipe[]>([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Saved IDs & per-card saving state
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());
  const [savingId, setSavingId] = useState<string | null>(null);

  // Modals / Drawers
  const [detailTarget, setDetailTarget] = useState<ApiCommunityRecipe | null>(
    null
  );
  const [contributeOpen, setContributeOpen] = useState(false);

  // Debounce search input (320ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 320);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch filter facets once backend is ready (or immediately on mount)
  useEffect(() => {
    if (backendStatus === 'offline') return;
    const controller = new AbortController();
    let active = true;

    const loadFacets = async () => {
      try {
        const res = await nc41ApiClient.getCommunityRecipeFilters(
          controller.signal
        );
        if (active) setFacets(res);
      } catch {
        // Facets are progressive enhancements; static defaults remain usable
      }
    };

    void loadFacets();
    return () => {
      active = false;
      controller.abort();
    };
  }, [backendStatus, reloadNonce]);

  // Sync user's saved community recipe IDs when signed in
  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }
    const controller = new AbortController();
    let active = true;

    const loadSavedIds = async () => {
      try {
        const ids = await nc41ApiClient.getSavedCommunityRecipeIds(
          controller.signal
        );
        if (active) setSavedIds(new Set(ids));
      } catch {
        // Non-blocking
      }
    };

    void loadSavedIds();
    return () => {
      active = false;
      controller.abort();
    };
  }, [isAuthenticated]);

  const activeSavedIds = isAuthenticated ? savedIds : EMPTY_SAVED_IDS;

  // Fetch page 1 whenever filters or sort change
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const loadList = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await nc41ApiClient.getCommunityRecipes(
          {
            q: debouncedQuery || undefined,
            source: selectedSource || undefined,
            filmStock: selectedFilmStock || undefined,
            sensor: selectedSensor || undefined,
            lighting: selectedLighting || undefined,
            tag: selectedTag || undefined,
            sort: sortBy,
            featured: featuredOnly || undefined,
            page: 1,
            limit: PAGE_LIMIT,
          },
          controller.signal
        );
        if (!active) return;
        setItems(res.items);
        setMeta(res.meta);
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        const msg =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Không thể tải danh sách Community Recipes.';
        setLoadError(msg);
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadList();
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    debouncedQuery,
    selectedSource,
    selectedFilmStock,
    selectedSensor,
    selectedLighting,
    selectedTag,
    sortBy,
    featuredOnly,
    reloadNonce,
  ]);

  const handleLoadMore = async () => {
    if (loadingMore || meta.page >= meta.totalPages) return;
    setLoadingMore(true);
    try {
      const nextPage = meta.page + 1;
      const res = await nc41ApiClient.getCommunityRecipes({
        q: debouncedQuery || undefined,
        source: selectedSource || undefined,
        filmStock: selectedFilmStock || undefined,
        sensor: selectedSensor || undefined,
        lighting: selectedLighting || undefined,
        tag: selectedTag || undefined,
        sort: sortBy,
        featured: featuredOnly || undefined,
        page: nextPage,
        limit: PAGE_LIMIT,
      });

      setItems((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        const appended = res.items.filter((r) => !seen.has(r.id));
        return [...prev, ...appended];
      });
      setMeta(res.meta);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Tải thêm công thức thất bại.';
      showToast(msg);
    } finally {
      setLoadingMore(false);
    }
  };

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (debouncedQuery) count += 1;
    if (selectedSource) count += 1;
    if (selectedFilmStock) count += 1;
    if (selectedSensor) count += 1;
    if (selectedLighting) count += 1;
    if (selectedTag) count += 1;
    if (featuredOnly) count += 1;
    return count;
  }, [
    debouncedQuery,
    selectedSource,
    selectedFilmStock,
    selectedSensor,
    selectedLighting,
    selectedTag,
    featuredOnly,
  ]);

  const clearAllFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setSelectedSource('');
    setSelectedFilmStock('');
    setSelectedSensor('');
    setSelectedLighting('');
    setSelectedTag('');
    setFeaturedOnly(false);
  };

  const promptSignIn = useCallback(
    (actionLabel: string) => {
      showToast(`Đăng nhập Google để ${actionLabel}`);
      setAccountSheetOpen(true);
    },
    [showToast, setAccountSheetOpen]
  );

  const handleApplyRecipe = useCallback(
    async (recipe: ApiCommunityRecipe) => {
      const custom = mapCommunityRecipeToCustomRecipe(recipe);
      const outcome = await applyRecipeToActiveEditor(custom);
      setDetailTarget(null);
      if (outcome === 'applied') {
        showToast(`Đã áp dụng "${recipe.name}" lên ảnh đang chỉnh`);
      } else {
        showToast(`Đã chọn "${recipe.name}" — mở ảnh để xem trước màu`);
      }
      navigate('/editor');
    },
    [applyRecipeToActiveEditor, navigate, showToast]
  );

  const handleApplyOnLatestRecent = useCallback(
    async (recipe: ApiCommunityRecipe) => {
      const latest = recentEdits[0];
      if (!latest) return;
      const custom = mapCommunityRecipeToCustomRecipe(recipe);
      setDetailTarget(null);
      const ok = await openRecentInEditor(latest, custom);
      if (ok) {
        showToast(`Đang xem trước "${recipe.name}" trên ${latest.displayName}`);
        navigate('/editor');
      }
    },
    [recentEdits, openRecentInEditor, navigate, showToast]
  );

  const handleSaveRecipe = useCallback(
    async (
      recipe: ApiCommunityRecipe,
      customName?: string
    ): Promise<boolean> => {
      if (!isAuthenticated) {
        promptSignIn('lưu công thức vào My Recipes');
        return false;
      }
      if (savingId) return false;
      setSavingId(recipe.id);
      try {
        const { executed, result } = await runWithServerReady(() =>
          nc41ApiClient.saveCommunityRecipe(recipe.slug || recipe.id, {
            name: customName,
          })
        );
        if (!executed || !result) return false;

        if (result.recipe && result.recipe.id) {
          const mapped = mapApiRecipeToCustomRecipe(result.recipe);
          const slotNum = await upsertSavedCustomRecipe(mapped);
          showToast(`Đã lưu "${mapped.name}" vào My Recipes (C${slotNum})`);
        } else {
          showToast(`Đã lưu "${customName || recipe.name}" vào My Recipes`);
        }

        const nextSaveCount =
          typeof result.saveCount === 'number'
            ? result.saveCount
            : recipe.saveCount + 1;

        setSavedIds((prev) => {
          const next = new Set(prev);
          next.add(recipe.id);
          return next;
        });
        setItems((prev) =>
          prev.map((item) =>
            item.id === recipe.id
              ? { ...item, saveCount: nextSaveCount }
              : item
          )
        );
        setDetailTarget((prev) =>
          prev && prev.id === recipe.id
            ? { ...prev, saveCount: nextSaveCount }
            : prev
        );
        return true;
      } catch (err) {
        const msg =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Không thể lưu công thức.';
        showToast(`Lưu thất bại: ${msg}`);
        return false;
      } finally {
        setSavingId(null);
      }
    },
    [
      isAuthenticated,
      promptSignIn,
      savingId,
      runWithServerReady,
      upsertSavedCustomRecipe,
      showToast,
    ]
  );

  const handleDeleteRecipe = useCallback(
    async (recipe: ApiCommunityRecipe): Promise<boolean> => {
      try {
        const { executed } = await runWithServerReady(() =>
          nc41ApiClient.deleteCommunityRecipe(recipe.id)
        );
        if (!executed) return false;
        setItems((prev) => prev.filter((item) => item.id !== recipe.id));
        setMeta((prev) => ({
          ...prev,
          total: Math.max(0, prev.total - 1),
        }));
        showToast(`Đã xóa bài đăng "${recipe.name}"`);
        return true;
      } catch (err) {
        const msg =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Không thể xóa bài đăng.';
        showToast(`Xóa thất bại: ${msg}`);
        return false;
      }
    },
    [runWithServerReady, showToast]
  );

  const handleOpenContribute = () => {
    if (!isAuthenticated) {
      promptSignIn('đóng góp công thức màu');
      return;
    }
    setContributeOpen(true);
  };

  const sourceCountMap = useMemo(() => {
    const map = new Map<string, number>();
    let sum = 0;
    for (const s of facets?.sources ?? []) {
      map.set(s.value, s.count);
      sum += s.count;
    }
    if (sum > 0) map.set('', sum);
    return map;
  }, [facets]);

  const sensorOptions = useMemo(() => {
    if (facets?.sensors && facets.sensors.length > 0) {
      return facets.sensors;
    }
    return DEFAULT_SENSORS.map((value) => ({ value, label: value, count: 0 }));
  }, [facets]);

  const lightingOptions = useMemo(() => {
    if (facets?.lightings && facets.lightings.length > 0) {
      return facets.lightings;
    }
    return DEFAULT_LIGHTINGS.map((value) => ({
      value,
      label: value,
      count: 0,
    }));
  }, [facets]);

  const filmStockCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of facets?.filmStocks ?? []) {
      map.set(f.value, f.count);
    }
    return map;
  }, [facets]);

  return (
    <div className="min-h-dvh w-full bg-black text-white">
      {/* Top Bar (3-zone responsive darkroom bar) */}
      <header className="sticky top-0 z-30 border-b border-[#222222] bg-black/92 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Zone 1: Back + Brand */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#262626] bg-[#121212] text-white transition-colors hover:bg-[#1C1C1C]"
              aria-label="Quay về Darkroom"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <Link
              to="/"
              className="flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Nc41Logo size="sm" />
              <span className="text-[15px] font-semibold tracking-tight text-white">
                NC41 Lab
              </span>
            </Link>
          </div>

          {/* Zone 2: Clean single-line navigation links (desktop) */}
          <nav className="hidden items-center gap-6 text-xs font-medium text-[#9A9A9A] md:flex">
            <button
              type="button"
              onClick={() => {
                setActiveHomeTab('DARKROOM');
                navigate('/');
              }}
              className="whitespace-nowrap transition-colors hover:text-white"
            >
              Darkroom
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveHomeTab('RECIPES');
                navigate('/');
              }}
              className="whitespace-nowrap transition-colors hover:text-white"
            >
              My Recipes
            </button>
            <span className="whitespace-nowrap text-white underline underline-offset-8">
              Community
            </span>
            <Link
              to="/editor"
              className="whitespace-nowrap transition-colors hover:text-white"
            >
              Editor
            </Link>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <button
            type="button"
            onClick={handleOpenContribute}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-black transition-opacity active:opacity-85"
          >
            <Plus className="h-3.5 w-3.5" />
            Đóng góp Recipe
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pb-16 pt-6 sm:px-6">
        {/* Page Heading + Active Editor Indicator */}
        <section className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-1">
            <h1 className="text-balance text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Community Recipes
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-[#9A9A9A] sm:text-sm">
              Khám phá công thức giả lập màu film Fujifilm từ cộng đồng, Fujifilm
              X Weekly và FUJISTYLE. Thử trực tiếp trên ảnh đang chỉnh hoặc lưu
              về bộ công thức cá nhân.
            </p>
          </div>

          {activeEditorSession.hasImage && (
            <button
              type="button"
              onClick={() => navigate('/editor')}
              className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl border border-[#2C2C2C] bg-[#141414] px-3.5 py-2 text-xs text-white transition-colors hover:border-[#444444] sm:self-auto"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#E5A93C]" />
              <span className="max-w-[200px] truncate">
                Đang sửa: {activeEditorSession.displayName}
              </span>
            </button>
          )}
        </section>

        {/* Discovery & Filter Controls */}
        <section className="flex flex-col gap-3.5 border-y border-[#1E1E1E] py-4">
          {/* Row 1: Search + Sort + Featured + Mobile Filter Toggle */}
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A7A7A]" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Tìm theo tên công thức, tác giả, máy ảnh (X100VI, X-T5...), hoặc tag..."
                className="min-h-[42px] w-full rounded-xl border border-[#262626] bg-[#111111] pl-10 pr-9 text-xs text-white placeholder-[#707070] outline-none transition-colors focus:border-white"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedQuery('');
                  }}
                  className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[#8A8A8A] hover:text-white"
                  aria-label="Xóa từ khóa"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Sort select */}
              <div className="relative flex-1 sm:flex-none">
                <select
                  aria-label="Sắp xếp công thức"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as CommunityRecipeSort)
                  }
                  className="min-h-[42px] w-full appearance-none rounded-xl border border-[#262626] bg-[#111111] pl-3.5 pr-8 text-xs font-medium text-white outline-none focus:border-white sm:w-auto"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8A8A8A]" />
              </div>

              {/* Featured toggle */}
              <button
                type="button"
                aria-pressed={featuredOnly}
                onClick={() => setFeaturedOnly((prev) => !prev)}
                className={`inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 text-xs font-medium transition-colors ${
                  featuredOnly
                    ? 'border-[#E5A93C] bg-[#E5A93C]/15 text-[#F4CA73]'
                    : 'border-[#262626] bg-[#111111] text-[#B8B8B8] hover:text-white'
                }`}
              >
                <Star
                  className={`h-3.5 w-3.5 ${featuredOnly ? 'fill-[#E5A93C] text-[#E5A93C]' : ''}`}
                />
                Nổi bật
              </button>

              {/* Mobile extra filters toggle */}
              <button
                type="button"
                onClick={() => setMobileFiltersOpen((prev) => !prev)}
                className="inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#262626] bg-[#111111] px-3.5 text-xs font-medium text-white md:hidden"
              >
                <Filter className="h-3.5 w-3.5" />
                Bộ lọc
                {activeFilterCount > 0 && (
                  <span className="font-mono-tech text-[11px] tabular-nums text-[#E5A93C]">
                    ({activeFilterCount})
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Row 2: Source Segmented Tabs */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {SOURCE_TABS.map((tab) => {
              const active = selectedSource === tab.value;
              const count = sourceCountMap.get(tab.value);
              return (
                <button
                  key={tab.value || 'ALL'}
                  type="button"
                  onClick={() => setSelectedSource(tab.value)}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'border-white bg-white text-black'
                      : 'border-[#242424] bg-[#111111] text-[#A0A0A0] hover:border-[#3A3A3A] hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  {count !== undefined && count > 0 && (
                    <span
                      className={`font-mono-tech text-[10px] tabular-nums ${
                        active ? 'text-black/70' : 'text-[#6E6E6E]'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Row 3: Quick Facet Selectors (FilmStock, Sensor, Lighting) */}
          <div
            className={`${
              mobileFiltersOpen ? 'grid' : 'hidden'
            } grid-cols-1 gap-2.5 sm:grid-cols-3 md:grid`}
          >
            {/* Film Simulation */}
            <div className="relative">
              <select
                aria-label="Lọc theo Film Simulation"
                value={selectedFilmStock}
                onChange={(e) =>
                  setSelectedFilmStock(e.target.value as FilmStockId | '')
                }
                className="min-h-[38px] w-full appearance-none rounded-lg border border-[#242424] bg-[#0F0F0F] pl-3 pr-8 text-xs text-white outline-none focus:border-white"
              >
                <option value="">Tất cả Film Simulation</option>
                {ORDERED_FILM_STOCKS.map((stock) => {
                  const cnt = filmStockCountMap.get(stock);
                  return (
                    <option key={stock} value={stock}>
                      {FILM_STOCK_META[stock].displayName}
                      {cnt !== undefined ? ` (${cnt})` : ''}
                    </option>
                  );
                })}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A7A7A]" />
            </div>

            {/* Sensor */}
            <div className="relative">
              <select
                aria-label="Lọc theo Cảm biến"
                value={selectedSensor}
                onChange={(e) => setSelectedSensor(e.target.value)}
                className="min-h-[38px] w-full appearance-none rounded-lg border border-[#242424] bg-[#0F0F0F] pl-3 pr-8 text-xs text-white outline-none focus:border-white"
              >
                <option value="">Tất cả cảm biến (X-Trans...)</option>
                {sensorOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label || opt.value}
                    {opt.count > 0 ? ` (${opt.count})` : ''}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A7A7A]" />
            </div>

            {/* Lighting */}
            <div className="relative">
              <select
                aria-label="Lọc theo Ánh sáng"
                value={selectedLighting}
                onChange={(e) => setSelectedLighting(e.target.value)}
                className="min-h-[38px] w-full appearance-none rounded-lg border border-[#242424] bg-[#0F0F0F] pl-3 pr-8 text-xs text-white outline-none focus:border-white"
              >
                <option value="">Tất cả điều kiện ánh sáng</option>
                {lightingOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label || opt.value}
                    {opt.count > 0 ? ` (${opt.count})` : ''}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A7A7A]" />
            </div>
          </div>

          {/* Row 4: Popular Tags Bar (from /filters facet) */}
          {facets?.tags && facets.tags.length > 0 && (
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pt-0.5">
              {facets.tags.slice(0, 18).map((tagItem) => {
                const active = selectedTag === tagItem.value;
                return (
                  <button
                    key={tagItem.value}
                    type="button"
                    onClick={() =>
                      setSelectedTag((prev) =>
                        prev === tagItem.value ? '' : tagItem.value
                      )
                    }
                    className={`font-mono-tech inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2.5 py-1 text-[11px] tabular-nums transition-colors ${
                      active
                        ? 'border-white bg-white text-black'
                        : 'border-[#242424] bg-[#0F0F0F] text-[#9A9A9A] hover:border-[#3A3A3A] hover:text-white'
                    }`}
                  >
                    <span>#{tagItem.value}</span>
                    {tagItem.count > 0 && (
                      <span
                        className={active ? 'text-black/70' : 'text-[#666666]'}
                      >
                        {tagItem.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Result Count & Active Reset */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8A8A8A]">
            <span className="font-mono-tech tabular-nums">
              {loading
                ? 'Đang tải công thức...'
                : `${meta.total} công thức${items.length < meta.total ? ` (đang hiển thị ${items.length})` : ''}`}
            </span>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-white underline underline-offset-4 hover:text-[#E5A93C]"
              >
                <X className="h-3.5 w-3.5" />
                Xóa bộ lọc ({activeFilterCount})
              </button>
            )}
          </div>
        </section>

        {/* Results Area: Skeleton / Error / Empty / Card Grid */}
        {loading ? (
          <section
            aria-label="Đang tải Community Recipes"
            className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3"
          >
            {Array.from({ length: 6 }).map((_, idx) => (
              <CommunityRecipeCardSkeleton key={idx} />
            ))}
          </section>
        ) : loadError ? (
          <section className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[#242424] bg-[#111111] px-6 py-14 text-center">
            <p className="text-sm font-semibold text-white">
              Không thể tải danh sách Community Recipes
            </p>
            <p className="max-w-md text-xs text-[#8E8E8E]">{loadError}</p>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="mt-1 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-black active:opacity-85"
            >
              <RotateCw className="h-3.5 w-3.5" />
              Thử lại
            </button>
          </section>
        ) : items.length === 0 ? (
          <section className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[#242424] bg-[#111111] px-6 py-14 text-center">
            <p className="text-sm font-semibold text-white">
              Không tìm thấy công thức màu phù hợp
            </p>
            <p className="max-w-md text-xs text-[#8E8E8E]">
              Thử đổi từ khóa tìm kiếm, nới lỏng bộ lọc cảm biến/ánh sáng hoặc
              xóa tất cả bộ lọc để xem toàn bộ thư viện cộng đồng.
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="mt-1 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-black active:opacity-85"
              >
                Xóa tất cả bộ lọc
              </button>
            )}
          </section>
        ) : (
          <>
            <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {items.map((recipe) => (
                <CommunityRecipeCard
                  key={recipe.id}
                  recipe={recipe}
                  isSaved={activeSavedIds.has(recipe.id)}
                  isSaving={savingId === recipe.id}
                  onOpenDetail={setDetailTarget}
                  onApply={(target) => void handleApplyRecipe(target)}
                  onSave={(target) => void handleSaveRecipe(target)}
                />
              ))}
            </section>

            {/* Pagination / Load More */}
            {meta.page < meta.totalPages && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#2C2C2C] bg-[#141414] px-6 py-2.5 text-xs font-semibold text-white transition-colors hover:border-[#444444] disabled:opacity-50"
                >
                  {loadingMore && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Tải thêm công thức ({items.length}/{meta.total})
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {/* Fujifilm Q-Menu Detail Modal / Bottom Drawer */}
      <CommunityRecipeDetailSheet
        key={detailTarget?.id ?? 'closed'}
        recipe={detailTarget}
        open={Boolean(detailTarget)}
        isSaved={Boolean(detailTarget && activeSavedIds.has(detailTarget.id))}
        isSaving={Boolean(detailTarget && savingId === detailTarget.id)}
        hasActiveEditorImage={activeEditorSession.hasImage}
        hasRecentPhoto={recentEdits.length > 0}
        onClose={() => setDetailTarget(null)}
        onApply={handleApplyRecipe}
        onApplyOnLatestRecent={handleApplyOnLatestRecent}
        onSave={handleSaveRecipe}
        onDelete={handleDeleteRecipe}
      />

      {/* Contribute New Recipe Modal */}
      <CommunityRecipePublishModal
        key={contributeOpen ? 'contribute-open' : 'contribute-closed'}
        open={contributeOpen}
        customRecipe={null}
        onClose={() => setContributeOpen(false)}
        onPublished={(created) => {
          setItems((prev) => [
            created,
            ...prev.filter((item) => item.id !== created.id),
          ]);
          setMeta((prev) => ({ ...prev, total: prev.total + 1 }));
        }}
      />

      {/* Shared Toast, Account Sign-In Sheet & Backend Notice */}
      <DarkroomOverlays />
    </div>
  );
}
