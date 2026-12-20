import {
  Ban,
  Bookmark,
  BookmarkCheck,
  Loader2,
  RotateCw,
  Search,
  X,
} from 'lucide-react';
import {
  type UIEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { CustomColorRecipePanel } from './CustomColorRecipePanel';
import { LightroomSlider } from './LightroomSlider';
import { getFilmCanisterSrc } from '@/components/FilmCanister';
import { RecipeToneBar } from '@/components/RecipeColorSwatch';
import {
  ApiError,
  mapApiRecipeToCustomRecipe,
  mapCommunityRecipeToCustomRecipe,
  nc41ApiClient,
  resolvePublicAssetUrl,
} from '@/services/nc41ApiClient';
import { useAuthStore } from '@/store/useAuthStore';
import { useDarkroomStore } from '@/store/useDarkroomStore';
import type { ApiCommunityRecipe } from '@/types/api';
import type { CustomRecipe } from '@/types/darkroom';
import {
  FILM_STOCK_META,
  type FilmParams,
  type FilmStockId,
} from '@/types/film';

export type PresetSubTab = 'SAVED' | 'COMMUNITY' | 'CUSTOM';

interface ColorPresetsPanelProps {
  subTab: PresetSubTab;
  onSubTabChange: (tab: PresetSubTab) => void;
  filmStock: FilmStockId;
  params: FilmParams;
  recipes: CustomRecipe[];
  activeRecipeId: string | null;
  activeCommunityRecipeId: string | null;
  onClearColorPreset: () => void;
  onApplySavedRecipe: (recipe: CustomRecipe) => void;
  onApplyCommunityRecipe: (recipe: ApiCommunityRecipe) => void;
  onSelectFilmStock: (stockId: FilmStockId) => void;
  onPreviewParams: (next: FilmParams) => void;
  onCommitParams: (next: FilmParams) => void;
  onPreviewPresetAmount: (strength: number) => void;
  onCommitPresetAmount: (strength: number) => void;
}

const COMMUNITY_PAGE_LIMIT = 36;

let cachedDefaultCommunityItems: ApiCommunityRecipe[] | null = null;
let cachedDefaultCommunityMeta: {
  page: number;
  totalPages: number;
} | null = null;

export function ColorPresetsPanel({
  subTab,
  onSubTabChange,
  filmStock,
  params,
  recipes,
  activeRecipeId,
  activeCommunityRecipeId,
  onClearColorPreset,
  onApplySavedRecipe,
  onApplyCommunityRecipe,
  onSelectFilmStock,
  onPreviewParams,
  onCommitParams,
  onPreviewPresetAmount,
  onCommitPresetAmount,
}: ColorPresetsPanelProps) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const upsertSavedCustomRecipe = useDarkroomStore(
    (s) => s.upsertSavedCustomRecipe
  );
  const showToast = useDarkroomStore((s) => s.showToast);

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [communityItems, setCommunityItems] = useState<ApiCommunityRecipe[]>(
    () => cachedDefaultCommunityItems ?? []
  );
  const [communityMeta, setCommunityMeta] = useState(
    () => cachedDefaultCommunityMeta ?? { page: 1, totalPages: 1 }
  );
  const [communityLoading, setCommunityLoading] = useState(
    () => !cachedDefaultCommunityItems
  );
  const [communityLoadingMore, setCommunityLoadingMore] = useState(false);
  const communityLoadingMoreRef = useRef(false);
  const [communityError, setCommunityError] = useState<string | null>(null);
  const [communityReloadNonce, setCommunityReloadNonce] = useState(0);
  const [savedCommunityIds, setSavedCommunityIds] = useState<Set<string>>(
    () => new Set()
  );
  const [savingCommunityId, setSavingCommunityId] = useState<string | null>(
    null
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 280);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (subTab !== 'COMMUNITY' || !isAuthenticated) return;
    const controller = new AbortController();
    let active = true;
    void (async () => {
      try {
        const ids = await nc41ApiClient.getSavedCommunityRecipeIds(
          controller.signal
        );
        if (active) setSavedCommunityIds(new Set(ids));
      } catch {
        // non-blocking
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [subTab, isAuthenticated]);

  useEffect(() => {
    if (subTab !== 'COMMUNITY') return;

    const controller = new AbortController();
    let active = true;

    const loadCommunity = async () => {
      const isDefaultQuery = !debouncedQuery && communityReloadNonce === 0;
      if (isDefaultQuery && cachedDefaultCommunityItems) {
        setCommunityItems(cachedDefaultCommunityItems);
        if (cachedDefaultCommunityMeta) {
          setCommunityMeta(cachedDefaultCommunityMeta);
        }
        setCommunityLoading(false);
        return;
      }

      setCommunityLoading(true);
      setCommunityError(null);
      try {
        const res = await nc41ApiClient.getCommunityRecipes(
          {
            q: debouncedQuery || undefined,
            sort: 'popular',
            page: 1,
            limit: COMMUNITY_PAGE_LIMIT,
          },
          controller.signal
        );
        if (!active) return;
        setCommunityItems(res.items);
        setCommunityMeta({
          page: res.meta.page,
          totalPages: res.meta.totalPages,
        });
        if (!debouncedQuery) {
          cachedDefaultCommunityItems = res.items;
          cachedDefaultCommunityMeta = {
            page: res.meta.page,
            totalPages: res.meta.totalPages,
          };
        }
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        const msg =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Không thể tải màu cộng đồng.';
        setCommunityError(msg);
      } finally {
        if (active) setCommunityLoading(false);
      }
    };

    void loadCommunity();
    return () => {
      active = false;
      controller.abort();
    };
  }, [subTab, debouncedQuery, communityReloadNonce]);

  const handleLoadMoreCommunity = useCallback(async () => {
    if (
      communityLoadingMoreRef.current ||
      communityMeta.page >= communityMeta.totalPages
    ) {
      return;
    }
    communityLoadingMoreRef.current = true;
    setCommunityLoadingMore(true);
    try {
      const res = await nc41ApiClient.getCommunityRecipes({
        q: debouncedQuery || undefined,
        sort: 'popular',
        page: communityMeta.page + 1,
        limit: COMMUNITY_PAGE_LIMIT,
      });
      setCommunityItems((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        const merged = [...prev, ...res.items.filter((r) => !seen.has(r.id))];
        if (!debouncedQuery) {
          cachedDefaultCommunityItems = merged;
        }
        return merged;
      });
      const nextMeta = {
        page: res.meta.page,
        totalPages: res.meta.totalPages,
      };
      setCommunityMeta(nextMeta);
      if (!debouncedQuery) {
        cachedDefaultCommunityMeta = nextMeta;
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Tải thêm thất bại.');
    } finally {
      communityLoadingMoreRef.current = false;
      setCommunityLoadingMore(false);
    }
  }, [communityMeta.page, communityMeta.totalPages, debouncedQuery, showToast]);

  const handleCommunityScroll = useCallback(
    (e: UIEvent<HTMLDivElement>) => {
      if (
        communityLoadingMoreRef.current ||
        communityMeta.page >= communityMeta.totalPages
      ) {
        return;
      }
      const el = e.currentTarget;
      const remaining = el.scrollWidth - el.scrollLeft - el.clientWidth;
      if (remaining <= 240) {
        void handleLoadMoreCommunity();
      }
    },
    [communityMeta.page, communityMeta.totalPages, handleLoadMoreCommunity]
  );

  const handleSaveCommunityRecipe = async (recipe: ApiCommunityRecipe) => {
    if (savingCommunityId) return;
    setSavingCommunityId(recipe.id);
    try {
      if (isAuthenticated) {
        const saved = await nc41ApiClient.saveCommunityRecipe(recipe.id);
        await upsertSavedCustomRecipe(mapApiRecipeToCustomRecipe(saved.recipe));
      } else {
        await upsertSavedCustomRecipe(mapCommunityRecipeToCustomRecipe(recipe));
      }
      setSavedCommunityIds((prev) => new Set(prev).add(recipe.id));
      showToast(`Đã lưu "${recipe.name}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lưu thất bại.');
    } finally {
      setSavingCommunityId(null);
    }
  };

  const filteredSaved = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return recipes;
    return recipes.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        FILM_STOCK_META[r.filmStock].displayName.toLowerCase().includes(q)
    );
  }, [recipes, query]);

  const savedIdSet = useMemo(
    () => new Set(recipes.map((r) => r.id)),
    [recipes]
  );

  const isRecipeEnabled = params.recipeEnabled !== false;
  const amountPct = Math.round((params.lutStrength ?? 1) * 100);

  return (
    <div className="flex flex-col gap-2.5">
      {/* iOS-Style Segmented Sub-Tab Row + Toggleable Search */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center rounded-full bg-white/[0.06] p-0.5">
          <button
            type="button"
            onClick={() => onSubTabChange('SAVED')}
            className={`rounded-full px-3 py-1 text-xs transition-all active:scale-95 ${
              subTab === 'SAVED'
                ? 'bg-white font-semibold text-black shadow-sm'
                : 'text-[#9A9A9A] hover:text-white'
            }`}
          >
            Đã lưu{recipes.length > 0 ? ` (${recipes.length})` : ''}
          </button>

          <button
            type="button"
            onClick={() => onSubTabChange('COMMUNITY')}
            className={`rounded-full px-3 py-1 text-xs transition-all active:scale-95 ${
              subTab === 'COMMUNITY'
                ? 'bg-white font-semibold text-black shadow-sm'
                : 'text-[#9A9A9A] hover:text-white'
            }`}
          >
            Cộng đồng
          </button>
          <button
            type="button"
            onClick={() => onSubTabChange('CUSTOM')}
            className={`rounded-full px-3 py-1 text-xs transition-all active:scale-95 ${
              subTab === 'CUSTOM'
                ? 'bg-white font-semibold text-black shadow-sm'
                : 'text-[#9A9A9A] hover:text-white'
            }`}
          >
            Tùy chỉnh
          </button>
        </div>

        {subTab !== 'CUSTOM' && (
          <button
            type="button"
            onClick={() => {
              setSearchOpen((v) => {
                if (v) setQuery('');
                return !v;
              });
            }}
            className={`flex h-8 w-8 items-center justify-center rounded-full transition-all active:scale-90 ${
              searchOpen
                ? 'bg-white/15 text-white'
                : 'bg-white/[0.06] text-[#9A9A9A] hover:text-white'
            }`}
            aria-label="Tìm màu"
          >
            {searchOpen ? (
              <X className="h-3.5 w-3.5" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>

      {/* Expandable Search Input (hidden by default to keep UI calm) */}
      {subTab !== 'CUSTOM' && searchOpen && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A7A7A]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              subTab === 'SAVED' ? 'Tìm màu đã lưu...' : 'Tìm màu cộng đồng...'
            }
            autoFocus
            className="h-9 w-full rounded-xl border border-white/10 bg-black/70 pl-9 pr-8 text-xs text-white placeholder-[#7A7A7A] outline-none transition-colors focus:border-white/35"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7A7A7A] hover:text-white"
              aria-label="Xóa tìm kiếm"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Horizontal Lightroom Preset Strip or Custom X-Processor Controls */}
      {subTab === 'CUSTOM' ? (
        <CustomColorRecipePanel
          filmStock={filmStock}
          params={params}
          onSelectFilmStock={onSelectFilmStock}
          onPreviewParams={onPreviewParams}
          onCommitParams={onCommitParams}
        />
      ) : subTab === 'SAVED' ? (
        <div
          onScroll={handleCommunityScroll}
          className="no-scrollbar flex snap-x snap-mandatory items-start gap-2.5 overflow-x-auto pb-0.5 pt-1"
        >
          {/* Original / None Tile */}
          <button
            type="button"
            onClick={onClearColorPreset}
            className="flex w-[72px] shrink-0 snap-start flex-col items-center gap-1.5 transition-transform active:scale-95"
          >
            <div
              className={`flex h-[68px] w-[68px] items-center justify-center rounded-2xl border bg-[#0B0B0B] transition-all ${
                !isRecipeEnabled
                  ? 'border-white text-white ring-2 ring-white/25'
                  : 'border-white/10 text-[#7A7A7A]'
              }`}
            >
              <Ban className="h-5 w-5" />
            </div>
            <span
              className={`w-full truncate text-center text-xs ${
                !isRecipeEnabled ? 'font-semibold text-white' : 'text-[#8A8A8A]'
              }`}
            >
              Gốc
            </span>
          </button>

          {filteredSaved.length === 0 ? (
            <div className="flex h-[68px] flex-1 items-center justify-between gap-3 rounded-xl border border-dashed border-[#242424] px-3.5">
              <span className="text-xs text-[#8A8A8A]">
                {recipes.length === 0
                  ? 'Chưa có màu nào đã lưu'
                  : 'Không tìm thấy màu phù hợp'}
              </span>
              {recipes.length === 0 && (
                <button
                  type="button"
                  onClick={() => onSubTabChange('COMMUNITY')}
                  className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-black"
                >
                  Cộng đồng
                </button>
              )}
            </div>
          ) : (
            filteredSaved.map((recipe) => {
              const isActive = isRecipeEnabled && activeRecipeId === recipe.id;
              return (
                <button
                  key={recipe.id}
                  type="button"
                  onClick={() => onApplySavedRecipe(recipe)}
                  className="flex w-[72px] shrink-0 snap-start flex-col items-center gap-1.5 transition-transform active:scale-95"
                >
                  <div
                    className={`relative flex h-[68px] w-[68px] flex-col items-center justify-center overflow-hidden rounded-2xl border bg-[#0B0B0B] p-1.5 transition-all ${
                      isActive
                        ? 'border-white ring-2 ring-white/25'
                        : 'border-white/10'
                    }`}
                  >
                    <img
                      src={getFilmCanisterSrc(recipe.filmStock)}
                      alt={recipe.name}
                      className="h-10 w-12 object-contain"
                      draggable={false}
                    />
                    <div className="mt-auto w-full pt-1">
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
                  <span
                    className={`w-full truncate text-center text-xs ${
                      isActive ? 'font-semibold text-white' : 'text-[#9A9A9A]'
                    }`}
                  >
                    {recipe.name}
                  </span>
                </button>
              );
            })
          )}
        </div>
      ) : communityLoading ? (
        <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-0.5 pt-0.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="flex w-[72px] shrink-0 flex-col items-center gap-1.5"
            >
              <div className="h-[68px] w-[68px] animate-pulse rounded-xl bg-[#1A1A1A]" />
              <div className="h-3 w-12 animate-pulse rounded bg-[#1A1A1A]" />
            </div>
          ))}
        </div>
      ) : communityError ? (
        <div className="flex h-[84px] items-center justify-between gap-3 rounded-xl border border-[#242424] bg-[#0B0B0B] px-3.5">
          <span className="truncate text-xs text-[#9A9A9A]">
            {communityError}
          </span>
          <button
            type="button"
            onClick={() => setCommunityReloadNonce((n) => n + 1)}
            className="flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-black"
          >
            <RotateCw className="h-3 w-3" />
            <span>Thử lại</span>
          </button>
        </div>
      ) : (
        <div
          onScroll={handleCommunityScroll}
          className="no-scrollbar flex snap-x snap-mandatory items-start gap-2.5 overflow-x-auto pb-0.5 pt-1"
        >
          {/* Original / None Tile */}
          <button
            type="button"
            onClick={onClearColorPreset}
            className="flex w-[72px] shrink-0 snap-start flex-col items-center gap-1.5 transition-transform active:scale-95"
          >
            <div
              className={`flex h-[68px] w-[68px] items-center justify-center rounded-2xl border bg-[#0B0B0B] transition-all ${
                !isRecipeEnabled
                  ? 'border-white text-white ring-2 ring-white/25'
                  : 'border-white/10 text-[#7A7A7A]'
              }`}
            >
              <Ban className="h-5 w-5" />
            </div>
            <span
              className={`w-full truncate text-center text-xs ${
                !isRecipeEnabled ? 'font-semibold text-white' : 'text-[#8A8A8A]'
              }`}
            >
              Gốc
            </span>
          </button>

          {communityItems.length === 0 ? (
            <div className="flex h-[68px] flex-1 items-center justify-center rounded-xl border border-[#242424] px-3 text-xs text-[#8A8A8A]">
              Không tìm thấy công thức phù hợp
            </div>
          ) : (
            <>
              {communityItems.map((item) => {
                const previewSrc = resolvePublicAssetUrl(
                  item.previewThumbUrl ?? item.previewImageUrl
                );
                const isActive =
                  isRecipeEnabled && activeCommunityRecipeId === item.id;
                const isSaved =
                  savedCommunityIds.has(item.id) ||
                  savedIdSet.has(`community_${item.id}`);
                const isSaving = savingCommunityId === item.id;

                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onApplyCommunityRecipe(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onApplyCommunityRecipe(item);
                      }
                    }}
                    className="flex w-[72px] shrink-0 snap-start cursor-pointer flex-col items-center gap-1.5 transition-transform active:scale-95"
                  >
                    <div
                      className={`relative flex h-[68px] w-[68px] items-center justify-center overflow-hidden rounded-2xl border bg-[#0B0B0B] transition-all ${
                        isActive
                          ? 'border-white ring-2 ring-white/25'
                          : 'border-white/10'
                      }`}
                    >
                      {previewSrc ? (
                        <img
                          src={previewSrc}
                          alt={item.name}
                          loading="lazy"
                          className="h-full w-full object-cover"
                          draggable={false}
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center p-1.5">
                          <img
                            src={getFilmCanisterSrc(item.filmStock)}
                            alt={item.name}
                            className="h-10 w-12 object-contain"
                            draggable={false}
                          />
                          <div className="mt-auto w-full pt-1">
                            <RecipeToneBar
                              filmStock={item.filmStock}
                              wbMode={item.wbMode}
                              wbKelvin={item.wbKelvin}
                              wbShiftRed={item.wbShiftRed}
                              wbShiftBlue={item.wbShiftBlue}
                              color={item.color}
                              highlightTone={item.highlightTone}
                              shadowTone={item.shadowTone}
                              heightClass="h-1"
                            />
                          </div>
                        </div>
                      )}

                      {(isActive || isSaved) && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSaveCommunityRecipe(item);
                          }}
                          className={`absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 backdrop-blur-sm ${
                            isSaved ? 'text-[#E5A93C]' : 'text-white'
                          }`}
                          aria-label={isSaved ? 'Đã lưu' : 'Lưu màu'}
                        >
                          {isSaving ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : isSaved ? (
                            <BookmarkCheck className="h-3 w-3" />
                          ) : (
                            <Bookmark className="h-3 w-3" />
                          )}
                        </button>
                      )}
                    </div>

                    <span
                      className={`w-full truncate text-center text-xs ${
                        isActive ? 'font-semibold text-white' : 'text-[#9A9A9A]'
                      }`}
                    >
                      {item.name}
                    </span>
                  </div>
                );
              })}

              {communityMeta.page < communityMeta.totalPages && (
                <button
                  type="button"
                  disabled={communityLoadingMore}
                  onClick={() => void handleLoadMoreCommunity()}
                  className="flex h-[68px] w-[68px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-[#242424] bg-[#0B0B0B] text-xs text-[#9A9A9A] hover:text-white"
                >
                  {communityLoadingMore ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <span>Thêm</span>
                  )}
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Ultra-Compact Single-Line Preset Amount Slider */}
      {isRecipeEnabled && (
        <div className="pt-0.5">
          <LightroomSlider
            compact
            label="Cường độ"
            value={amountPct}
            min={0}
            max={100}
            step={1}
            defaultValue={100}
            formatValue={(v) => `${Math.round(v)}%`}
            onPreview={(v) => onPreviewPresetAmount(v / 100)}
            onCommit={(v) => onCommitPresetAmount(v / 100)}
          />
        </div>
      )}
    </div>
  );
}
