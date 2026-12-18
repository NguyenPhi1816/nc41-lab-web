import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cloud,
  Compass,
  FolderOpen,
  HardDrive,
  ImagePlus,
  LayoutGrid,
  MoreVertical,
  Plus,
  Settings,
  Share2,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { BottomSheet } from '@/components/BottomSheet';
import { CommunityRecipePublishModal } from '@/components/CommunityRecipePublishModal';
import { getFilmCanisterSrc } from '@/components/FilmCanister';
import { Nc41Logo } from '@/components/Nc41Logo';
import { StoredThumbImage } from '@/components/StoredThumbImage';
import { isSafeHttpUrl } from '@/services/googleAuth';
import { useAuthStore } from '@/store/useAuthStore';
import { useBackendStore } from '@/store/useBackendStore';
import { useDarkroomStore } from '@/store/useDarkroomStore';
import type { CustomRecipe } from '@/types/darkroom';
import {
  DYNAMIC_RANGE_META,
  EFFECT_STRENGTH_META,
  FILM_STOCK_META,
  FilmStockId,
  GRAIN_MODE_META,
  GRAIN_SIZE_META,
  GrainMode,
  ORDERED_FILM_STOCKS,
  WHITE_BALANCE_META,
  WhiteBalanceMode,
} from '@/types/film';
import { formatEv, formatHalfStep, formatSignedInt } from '@/utils/formatters';

function buildRecipeSpecRows(
  recipe: CustomRecipe
): { label: string; value: string }[] {
  const wbValue =
    recipe.wbMode === WhiteBalanceMode.KELVIN
      ? `${recipe.wbKelvin}K`
      : WHITE_BALANCE_META[recipe.wbMode].fullLabel;
  const wbShiftValue = `R ${formatSignedInt(recipe.wbShiftRed)}  B ${formatSignedInt(recipe.wbShiftBlue)}`;
  const grainValue =
    recipe.grain === GrainMode.OFF
      ? 'Off'
      : `${GRAIN_MODE_META[recipe.grain].label} · ${GRAIN_SIZE_META[recipe.grainSize].label}`;

  const rows: { label: string; value: string }[] = [
    {
      label: 'Film Simulation',
      value: FILM_STOCK_META[recipe.filmStock].displayName,
    },
    {
      label: 'Dynamic Range',
      value: DYNAMIC_RANGE_META[recipe.dynamicRange].label,
    },
    { label: 'Highlight', value: formatHalfStep(recipe.highlightTone) },
    { label: 'Shadow', value: formatHalfStep(recipe.shadowTone) },
    { label: 'Color', value: formatSignedInt(Math.round(recipe.color)) },
    {
      label: 'Color Chrome Effect',
      value: EFFECT_STRENGTH_META[recipe.colorChromeEffect].label,
    },
    {
      label: 'Color Chrome FX Blue',
      value: EFFECT_STRENGTH_META[recipe.colorChromeBlue].label,
    },
    { label: 'White Balance', value: wbValue },
    { label: 'WB Shift', value: wbShiftValue },
    { label: 'Clarity', value: formatSignedInt(Math.round(recipe.clarity)) },
    {
      label: 'Sharpness',
      value: formatSignedInt(Math.round(recipe.sharpness)),
    },
    {
      label: 'Noise Reduction',
      value: formatSignedInt(Math.round(recipe.noiseReduction)),
    },
    { label: 'Grain Effect', value: grainValue },
  ];

  if (recipe.includeExposure) {
    rows.push({
      label: 'Exposure',
      value: `${formatEv(recipe.exposureEv)} EV`,
    });
  }

  return rows;
}

export function HomePage() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingRecipeRef = useRef<CustomRecipe | null>(null);

  const recipes = useDarkroomStore((s) => s.recipes);
  const recentEdits = useDarkroomStore((s) => s.recentEdits);
  const cacheSizeMb = useDarkroomStore((s) => s.cacheSizeMb);
  const activeHomeTab = useDarkroomStore((s) => s.activeHomeTab);
  const setActiveHomeTab = useDarkroomStore((s) => s.setActiveHomeTab);
  const openFileInEditor = useDarkroomStore((s) => s.openFileInEditor);
  const startGoogleDriveImport = useDarkroomStore(
    (s) => s.startGoogleDriveImport
  );
  const prepareEmptyEditor = useDarkroomStore((s) => s.prepareEmptyEditor);
  const setEditingRecipeId = useDarkroomStore((s) => s.setEditingRecipeId);
  const setViewerTarget = useDarkroomStore((s) => s.setViewerTarget);
  const duplicateRecipe = useDarkroomStore((s) => s.duplicateRecipe);
  const renameRecipe = useDarkroomStore((s) => s.renameRecipe);
  const deleteRecipe = useDarkroomStore((s) => s.deleteRecipe);
  const requestDeleteRecentEdits = useDarkroomStore(
    (s) => s.requestDeleteRecentEdits
  );
  const clearRecentCache = useDarkroomStore((s) => s.clearRecentCache);
  const showToast = useDarkroomStore((s) => s.showToast);

  const authUser = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const hasDriveToken = useAuthStore((s) => s.hasDriveToken);
  const isReconnectingDrive = useAuthStore((s) => s.isReconnectingDrive);
  const isDisconnectingDrive = useAuthStore((s) => s.isDisconnectingDrive);
  const setAccountSheetOpen = useAuthStore((s) => s.setAccountSheetOpen);
  const reconnectGoogleDrive = useAuthStore((s) => s.reconnectGoogleDrive);
  const disconnectGoogleDrive = useAuthStore((s) => s.disconnectGoogleDrive);
  const runWithServerReady = useBackendStore((s) => s.runWithServerReady);

  const [actionSheetOpen, setActionSheetOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [recipeFilter, setRecipeFilter] = useState<FilmStockId | null>(null);
  const [expandedRecipeIds, setExpandedRecipeIds] = useState<
    Record<string, boolean>
  >({});
  const [menuRecipeTarget, setMenuRecipeTarget] = useState<{
    recipe: CustomRecipe;
    slotLabel: string;
  } | null>(null);
  const [renameTarget, setRenameTarget] = useState<CustomRecipe | null>(null);
  const [renameText, setRenameText] = useState('');
  const [publishRecipeTarget, setPublishRecipeTarget] =
    useState<CustomRecipe | null>(null);

  const openShareToCommunity = (recipe: CustomRecipe) => {
    if (!isAuthenticated) {
      showToast('Đăng nhập Google để chia sẻ công thức lên cộng đồng');
      setAccountSheetOpen(true);
      return;
    }
    setPublishRecipeTarget(recipe);
  };

  const toggleRecipeExpanded = (recipeId: string) => {
    setExpandedRecipeIds((prev) => ({
      ...prev,
      [recipeId]: !prev[recipeId],
    }));
  };

  const homeRecents = useMemo(() => recentEdits.slice(0, 8), [recentEdits]);

  const filteredRecipes = useMemo(() => {
    const mapped = recipes.map((recipe, index) => ({
      recipe,
      slotNumber: index + 1,
    }));
    if (!recipeFilter) return mapped;
    return mapped.filter((item) => item.recipe.filmStock === recipeFilter);
  }, [recipes, recipeFilter]);

  const triggerFilePick = (recipe: CustomRecipe | null = null) => {
    pendingRecipeRef.current = recipe;
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const recipe = pendingRecipeRef.current;
    pendingRecipeRef.current = null;
    const ok = await openFileInEditor(file, recipe);
    if (ok) {
      navigate('/editor');
    }
  };

  const openImportEditor = (recipeToApply?: CustomRecipe | null) => {
    prepareEmptyEditor(recipeToApply ?? null);
    navigate('/editor');
  };

  return (
    <div className="flex h-dvh flex-col bg-black">
      <input
        ref={fileInputRef}
        type="file"
        accept=".raf,.dng,.cr2,.cr3,.nef,.arw,.orf,.rw2,image/*"
        className="hidden"
        onChange={handleFileSelected}
      />

      {/* Top App Header (matches RN DarkroomHeader) */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-[#262626] px-4">
        <div className="flex items-center gap-2.5">
          <Nc41Logo size="sm" />
          <h1 className="text-[17px] font-semibold tracking-tight text-white">
            NC41 Lab
          </h1>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAccountSheetOpen(true)}
            className="relative flex h-8 items-center gap-1.5 rounded-full border border-[#262626] bg-[#121212] px-2.5 text-white active:bg-[#1A1A1A]"
            aria-label={isAuthenticated ? 'Tài khoản Google' : 'Đăng nhập Google'}
          >
            {isAuthenticated && authUser ? (
              <>
                {authUser.avatarUrl && isSafeHttpUrl(authUser.avatarUrl) ? (
                  <img
                    src={authUser.avatarUrl}
                    alt={authUser.displayName}
                    referrerPolicy="no-referrer"
                    className="h-5 w-5 rounded-full object-cover"
                  />
                ) : (
                  <span className="font-mono-tech flex h-5 w-5 items-center justify-center rounded-full bg-white text-[10px] font-semibold text-black">
                    {(authUser.displayName || authUser.email)
                      .slice(0, 1)
                      .toUpperCase()}
                  </span>
                )}
                <span className="max-w-[76px] truncate text-[11px] font-medium text-white">
                  {authUser.displayName.split(' ')[0]}
                </span>
                {!hasDriveToken && (
                  <span
                    className="h-2 w-2 rounded-full bg-amber-400"
                    title="Cần kết nối lại Google Drive"
                  />
                )}
              </>
            ) : (
              <>
                <Cloud className="h-3.5 w-3.5 text-white" />
                <span className="font-mono-tech text-[11px] font-medium text-white">
                  Sign in
                </span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white active:bg-[#1A1A1A]"
            aria-label="Settings"
          >
            <Settings className="h-5 w-5" />
          </button>
        </div>
      </header>

      {isAuthenticated && !hasDriveToken && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-500/20 bg-amber-500/10 px-4 py-2">
          <p className="truncate text-[11px] text-amber-200">
            Kết nối lại Google Drive để xem và đồng bộ ảnh
          </p>
          <button
            type="button"
            disabled={isReconnectingDrive}
            onClick={() =>
              void runWithServerReady(async () => {
                const ok = await reconnectGoogleDrive();
                if (ok) {
                  showToast('Đã kết nối lại Google Drive');
                }
              })
            }
            className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-black active:opacity-85 disabled:opacity-50"
          >
            {isReconnectingDrive ? 'Đang nối...' : 'Kết nối'}
          </button>
        </div>
      )}

      {/* Scrollable Body */}
      <main className="min-h-0 flex-1 overflow-y-auto pb-6 pt-4">
        {activeHomeTab === 'DARKROOM' ? (
          <div className="flex flex-col gap-6">
            {/* Recipes Quick Strip */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between px-4">
                <h2 className="text-sm font-semibold text-white">Recipes</h2>
                <button
                  type="button"
                  onClick={() => setActiveHomeTab('RECIPES')}
                  className="flex items-center gap-1 text-[#7A7A7A] active:opacity-80"
                >
                  <span className="font-mono-tech text-[11px] font-medium">
                    All {recipes.length}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="no-scrollbar flex gap-2.5 overflow-x-auto px-4">
                {recipes.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRecipeId(null);
                      navigate('/recipe-editor');
                    }}
                    className="flex min-h-[104px] w-[140px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#262626] bg-[#121212] active:opacity-80"
                  >
                    <Plus className="h-[18px] w-[18px] text-white" />
                    <span className="text-xs font-medium text-[#7A7A7A]">
                      New Recipe
                    </span>
                  </button>
                ) : (
                  recipes.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openImportEditor(item)}
                      className="flex min-h-[88px] w-[164px] shrink-0 flex-col items-stretch justify-between gap-3 rounded-2xl border border-[#262626] bg-[#121212] p-3 text-left active:opacity-80"
                    >
                      <div className="flex w-full items-start justify-between">
                        <img
                          src={getFilmCanisterSrc(item.filmStock)}
                          alt={FILM_STOCK_META[item.filmStock].displayName}
                          className="h-[27px] w-[36px] object-contain"
                        />
                        <span className="font-mono-tech rounded border border-[#262626] bg-[#1A1A1A] px-1.5 py-0.5 text-[10px] font-medium text-white">
                          C{index + 1}
                        </span>
                      </div>
                      <p className="w-full truncate text-[13px] font-semibold text-white">
                        {item.name}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </section>

            {/* Recent Darkroom Edits */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between px-4">
                <h2 className="text-sm font-semibold text-white">Recent</h2>
                {recentEdits.length > 0 && (
                  <button
                    type="button"
                    onClick={() => navigate('/library')}
                    className="flex items-center gap-1 text-[#7A7A7A] active:opacity-80"
                  >
                    <span className="font-mono-tech text-[11px] font-medium">
                      See All
                    </span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {homeRecents.length === 0 ? (
                <div className="px-4">
                  <button
                    type="button"
                    onClick={() => triggerFilePick(null)}
                    className="flex h-[180px] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[#262626] bg-[#121212] p-5 text-center active:opacity-80"
                  >
                    <ImagePlus className="h-7 w-7 text-white" />
                    <p className="text-sm font-semibold text-white">
                      Import RAW or Photo
                    </p>
                    <p className="font-mono-tech text-[11px] text-[#7A7A7A]">
                      .RAF · .DNG · .JPG · .PNG
                    </p>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 px-4">
                  {homeRecents.map((item) => (
                    <div
                      key={item.id}
                      className="relative aspect-[4/5] overflow-hidden rounded-xl border border-[#262626] bg-[#121212]"
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setViewerTarget(item.id, null);
                          navigate('/viewer');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setViewerTarget(item.id, null);
                            navigate('/viewer');
                          }
                        }}
                        className="block h-full w-full cursor-pointer"
                      >
                        <StoredThumbImage
                          storageKey={item.thumbnailKey}
                          driveFileId={item.thumbnailDriveFileId}
                          contentPath={item.thumbnailContentPath}
                          originalDriveFileId={item.originalDriveFileId}
                          originalContentPath={item.originalContentPath}
                          originalFileName={
                            item.originalFileName || item.displayName
                          }
                          originalMimeType={item.originalMimeType}
                          alt={item.displayName}
                          compact
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => requestDeleteRecentEdits([item])}
                        className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/72 text-white"
                        aria-label="Delete photo"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>

                      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-2.5 pb-2 pt-6">
                        <p className="truncate text-[11px] font-medium text-white">
                          {item.displayName}
                        </p>
                        <p className="font-mono-tech truncate text-[10px] text-[#B8B8B8]">
                          {FILM_STOCK_META[item.filmStock].displayName}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : (
          /* RECIPES TAB */
          <div className="flex flex-col gap-3">
            {/* Community Recipes Entry Bar */}
            <div className="px-4">
              <button
                type="button"
                onClick={() => navigate('/community')}
                className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#262626] bg-[#121212] px-4 py-3 text-left transition-colors active:bg-[#1A1A1A]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#2A2A2A] bg-[#1A1A1A] text-[#E5A93C]">
                    <Compass className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-white">
                      Community Recipes
                    </p>
                    <p className="truncate text-[11px] text-[#8A8A8A]">
                      Khám phá công thức Fujifilm X Weekly, FUJISTYLE & cộng đồng
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-[#7A7A7A]" />
              </button>
            </div>

            {/* Filter Pills */}
            <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-1">
              <button
                type="button"
                onClick={() => setRecipeFilter(null)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${
                  recipeFilter === null
                    ? 'border-white bg-white text-black'
                    : 'border-[#262626] bg-[#121212] text-[#7A7A7A]'
                }`}
              >
                All
              </button>
              {ORDERED_FILM_STOCKS.map((stock) => {
                const active = recipeFilter === stock;
                return (
                  <button
                    key={stock}
                    type="button"
                    onClick={() => setRecipeFilter(active ? null : stock)}
                    className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${
                      active
                        ? 'border-white bg-white text-black'
                        : 'border-[#262626] bg-[#121212] text-[#7A7A7A]'
                    }`}
                  >
                    {FILM_STOCK_META[stock].displayName}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-3 px-4">
              {filteredRecipes.length === 0 ? (
                <div className="flex flex-col items-center gap-2.5 py-12 text-center">
                  <p className="font-mono-tech text-xs text-[#7A7A7A]">
                    No recipes found.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('/community')}
                    className="rounded-xl border border-[#262626] bg-[#141414] px-3.5 py-2 text-xs font-medium text-white active:opacity-80"
                  >
                    Khám phá Community Recipes
                  </button>
                </div>
              ) : (
                filteredRecipes.map(({ recipe, slotNumber }) => {
                  const slotLabel = `C${slotNumber}`;
                  const isExpanded = Boolean(expandedRecipeIds[recipe.id]);
                  return (
                    <div
                      key={recipe.id}
                      onClick={() => {
                        setEditingRecipeId(recipe.id);
                        navigate('/recipe-editor');
                      }}
                      className="flex cursor-pointer flex-col gap-3 rounded-2xl border border-[#262626] bg-[#121212] p-3.5 active:opacity-80"
                    >
                      <div className="flex items-center justify-between gap-2.5">
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <img
                            src={getFilmCanisterSrc(recipe.filmStock)}
                            alt={FILM_STOCK_META[recipe.filmStock].displayName}
                            className="h-8 w-[42px] shrink-0 object-contain"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <h3 className="truncate text-[15px] font-semibold text-white">
                                {recipe.name}
                              </h3>
                              <span className="font-mono-tech shrink-0 rounded border border-[#262626] bg-[#1A1A1A] px-1.5 py-0.5 text-[10px] font-medium text-white">
                                {slotLabel}
                              </span>
                            </div>
                            <p className="text-xs text-[#7A7A7A]">
                              {FILM_STOCK_META[recipe.filmStock].displayName}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleRecipeExpanded(recipe.id);
                            }}
                            className="flex h-8 w-8 items-center justify-center rounded-full text-white/70 active:bg-[#1A1A1A]"
                            aria-label={
                              isExpanded
                                ? 'Collapse recipe parameters'
                                : 'Expand recipe parameters'
                            }
                          >
                            {isExpanded ? (
                              <ChevronUp className="h-4 w-4" />
                            ) : (
                              <ChevronDown className="h-4 w-4" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuRecipeTarget({ recipe, slotLabel });
                            }}
                            className="relative z-10 flex h-9 w-9 items-center justify-center rounded-full text-white/70 active:bg-[#1A1A1A]"
                            aria-label="Recipe options"
                          >
                            <MoreVertical className="pointer-events-none h-[18px] w-[18px]" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <>
                          <div className="border-t border-[#262626]" />
                          <div className="flex flex-col gap-1.5">
                            {buildRecipeSpecRows(recipe).map((row) => (
                              <div
                                key={row.label}
                                className="flex items-center justify-between gap-3"
                              >
                                <span className="text-xs text-[#7A7A7A]">
                                  {row.label}
                                </span>
                                <span className="font-mono-tech text-xs font-medium tabular-nums text-white">
                                  {row.value}
                                </span>
                              </div>
                            ))}
                          </div>
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openShareToCommunity(recipe);
                              }}
                              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#2C2C2C] bg-[#1A1A1A] px-3 py-2 text-xs font-medium text-white active:opacity-80"
                            >
                              <Share2 className="h-3.5 w-3.5" />
                              Chia sẻ lên cộng đồng
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </main>

      {/* Bottom Navigation Bar */}
      <nav className="flex shrink-0 items-center justify-around border-t border-[#262626] bg-black px-3 pb-3 pt-2.5">
        <button
          type="button"
          onClick={() => setActiveHomeTab('DARKROOM')}
          className="flex flex-1 flex-col items-center justify-center gap-1 py-0.5"
        >
          <LayoutGrid
            className={`h-5 w-5 ${
              activeHomeTab === 'DARKROOM' ? 'text-white' : 'text-[#7A7A7A]'
            }`}
          />
          <span
            className={`text-[11px] font-medium ${
              activeHomeTab === 'DARKROOM' ? 'text-white' : 'text-[#7A7A7A]'
            }`}
          >
            Darkroom
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveHomeTab('RECIPES')}
          className="flex flex-1 flex-col items-center justify-center gap-1 py-0.5"
        >
          <Bookmark
            className={`h-5 w-5 ${
              activeHomeTab === 'RECIPES' ? 'text-white' : 'text-[#7A7A7A]'
            }`}
          />
          <span
            className={`text-[11px] font-medium ${
              activeHomeTab === 'RECIPES' ? 'text-white' : 'text-[#7A7A7A]'
            }`}
          >
            Recipes
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActionSheetOpen(true)}
          aria-label="Actions"
          className="mx-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-black active:opacity-85"
        >
          <Plus className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => navigate('/community')}
          className="flex flex-1 flex-col items-center justify-center gap-1 py-0.5"
        >
          <Compass className="h-5 w-5 text-[#7A7A7A]" />
          <span className="text-[11px] font-medium text-[#7A7A7A]">
            Community
          </span>
        </button>
      </nav>

      {/* + Action Bottom Sheet (matches DarkroomActionBottomSheet) */}
      <BottomSheet
        open={actionSheetOpen}
        onClose={() => setActionSheetOpen(false)}
      >
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => {
              setActionSheetOpen(false);
              triggerFilePick(null);
            }}
            className="flex items-center justify-between rounded-2xl bg-white px-4 py-4 text-black active:opacity-90"
          >
            <div className="flex items-center gap-3">
              <FolderOpen className="h-5 w-5" />
              <span className="text-[15px] font-semibold">
                Import từ thiết bị
              </span>
            </div>
            <span className="font-mono-tech text-[11px] font-medium text-black/80">
              RAF · DNG
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActionSheetOpen(false);
              void startGoogleDriveImport();
            }}
            className="flex items-center justify-between rounded-2xl border border-[#262626] bg-[#1A1A1A] px-4 py-4 text-white active:opacity-85"
          >
            <div className="flex items-center gap-3">
              <HardDrive className="h-5 w-5" />
              <span className="text-[15px] font-semibold">
                Import từ Google Drive
              </span>
            </div>
            <span className="font-mono-tech text-[11px] text-white/70">
              DRIVE
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActionSheetOpen(false);
              setEditingRecipeId(null);
              navigate('/recipe-editor');
            }}
            className="flex items-center justify-between rounded-2xl border border-[#262626] bg-[#121212] px-4 py-4 text-white active:opacity-85"
          >
            <div className="flex items-center gap-3">
              <SlidersHorizontal className="h-5 w-5" />
              <span className="text-[15px] font-semibold">New Recipe</span>
            </div>
            <span className="font-mono-tech text-[11px] text-white/70">
              CUSTOM
            </span>
          </button>
        </div>
      </BottomSheet>

      {/* Delete confirmation is handled centrally in DarkroomOverlays for Drive compliance */}

      {/* Recipe Overflow Menu Bottom Sheet (matches RecipeOverflowModal) */}
      <BottomSheet
        open={Boolean(menuRecipeTarget)}
        onClose={() => setMenuRecipeTarget(null)}
      >
        {menuRecipeTarget && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2.5 pb-2.5">
              <img
                src={getFilmCanisterSrc(menuRecipeTarget.recipe.filmStock)}
                alt={
                  FILM_STOCK_META[menuRecipeTarget.recipe.filmStock].displayName
                }
                className="h-[25px] w-[34px] shrink-0 object-contain"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-semibold tracking-tight text-white">
                  {menuRecipeTarget.recipe.name}
                </p>
                <p className="font-mono-tech text-[11px] font-semibold text-[#7A7A7A]">
                  {menuRecipeTarget.slotLabel}
                </p>
              </div>
            </div>

            <div className="border-t border-[#262626]" />

            <button
              type="button"
              onClick={() => {
                const target = menuRecipeTarget.recipe;
                setMenuRecipeTarget(null);
                setEditingRecipeId(target.id);
                navigate('/recipe-editor');
              }}
              className="py-3 text-left text-sm font-medium text-white active:opacity-70"
            >
              Edit Recipe
            </button>
            <button
              type="button"
              onClick={() => {
                const target = menuRecipeTarget.recipe;
                setMenuRecipeTarget(null);
                openImportEditor(target);
              }}
              className="py-3 text-left text-sm font-medium text-white active:opacity-70"
            >
              Apply to Photo
            </button>
            <button
              type="button"
              onClick={() => {
                const target = menuRecipeTarget.recipe;
                setMenuRecipeTarget(null);
                setRenameTarget(target);
                setRenameText(target.name);
              }}
              className="py-3 text-left text-sm font-medium text-white active:opacity-70"
            >
              Rename
            </button>
            <button
              type="button"
              onClick={async () => {
                const target = menuRecipeTarget.recipe;
                setMenuRecipeTarget(null);
                await duplicateRecipe(target);
              }}
              className="py-3 text-left text-sm font-medium text-white active:opacity-70"
            >
              Duplicate
            </button>
            <button
              type="button"
              onClick={async () => {
                const target = menuRecipeTarget.recipe;
                setMenuRecipeTarget(null);
                const summary = buildRecipeSpecRows(target)
                  .map((r) => `${r.label}: ${r.value}`)
                  .join('\n');
                await navigator.clipboard
                  ?.writeText(`${target.name}\n${summary}`)
                  .catch(() => {});
                showToast(`Copied ${target.name}`);
              }}
              className="py-3 text-left text-sm font-medium text-white active:opacity-70"
            >
              Copy Recipe
            </button>

            <button
              type="button"
              onClick={() => {
                const target = menuRecipeTarget.recipe;
                setMenuRecipeTarget(null);
                openShareToCommunity(target);
              }}
              className="flex items-center justify-between py-3 text-left text-sm font-medium text-[#E5A93C] active:opacity-70"
            >
              <span>Chia sẻ lên cộng đồng</span>
              <Share2 className="h-4 w-4" />
            </button>

            <div className="border-t border-[#262626]" />

            <button
              type="button"
              onClick={async () => {
                const target = menuRecipeTarget.recipe;
                setMenuRecipeTarget(null);
                await deleteRecipe(target.id);
              }}
              className="py-3 text-left text-sm font-medium text-[#FF6B6B] active:opacity-70"
            >
              Delete
            </button>
          </div>
        )}
      </BottomSheet>

      {/* Publish Custom Recipe to Community Modal */}
      <CommunityRecipePublishModal
        key={publishRecipeTarget?.id ?? 'closed'}
        open={Boolean(publishRecipeTarget)}
        customRecipe={publishRecipeTarget}
        onClose={() => setPublishRecipeTarget(null)}
      />

      {/* Rename Recipe Bottom Sheet (matches RenameRecipeModal) */}
      <BottomSheet
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
      >
        {renameTarget && (
          <div className="flex flex-col gap-3.5">
            <div className="flex items-center gap-2.5">
              <img
                src={getFilmCanisterSrc(renameTarget.filmStock)}
                alt={FILM_STOCK_META[renameTarget.filmStock].displayName}
                className="h-[27px] w-[36px] object-contain"
              />
              <h3 className="text-base font-semibold tracking-tight text-white">
                Rename Recipe
              </h3>
            </div>

            <div className="rounded-xl border border-[#262626] bg-[#121212] px-3.5 py-2.5">
              <input
                type="text"
                value={renameText}
                onChange={(e) => setRenameText(e.target.value.slice(0, 32))}
                maxLength={32}
                placeholder="Recipe Name"
                autoFocus
                className="w-full bg-transparent text-sm text-white placeholder-[#7A7A7A] outline-none"
              />
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="flex-1 rounded-xl border border-[#262626] bg-[#1A1A1A] py-3 text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = renameTarget;
                  const trimmed = renameText.trim();
                  setRenameTarget(null);
                  if (target && trimmed) await renameRecipe(target.id, trimmed);
                }}
                className="flex-1 rounded-xl bg-white py-3 text-xs font-semibold text-black"
              >
                Save
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Settings Bottom Sheet (matches SettingsModal) */}
      <BottomSheet open={settingsOpen} onClose={() => setSettingsOpen(false)}>
        <div className="flex flex-col gap-3.5">
          <div className="flex items-center gap-2.5">
            <Nc41Logo size="sm" />
            <h3 className="text-base font-semibold tracking-tight text-white">
              NC41 Lab
            </h3>
          </div>

          <div className="border-t border-[#262626]" />

          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[#7A7A7A]">Account</span>
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setAccountSheetOpen(true);
                }}
                className="font-mono-tech truncate text-xs font-medium text-white underline underline-offset-4"
              >
                {isAuthenticated && authUser
                  ? authUser.email
                  : 'Sign in with Google'}
              </button>
            </div>
            {isAuthenticated && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[#7A7A7A]">Google Drive</span>
                {hasDriveToken ? (
                  <button
                    type="button"
                    disabled={isDisconnectingDrive}
                    onClick={() =>
                      void runWithServerReady(async () => {
                        const ok = await disconnectGoogleDrive();
                        if (ok) {
                          showToast('Đã ngắt kết nối Google Drive');
                        }
                      })
                    }
                    className="font-mono-tech text-xs font-medium text-[#FF8A8A] underline underline-offset-4 disabled:opacity-50"
                  >
                    {isDisconnectingDrive
                      ? 'Đang ngắt kết nối...'
                      : 'Ngắt kết nối Drive'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isReconnectingDrive}
                    onClick={() =>
                      void runWithServerReady(async () => {
                        const ok = await reconnectGoogleDrive();
                        if (ok) {
                          showToast('Đã kết nối lại Google Drive');
                        }
                      })
                    }
                    className="font-mono-tech text-xs font-medium text-amber-300 underline underline-offset-4 disabled:opacity-50"
                  >
                    {isReconnectingDrive ? 'Đang kết nối...' : 'Kết nối lại'}
                  </button>
                )}
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#7A7A7A]">Engine</span>
              <span className="font-mono-tech text-xs font-medium text-white">
                LibRaw · WebGL2
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#7A7A7A]">Recipes</span>
              <span className="font-mono-tech text-xs font-medium text-white">
                {recipes.length}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#7A7A7A]">Photo Cache</span>
              <span className="font-mono-tech text-xs font-medium text-white">
                {recentEdits.length} · {cacheSizeMb.toFixed(1)} MB
              </span>
            </div>
          </div>

          <div className="border-t border-[#262626]" />

          <div className="flex items-center justify-center gap-3 text-[11px] text-[#7A7A7A]">
            <Link
              to="/privacy"
              onClick={() => setSettingsOpen(false)}
              className="underline underline-offset-4 hover:text-white"
            >
              Privacy Policy
            </Link>
            <span aria-hidden="true">·</span>
            <Link
              to="/terms"
              onClick={() => setSettingsOpen(false)}
              className="underline underline-offset-4 hover:text-white"
            >
              Terms of Service
            </Link>
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              disabled={recentEdits.length === 0}
              onClick={() => void clearRecentCache()}
              className="flex-1 rounded-xl border border-[#262626] bg-[#1A1A1A] py-3 text-xs font-semibold text-white disabled:opacity-40"
            >
              Clear Cache
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="flex-1 rounded-xl bg-white py-3 text-xs font-semibold text-black"
            >
              Done
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
