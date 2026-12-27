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

export type PresetSubTab = 'SAVED' | 'COMMUNITY';

interface ColorPresetsPanelProps {
  subTab: PresetSubTab;
  onSubTabChange: (tab: PresetSubTab) => void;
  searchOpen: boolean;
  params: FilmParams;
  recipes: CustomRecipe[];
  activeRecipeId: string | null;
  activeCommunityRecipeId: string | null;
  onClearColorPreset: () => void;
  onApplySavedRecipe: (recipe: CustomRecipe) => void;
  onApplyCommunityRecipe: (recipe: ApiCommunityRecipe) => void;
  onPreviewPresetAmount: (strength: number) => void;
  onCommitPresetAmount: (strength: number) => void;
}

const COMMUNITY_PAGE_LIMIT = 36;

let cachedDefaultCommunityItems: ApiCommunityRecipe[] | null = null;
let cachedDefaultCommunityMeta: {
  page: number;
  totalPages: number;
} | null = null;

const STOCK_ACCENT_GLOW: Record<FilmStockId, string> = {
  PROVIA: 'rgba(130, 175, 220, 0.22)',
  VELVIA: 'rgba(220, 120, 105, 0.24)',
  ASTIA: 'rgba(225, 150, 120, 0.24)',
  CLASSIC_CHROME: 'rgba(110, 145, 175, 0.24)',
  CLASSIC_NEG: 'rgba(120, 175, 130, 0.24)',
  NOSTALGIC_NEG: 'rgba(218, 155, 92, 0.26)',
  REALA_ACE: 'rgba(105, 180, 145, 0.24)',
  ETERNA: 'rgba(120, 160, 165, 0.22)',
  PRO_NEG_HI: 'rgba(195, 165, 140, 0.22)',
  PRO_NEG_STD: 'rgba(185, 160, 145, 0.22)',
  BLEACH_BYPASS: 'rgba(175, 180, 185, 0.22)',
};

function getStockAccentGlow(stockId: FilmStockId): string {
  return STOCK_ACCENT_GLOW[stockId];
}

export function ColorPresetsPanel({
  subTab,
  onSubTabChange,
  searchOpen,
  params,
  recipes,
  activeRecipeId,
  activeCommunityRecipeId,
  onClearColorPreset,
  onApplySavedRecipe,
  onApplyCommunityRecipe,
  onPreviewPresetAmount,
  onCommitPresetAmount,
}: ColorPresetsPanelProps) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const upsertSavedCustomRecipe = useDarkroomStore(
    (s) => s.upsertSavedCustomRecipe
  );
  const showToast = useDarkroomStore((s) => s.showToast);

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

  const activeQuery = searchOpen ? query : '';

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(activeQuery.trim());
    }, 280);
    return () => clearTimeout(timer);
  }, [activeQuery]);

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
    const q = activeQuery.trim().toLowerCase();
    if (!q) return recipes;
    return recipes.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        FILM_STOCK_META[r.filmStock].displayName.toLowerCase().includes(q)
    );
  }, [recipes, activeQuery]);

  const savedIdSet = useMemo(
    () => new Set(recipes.map((r) => r.id)),
    [recipes]
  );

  const isRecipeEnabled = params.recipeEnabled !== false;
  const amountPct = Math.round((params.lutStrength ?? 1) * 100);

  return (
    <div className="editor-panel-enter flex flex-col gap-2.5 pt-1">
      {/* Expandable Search Input (toggled from the unified bottom footer) */}
      {searchOpen && (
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
            className="h-10 w-full rounded-xl border border-white/10 bg-black/70 pl-9 pr-9 text-xs text-white placeholder-[#7A7A7A] outline-none transition-colors focus:border-white/35"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[#7A7A7A] hover:text-white"
              aria-label="Xóa tìm kiếm"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Horizontal Readable Preset Strip */}
      {subTab === 'SAVED' ? (
        <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory items-start gap-2.5 overflow-x-auto px-4 pb-0.5 pt-0.5">
          {/* Original / None Tile */}
          <button
            type="button"
            onClick={onClearColorPreset}
            className="flex w-[80px] shrink-0 snap-start flex-col items-center gap-1.5 transition-transform active:scale-95"
          >
            <div
              className={`flex h-[74px] w-[80px] items-center justify-center rounded-2xl border bg-white/[0.04] transition-all ${
                !isRecipeEnabled
                  ? 'border-white text-white ring-2 ring-white/25'
                  : 'border-white/[0.09] text-[#8A8A8A]'
              }`}
            >
              <Ban className="h-5 w-5" />
            </div>
            <span
              className={`w-full text-center text-xs leading-tight ${
                !isRecipeEnabled ? 'font-semibold text-white' : 'text-[#9A9A9A]'
              }`}
            >
              Gốc
            </span>
          </button>

          {filteredSaved.length === 0 ? (
            <div className="flex h-[74px] flex-1 items-center justify-between gap-3 rounded-2xl border border-dashed border-white/[0.12] px-3.5">
              <span className="text-xs text-[#9A9A9A]">
                {recipes.length === 0
                  ? 'Chưa có màu nào đã lưu'
                  : 'Không tìm thấy màu phù hợp'}
              </span>
              {recipes.length === 0 && (
                <button
                  type="button"
                  onClick={() => onSubTabChange('COMMUNITY')}
                  className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-black"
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
                  className="flex w-[84px] shrink-0 snap-start flex-col items-center gap-1.5 transition-transform active:scale-95"
                >
                  <div
                    className={`relative flex h-[74px] w-[84px] flex-col items-center justify-between overflow-hidden rounded-2xl border bg-[#0E0E0E] pt-2 transition-all ${
                      isActive
                        ? 'border-white ring-2 ring-white/25'
                        : 'border-white/[0.1]'
                    }`}
                    style={{
                      backgroundImage: `radial-gradient(circle at 50% 35%, ${getStockAccentGlow(recipe.filmStock)} 0%, rgba(14,14,14,0) 72%)`,
                    }}
                  >
                    <img
                      src={getFilmCanisterSrc(recipe.filmStock)}
                      alt={recipe.name}
                      className="h-11 w-14 object-contain drop-shadow-[0_3px_8px_rgba(0,0,0,0.65)]"
                      draggable={false}
                    />
                    <div className="w-full">
                      <RecipeToneBar
                        filmStock={recipe.filmStock}
                        wbMode={recipe.wbMode}
                        wbKelvin={recipe.wbKelvin}
                        wbShiftRed={recipe.wbShiftRed}
                        wbShiftBlue={recipe.wbShiftBlue}
                        color={recipe.color}
                        highlightTone={recipe.highlightTone}
                        shadowTone={recipe.shadowTone}
                        heightClass="h-2"
                      />
                    </div>
                  </div>
                  <span
                    className={`line-clamp-2 w-full text-center text-xs leading-tight ${
                      isActive ? 'font-semibold text-white' : 'text-[#B0B0B0]'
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
        <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-0.5 pt-0.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="flex w-[84px] shrink-0 flex-col items-center gap-1.5"
            >
              <div className="h-[74px] w-[84px] animate-pulse rounded-2xl bg-white/[0.06]" />
              <div className="h-3 w-14 animate-pulse rounded bg-white/[0.06]" />
            </div>
          ))}
        </div>
      ) : communityError ? (
        <div className="flex h-[88px] items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.04] px-3.5">
          <span className="truncate text-xs text-[#A3A3A3]">
            {communityError}
          </span>
          <button
            type="button"
            onClick={() => setCommunityReloadNonce((n) => n + 1)}
            className="flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-black"
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span>Thử lại</span>
          </button>
        </div>
      ) : (
        <div
          onScroll={handleCommunityScroll}
          className="no-scrollbar -mx-4 flex snap-x snap-mandatory items-start gap-2.5 overflow-x-auto px-4 pb-0.5 pt-0.5"
        >
          {/* Original / None Tile */}
          <button
            type="button"
            onClick={onClearColorPreset}
            className="flex w-[80px] shrink-0 snap-start flex-col items-center gap-1.5 transition-transform active:scale-95"
          >
            <div
              className={`flex h-[74px] w-[80px] items-center justify-center rounded-2xl border bg-white/[0.04] transition-all ${
                !isRecipeEnabled
                  ? 'border-white text-white ring-2 ring-white/25'
                  : 'border-white/[0.09] text-[#8A8A8A]'
              }`}
            >
              <Ban className="h-5 w-5" />
            </div>
            <span
              className={`w-full text-center text-xs leading-tight ${
                !isRecipeEnabled ? 'font-semibold text-white' : 'text-[#9A9A9A]'
              }`}
            >
              Gốc
            </span>
          </button>

          {communityItems.length === 0 ? (
            <div className="flex h-[74px] flex-1 items-center justify-center rounded-2xl border border-white/[0.08] px-3 text-xs text-[#9A9A9A]">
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
                    className="flex w-[84px] shrink-0 snap-start cursor-pointer flex-col items-center gap-1.5 transition-transform active:scale-95"
                  >
                    <div
                      className={`relative flex h-[74px] w-[84px] items-center justify-center overflow-hidden rounded-2xl border bg-[#0E0E0E] transition-all ${
                        isActive
                          ? 'border-white ring-2 ring-white/25'
                          : 'border-white/[0.1]'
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
                        <div
                          className="flex h-full w-full flex-col items-center justify-between pt-2"
                          style={{
                            backgroundImage: `radial-gradient(circle at 50% 35%, ${getStockAccentGlow(item.filmStock)} 0%, rgba(14,14,14,0) 72%)`,
                          }}
                        >
                          <img
                            src={getFilmCanisterSrc(item.filmStock)}
                            alt={item.name}
                            className="h-11 w-14 object-contain"
                            draggable={false}
                          />
                          <div className="w-full">
                            <RecipeToneBar
                              filmStock={item.filmStock}
                              wbMode={item.wbMode}
                              wbKelvin={item.wbKelvin}
                              wbShiftRed={item.wbShiftRed}
                              wbShiftBlue={item.wbShiftBlue}
                              color={item.color}
                              highlightTone={item.highlightTone}
                              shadowTone={item.shadowTone}
                              heightClass="h-2"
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
                          className={`absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/75 backdrop-blur-sm ${
                            isSaved ? 'text-[#E5A93C]' : 'text-white'
                          }`}
                          aria-label={isSaved ? 'Đã lưu' : 'Lưu màu'}
                        >
                          {isSaving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : isSaved ? (
                            <BookmarkCheck className="h-3.5 w-3.5" />
                          ) : (
                            <Bookmark className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    <span
                      className={`line-clamp-2 w-full text-center text-xs leading-tight ${
                        isActive ? 'font-semibold text-white' : 'text-[#B0B0B0]'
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
                  className="flex h-[74px] w-[80px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border border-white/[0.1] bg-white/[0.04] text-xs text-[#A3A3A3] hover:text-white"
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

      {/* Clean Intensity Slider */}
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
