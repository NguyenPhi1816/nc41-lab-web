import {
  ChevronDown,
  Loader2,
  Plus,
  RotateCw,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { BottomSheet } from '@/components/BottomSheet';
import {
  CommunityRecipeCard,
  CommunityRecipeCardSkeleton,
} from '@/components/CommunityRecipeCard';
import { CommunityRecipeDetailSheet } from '@/components/CommunityRecipeDetailSheet';
import { CommunityRecipePublishModal } from '@/components/CommunityRecipePublishModal';
import { DarkroomBottomNav } from '@/components/DarkroomBottomNav';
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
  { value: CommunityRecipeSource.FUJIXWEEKLY, label: 'X Weekly' },
  { value: CommunityRecipeSource.FUJISTYLE, label: 'FUJISTYLE' },
  { value: CommunityRecipeSource.COMMUNITY, label: 'Cộng đồng' },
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

const LIGHTING_LABELS: Record<string, string> = {
  Daylight: 'Ban ngày',
  'Golden Hour': 'Giờ vàng',
  Overcast: 'Trời râm',
  Night: 'Ban đêm',
  'All-Day': 'Cả ngày',
  Indoor: 'Trong nhà',
};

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
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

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
            : 'Không thể tải danh sách công thức cộng đồng.';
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

  const sheetFilterCount = useMemo(() => {
    let count = 0;
    if (sortBy !== 'popular') count += 1;
    if (featuredOnly) count += 1;
    if (selectedFilmStock) count += 1;
    if (selectedSensor) count += 1;
    if (selectedLighting) count += 1;
    if (selectedTag) count += 1;
    return count;
  }, [
    sortBy,
    featuredOnly,
    selectedFilmStock,
    selectedSensor,
    selectedLighting,
    selectedTag,
  ]);

  const activeFilterCount = useMemo(() => {
    let count = sheetFilterCount;
    if (debouncedQuery) count += 1;
    if (selectedSource) count += 1;
    return count;
  }, [sheetFilterCount, debouncedQuery, selectedSource]);

  const clearAllFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setSelectedSource('');
    setSelectedFilmStock('');
    setSelectedSensor('');
    setSelectedLighting('');
    setSelectedTag('');
    setSortBy('popular');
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
        promptSignIn('lưu công thức vào Công thức của tôi');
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
          showToast(`Đã lưu "${mapped.name}" vào Công thức của tôi (C${slotNum})`);
        } else {
          showToast(`Đã lưu "${customName || recipe.name}" vào Công thức của tôi`);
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
    <div className="flex h-dvh flex-col bg-black">
      {/* Top Mobile App Header */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-[#262626] px-4">
        <div className="flex items-center gap-2.5">
          <Nc41Logo size="sm" />
          <h1 className="text-[17px] font-semibold tracking-tight text-white">
            Cộng đồng
          </h1>
        </div>

        <button
          type="button"
          onClick={handleOpenContribute}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3 text-xs font-semibold text-black active:opacity-85"
        >
          <Plus className="h-3.5 w-3.5" />
          Đóng góp
        </button>
      </header>

      {/* Scrollable Body */}
      <main className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="flex flex-col gap-4">
          {/* Active Editor Indicator */}
          {activeEditorSession.hasImage && (
            <button
              type="button"
              onClick={() => navigate('/editor')}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#262626] bg-[#121212] px-3.5 py-2.5 text-left text-xs text-white active:bg-[#1A1A1A]"
            >
              <span className="flex min-w-0 items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#E5A93C]" />
                <span className="truncate">
                  Đang sửa: {activeEditorSession.displayName}
                </span>
              </span>
              <span className="font-mono-tech shrink-0 text-xs text-[#9A9A9A]">
                Mở trình sửa
              </span>
            </button>
          )}

          {/* Discovery & Filter Controls */}
          <section className="flex flex-col gap-3">
            {/* Search Input + Filter Sheet Trigger */}
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A7A7A]" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Tìm công thức, tác giả, máy ảnh..."
                  className="h-10 w-full rounded-xl border border-[#262626] bg-[#121212] pl-9 pr-8 text-xs text-white placeholder-[#707070] outline-none transition-colors focus:border-white"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setDebouncedQuery('');
                    }}
                    className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[#8A8A8A] active:text-white"
                    aria-label="Xóa từ khóa"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setFilterSheetOpen(true)}
                aria-label="Mở bộ lọc"
                className={`relative flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors ${
                  sheetFilterCount > 0
                    ? 'border-white bg-[#1A1A1A] text-white'
                    : 'border-[#262626] bg-[#121212] text-[#B8B8B8]'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
                <span>Lọc</span>
                {sheetFilterCount > 0 && (
                  <span className="font-mono-tech text-xs text-[#E5A93C]">
                    {sheetFilterCount}
                  </span>
                )}
              </button>
            </div>

            {/* Source Segmented Pills */}
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {SOURCE_TABS.map((tab) => {
                const active = selectedSource === tab.value;
                return (
                  <button
                    key={tab.value || 'ALL'}
                    type="button"
                    onClick={() => setSelectedSource(tab.value)}
                    className={`inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border-white bg-white text-black'
                        : 'border-[#262626] bg-[#121212] text-[#9A9A9A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Active Filter Summary (only when filtered) */}
            {activeFilterCount > 0 && (
              <div className="flex items-center justify-between gap-2 text-xs text-[#8A8A8A]">
                <span className="font-mono-tech tabular-nums">
                  {loading ? 'Đang tìm...' : `${meta.total} kết quả`}
                </span>
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="inline-flex items-center gap-1 text-xs font-medium text-white underline underline-offset-4"
                >
                  <X className="h-3.5 w-3.5" />
                  Xóa lọc ({activeFilterCount})
                </button>
              </div>
            )}
          </section>

          {/* Results Area */}
          {loading ? (
            <section
              aria-label="Đang tải công thức cộng đồng"
              className="flex flex-col gap-3"
            >
              {Array.from({ length: 4 }).map((_, idx) => (
                <CommunityRecipeCardSkeleton key={idx} />
              ))}
            </section>
          ) : loadError ? (
            <section className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[#242424] bg-[#121212] px-5 py-12 text-center">
              <p className="text-sm font-semibold text-white">
                Không thể tải công thức cộng đồng
              </p>
              <p className="text-xs text-[#8E8E8E]">{loadError}</p>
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
            <section className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[#242424] bg-[#121212] px-5 py-12 text-center">
              <p className="text-sm font-semibold text-white">
                Không tìm thấy công thức phù hợp
              </p>
              <p className="text-xs text-[#8E8E8E]">
                Thử đổi từ khóa hoặc xóa bộ lọc để xem toàn bộ thư viện cộng
                đồng.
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
            <section className="flex flex-col gap-3 pb-2">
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

              {meta.page < meta.totalPages && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                  className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#262626] bg-[#121212] py-2.5 text-xs font-semibold text-white active:bg-[#1A1A1A] disabled:opacity-50"
                >
                  {loadingMore && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Tải thêm ({items.length}/{meta.total})
                </button>
              )}
            </section>
          )}
        </div>
      </main>

      <DarkroomBottomNav />

      {/* Fujifilm Q-Menu Detail Bottom Drawer */}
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

      {/* Filter & Sort Bottom Sheet */}
      <BottomSheet
        open={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        title="Bộ lọc & Sắp xếp"
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="community-sort"
              className="text-xs font-medium text-[#8A8A8A]"
            >
              Sắp xếp
            </label>
            <div className="relative">
              <select
                id="community-sort"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as CommunityRecipeSort)
                }
                className="h-10 w-full appearance-none rounded-xl border border-[#262626] bg-[#121212] pl-3 pr-8 text-xs font-medium text-white outline-none focus:border-white"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8A8A]" />
            </div>
          </div>

          <button
            type="button"
            aria-pressed={featuredOnly}
            onClick={() => setFeaturedOnly((prev) => !prev)}
            className={`flex items-center justify-between rounded-xl border px-3.5 py-3 text-xs font-medium transition-colors ${
              featuredOnly
                ? 'border-[#E5A93C] bg-[#E5A93C]/12 text-[#F4CA73]'
                : 'border-[#262626] bg-[#121212] text-white'
            }`}
          >
            <span className="flex items-center gap-2">
              <Star
                className={`h-4 w-4 ${featuredOnly ? 'fill-[#E5A93C] text-[#E5A93C]' : 'text-[#8A8A8A]'}`}
              />
              Chỉ hiển thị công thức nổi bật
            </span>
            <span className="font-mono-tech text-xs">
              {featuredOnly ? 'Bật' : 'Tắt'}
            </span>
          </button>

          <div className="flex flex-col gap-2">
            <div className="relative">
              <select
                aria-label="Lọc theo giả lập film"
                value={selectedFilmStock}
                onChange={(e) =>
                  setSelectedFilmStock(e.target.value as FilmStockId | '')
                }
                className="h-10 w-full appearance-none rounded-xl border border-[#262626] bg-[#121212] pl-3 pr-8 text-xs text-white outline-none focus:border-white"
              >
                <option value="">Tất cả giả lập film</option>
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
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A7A7A]" />
            </div>

            <div className="relative">
              <select
                aria-label="Lọc theo Cảm biến"
                value={selectedSensor}
                onChange={(e) => setSelectedSensor(e.target.value)}
                className="h-10 w-full appearance-none rounded-xl border border-[#262626] bg-[#121212] pl-3 pr-8 text-xs text-white outline-none focus:border-white"
              >
                <option value="">Tất cả cảm biến</option>
                {sensorOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label || opt.value}
                    {opt.count > 0 ? ` (${opt.count})` : ''}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A7A7A]" />
            </div>

            <div className="relative">
              <select
                aria-label="Lọc theo Ánh sáng"
                value={selectedLighting}
                onChange={(e) => setSelectedLighting(e.target.value)}
                className="h-10 w-full appearance-none rounded-xl border border-[#262626] bg-[#121212] pl-3 pr-8 text-xs text-white outline-none focus:border-white"
              >
                <option value="">Tất cả điều kiện ánh sáng</option>
                {lightingOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {LIGHTING_LABELS[opt.value] || opt.label || opt.value}
                    {opt.count > 0 ? ` (${opt.count})` : ''}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A7A7A]" />
            </div>
          </div>

          {facets?.tags && facets.tags.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-[#8A8A8A]">
                Thẻ phổ biến
              </span>
              <div className="flex flex-wrap gap-1.5">
                {facets.tags.slice(0, 12).map((tagItem) => {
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
                      className={`font-mono-tech rounded-full border px-2.5 py-1 text-xs transition-colors ${
                        active
                          ? 'border-white bg-white text-black'
                          : 'border-[#262626] bg-[#121212] text-[#9A9A9A]'
                      }`}
                    >
                      #{tagItem.value}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={clearAllFilters}
              className="flex-1 rounded-xl border border-[#262626] bg-[#1A1A1A] py-3 text-xs font-semibold text-white"
            >
              Đặt lại
            </button>
            <button
              type="button"
              onClick={() => setFilterSheetOpen(false)}
              className="flex-1 rounded-xl bg-white py-3 text-xs font-semibold text-black"
            >
              Xong
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
